// A WebDAV server: Nextcloud, ownCloud, a Synology or QNAP box, Koofr, Fastmail and many others.
import { Changed, type Disk, DRAWER, type Entry, folderIs, inDrawer, type Note } from "./disk.ts";
import { addressOf, ask, NetError, tag, tags, together, whole } from "./net.ts";
import { baseOf, dirOf, isNoise, join } from "./paths.ts";
import type { Send } from "./s3.ts";

export interface DavAt { url: string; user: string; password: string }

const WHAT = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>';
const RIGHTS = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><oc:permissions/></d:prop></d:propfind>';
const etag = (s: string | null | undefined) => (s ?? "").replace(/^W\/|"/g, "");
const escape = (path: string) => path.split("/").map(encodeURIComponent).join("/");

class Taken extends Error {}

export class DavDisk implements Disk {
  readonly pace = 60;
  private at: DavAt;
  private root: URL;

  private send: Send;

  constructor(at: DavAt, send?: Send) {
    this.at = at; this.root = new URL(at.url.endsWith("/") ? at.url : `${at.url}/`);
    this.send = send ?? ((method, name, _query, headers, body) => ask(() => this.signed(method, name ?? "", headers, body), { wait: body ? 300_000 + body.length / 25 : method === "GET" ? 300_000 : 60_000 }));
  }
  signed(method: string, path: string, headers: Record<string, string>, body?: Uint8Array | ReadableStream): [string, RequestInit] {
    const { user, password } = this.at, { "x-folder": folder, "x-to": to, ...rest } = headers;
    return [this.url(path, !!folder), { method, body: body as BodyInit | undefined, headers: { ...(user ? { authorization: `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(`${user}:${password}`)))}` } : {}), ...(to === undefined ? {} : { destination: this.url(to) }), ...rest } }];
  }

  private url(path: string, folder = false): string { return `${this.root.origin}${this.root.pathname}${escape(path)}${folder && path ? "/" : ""}`; }
  private async call(method: string, path: string, o: { headers?: Record<string, string>; body?: Uint8Array | string; ok?: number[]; folder?: boolean } = {}): Promise<Response> {
    const r = await this.send(method, path, {}, { ...o.headers, ...(o.folder ? { "x-folder": "1" } : {}) }, typeof o.body === "string" ? new TextEncoder().encode(o.body) : o.body);
    if (r.ok || o.ok?.includes(r.status)) return r;
    await r.arrayBuffer().catch(() => {});
    throw new NetError(r.status, r.status === 401 ? "the name or the password is wrong" : r.status === 403 ? "you aren't allowed to do that there" : r.status === 404 ? "there is nothing at that address" : r.status === 405 ? "there is no WebDAV at that address" : r.status === 423 ? "someone else has it locked" : r.status === 507 ? "the server is full" : `the server said ${r.status}`);
  }

  private async list(path: string, depth: 0 | 1): Promise<{ entry: Entry; folder: boolean }[] | null> {
    const r = await this.call("PROPFIND", path, { headers: { depth: String(depth), "content-type": "application/xml; charset=utf-8" }, body: WHAT, ok: [404], folder: depth === 1 });
    if (r.status === 404) return null;
    const xml = await r.text();
    if (r.status !== 207) throw new NetError(405, "there is no WebDAV at that address");
    whole(xml, "multistatus");
    const out: { entry: Entry; folder: boolean }[] = [], base = decodeURI(this.root.pathname).normalize("NFC");
    for (const one of tags(xml, "response")) {
      const href = tag(one, "href") ?? "", where = decodeURIComponent(new URL(href, this.root).pathname).normalize("NFC"), name = where.startsWith(base) ? where.slice(base.length).replace(/\/$/, "") : where.replace(/\/$/, "").split("/").slice(-1)[0]!;
      const size = Number(tag(one, "getcontentlength") ?? 0) || 0, mtime = Date.parse(tag(one, "getlastmodified") ?? "") || 0, folder = /<(?:[\w-]+:)?collection[\s/>]/i.test(tags(one, "resourcetype")[0] ?? "");
      out.push({ folder, entry: { path: name, size, mtime, stamp: etag(tag(one, "getetag")) || `${size.toString(36)}-${mtime.toString(36)}` } });
    }
    return out;
  }

  async walk(found: (files: Entry[]) => void, stop: () => boolean): Promise<{ blind: string[]; drawers: string[] }> {
    const blind: string[] = [], drawers: string[] = [], queue = [""];
    await together(queue, 8, async (dir) => {
      try { const r = await this.look(dir); if (!r) return; if (r.drawer) drawers.push(dir); for (const d of r.dirs) if (dir.split("/").length < 60) queue.push(join(dir, d)); found(r.files); }
      catch (e) { if (!dir || (e instanceof NetError && e.status === 401)) throw e; blind.push(dir); }
    }, stop);
    return { blind, drawers };
  }
  async look(dir: string): Promise<{ files: Entry[]; dirs: string[]; drawer: boolean } | null> {
    const all = await this.list(dir, 1);
    if (!all) { if (!dir) throw new NetError(404, "there is nothing at that address"); return null; }
    const files: Entry[] = [], dirs: string[] = [];
    let drawer = false;
    for (const { entry, folder } of all) {
      if (entry.path === dir || dirOf(entry.path) !== dir) continue;
      const name = baseOf(entry.path), is = folder ? folderIs(name) : null;
      if (folder && name === DRAWER) drawer = true;
      if (is === "open") dirs.push(name); else if (is === "one") files.push({ ...entry, folder: true }); else if (!folder && !isNoise(name)) files.push(entry);
    }
    return { files, dirs, drawer };
  }
  /** Nextcloud and ownCloud say what somebody may do with a file: W is for writing into it. Other servers don't, and then the first try tells. */
  async may(path: string): Promise<boolean> {
    const r = await this.call("PROPFIND", path, { headers: { depth: "0", "content-type": "application/xml; charset=utf-8" }, body: RIGHTS, ok: [403, 404] }), can = r.status === 207 ? tag(await r.text(), "permissions") : null;
    return !can || can.includes("W");
  }
  async stat(path: string): Promise<Entry | null> { const e = (await this.list(path, 0))?.[0]; return e ? { ...e.entry, path, ...(e.folder ? { folder: true } : {}) } : null; }

  async read(path: string): Promise<{ bytes: Uint8Array; entry: Entry }> {
    const r = await this.call("GET", path), bytes = new Uint8Array(await r.arrayBuffer()), mark = etag(r.headers.get("etag")), mtime = Date.parse(r.headers.get("last-modified") ?? "") || 0;
    return { bytes, entry: mark && mtime ? { path, size: bytes.length, mtime, stamp: mark } : ((await this.stat(path)) ?? { path, size: bytes.length, mtime, stamp: `${bytes.length.toString(36)}-${mtime.toString(36)}` }) };
  }
  private async folders(path: string): Promise<void> {
    const dir = dirOf(path);
    if (!dir) return;
    const r = await this.call("MKCOL", dir, { ok: [405, 409, 301], folder: true });
    if (r.status === 409) { await this.folders(dir); await this.call("MKCOL", dir, { ok: [405, 301], folder: true }); }
  }
  async write(path: string, bytes: Uint8Array, was: string | null): Promise<Entry> {
    // Not every server honours the condition, so it is asked first as well.
    if (((await this.stat(path))?.stamp ?? null) !== was) throw new Changed();
    const put = () => this.call("PUT", path, { body: bytes, headers: { "content-type": "application/octet-stream", ...(was === null ? { "if-none-match": "*" } : /^[0-9a-z]+-[0-9a-z]+$/.test(was) ? {} : { "if-match": `"${was}"` }) }, ok: [404, 409, 412] });
    let r = await put();
    if (r.status === 404 || r.status === 409) { await this.folders(path); r = await put(); }
    if (r.status === 412) throw new Changed();
    if (!r.ok) throw new NetError(r.status, `the server said ${r.status}`);
    return (await this.stat(path))!;
  }
  private async carry(method: "MOVE" | "COPY", from: string, to: string): Promise<void> {
    const go = () => this.call(method, from, { headers: { "x-to": to, overwrite: "F" }, ok: [403, 404, 409, 412] });
    let r = await go();
    if ([403, 404, 409].includes(r.status)) { await this.folders(to); r = await go(); } // the folder it goes to may not be there yet
    if (r.status === 412) throw new Taken("there is already a file with that name");
    if (!r.ok) throw new NetError(r.status, r.status === 403 ? "you aren't allowed to do that there" : `the server said ${r.status}`);
  }
  async move(from: string, to: string): Promise<Entry> {
    try { await this.carry("MOVE", from, to); }
    catch (e) {
      // Servers on a Mac or Windows disk take "a" and "A" for one name, so a file that only changes its capitals is
      // in its own way. It goes through a third name, unless there really are two files.
      const dir = dirOf(to), same = e instanceof Taken && from !== to && dirOf(from) === dir && from.toLowerCase() === to.toLowerCase();
      if (!same || (await this.look(dir))?.files.some((f) => f.path === to)) throw e;
      const between = join(dir, `${Date.now()} ${baseOf(to)}`);
      await this.carry("MOVE", from, between);
      try { await this.carry("MOVE", between, to); } catch (wrong) { await this.carry("MOVE", between, from); throw wrong; }
    }
    return (await this.stat(to))!;
  }
  async trash(path: string): Promise<void> { await this.carry("MOVE", path, inDrawer(dirOf(path), `trash/${Date.now()} ${baseOf(path)}`)); }

  notes = {
    list: async (dir: string, at = ""): Promise<Note[]> => ((await this.list(inDrawer(at, dir), 1)) ?? []).filter((e) => !e.folder).map((e) => ({ name: baseOf(e.entry.path), stamp: e.entry.stamp, size: e.entry.size })),
    read: async (name: string, at = ""): Promise<Uint8Array | null> => { const r = await this.call("GET", inDrawer(at, name), { ok: [404] }); return r.status === 404 ? (await r.arrayBuffer(), null) : new Uint8Array(await r.arrayBuffer()); },
    write: async (name: string, bytes: Uint8Array, at = "", fresh = false): Promise<void> => {
      if (fresh) { await this.write(inDrawer(at, name), bytes, null); return; }
      const path = inDrawer(at, name), r = await this.call("PUT", path, { body: bytes, ok: [404, 409] });
      if (!r.ok) { await this.folders(path); await this.call("PUT", path, { body: bytes }); }
    },
    remove: async (name: string, at = ""): Promise<void> => { await this.call("DELETE", inDrawer(at, name), { ok: [404] }); },
    copy: async (path: string, name: string, at = ""): Promise<void> => { await this.carry("COPY", path, inDrawer(at, name)); },
  };
}

/** Finds the WebDAV address behind what was typed. People know the address of their Nextcloud, not of its files. */
export async function davFrom(typed: { address: string; user: string; password: string }): Promise<DavAt> {
  const u = addressOf(typed.address, "your password"), user = typed.user.trim(), at = (url: string): DavAt => ({ url, user, password: typed.password });
  const own = `${u.origin}${u.pathname.replace(/\/+$/, "")}`, tries = [own, ...(/\/(remote\.php|dav|webdav)/i.test(own) ? [] : [`${own}/remote.php/dav/files/${encodeURIComponent(user)}`, `${own}/dav`, `${own}/webdav`])];
  let first: unknown = null;
  for (const url of tries) { try { await new DavDisk(at(url)).look(""); return at(url); } catch (e) { first ??= e; if (e instanceof NetError && e.status === 401) throw e; if (!(e instanceof NetError)) break; } }
  throw first;
}
