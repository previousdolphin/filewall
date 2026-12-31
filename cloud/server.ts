// The cloud half on any computer that runs Node: a rented server, a container, a box at home. The rows of each wall are
// one SQLite file, the documents lie beside it, named after their contents. What it answers is in api.ts.
import { createHash, randomInt, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { open, rename, rm, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { brotliCompressSync, constants } from "node:zlib";
import { type WebSocket, WebSocketServer } from "ws";
import { clear, type Host, serve } from "./api.ts";
import { type Cell, Room, type Sql } from "./room.ts";

export interface Setup { /** Where everything is kept. */ data: string; /** The built web app. */ app: string; key: string; /** Only for the passwords of connected storages. */ lockKey?: string; /** What is in `data` was put back from a backup, so every device has to compare everything again. */ restored?: boolean; /** Contents that nothing uses any more are deleted. Otherwise they are only counted. */ clearing?: boolean }

/** SQLite as Room expects it. What changes something is done at once, what only reads is read when it is needed. */
class Rows implements Sql {
  readonly db: DatabaseSync;
  private known = new Map<string, ReturnType<DatabaseSync["prepare"]>>();
  constructor(file: string) { this.db = new DatabaseSync(file); this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000"); }
  private said(q: string) { let s = this.known.get(q); if (!s) this.known.set(q, (s = this.db.prepare(q))); return s; }
  exec(q: string, ...given: unknown[]) {
    const v = given as SQLInputValue[];
    if (!v.length && /;\s*\S/.test(q)) { this.db.exec(q); return { toArray: (): Cell[] => [], [Symbol.iterator]: () => ([] as Cell[])[Symbol.iterator]() }; }
    if (/^\s*(SELECT|PRAGMA)/i.test(q)) return { toArray: () => this.said(q).all(...v) as Cell[], [Symbol.iterator]: () => this.db.prepare(q).iterate(...v) as IterableIterator<Cell> };
    let rows: Cell[] = []; if (/\sRETURNING\s/i.test(q)) rows = this.said(q).all(...v) as Cell[]; else this.said(q).run(...v);
    return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() };
  }
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".wasm": "application/wasm", ".txt": "text/plain; charset=utf-8" };
const READS = new Set(["changes", "versions", "unread", "looks", "find", "walls", "storages", "storage", "spare"]);
const DAY = 86_400_000;

export function start({ data, app, key, lockKey, restored, clearing = false }: Setup): Server {
  const root = resolve(app), walls = join(data, "walls"), files = join(data, "files"), half = join(data, "half");
  for (const d of [walls, files, half]) mkdirSync(d, { recursive: true, mode: 0o700 });
  // Uploads that a stop cut off.
  for (const f of readdirSync(half)) void rm(join(half, f), { force: true });

  const open_ = new Map<string, { room: Room; rows: Rows; ears: Set<WebSocket> }>();
  const wall = (name: string) => {
    let w = open_.get(name);
    if (!w) { const ears = new Set<WebSocket>(), rows = new Rows(join(walls, `${name.replace(/[^a-z0-9]/g, "_")}.db`)); open_.set(name, (w = { rows, ears, room: new Room(rows, (text) => setImmediate(() => { for (const e of ears) if (e.readyState === 1) e.send(text); })) })); }
    return w;
  };
  const at = (name: string) => { const [w = "", hash = ""] = name.split("/"); return join(files, w, hash.slice(0, 2), hash); };

  const host: Host = {
    key, lockKey,
    files: {
      async get(name) { const f = at(name), s = await stat(f).catch(() => null); return s && { body: Readable.toWeb(createReadStream(f)) as unknown as ReadableStream, size: s.size }; },
      has: (name) => stat(at(name)).then(() => true, () => false),
      async put(name, body, hash) {
        const to = at(name), part = join(half, randomUUID()), sum = createHash("sha256");
        try {
          await pipeline(body ? Readable.fromWeb(body as never) : Readable.from([]), new Transform({ transform(b: Buffer, _, on) { sum.update(b); on(null, b); } }), createWriteStream(part, { mode: 0o600 }));
          if (sum.digest("hex") !== hash) return false;
          // On the disk for certain before anybody is told that it is there.
          const f = await open(part, "r+"); try { await f.sync(); } finally { await f.close(); }
          mkdirSync(join(to, ".."), { recursive: true, mode: 0o700 }); await rename(part, to);
          return true;
        } finally { await rm(part, { force: true }); }
      },
      async drop(names, until) { for (const n of names) { if (Date.now() > until) return; await rm(at(n), { force: true }); } },
    },
    async ask(name, what, ...given) {
      const { room, rows } = wall(name), run = () => (room[what] as (...a: unknown[]) => never)(...given);
      if (READS.has(what)) return run();
      rows.db.exec("BEGIN IMMEDIATE");
      try { const r = run(); rows.db.exec("COMMIT"); return r; } catch (e) { rows.db.exec("ROLLBACK"); throw e; }
    },
    listen: async () => new Response(null, { status: 426 }),
    pass: (url, init, size) => fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), "content-length": String(size) }, duplex: "half" } as RequestInit),
  };

  const every = () => readdirSync(walls).filter((f) => /^[a-z0-9]{8,40}\.db$/.test(f)).map((f) => f.slice(0, -3));
  if (restored) for (const w of every()) wall(w).room.renew();
  /** What nothing uses any more, a little after the start and then once a day. */
  const tidy = async () => { for (const w of every()) try { await clear(w, { spare: () => host.ask(w, "spare"), sweep: (n) => host.ask(w, "sweep", n), swept: (l) => host.ask(w, "swept", l) }, host.files.drop, clearing); } catch (e) { console.error(JSON.stringify({ clearing: w, error: e instanceof Error ? e.message : String(e) })); } };
  const first = setTimeout(() => void tidy(), 10 * 60_000), daily = setInterval(() => void tidy(), DAY); first.unref(); daily.unref();

  const rules = headers(join(root, "_headers")), small = new Map<string, Buffer>();
  const page = (path: string, packed: boolean): { status: number; headers: Record<string, string>; body: Buffer } => {
    let file = resolve(root, `.${path}`);
    const inside = file.startsWith(root + sep) && !path.startsWith("/_") && existsSync(file) && statSync(file).isFile();
    if (!inside && extname(path)) return { status: 404, headers: {}, body: Buffer.from("Not found") };
    if (!inside) file = join(root, "index.html");
    if (!existsSync(file)) return { status: 503, headers: {}, body: Buffer.from("The web app isn't built yet: npm run serve builds it.") };
    const type = TYPES[extname(file)] ?? "application/octet-stream", squeeze = packed && /text|json|svg|wasm|javascript/.test(type), head: Record<string, string> = { "content-type": type, "cache-control": "no-cache", vary: "accept-encoding" };
    for (const r of rules) if (r.fits(inside ? path : "/")) Object.assign(head, r.set);
    let body = squeeze ? small.get(file) : undefined;
    if (!body) { body = readFileSync(file); if (squeeze) small.set(file, (body = brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }))); }
    if (squeeze) head["content-encoding"] = "br";
    return { status: 200, headers: head, body };
  };

  /** The address as the browser knows it. In front of this there is usually something that does the encryption. */
  const asked = (q: IncomingMessage): Request => {
    const one = (h: string) => String(q.headers[h] ?? "").split(",")[0]!.trim(), has = q.method !== "GET" && q.method !== "HEAD", h = new Headers();
    for (const [k, v] of Object.entries(q.headers)) if (v !== undefined && !k.startsWith(":")) h.set(k, Array.isArray(v) ? v.join(", ") : v);
    return new Request(new URL(q.url ?? "/", `${one("x-forwarded-proto") === "https" ? "https" : "http"}://${one("x-forwarded-host") || q.headers.host || "localhost"}`), { method: q.method, headers: h, ...(has ? { body: Readable.toWeb(q) as unknown as ReadableStream, duplex: "half" } : {}) } as RequestInit);
  };

  const server = createServer({ requestTimeout: 1_800_000 }, (q, s) => {
    void (async () => {
      const path = decodeURI((q.url ?? "/").split("?")[0]!);
      if (!path.startsWith("/api/")) {
        if (q.method !== "GET" && q.method !== "HEAD") { s.writeHead(405).end(); return; }
        const p = page(path, /\bbr\b/.test(String(q.headers["accept-encoding"] ?? "")));
        s.writeHead(p.status, { ...p.headers, "content-length": p.body.length }).end(q.method === "HEAD" ? undefined : p.body); return;
      }
      // Without a length nobody could say beforehand that it is too much.
      if ((q.method === "POST" || q.method === "PUT") && q.headers["content-length"] === undefined) { s.writeHead(411).end(); return; }
      if (Number(q.headers["content-length"] ?? 0) > 100_000_000) { s.writeHead(413).end(); return; }
      const r = await serve(asked(q), host);
      s.writeHead(r.status, { "x-content-type-options": "nosniff", ...Object.fromEntries(r.headers) });
      if (r.body) await pipeline(Readable.fromWeb(r.body as never), s); else s.end();
    })().catch((e: unknown) => { if (s.headersSent) s.destroy(); else s.writeHead(e instanceof URIError ? 400 : 500, { connection: "close" }).end(); });
  });

  // Listening for changes. A line that has gone quiet is hung up, so that nobody waits on one that is dead.
  const doors = new WebSocketServer({ noServer: true, maxPayload: 1024 }), alive = new WeakSet<WebSocket>();
  server.on("upgrade", (q, socket, head) => {
    let to = "";
    socket.on("error", () => socket.destroy());
    void serve(asked(q), { ...host, listen: async (_, name) => { to = name; return new Response(null); } }).then((r) => {
      if (!to) { socket.end(`HTTP/1.1 ${r.status} No\r\nconnection: close\r\ncontent-length: 0\r\n\r\n`); return; }
      doors.handleUpgrade(q, socket, head, (ws) => {
        const { room, ears } = wall(to); ears.add(ws); alive.add(ws);
        ws.on("close", () => ears.delete(ws)); ws.on("error", () => ws.terminate()); ws.on("pong", () => alive.add(ws));
        ws.on("message", (m) => { alive.add(ws); if (String(m) === "ping") ws.send("pong"); });
        ws.send(room.hello());
      });
    }, () => socket.destroy());
  });
  const beat = setInterval(() => { for (const ws of doors.clients) { if (!alive.has(ws)) { ws.terminate(); continue; } alive.delete(ws); ws.ping(); } }, 40_000); beat.unref();
  server.on("close", () => { clearInterval(beat); clearInterval(daily); clearTimeout(first); for (const w of open_.values()) w.rows.db.close(); open_.clear(); });
  return Object.assign(server, { tidy, hangUp: () => { for (const ws of doors.clients) ws.close(1001); } });
}

/** The same file says which headers the pages have, on Cloudflare and here. */
function headers(file: string): { fits: (path: string) => boolean; set: Record<string, string> }[] {
  const out: { fits: (path: string) => boolean; set: Record<string, string> }[] = [];
  if (existsSync(file)) for (const line of readFileSync(file, "utf8").split("\n")) {
    if (/^\S/.test(line)) { const p = line.trim(); out.push({ fits: p.endsWith("*") ? (q) => q.startsWith(p.slice(0, -1)) : (q) => q === p, set: {} }); }
    else if (line.includes(":")) { const i = line.indexOf(":"); out.at(-1)!.set[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  }
  return out;
}

/** The key for a new wall: 28 letters that can't be mistaken for each other. The one that locks the passwords of storages is made the same way, and stays when the other is changed. */
export function keyFor(data: string, what: "WALL_KEY" | "LOCK_KEY" = "WALL_KEY"): { key: string; made: boolean } {
  const given = process.env[what]?.trim();
  if (given) return { key: given, made: false };
  const file = join(data, what === "WALL_KEY" ? "key" : "lock-key"), LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
  if (existsSync(file)) return { key: readFileSync(file, "utf8").trim(), made: false };
  const key = Array.from({ length: 7 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");
  mkdirSync(data, { recursive: true, mode: 0o700 }); writeFileSync(file, `${key}\n`, { mode: 0o600 });
  return { key, made: true };
}
