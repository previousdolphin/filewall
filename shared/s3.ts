// A bucket: Amazon S3, Cloudflare R2, Backblaze B2, Wasabi, MinIO and everything else that speaks S3.
import { Changed, type Disk, DRAWER, type Entry, folderIs, inDrawer, type Note, sha256 } from "./disk.ts";
import { addressOf, ask, NetError, tag, tags, together, whole } from "./net.ts";
import { baseOf, dirOf, isNoise } from "./paths.ts";

/** Carries one request to the storage. In the web app this goes by way of the server, which holds the key. */
export type Send = (method: string, name: string | null, query: Record<string, string>, headers: Record<string, string>, body?: Uint8Array) => Promise<Response>;
export interface S3At { endpoint: string; bucket: string; region: string; /** A folder inside the bucket, or empty for all of it. */ prefix: string; id: string; secret: string }

const enc = new TextEncoder(), escape = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hex = (b: ArrayBuffer) => { let s = ""; for (const n of new Uint8Array(b)) s += n.toString(16).padStart(2, "0"); return s; };
const etag = (s: string | null | undefined) => (s ?? "").replace(/^W\/|"|&quot;/g, "");

export class S3Disk implements Disk {
  readonly pace = 60;
  private at: S3At;
  private base: string;
  private key: { day: string; key: CryptoKey } | null = null;
  /** Some services refuse to hear "only if it hasn't changed". */
  private polite = true;

  private send: Send;

  constructor(at: S3At, send?: Send) {
    this.send = send ?? ((method, name, query, headers, body) => ask(() => this.signed(method, name, query, headers, body), { wait: body ? 300_000 + body.length / 25 : method === "GET" && name ? 300_000 : 60_000 }));
    this.at = { ...at, endpoint: at.endpoint.replace(/\/+$/, "") }; this.base = at.prefix.replace(/^\/+|\/+$/g, ""); if (this.base) this.base += "/";
  }

  // ── Asking ────────────────────────────────────────────────────────────────

  private async hmac(key: CryptoKey | ArrayBuffer | Uint8Array, text: string): Promise<ArrayBuffer> {
    const k = key instanceof CryptoKey ? key : await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return crypto.subtle.sign("HMAC", k, enc.encode(text));
  }
  /** `body` may be a stream, which can't be read twice. Then the signature leaves it out. */
  async signed(method: string, name: string | null, query: Record<string, string>, headers: Record<string, string>, body?: Uint8Array | ReadableStream): Promise<[string, RequestInit]> {
    const { endpoint, bucket, region, id, secret } = this.at, host = new URL(endpoint), time = new Date().toISOString().replace(/[-:]|\.\d+/g, ""), day = time.slice(0, 8), scope = `${day}/${region}/s3/aws4_request`;
    const path = `${host.pathname === "/" ? "" : host.pathname}/${escape(bucket)}${name === null ? "" : `/${(this.base + name).split("/").map(escape).join("/")}`}`;
    const q = Object.entries(query).map(([k, v]) => [escape(k), escape(v)] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join("&"), hash = body instanceof Uint8Array ? await sha256(body) : body ? "UNSIGNED-PAYLOAD" : "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    const all: Record<string, string> = { host: host.host, "x-amz-content-sha256": hash, "x-amz-date": time, ...headers }, names = Object.keys(all).sort(), list = names.join(";");
    const plan = [method, path, q, ...names.map((n) => `${n}:${all[n]!.trim()}`), "", list, hash].join("\n"), text = ["AWS4-HMAC-SHA256", time, scope, await sha256(enc.encode(plan))].join("\n");
    if (this.key?.day !== day) {
      let k: ArrayBuffer | Uint8Array = enc.encode(`AWS4${secret}`);
      for (const part of [day, region, "s3", "aws4_request"]) k = await this.hmac(k, part);
      this.key = { day, key: await crypto.subtle.importKey("raw", k as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]) };
    }
    const { host: _, ...send } = all;
    return [`${host.origin}${path}${q ? `?${q}` : ""}`, { method, body: body as BodyInit | undefined, headers: { ...send, authorization: `AWS4-HMAC-SHA256 Credential=${id}/${scope}, SignedHeaders=${list}, Signature=${hex(await this.hmac(this.key.key, text))}` } }];
  }
  private async call(method: string, name: string | null, o: { query?: Record<string, string>; headers?: Record<string, string>; body?: Uint8Array; ok?: number[] } = {}): Promise<Response> {
    const r = await this.send(method, name, o.query ?? {}, o.headers ?? {}, o.body);
    if (r.ok || o.ok?.includes(r.status)) return r;
    const xml = await r.text().catch(() => ""), code = tag(xml, "Code") ?? "";
    throw new NetError(r.status, WRONG[code] ?? (method === "HEAD" && r.status === 403 ? WRONG.AccessDenied! : r.status === 404 && name === null ? WRONG.NoSuchBucket! : tag(xml, "Message") ?? `the server said ${r.status}`));
  }

  private entry(key: string, size: number, mtime: number, tagged: string): Entry { return { path: key, size, mtime, stamp: tagged || `${size.toString(36)}-${mtime.toString(36)}` }; }
  private async page(prefix: string, flat: boolean, token: string | null): Promise<{ files: Entry[]; dirs: string[]; next: string | null }> {
    const xml = whole(await (await this.call("GET", null, { query: { "list-type": "2", "encoding-type": "url", prefix: this.base + prefix, ...(flat ? {} : { delimiter: "/" }), ...(token ? { "continuation-token": token } : {}) } })).text(), "ListBucketResult"), name = (s: string | null) => decodeURIComponent((s ?? "").replace(/\+/g, " ")).slice(this.base.length);
    const next = tag(xml, "IsTruncated") === "true" ? tag(xml, "NextContinuationToken") : null;
    if (!next && tag(xml, "IsTruncated") === "true") throw new NetError(502, "the list of files stopped in the middle");
    const files = tags(xml, "Contents").map((c) => this.entry(name(tag(c, "Key")), Number(tag(c, "Size")), Date.parse(tag(c, "LastModified") ?? "") || 0, etag(tag(c, "ETag")))).filter((e) => e.path && !e.path.endsWith("/"));
    return { files, dirs: tags(xml, "CommonPrefixes").map((c) => name(tag(c, "Prefix")).replace(/\/$/, "")), next };
  }

  // ── Looking ───────────────────────────────────────────────────────────────

  async walk(found: (files: Entry[]) => void, stop: () => boolean): Promise<{ blind: string[]; drawers: string[] }> {
    const bundles = new Map<string, Entry[]>(), queue: string[] = [], drawers = new Set<string>(), homes = new Map<string, Set<string>>();
    this.wrote = [];
    // A listing comes in order, a thousand at a time. Taking the top folders side by side is much faster.
    for (let token: string | null = null; ; ) { const p = await this.page("", false, token); found(p.files.filter((e) => !isNoise(e.path))); for (const d of p.dirs) if (d === DRAWER) drawers.add(""); else if (folderIs(d) !== "skip") queue.push(`${d}/`); token = p.next; if (!token) break; }
    const blind: string[] = [];
    await together(queue, 8, async (prefix) => {
      // A key can be good for some of the folders only. Then the others are closed, and the rest is as always.
      try { for (let token: string | null = null; !stop(); ) {
        const p = await this.page(prefix, true, token), out: Entry[] = [];
        for (const e of p.files) {
          const parts = e.path.split("/"), at = parts.slice(0, -1).findIndex((d) => folderIs(d) !== "open");
          if (at < 0) { if (!isNoise(parts.at(-1)!)) out.push(e); continue; }
          if (parts[at] === DRAWER) {
            const home = parts.slice(0, at).join("/"), dir = parts.slice(at + 1, -1).join("/");
            drawers.add(home); (homes.get(dir) ?? homes.set(dir, new Set()).get(dir)!).add(home);
          }
          if (folderIs(parts[at]!) !== "one") continue;
          const name = parts.slice(0, at + 1).join("/");
          (bundles.get(name) ?? bundles.set(name, []).get(name)!).push(e);
        }
        found(out);
        if (!(token = p.next)) break;
      } } catch (e) { if (!(e instanceof NetError) || e.status !== 403) throw e; blind.push(prefix.slice(0, -1)); }
    }, stop);
    if (bundles.size) found([...bundles].map(([path, all]) => asOne(path, all)));
    this.homes = stop() ? null : homes;
    for (const [home, dir] of this.wrote) this.homes?.get(dir)?.add(home) ?? this.homes?.set(dir, new Set([home]));
    return { blind, drawers: [...drawers] };
  }
  /** By what is in the drawers: the folders whose drawers have it. A walk sees all names anyway, so nobody has to ask in every folder. */
  private homes: Map<string, Set<string>> | null = null;
  /** What was put in a drawer from here since the last walk began. The walk may have been past that folder already. */
  private wrote: [home: string, dir: string][] = [];
  private touch(home: string, name: string): void { const dir = dirOf(name); this.wrote.push([home, dir]); if (this.homes) (this.homes.get(dir) ?? this.homes.set(dir, new Set()).get(dir)!).add(home); }
  async look(dir: string): Promise<{ files: Entry[]; dirs: string[]; drawer: boolean } | null> {
    const files: Entry[] = [], dirs: string[] = [];
    for (let token: string | null = null; ; ) { const p = await this.page(dir ? `${dir}/` : "", false, token); for (const f of p.files) files.push(f); for (const d of p.dirs) dirs.push(d); if (!(token = p.next)) break; }
    if (dir && !files.length && !dirs.length) return null;
    const ones = await Promise.all(dirs.filter((d) => folderIs(baseOf(d)) === "one").map(async (d) => asOne(d, await this.inside(d))));
    return { files: [...files.filter((e) => !isNoise(baseOf(e.path))), ...ones], dirs: dirs.map(baseOf).filter((d) => folderIs(d) === "open"), drawer: dirs.some((d) => baseOf(d) === DRAWER) };
  }
  async inside(path: string): Promise<Entry[]> { const out: Entry[] = []; for (let token: string | null = null; ; ) { const p = await this.page(`${path}/`, true, token); for (const f of p.files) out.push(f); if (!(token = p.next)) return out; } }
  private of(path: string, r: Response): Entry { return this.entry(path, Number(r.headers.get("content-length") ?? 0), Date.parse(r.headers.get("last-modified") ?? "") || Date.now(), etag(r.headers.get("etag"))); }
  async stat(path: string): Promise<Entry | null> { const r = await this.call("HEAD", path, { ok: [404] }); return r.status === 404 ? null : this.of(path, r); }

  // ── Reading and changing ──────────────────────────────────────────────────

  async read(path: string): Promise<{ bytes: Uint8Array; entry: Entry }> { const r = await this.call("GET", path), bytes = new Uint8Array(await r.arrayBuffer()); return { bytes, entry: { ...this.of(path, r), size: bytes.length } }; }
  async write(path: string, bytes: Uint8Array, was: string | null): Promise<Entry> {
    // Some servers ignore the condition without saying so, so it is asked first as well.
    // A key that may not list the files gets a refusal instead of "not there". For a new file that has to do.
    const h = await this.call("HEAD", path, { ok: was === null ? [403, 404] : [404] }), there = h.ok ? this.of(path, h) : null;
    if ((there?.stamp ?? null) !== was) throw new Changed();
    const r = await this.call("PUT", path, { body: bytes, headers: { "content-type": (there && h.headers.get("content-type")) || "application/octet-stream", ...Object.fromEntries([...h.headers].filter(([k]) => there && k.startsWith("x-amz-meta-"))), ...(this.polite ? (was === null ? { "if-none-match": "*" } : { "if-match": `"${was}"` }) : {}) }, ok: [404, 409, 412, 501] });
    if (this.polite && r.status === 501) { this.polite = false; return this.write(path, bytes, was); }
    if (!r.ok) throw new Changed();
    return this.entry(path, bytes.length, Date.now(), etag(r.headers.get("etag")));
  }
  private async copy(from: string, to: string): Promise<void> {
    const r = await this.call("PUT", to, { headers: { "x-amz-copy-source": `/${escape(this.at.bucket)}/${(this.base + from).split("/").map(escape).join("/")}` } }), xml = await r.text();
    if (/<Error>/.test(xml)) throw new Error(tag(xml, "Message") ?? "the copy failed"); // this one can fail with a cheerful 200
  }
  async move(from: string, to: string): Promise<Entry> { await this.copy(from, to); await this.call("DELETE", from); return (await this.stat(to))!; }
  async trash(path: string): Promise<void> { await this.copy(path, inDrawer(dirOf(path), `trash/${Date.now()} ${baseOf(path)}`)); await this.call("DELETE", path); }

  readonly flat = true;
  notes = {
    homes: (dir: string): string[] | null => (this.homes ? [...(this.homes.get(dir) ?? [])] : null),
    list: async (dir: string, home = ""): Promise<Note[]> => { const out: Note[] = [], at = `${inDrawer(home, dir)}/`; for (let token: string | null = null; ; ) { const p = await this.page(at, false, token); for (const f of p.files) out.push({ name: f.path.slice(at.length), stamp: f.stamp, size: f.size }); if (!(token = p.next)) return out; } },
    read: async (name: string, home = ""): Promise<Uint8Array | null> => { const r = await this.call("GET", inDrawer(home, name), { ok: [404] }); return r.status === 404 ? null : new Uint8Array(await r.arrayBuffer()); },
    write: async (name: string, bytes: Uint8Array, home = "", fresh = false): Promise<string | void> => {
      this.touch(home, name);
      return fresh ? (await this.write(inDrawer(home, name), bytes, null)).stamp : etag((await this.call("PUT", inDrawer(home, name), { body: bytes, headers: { "content-type": "application/octet-stream" } })).headers.get("etag")) || undefined;
    },
    remove: async (name: string, home = ""): Promise<void> => { await this.call("DELETE", inDrawer(home, name), { ok: [404] }); },
    copy: async (path: string, name: string, home = ""): Promise<void> => { this.touch(home, name); await this.copy(path, inDrawer(home, name)); },
  };
}

/** A bucket has no folders, only names with slashes in them. */
const asOne = (path: string, all: Entry[]): Entry => { const size = all.reduce((s, e) => s + e.size, 0), mtime = all.reduce((m, e) => Math.max(m, e.mtime), 0); return { path, size, mtime, stamp: `${all.length}-${size}-${mtime}`, folder: true }; };

const WRONG: Record<string, string> = {
  InvalidAccessKeyId: "the access key isn't known there", SignatureDoesNotMatch: "the secret key is wrong", AccessDenied: "this key isn't allowed to do that", NoSuchBucket: "there is no bucket with that name",
  AuthorizationHeaderMalformed: "the region is wrong for this bucket", PermanentRedirect: "the bucket is in another region", RequestTimeTooSkewed: "this computer's clock is wrong", InvalidBucketName: "there is no bucket with that name",
};

/** Works out an S3 address from what people have at hand. */
export function s3From(typed: { address: string; bucket: string; region?: string; id: string; secret: string }): S3At {
  let at = typed.address.trim(), bucket = typed.bucket.trim().replace(/^s3:\/\//, ""), region = typed.region?.trim() ?? "";
  if (/^[a-z]{2}(-[a-z]+)+-\d$/.test(at)) { region = at; at = ""; } // just "eu-west-1"
  if (!at) at = `https://s3.${region || "us-east-1"}.amazonaws.com`;
  if (/^[0-9a-f]{32}$/i.test(at)) at = `https://${at}.r2.cloudflarestorage.com`; // just the Cloudflare account
  const u = addressOf(at, "your files");
  // The bucket can also be in the address itself.
  let rest = u.pathname.split("/").filter(Boolean);
  if (!bucket && rest.length) { bucket = rest[0]!; rest = rest.slice(1); } else if (rest[0] === bucket.split("/")[0]) rest = rest.slice(1);
  const [name = "", ...inside] = bucket.split("/").filter(Boolean);
  region ||= /r2\.cloudflarestorage\.com$/.test(u.hostname) ? "auto" : /(?:^|\.)s3[.-]([a-z0-9-]+)\./.exec(u.hostname)?.[1] ?? "us-east-1";
  return { endpoint: u.origin, bucket: name, region, prefix: [...inside, ...rest].join("/"), id: typed.id.trim(), secret: typed.secret.trim() };
}
