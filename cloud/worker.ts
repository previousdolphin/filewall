import type { Group, Lent, Meta } from "../shared/types.ts";
import { Room } from "./room.ts";
import { storages } from "./storages.ts";

export { Room };

const COOKIE = "wall";
const DAYS = 90;
/** Cloudflare refuses request bodies over 100 MB on most plans. */
const MAX_FILE = 95 * 1024 * 1024;
const enc = new TextEncoder();

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
    try {
      return await api(request, url, env, ctx);
    } catch (e) {
      console.error(JSON.stringify({ path: url.pathname.replace(/[0-9a-f]{64}/, "…"), error: e instanceof Error ? e.message : String(e) }));
      return fail(500, "Something went wrong on the server. Your copy is still on your device.");
    }
  },
} satisfies ExportedHandler<Env>;

async function api(request: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  // No key, no service: a wall can't be left open by forgetting a step.
  if (!env.WALL_KEY || env.WALL_KEY.length < 20) return fail(503, "This wall has no key yet. Set WALL_KEY, then deploy again.");
  const parts = url.pathname.slice(5).split("/").map(decodeURIComponent);
  const method = request.method;

  if (parts[0] === "session") {
    if (method === "DELETE") return new Response(null, { status: 204, headers: { "set-cookie": cookie(url, "", 0) } });
    if (method === "GET") return (await signedIn(request, env)) ? Response.json({ ok: true }) : fail(401, "Sign in first.");
    if (method !== "POST" || !sameSite(request, url)) return fail(403, "Not allowed.");
    const { key } = await request.json<{ key?: string }>();
    if (!(await same(String(key ?? "").trim(), env.WALL_KEY))) return fail(401, "That key doesn't match this wall.");
    const until = Date.now() + DAYS * 86_400_000;
    return new Response(null, { status: 204, headers: { "set-cookie": cookie(url, `${until}.${await sign(String(until), env.WALL_KEY)}`, DAYS * 86_400) } });
  }

  const bearer = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (bearer ? !(await same(bearer, env.WALL_KEY)) : !(await signedIn(request, env))) return fail(401, "Sign in first.");
  // The cookie travels by itself, so a request that relies on it must come from this site.
  if (!bearer && (method !== "GET" || request.headers.has("upgrade")) && !sameSite(request, url)) return fail(403, "Not allowed.");

  const rooms = ctx.exports.Room;
  if (parts[0] === "walls" && method === "GET") return Response.json(await rooms.getByName("~walls").walls());
  if (parts[0] === "storages") return storages(request, env.WALL_KEY, rooms.getByName("~walls"), parts[1]);
  const wall = parts[1] ?? "";
  if (parts[0] !== "w" || !/^[a-z0-9]{8,40}$/.test(wall)) return fail(404, "There is no such wall.");
  const room = rooms.getByName(wall), what = parts[2];

  if (!what && method === "PUT") {
    const name = String((await request.json<{ name?: string }>()).name ?? "").slice(0, 200) || "Wall";
    await room.setName(name);
    await rooms.getByName("~walls").noteWall(wall, name);
    return new Response(null, { status: 204 });
  }
  if (what === "ws") return request.headers.get("upgrade") === "websocket" ? room.fetch(request) : fail(426, "Expected a WebSocket.");
  if (what === "changes" && method === "GET") return Response.json(await room.changes(Number(url.searchParams.get("since")) || 0));
  if (what === "meta" && method === "POST") {
    const { docs = [], groups = [] } = await request.json<{ docs?: Meta[]; groups?: Group[] }>();
    return Response.json({ seq: await room.meta(docs, groups) });
  }
  if (what === "skims" && method === "GET") return Response.json(await room.unread());
  if (what === "skims" && method === "POST") { await room.lend(await request.json<Lent[]>()); return new Response(null, { status: 204 }); }
  if (what === "looks" && method === "POST") return Response.json(await room.looks(await request.json<string[]>()));
  if (what === "find" && method === "GET") return Response.json(await room.find((url.searchParams.get("q") ?? "").slice(0, 200)));
  if (what === "files" && method === "GET") {
    const hash = parts[3] ?? "";
    if (!isHash(hash)) return fail(404, "There is no such file.");
    const file = await env.FILES.get(`${wall}/${hash}`);
    if (!file) return fail(404, "There is no such file.");
    return new Response(file.body, {
      headers: {
        "content-type": "application/octet-stream", "content-length": String(file.size), "content-disposition": "attachment",
        "x-content-type-options": "nosniff", "cache-control": "private, max-age=31536000, immutable", etag: file.httpEtag,
      },
    });
  }
  if (what === "docs" && /^[A-Za-z0-9_-]{6,40}$/.test(parts[3] ?? "")) {
    const id = parts[3]!, base = Number(url.searchParams.get("base")) || 0;
    const by = decodeURIComponent(request.headers.get("x-wall-by") ?? "").slice(0, 80) || "Someone";
    if (parts[4] === "versions" && method === "GET") return Response.json(await room.versions(id));
    if (method === "DELETE") {
      const r = await room.remove(id, base, by);
      return r ? Response.json(r.doc, { status: r.ok ? 200 : 409 }) : fail(404, "There is no such document.");
    }
    if (method === "PUT") {
      const hash = url.searchParams.get("hash") ?? "", size = Number(request.headers.get("content-length"));
      if (!isHash(hash) || !Number.isFinite(size)) return fail(400, "The upload is missing its checksum or length.");
      if (size > MAX_FILE) return fail(413, "That file is over 95 MB, which is more than Cloudflare accepts in one upload.");
      const key = `${wall}/${hash}`, meta = request.headers.get("x-wall-meta");
      // Named after its contents, so a repeat is harmless. R2 checks the hash and refuses a damaged upload.
      if (!(await env.FILES.head(key))) {
        try { await env.FILES.put(key, size ? request.body : new Uint8Array(), { sha256: hash }); }
        catch (e) { if (/checksum|sha-?256|hash|digest/i.test(String(e))) return fail(400, "The upload was damaged on the way."); throw e; }
      } else await request.body?.pipeTo(new WritableStream()); // it is there already, but hanging up in the middle would look like a failure
      const r = await room.commit({ id, base, hash, size, by, meta: meta ? (JSON.parse(decodeURIComponent(meta)) as Omit<Meta, "id">) : null });
      return Response.json(r.doc, { status: r.ok ? 200 : 409 });
    }
  }
  return fail(404, "Not found.");
}

const isHash = (h: string) => /^[0-9a-f]{64}$/.test(h);
const fail = (status: number, error: string) => Response.json({ error }, { status });
const sameSite = (r: Request, url: URL) => r.headers.get("origin") === url.origin;

const cookie = (url: URL, value: string, age: number) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${url.protocol === "https:" ? "; Secure" : ""}`;

async function signedIn(request: Request, env: Env): Promise<boolean> {
  const value = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(request.headers.get("cookie") ?? "")?.[1] ?? "";
  const [until = "", mark = ""] = value.split(".");
  return Number(until) > Date.now() && same(mark, await sign(until, env.WALL_KEY));
}

async function sign(text: string, key: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(`wall-session:${text}`)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares digests, so the time taken says nothing about how close a guess was. */
async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(x!, y!);
}
