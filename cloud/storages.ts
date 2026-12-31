// Buckets and servers people already have, opened from the web app. Their keys are kept here, locked, and never
// go to the browser. The browser does all the thinking; this only signs each request and passes it on.
import type { Kept } from "../shared/hub.ts";
import { plain } from "../shared/net.ts";
import { randomId } from "../shared/disk.ts";
import { type S3At, S3Disk, s3From } from "../shared/s3.ts";
import { type DavAt, DavDisk, davFrom } from "../shared/webdav.ts";
import type { Room } from "./room.ts";

interface Row { id: string; open: Kept; locked: string }
interface Asked { method: string; name: string | null; query: Record<string, string>; headers: Record<string, string> }

const METHODS = new Set(["GET", "HEAD", "PUT", "DELETE", "PROPFIND", "MKCOL", "MOVE", "COPY"]), PASS = ["etag", "last-modified", "content-length", "content-type"];
const enc = new TextEncoder(), dec = new TextDecoder(), fail = (status: number, error: string) => Response.json({ error }, { status });

async function lockKey(key: string): Promise<CryptoKey> { return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(), info: enc.encode("wall-storages") }, await crypto.subtle.importKey("raw", enc.encode(key), "HKDF", false, ["deriveKey"]), { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]); }
async function lock(what: unknown, key: string): Promise<string> { const iv = crypto.getRandomValues(new Uint8Array(12)), b = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await lockKey(key), enc.encode(JSON.stringify(what)))); return btoa(String.fromCharCode(...iv, ...b)); }
async function unlock<T>(text: string, key: string): Promise<T> { const b = Uint8Array.from(atob(text), (c) => c.charCodeAt(0)); return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, await lockKey(key), b.subarray(12)))) as T; }

export async function storages(request: Request, key: string, room: DurableObjectStub<Room>, id: string | undefined): Promise<Response> {
  const { method } = request;
  if (!id) {
    if (method === "GET") return Response.json((await room.storages()).map((r) => (JSON.parse(r) as Row).open));
    if (method !== "POST") return fail(405, "Not allowed.");
    const f = await request.json<Record<string, string>>();
    try {
      const open: Kept = { id: randomId(), kind: f.kind === "server" ? "server" : "bucket", name: "", where: "" };
      let secret: unknown;
      if (open.kind === "bucket") {
        const at = s3From({ address: f.address ?? "", bucket: f.bucket ?? "", region: f.region, id: f.id ?? "", secret: f.secret ?? "" });
        if (!at.bucket) return fail(400, "Which bucket? Its name is missing.");
        await new S3Disk(at).look("");
        const { id: _i, secret: _s, ...s3 } = at;
        Object.assign(open, { s3, name: f.name?.trim() || at.prefix.split("/").at(-1) || at.bucket, where: `${new URL(at.endpoint).host}/${at.bucket}${at.prefix ? `/${at.prefix}` : ""}` });
        secret = at;
      } else {
        const at = await davFrom({ address: f.address ?? "", user: f.user ?? "", password: f.password ?? "" });
        Object.assign(open, { dav: { url: at.url }, name: f.name?.trim() || new URL(at.url).hostname, where: decodeURI(at.url).replace(/^https?:\/\//, "") });
        secret = at;
      }
      await room.keepStorage(open.id, JSON.stringify({ id: open.id, open, locked: await lock(secret, key) } satisfies Row));
      return Response.json(open);
    } catch (e) { return fail(400, `That didn't work: ${/Invalid URL/.test(String(e)) ? "that isn't an address" : plain(e)}.`); }
  }
  const row = await room.storage(id);
  if (!row) return fail(404, "There is no such storage.");
  if (method === "DELETE") { await room.dropStorage(id); return new Response(null, { status: 204 }); }
  if (method !== "POST") return fail(405, "Not allowed.");

  const a = JSON.parse(decodeURIComponent(request.headers.get("x-wall-ask") ?? "%7B%7D")) as Asked, { open, locked } = JSON.parse(row) as Row, size = Number(request.headers.get("content-length") ?? 0);
  if (!METHODS.has(a.method)) return fail(400, "Not allowed.");
  let at: { url: string; init: RequestInit }, body: ReadableStream | undefined;
  // Large files flow through without being held here. Their length has to be known beforehand.
  if (request.body && size) { const pipe = new FixedLengthStream(size); void request.body.pipeTo(pipe.writable).catch(() => {}); body = pipe.readable; } else if (a.method === "PUT") body = undefined;
  if (open.kind === "bucket") { const [url, init] = await new S3Disk(await unlock<S3At>(locked, key)).signed(a.method, a.name, a.query ?? {}, a.headers ?? {}, body); at = { url, init }; }
  else { const [url, init] = new DavDisk(await unlock<DavAt>(locked, key)).signed(a.method, a.name ?? "", a.headers ?? {}, body); at = { url, init }; }
  const r = await fetch(at.url, at.init as RequestInit<RequestInitCfProperties>), headers = new Headers({ "x-wall-status": String(r.status), "cache-control": "no-store", "x-content-type-options": "nosniff", "content-disposition": "attachment" }), was: Record<string, string> = {};
  for (const h of PASS) { const v = r.headers.get(h); if (v !== null) was[h] = v; }
  headers.set("x-wall-was", encodeURIComponent(JSON.stringify(was)));
  headers.set("content-type", "application/octet-stream");
  return new Response(a.method === "HEAD" ? null : r.body, { status: r.status === 429 || r.status >= 500 ? 502 : 200, headers });
}
