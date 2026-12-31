// What the web app and the desktop app ask a cloud wall for. It is the same wherever the wall runs: worker.ts puts it on
// Cloudflare, server.ts on any other computer.
import type { Left } from "../shared/find.ts";
import type { Group, Holding, Lent, Meta } from "../shared/types.ts";
import type { Room } from "./room.ts";
import { storages } from "./storages.ts";

/** Everything a place has to offer for a wall to run there. */
export interface Host {
  /** Lets devices in. It can be changed at any time, and then every device needs the new one. */
  key: string;
  /** Locks the passwords of connected storages, and nothing else. Until version 0.3 that was `key` as well. */
  lockKey?: string;
  /** Files are named after their contents, so writing one twice is harmless. `put` answers false if what arrived isn't what the name says. */
  files: { get(name: string): Promise<{ body: ReadableStream; size: number } | null>; has(name: string): Promise<boolean>; put(name: string, body: ReadableStream | null, hash: string): Promise<boolean>; /** Not one of them after this time. */ drop(names: string[], until: number): Promise<void> };
  /** Asks one wall one thing. */
  ask<K extends Question>(wall: string, what: K, ...given: Parameters<Room[K]>): Promise<Awaited<ReturnType<Room[K]>>>;
  /** Lets a device listen for changes. */
  listen(request: Request, wall: string): Promise<Response>;
  /** Sends a request on, whose body is still arriving and has this length. Buckets want to know it beforehand. */
  pass(url: string, init: RequestInit & { body: ReadableStream }, size: number): Promise<Response>;
}
export type Question = "changes" | "meta" | "claim" | "sweep" | "swept" | "spare" | "commit" | "remove" | "holds" | "where" | "one" | "versions" | "setName" | "unread" | "lend" | "looks" | "find" | "walls" | "noteWall" | "storages" | "storage" | "keepStorage" | "dropStorage";

const COOKIE = "wall", DAYS = 90, WALLS = "~walls", enc = new TextEncoder();
/** Cloudflare refuses request bodies over 100 MB on most plans. The limit is the same everywhere, so that a wall can move. */
export const MAX_FILE = 95 * 1024 * 1024;

/** Room.sweep lets go of what is on its list after ten minutes. Long before that, nothing on it is touched any more. */
const HASTE = 5 * 60_000;
interface Sweeps { spare(): Promise<number> | number; sweep(most?: number): Promise<string[]> | string[]; swept(list: string[]): Promise<void> | void }
/**
 * Clears away what nothing on a wall has used for a day. Unless it is switched on, it only says how much that would be,
 * and the cloud keeps everything. Whether something is still unused is asked again for each lot. A computer can go to
 * sleep in the middle of it, and whoever brings the same contents after that may use them: so what isn't gone after some
 * minutes stays, and is looked at again another day.
 */
export async function clear(wall: string, room: Sweeps, drop: Host["files"]["drop"], on = false): Promise<number> {
  if (!on) { const n = await room.spare(); if (n) console.log(JSON.stringify({ clearing: "off", wall, unused: n })); return 0; }
  let n = 0;
  for (let k = 0; k < 40; k++) {
    const until = Date.now() + HASTE, list = await room.sweep(500);
    if (!list.length) break;
    for (let i = 0; i < list.length; i += 50) { if (Date.now() > until) return n; const lot = list.slice(i, i + 50); await drop(lot.map((h) => `${wall}/${h}`), until); if (Date.now() > until) return n; n += lot.length; }
    await room.swept(list);
  }
  return n;
}

/** After some wrong keys in a minute, each further wrong one has to wait for its answer. Right ones never do. */
const guesses = { from: 0, n: 0 };
async function wrongKey(text: string): Promise<Response> {
  const now = Date.now();
  if (now - guesses.from > 60_000) { guesses.from = now; guesses.n = 0; }
  if (++guesses.n > 20) await new Promise((ok) => setTimeout(ok, 1000));
  return fail(401, text);
}

export async function serve(request: Request, host: Host): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/")) return new Response("Not found", { status: 404 });
  try { return await api(request, url, host); }
  catch (e) {
    console.error(JSON.stringify({ path: url.pathname.replace(/[0-9a-f]{64}/, "…"), error: e instanceof Error ? e.message : String(e) }));
    return fail(500, "Something went wrong on the server. Your copy is still on your device.");
  }
}

async function api(request: Request, url: URL, host: Host): Promise<Response> {
  // No key, no service: a wall can't be left open by forgetting a step.
  if (!host.key || host.key.length < 20) return fail(503, "This wall has no key yet. Set WALL_KEY to at least 20 letters and start it again.");
  let parts: string[]; try { parts = url.pathname.slice(5).split("/").map(decodeURIComponent); } catch { return fail(404, "Not found."); }
  const { method } = request, said = async <T,>() => (await request.json()) as T;

  if (parts[0] === "session") {
    const safe = url.protocol === "https:" || from(request)?.protocol === "https:";
    if (method === "DELETE") return new Response(null, { status: 204, headers: { "set-cookie": cookie(safe, "", 0) } });
    if (method === "GET") return (await signedIn(request, host.key)) ? Response.json({ ok: true }) : fail(401, "Sign in first.");
    if (method !== "POST" || !sameSite(request, url) || Number(request.headers.get("content-length")) > 4000) return fail(403, "Not allowed.");
    const { key } = await said<{ key?: string }>();
    if (!(await same(String(key ?? "").trim(), host.key))) return wrongKey("That key doesn't match this wall.");
    const until = Date.now() + DAYS * 86_400_000;
    return new Response(null, { status: 204, headers: { "set-cookie": cookie(safe, `${until}.${await sign(String(until), host.key)}`, DAYS * 86_400) } });
  }

  const bearer = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (bearer ? !(await same(bearer, host.key)) : !(await signedIn(request, host.key))) return bearer ? wrongKey("Sign in first.") : fail(401, "Sign in first.");
  // The cookie travels by itself, so a request that relies on it must come from this site.
  if (!bearer && (method !== "GET" || request.headers.has("upgrade")) && !sameSite(request, url)) return fail(403, "Not allowed.");

  if (parts[0] === "walls" && method === "GET") return Response.json(await host.ask(WALLS, "walls"));
  if (parts[0] === "storages") return storages(request, host, WALLS, parts[1]);
  const wall = parts[1] ?? "", what = parts[2];
  if (parts[0] !== "w" || !/^[a-z0-9]{8,40}$/.test(wall)) return fail(404, "There is no such wall.");

  if (!what && method === "PUT") {
    const name = String((await said<{ name?: string }>()).name ?? "").slice(0, 200) || "Wall";
    await host.ask(wall, "setName", name);
    await host.ask(WALLS, "noteWall", wall, name);
    return new Response(null, { status: 204 });
  }
  if (what === "ws") return request.headers.get("upgrade")?.toLowerCase() === "websocket" ? host.listen(request, wall) : fail(426, "Expected a WebSocket.");
  if (what === "changes" && method === "GET") {
    // Since version 0.3.1 the desktop app says that it knows of copies that are deleted one by one.
    const old = bearer && url.searchParams.get("copies") !== "1" ? sender(request) : "";
    return Response.json(await host.ask(wall, "changes", Number(url.searchParams.get("since")) || 0, Math.min(20_000, Math.max(0, Math.floor(Number(url.searchParams.get("most"))) || 0)), url.searchParams.get("epoch") ?? "", old));
  }
  if (what === "meta" && method === "POST") {
    const { docs = [], groups = [] } = await said<{ docs?: Meta[]; groups?: Group[] }>();
    return Response.json({ seq: await host.ask(wall, "meta", docs, groups) });
  }
  if (what === "holds" && method === "POST") return Response.json(await host.ask(wall, "holds", await said<Holding>()));
  if (what === "where" && method === "POST") {
    const ids = (await said<{ ids?: string[] }>()).ids ?? [], w = await host.ask(wall, "where", ids);
    // Of a few it is made certain that the contents really are there.
    if (w.docs.length <= 20) for (const d of w.docs) if (!d.gone && !(await host.files.has(`${wall}/${d.hash}`))) { d.gone = true; d.kept = d.on.map((h) => [h, d.hash]); }
    return Response.json(w);
  }
  if (what === "skims" && method === "GET") return Response.json(await host.ask(wall, "unread"));
  if (what === "skims" && method === "POST") { await host.ask(wall, "lend", await said<Lent[]>()); return new Response(null, { status: 204 }); }
  if (what === "looks" && method === "POST") return Response.json(await host.ask(wall, "looks", await said<string[]>()));
  if (what === "find" && method === "POST") {
    const { q = "", parts = [], by = "", n = 0 } = await said<{ q?: string; parts?: Left[]; by?: string; n?: number }>(), found = await host.ask(wall, "find", q, parts, by, n);
    return found ? Response.json(found) : fail(409, "A newer question took the place of this one.");
  }
  if (what === "files" && method === "GET") {
    const hash = parts[3] ?? "", file = isHash(hash) ? await host.files.get(`${wall}/${hash}`) : null;
    if (!file) return fail(404, "There is no such file.");
    return new Response(file.body, {
      headers: {
        "content-type": "application/octet-stream", "content-length": String(file.size), "content-disposition": "attachment",
        "x-content-type-options": "nosniff", "cache-control": "private, max-age=31536000, immutable", etag: `"${hash}"`,
      },
    });
  }
  if (what === "docs" && /^[A-Za-z0-9_-]{6,40}$/.test(parts[3] ?? "")) {
    const id = parts[3]!, base = Number(url.searchParams.get("base")) || 0;
    const by = sender(request) || "Someone";
    if (!parts[4] && method === "GET") { const d = await host.ask(wall, "one", id); return d ? Response.json(d) : fail(404, "There is no such document."); }
    if (parts[4] === "versions" && method === "GET") return Response.json(await host.ask(wall, "versions", id));
    if (method === "DELETE") {
      // Until version 0.3.0 the desktop app passed every delete on. Here each copy is deleted by itself, so that one hears that there is nothing to do.
      if (bearer && url.searchParams.get("there") !== "1") return fail(404, "There is no such document.");
      const r = await host.ask(wall, "remove", id, base, by);
      return r ? Response.json(r.doc, { status: r.ok ? 200 : 409 }) : fail(404, "There is no such document.");
    }
    if (method === "PUT") {
      const hash = url.searchParams.get("hash") ?? "", length = request.headers.get("content-length"), size = Number(length);
      if (!isHash(hash) || length === null || !Number.isFinite(size)) return fail(400, "The upload is missing its checksum or length.");
      if (size > MAX_FILE) return fail(413, "That file is over 95 MB, which is more than fits into one upload.");
      const key = `${wall}/${hash}`, meta = request.headers.get("x-wall-meta"), at = url.searchParams.get("at"), dated = at && Number.isFinite(Number(at)) ? Number(at) : undefined;
      // From here on nobody clears these contents away, whether they are there already or not.
      let claim = 0;
      for (let k = 0; !(claim = await host.ask(wall, "claim", hash)); k++) if (k < 3) await new Promise((ok) => setTimeout(ok, 700)); else return fail(425, "The cloud was just clearing away an old copy of the same contents. It is tried again in a moment.");
      if (!(await host.files.has(key))) { if (!(await host.files.put(key, size ? (request.body as ReadableStream | null) : null, hash))) return fail(400, "The upload was damaged on the way."); }
      else await request.body?.pipeTo(new WritableStream()); // it is there already, but hanging up in the middle would look like a failure
      const r = await host.ask(wall, "commit", { id, base, hash, size, by, claim, at: dated, back: url.searchParams.get("back") === "1", was: isHash(url.searchParams.get("was") ?? "") ? url.searchParams.get("was")! : undefined, meta: meta ? (JSON.parse(decodeURIComponent(meta)) as Omit<Meta, "id">) : null });
      if ("again" in r) return fail(425, "That took so long that it has to be sent once more. It is tried again in a moment.");
      return r.doc ? Response.json(r.doc, { status: r.ok ? 200 : 409 }) : fail(410, "The cloud doesn't know this document any more. It may have been emptied or put back from a backup.");
    }
  }
  return fail(404, "Not found.");
}

/** The name of the computer that asks, if it has one. */
const sender = (r: Request): string => { const by = r.headers.get("x-wall-by") ?? ""; try { return decodeURIComponent(by).slice(0, 80); } catch { return by.slice(0, 80); } };
const isHash = (h: string) => /^[0-9a-f]{64}$/.test(h);
const fail = (status: number, error: string) => Response.json({ error }, { status });
/** What does the encryption in front of a server may not say so, but the browser does. */
const from = (r: Request): URL | null => { try { return new URL(r.headers.get("origin") ?? ""); } catch { return null; } };
const sameSite = (r: Request, url: URL) => from(r)?.host === url.host;

const cookie = (safe: boolean, value: string, age: number) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${safe ? "; Secure" : ""}`;

async function signedIn(request: Request, key: string): Promise<boolean> {
  const value = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(request.headers.get("cookie") ?? "")?.[1] ?? "";
  const [until = "", mark = ""] = value.split(".");
  return Number(until) > Date.now() && same(mark, await sign(until, key));
}

async function sign(text: string, key: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(`wall-session:${text}`)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Compares digests, and all of them, so the time taken says nothing about how close a guess was. */
async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))));
  let off = 0; for (let i = 0; i < 32; i++) off |= x![i]! ^ y![i]!;
  return off === 0;
}
