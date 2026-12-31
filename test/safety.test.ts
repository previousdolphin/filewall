// What people wrote and keep must survive: a full disk, a dropped line, two programs at once, a folder from a stranger.
// Everything happens in a temporary folder and in this process. The cloud is the real one, on a small database here.
//   WALL_ROOT=/some/older/copy runs the same tests against another copy of the code, to see that they fail without the fixes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { registerHooks } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { after, before } from "node:test";
import { pathToFileURL } from "node:url";
import type { Sync } from "../desktop/sync.ts";
import type { Keeper, Place, PlaceEvent, Row } from "../shared/place.ts";
import type { Changes, Doc, Group, Meta, Version } from "../shared/types.ts";
import type { Desk } from "../src/stores/writing.ts";

const ROOT = pathToFileURL(path.resolve(process.env.WALL_ROOT ?? path.join(import.meta.dirname, "..")) + path.sep);
const from = <T>(file: string): Promise<T> => import(new URL(file, ROOT).href) as Promise<T>;
/** The cloud's own code is written against other types than the app's, so what is used of it is said here. */
interface Room { changes(since: number, most?: number, epoch?: string): Changes; commit(c: { id: string; base: number; hash: string; size: number; by: string; at?: number | undefined; meta: Omit<Meta, "id"> | null }): { ok: boolean; doc: Doc | null }; claim(hash: string): boolean; meta(docs: Meta[], groups: Group[]): number; remove(id: string, base: number, by: string): { ok: boolean; doc: Doc } | null; versions(id: string): Version[]; setName(name: string): void; unread(): string[] }
interface M { disk: typeof import("../desktop/disk.ts"); place: typeof import("../shared/place.ts"); keep: typeof import("../desktop/keep.ts"); hub: typeof import("../shared/hub.ts"); handoff: typeof import("../desktop/handoff.ts"); own: typeof import("../desktop/own.ts"); sync: typeof import("../desktop/sync.ts"); room: { Room: new (sql: object, tell: (text: string) => void) => Room }; picked: typeof import("../src/stores/picked.ts"); web: typeof import("../src/stores/web.ts"); writing: typeof import("../src/stores/writing.ts"); drafts: typeof import("../src/stores/drafts.ts"); leave: typeof import("../desktop/leave.ts"); versions: typeof import("../shared/versions.ts"); shared: typeof import("../shared/disk.ts"); lattice: typeof import("../shared/lattice.ts") }
const FILES: Record<keyof M, string> = { disk: "desktop/disk.ts", place: "shared/place.ts", keep: "desktop/keep.ts", hub: "shared/hub.ts", handoff: "desktop/handoff.ts", own: "desktop/own.ts", sync: "desktop/sync.ts", room: "cloud/room.ts", picked: "src/stores/picked.ts", web: "src/stores/web.ts", writing: "src/stores/writing.ts", drafts: "src/stores/drafts.ts", leave: "desktop/leave.ts", versions: "shared/versions.ts", shared: "shared/disk.ts", lattice: "shared/lattice.ts" };
const get = <K extends keyof M>(k: K): Promise<M[K]> => from<M[K]>(FILES[k]);

const bytes = (s: string) => new TextEncoder().encode(s), str = (b: Uint8Array) => new TextDecoder().decode(b), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)), mac = process.platform === "darwin", skip = process.platform === "win32" && "needs links and permissions as on a Mac or Linux";
const until = async (what: string, ok: () => boolean | Promise<boolean>, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (await ok()) return; assert.fail(`waited too long for ${what}`); };
let tmp = "", n = 0;
const folder = (name: string) => fs.mkdtemp(path.join(tmp, `${name}-`)), text = (...f: string[]) => fs.readFile(path.join(...f), "utf8"), there = (...f: string[]) => fs.lstat(path.join(...f)).then(() => true, () => false);
const put = async (dir: string, files: Record<string, string>) => { for (const [f, t] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true }); await fs.writeFile(path.join(dir, f), t); } };
const row = (p: Place, name: string): Row => { const d = p.live().find((q) => q.path === name); assert.ok(d, `${name} is on the wall`); return d; }, names = (p: Place) => p.live().map((d) => d.path).sort();
/** Closed at the end, whatever became of the test. */
const opened: { close(): unknown }[] = [];
async function open(dir: string, o: { keeper?: Keeper; wall?: { id: string; name: string }; watch?: boolean; device?: string } = {}): Promise<Place> { const { LocalDisk } = await get("disk"), { Place } = await get("place"), p = await Place.open(new LocalDisk(dir), { device: "Mac", name: "W", watch: false, ...o }); opened.push(p); await p.scan(); return p; }
const db = async () => new (await get("keep")).SqliteKeeper(path.join(tmp, "dbs", `${++n}.db`));

before(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "wall-safety-")));
  registerHooks({ resolve: (name, at, next) => (name === "cloudflare:workers" ? { url: "data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }", shortCircuit: true } : next(name, at)) });
});
after(async () => {
  for (const o of opened) try { await o.close(); } catch { /* closed already */ }
  for (const s of servers) { s.closeAllConnections(); s.close(); }
  if (tmp) { try { execFileSync("chmod", ["-R", "u+rwX", tmp]); } catch { /* Windows */ } await fs.rm(tmp, { recursive: true, force: true }); }
});

// ── A cloud of our own ──────────────────────────────────────────────────────

const servers: Server[] = [], WALL = "wallwallwall1234";
interface Cloud { url: string; room: Room; files: Map<string, Uint8Array>; /** As if a phone had made it. */ add(p: string, t: string, m?: Partial<Meta>): Promise<Doc>; edit(id: string, t: string): Promise<Doc>; doc(id: string): Doc | undefined; docs(): Doc[]; most: number; /** How many documents it tells about at once, if that is fewer than it is asked for. */ page: number; asked: number; /** How many documents and groups came with each move. */ lots: [number, number][]; /** So many times it asks to come back with an upload. */ busy: number; /** What a phone sends when it moves something. */ move(id: string, to: Partial<Meta>): void }
async function room(sqlite = new DatabaseSync(":memory:")): Promise<Room> {
  const { Room } = await get("room");
  const exec = (q: string, ...given: (string | number | null)[]) => { if (/CREATE TABLE/.test(q)) { sqlite.exec(q); return { toArray: () => [] }; } const all = sqlite.prepare(q).all(...given); return { toArray: () => all, [Symbol.iterator]: () => all[Symbol.iterator]() }; };
  return new Room({ exec }, () => {});
}
const HERE = { grp: "phonegroup", col: "a0", ord: "a0", rows: 4, fit: false, min: false };
async function cloud(): Promise<Cloud> {
  let r = await room(); const { sha256 } = await get("shared"), files = new Map<string, Uint8Array>();
  const commit = async (id: string, b: Uint8Array, by: string, meta: Omit<Meta, "id"> | null) => { const hash = await sha256(b); files.set(hash, b); const now = c.doc(id); return r.commit({ id, base: now?.rev ?? 0, hash, size: b.length, by, meta }).doc!; };
  const c: Cloud = {
    url: "", get room() { return r; }, set room(q) { r = q; }, files, lots: [], busy: 0, most: Infinity, page: Infinity, asked: 0, docs: () => r.changes(0).docs, doc: (id) => r.changes(0).docs.find((d) => d.id === id),
    add: (p, t, m = {}) => commit(m.id ?? `phonedoc${++n}`, bytes(t), "Phone", { path: p, ...HERE, lt: Date.now(), ...m }), edit: (id, t) => commit(id, bytes(t), "Phone", null),
    move: (id, to) => { const { path: p, grp, col, ord, rows, fit, min, lt } = c.doc(id)!; r.meta([{ id, path: p, grp, col, ord, rows, fit, min, lt: Math.max(Date.now(), lt + 1), ...to }], []); },
  };
  const server = createServer((q, a) => void (async () => {
    const u = new URL(q.url!, "http://x"), [, , , , what = "", id = "", more = ""] = u.pathname.split("/"), body: Buffer[] = [];
    for await (const b of q) body.push(b as Buffer);
    const all = Buffer.concat(body), json = (v: unknown, status = 200) => { a.writeHead(status, { "content-type": "application/json" }); a.end(JSON.stringify(v)); }, by = decodeURIComponent(String(q.headers["x-wall-by"] ?? "")), base = Number(u.searchParams.get("base"));
    if (!what) { r.setName((JSON.parse(all.toString()) as { name: string }).name); json({}); }
    else if (what === "changes") { c.asked++; json(r.changes(Number(u.searchParams.get("since")), Math.min(c.page, Number(u.searchParams.get("most"))), u.searchParams.get("epoch") ?? "")); }
    else if (what === "meta") { const m = JSON.parse(all.toString()) as { docs: Meta[]; groups: Group[] }; c.lots.push([m.docs.length, m.groups.length]); json({ seq: r.meta(m.docs, m.groups) }); }
    else if (what === "skims") { if (q.method === "GET") json(r.unread()); else json({}); }
    else if (what === "files") { const f = files.get(id); if (f) a.end(f); else json({ error: "There is no such file." }, 404); }
    else if (what === "docs" && q.method === "DELETE") { const d = r.remove(id, base, by); if (d) json(d.doc, d.ok ? 200 : 409); else json({ error: "There is no such document." }, 404); }
    else if (what === "docs" && more === "versions") json(r.versions(id));
    else if (what === "docs" && q.method === "PUT") {
      if (c.busy > 0) { c.busy--; json({ error: "It is tried again in a moment." }, 425); return; }
      if (all.length > c.most) { json({ error: "That file is too large." }, 413); return; }
      const hash = u.searchParams.get("hash")!, m = q.headers["x-wall-meta"]; files.set(hash, new Uint8Array(all));
      const d = r.commit({ id, base, hash, size: all.length, by, at: u.searchParams.has("at") ? Number(u.searchParams.get("at")) : undefined, meta: m ? (JSON.parse(decodeURIComponent(String(m))) as Omit<Meta, "id">) : null }); if (d.doc) json(d.doc, d.ok ? 200 : 409); else json({ error: "The cloud doesn't know this document any more." }, 410);
    } else json({ error: "Not found." }, 404);
  })().catch((e) => { a.writeHead(500); a.end(String(e)); }));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); servers.push(server);
  c.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  return c;
}
/** A folder that is kept in the cloud as well. */
async function synced(c: Cloud, dir: string, o: { keeper?: Keeper; watch?: boolean } = {}): Promise<{ p: Place; s: Sync; said: string[]; stop(): Promise<void> }> {
  const { Sync } = await get("sync"), p = await open(dir, { wall: { id: WALL, name: "W" }, ...o }), s = new Sync(p, c.url, "key"), said: string[] = [];
  p.on((e: PlaceEvent) => { if (e.type === "notice") said.push(e.text); });
  opened.push({ close: () => s.stop() }); await s.start();
  return { p, s, said, stop: async () => { s.stop(); await p.close(); } };
}

// ── Writing ─────────────────────────────────────────────────────────────────

/** A wall with one document in it, and an editor over it. */
async function desk(o: { write?: Desk["store"]["write"]; pace?: { rest: number; most: number; again: number } } = {}) {
  const { Writing } = await get("writing"), { MemoryDrafts } = await get("drafts"), file = { text: "first", stamp: "s1" }, said: { text: string; act?: { label: string; run: () => void } }[] = [], editor = { text: "first" };
  const wall: Desk = {
    id: "wall", typedAt: 0, written: new Set(), drafts: new MemoryDrafts(), docs: new Map([["doc", { id: "doc", path: "Notes/One.txt" } as Doc]]), setSaving: () => {}, arrived: async () => {}, follow: () => {}, say: (t, _tone, act) => { said.push({ text: t, act }); },
    store: { read: async () => ({ bytes: bytes(file.text), stamp: file.stamp }), write: async (id, b, base) => { if (base !== file.stamp) return { id: "copy", stamp: "c1", copied: "Notes/One (your edits).txt" }; file.text = str(b); file.stamp += "+"; return { id, stamp: file.stamp }; }, create: async (p, b) => { file.text = `new ${p}: ${str(b)}`; return {} as Doc; } },
  };
  const good = wall.store.write;
  if (o.write) wall.store.write = o.write;
  const w = new Writing(wall, { key: 1, id: "doc" }, async () => bytes(editor.text), () => {}, o.pace ?? { rest: 20, most: 100, again: 60 });
  return { wall, w, file, said, editor, good, type: (t: string) => { editor.text = t; w.touch(); } };
}

test("1. what can't be saved is kept as a draft, and is offered the next time", async () => {
  const { offerDrafts } = await get("writing"), d = await desk({ write: async () => { throw new Error("The disk is full."); } });
  await d.w.load(); d.type("first, and an hour of work"); await d.w.save();
  assert.equal(d.w.safe, false); assert.equal(d.file.text, "first"); d.w.end();
  assert.deepEqual((await d.wall.drafts.all()).map((q) => [q.id, q.path, q.base, str(q.bytes)]), [["doc", "Notes/One.txt", "s1", "first, and an hour of work"]]);
  // The next start.
  await sleep(50); d.wall.store.write = d.good; d.said.length = 0; await offerDrafts(d.wall);
  assert.match(d.said[0]!.text, /One\.txt.*never saved/); d.said[0]!.act!.run(); await until("the words", () => d.file.text === "first, and an hour of work"); await until("the draft to go", async () => !(await d.wall.drafts.all()).length);
  d.said.length = 0; await offerDrafts(d.wall); assert.deepEqual(d.said, []);
});
test("1. a draft goes away once its words are saved, and one that did arrive isn't offered", async () => {
  const { offerDrafts } = await get("writing"), d = await desk(); await d.w.load(); d.type("second"); await d.w.save(); assert.equal(d.w.safe, true); assert.deepEqual(await d.wall.drafts.all(), []);
  await d.wall.drafts.keep({ id: "doc", wall: "wall", path: "Notes/One.txt", base: "s1", at: 1, bytes: bytes("second") }); await offerDrafts(d.wall); assert.deepEqual([d.said, await d.wall.drafts.all()], [[], []]);
});
test("1. someone who never pauses is saved as well", async () => {
  const d = await desk({ pace: { rest: 60, most: 150, again: 60 } }); await d.w.load();
  for (let i = 0; i < 25; i++) { d.type(`word ${i}`); await sleep(20); }
  assert.notEqual(d.file.text, "first"); d.w.end();
});
test("1. while a save hangs because the line is down, what is typed after it is kept too", async () => {
  const d = await desk({ write: () => new Promise(() => {}) }); await d.w.load(); d.type("one"); await sleep(60); d.type("one two"); await until("the newer draft", async () => (await d.wall.drafts.all()).some((q) => str(q.bytes) === "one two"));
});
test("1. nobody quits over unsaved words without being asked", async () => {
  const { mayLeave } = await get("leave"); let asked = 0; const ask = async () => { asked++; return false; };
  assert.equal(await mayLeave(async () => true, ask), true); assert.equal(asked, 0);
  assert.equal(await mayLeave(async () => false, ask), false); assert.equal(await mayLeave(() => new Promise(() => {}), ask, 30), false); assert.equal(await mayLeave(async () => { throw new Error("gone"); }, ask), false); assert.equal(asked, 3);
  assert.equal(await mayLeave(async () => false, async () => true), true);
});
test("1. words from a wall that was open before don't end up on another one", async () => {
  const { Hub } = await get("hub"), dir = await folder("other"), p = await open(dir), hub = new Hub(() => {}); hub.add(p, "folder", dir, { x: 0, y: 0 });
  await assert.rejects(hub.write("fromanotherwall", bytes("private"), "s"), /isn't on this wall/); assert.deepEqual((await fs.readdir(dir)).filter((f) => !f.startsWith(".")), []);
});
test("2. an editor that is opened again before it was put away keeps the newer text", async () => {
  const { textFor } = await get("writing"), read = bytes("old");
  assert.equal(textFor(null, read, "old", ""), "old"); assert.equal(textFor(read, read, "old", "old and new"), "old and new"); assert.equal(textFor(read, bytes("from Word"), "from Word", "old and new"), "from Word");
});
test("3. a document that arrives late doesn't replace what is being typed", async () => {
  const d = await desk(); await d.w.load(); const base = d.w.base, { read } = d.wall.store; let give = () => {}; d.wall.store.read = () => new Promise((ok) => { give = () => ok({ bytes: bytes("from elsewhere"), stamp: "s9" }); });
  const late = d.w.load(); d.type("mine"); give(); assert.equal(await late, null); assert.equal(d.w.base, base); await d.w.save();
  // Typed and saved before it arrives.
  const later = d.w.load(); d.type("mine, longer"); await d.w.save(); give(); assert.equal(await later, null); assert.equal(d.file.text, "mine, longer");
  d.wall.store.read = read; assert.equal(str((await d.w.load())!), "mine, longer");
});

// ── Files that other programs work on ───────────────────────────────────────

test("4. a copy that never got back isn't overwritten, and goes back at the next start", { skip }, async () => {
  const { HandOff } = await get("handoff"), { Hub } = await get("hub"), dir = await folder("bucket"), lent = path.join(tmp, "lent"), said: string[] = []; await put(dir, { "Sums/Budget.xlsx": "numbers" });
  const p = await open(dir), hub = new Hub(() => {}), one = new HandOff(lent, hub, (t) => said.push(t)); hub.add(p, "bucket", "x", { x: 0, y: 0 }); const { id } = row(p, "Sums/Budget.xlsx"), file = await one.open(id);
  await fs.chmod(path.join(dir, "Sums"), 0o500); await fs.writeFile(file, "hours of work"); await one.close(); assert.equal(await text(file), "hours of work"); await fs.chmod(path.join(dir, "Sums"), 0o700);
  const two = new HandOff(lent, hub, (t) => said.push(t));
  await two.recover?.(); const again = await two.open(id);
  assert.equal(await text(again), "hours of work"); assert.equal(await text(dir, "Sums/Budget.xlsx"), "hours of work"); await two.close(); assert.deepEqual(await fs.readdir(lent), []);
});
/** A storage on a wall, with a document that calls itself anything. */
const fakeHub = (id: string, name: string) => { const d = { id, path: name }; return { of: () => ({ docs: new Map([[id, d]]) }), read: async () => ({ bytes: bytes("contents"), stamp: "s" }), write: async () => ({ id, stamp: "t" }) } as unknown as InstanceType<M["hub"]["Hub"]>; };
test("S2. a copy is made in a folder of its own, and nothing else is cleared away", async () => {
  const { HandOff } = await get("handoff"), dir = await folder("handed"); await put(dir, { "Documents/Letter.txt": "dear" });
  const h = new HandOff(path.join(dir, "a/b"), fakeHub("../../Documents", "x.txt"), () => {}), file = await h.open("../../Documents").catch(() => ""); await h.close();
  assert.equal(await text(dir, "Documents/Letter.txt"), "dear"); assert.ok(!file || file.startsWith(path.join(dir, "a/b") + path.sep));
});
test("S3. a copy is marked as coming from somewhere else, and programs aren't opened at all", async () => {
  const { HandOff } = await get("handoff"), dir = await folder("marked"), h = new HandOff(dir, fakeHub("document1", "Letter.docx"), () => {}); opened.push(h); const file = await h.open("document1");
  if (mac) assert.match(execFileSync("/usr/bin/xattr", ["-p", "com.apple.quarantine", file], { encoding: "utf8", stdio: "pipe" }), /^0081;/);
  for (const name of ["Letter.command", "run.sh", "Letter.docx.exe", "page.html", "script.py", "Tool", "x.app", "x.terminal", "x.lnk", "x.jar"]) { const q = new HandOff(dir, fakeHub("document1", name), () => {}); opened.push(q); await assert.rejects(q.open("document1"), /program/, name); }
});

// ── Versions ────────────────────────────────────────────────────────────────

const HEX = (k: number) => k.toString(16).padStart(64, "0");
test("5. many saves in a row don't push out yesterday's version, or the first one", async () => {
  const dir = await folder("versions"); await put(dir, { "One.txt": "the original" }); const p = await open(dir), { id } = row(p, "One.txt"); let { stamp } = await p.read(id);
  ({ stamp } = await p.write(id, bytes("0"), stamp)); const first = (await p.versions(id)).at(-1)!;
  // Yesterday, and a file that was put in its place later, but carries an older date.
  const day = Date.now() - 86_400_000; await put(path.join(dir, ".wall/versions", id), { [`${day}~${HEX(1)}~Mac`]: "yesterday", [`${1000}~${HEX(2)}~Mac`]: "older date" });
  for (let i = 1; i < 60; i++) ({ stamp } = await p.write(id, bytes(`save ${i}`), stamp));
  const have = (await p.versions(id)).map((v) => v.hash); assert.ok(have.includes(HEX(1)), "yesterday's is there"); assert.ok(have.includes(first.hash), "the original is there"); assert.equal(str(await p.readVersion(id, first.hash)), "the original");
});
test("5. versions get sparser the older they are, and thinning them again changes nothing", async () => {
  const { worthKeeping } = await get("versions"), now = 1_800_000_000_000, at = Array.from({ length: 60_000 }, (_, i) => now - i * 60_000 * 2), keep = worthKeeping(at, now, at.length - 1), left = at.filter((_, i) => keep.has(i));
  assert.ok(left.length < 2100, `${left.length} are kept`); assert.ok(left.includes(at.at(-1)!)); assert.ok(left.some((t) => now - t > 80 * 86_400_000)); for (let h = 1; h < 48; h++) assert.ok(left.some((t) => Math.abs(now - h * 3_600_000 - t) < 1_800_000), `one from ${h} hours ago`);
  assert.equal(worthKeeping(left, now, left.length - 1).size, left.length);
});
test("5. the cloud's list reaches the first version too", async () => {
  const r = await room(); r.commit({ id: "document1", base: 0, hash: HEX(0), size: 1, by: "Mac", meta: { path: "a.txt", ...HERE, lt: 1 } });
  for (let i = 1; i < 300; i++) r.commit({ id: "document1", base: i, hash: HEX(i), size: 1, by: "Mac", meta: null });
  const list = r.versions("document1"); assert.equal(list[0]!.hash, HEX(299)); assert.equal(list.at(-1)!.hash, HEX(0));
});
test("13. half a version is never taken for a whole one", async () => {
  const dir = await folder("half"); await put(dir, { "One.txt": "the whole original text" }); const p = await open(dir), { id } = row(p, "One.txt"), { stamp } = await p.write(id, bytes("second"), (await p.read(id)).stamp), old = (await p.versions(id)).at(-1)!;
  const at = path.join(dir, ".wall/versions", id), name = (await fs.readdir(at)).find((f) => f.includes(old.hash))!; await fs.truncate(path.join(at, name), 5);
  await assert.rejects(p.readVersion(id, old.hash), /damaged/);
  // Those contents come by again, and this time they are kept whole.
  const three = await p.write(id, bytes("the whole original text"), stamp); await p.write(id, bytes("third"), three.stamp); assert.equal(str(await p.readVersion(id, old.hash)), "the whole original text");
});

// ── Two programs at once ────────────────────────────────────────────────────

const large = new Uint8Array(150_000_000).fill(65);
/** Does something as soon as the new contents are on their way to the disk. */
const during = async (dir: string, what: () => Promise<void>) => { await until("the write to begin", async () => { for (const f of await fs.readdir(dir)) if (f.endsWith(".tmp") && (await fs.stat(path.join(dir, f)).catch(() => null))?.size) return true; return false; }); await what(); };
test("6. someone else's save in the middle of ours isn't lost", async () => {
  const { LocalDisk } = await get("disk"), dir = await folder("race"), d = new LocalDisk(dir), was = await d.write("One.txt", bytes("first"), null);
  const [r] = await Promise.allSettled([d.write("One.txt", large, was.stamp), during(dir, () => fs.writeFile(path.join(dir, "One.txt"), "saved in Word"))]);
  assert.equal((await fs.stat(path.join(dir, "One.txt"))).size, 13, "what Word saved is there"); assert.equal(r.status, "rejected");
  const [s] = await Promise.allSettled([d.write("New.txt", large, null), during(dir, () => fs.writeFile(path.join(dir, "New.txt"), "was faster"))]);
  assert.equal((await fs.stat(path.join(dir, "New.txt"))).size, 10, "the file that was faster is there"); assert.equal(s.status, "rejected"); assert.deepEqual((await fs.readdir(dir)).sort(), ["New.txt", "One.txt"]);
});
test("6. saving keeps the tags of a file and the day it was made", { skip: !mac && "only Macs have these" }, async () => {
  const { LocalDisk } = await get("disk"), dir = await folder("tags"), file = path.join(dir, "One.txt"), d = new LocalDisk(dir); await fs.writeFile(file, "first"); execFileSync("/usr/bin/xattr", ["-w", "com.apple.metadata:_kMDItemUserTags", "Red", file]); await fs.utimes(file, new Date(2015, 0, 1), new Date(2015, 0, 1)); await fs.chmod(file, 0o640);
  const was = await d.write("One.txt", bytes("much longer than before"), (await d.stat("One.txt"))!.stamp), st = await fs.stat(file);
  assert.equal(await text(file), "much longer than before"); assert.equal(st.birthtime.getFullYear(), 2015); assert.equal(execFileSync("/usr/bin/xattr", ["-p", "com.apple.metadata:_kMDItemUserTags", file], { encoding: "utf8", stdio: "pipe" }).trim(), "Red"); assert.equal(st.mode & 0o777, 0o640); assert.ok(Date.now() - st.mtimeMs < 5000);
  await d.write("One.txt", bytes("short"), was.stamp); assert.equal(await text(file), "short");
});

// ── The cloud ───────────────────────────────────────────────────────────────

test("7. a file that is too large for the cloud isn't noted as if it were there", async () => {
  const c = await cloud(), dir = await folder("large"); c.most = 1000; await put(dir, { "Film.txt": "a short film" }); const { p, s, said, stop } = await synced(c, dir), { id } = row(p, "Film.txt"); assert.equal(c.doc(id)!.rev, 1);
  await put(dir, { "Film.txt": "x".repeat(2000) }); await p.scan(); await s.go(); assert.match(said[0]!, /stays on this computer/); assert.equal(row(p, "Film.txt").cloud!.rev, 1); assert.match(s.status.error ?? "", /Film\.txt is too large/);
  const again = said.length; await s.go(); assert.equal(said.length, again, "it is said once");
  await c.edit(id, "from the phone"); await s.go();
  assert.equal(await text(dir, "Film.txt"), "from the phone"); const copy = names(p).find((f) => f !== "Film.txt")!; assert.equal((await text(dir, copy)).length, 2000); await stop();
});
test("8. one file that can't be written doesn't hold up the others, and is not forgotten", { skip }, async () => {
  const c = await cloud(), dir = await folder("shut"), file = path.join(tmp, "dbs", "shut.db"), { SqliteKeeper } = await get("keep"); await put(dir, { "Shut/Old.txt": "old" }); let { p, s, stop } = await synced(c, dir, { keeper: new SqliteKeeper(file) });
  await fs.chmod(path.join(dir, "Shut"), 0o500); await c.add("Shut/Stuck.txt", "stuck"); await c.add("Open/Fine.txt", "fine"); await put(dir, { "Mine.txt": "mine" }); await p.scan(); await s.go();
  assert.ok(await there(dir, "Open/Fine.txt")); assert.ok(c.docs().some((d) => d.path === "Mine.txt")); assert.match(s.status.error ?? "", /Stuck\.txt couldn't be synced/);
  await stop(); await fs.chmod(path.join(dir, "Shut"), 0o700);
  // Also after a new start, and although the cloud has nothing new to say.
  ({ p, s, stop } = await synced(c, dir, { keeper: new SqliteKeeper(file) })); assert.equal(await text(dir, "Shut/Stuck.txt"), "stuck"); assert.equal(s.status.error, undefined); await stop();
});
test("9. folders keep their names, whatever is in them", { skip }, async () => {
  const c = await cloud(), dir = await folder("names"); await put(dir, { "Who is she?/One.txt": "1", "Who is she?/Two.txt": "2" }); const { p, s, stop } = await synced(c, dir), one = row(p, "Who is she?/One.txt"), two = row(p, "Who is she?/Two.txt"), folders = async () => (await fs.readdir(dir)).filter((f) => !f.startsWith("."));
  await p.patch([{ id: one.id, path: "Who is she?/First.txt" }], []); assert.deepEqual(names(p), ["Who is she?/First.txt", "Who is she?/Two.txt"]); await s.go(); assert.equal(c.doc(one.id)!.path, "Who is she?/First.txt");
  // A phone moves only the window. Then again, on a cloud that still changes names.
  c.move(two.id, { rows: 7 }); await s.go(); assert.equal(row(p, "Who is she?/Two.txt").rows, 7);
  c.move(two.id, { path: "Who is she-/Two.txt", rows: 9 }); await s.go(); assert.equal(row(p, "Who is she?/Two.txt").rows, 9); assert.deepEqual(await folders(), ["Who is she?"]);
  await p.create("Who is she?/New: one.txt", bytes("n"), null); assert.ok(names(p).includes("Who is she?/New- one.txt")); await stop();
});
test("9. a new name can still only lead inside the folder", async () => {
  const dir = await folder("inside"); await put(dir, { "a/One.txt": "1" }); const p = await open(path.join(dir, "a")), { id } = row(p, "One.txt");
  for (const to of ["../One.txt", "/etc/One.txt", "x/../../One.txt", "x//One.txt", "..\\One.txt"]) { await p.patch([{ id, path: to }], []); const now = p.docs.get(id)!.path; assert.ok(!now.split("/").some((q) => !q || q === "..") && !now.includes("\\"), `${to} became ${now}`); assert.ok(await there(dir, "a", now)); }
});
test("10. a change made where the clock is slow still counts", async () => {
  const c = await cloud(), dir = await folder("slow"); await put(dir, { "One.txt": "1" }); const { p, s, stop } = await synced(c, dir), { id } = row(p, "One.txt");
  // Moved on a phone whose clock is four minutes ahead of this one.
  c.move(id, { rows: 6, lt: Date.now() + 240_000 }); await s.go(); assert.equal(p.docs.get(id)!.rows, 6);
  await p.patch([{ id, path: "Renamed.txt" }], []); await s.go(); assert.equal(c.doc(id)!.path, "Renamed.txt"); await s.go(); assert.deepEqual(names(p), ["Renamed.txt"]); await stop();
});
test("a new name and a move that cross each other both count", async () => {
  const c = await cloud(), dir = await folder("cross"); await put(dir, { "One.txt": "1" }); const { p, s, stop } = await synced(c, dir), { id } = row(p, "One.txt"), both = () => [p.docs.get(id)!.path, p.docs.get(id)!.rows, c.doc(id)!.path, c.doc(id)!.rows], now = Date.now();
  // Renamed on the phone, and moved here a little later, before that was heard.
  c.move(id, { path: "Phone.txt", was: "One.txt", lt: now - 5000 }); await p.patch([{ id, rows: 7 }], []); await s.go(); await s.go(); assert.deepEqual(both(), ["Phone.txt", 7, "Phone.txt", 7]); assert.ok(await there(dir, "Phone.txt"));
  // Renamed here, and moved on the phone a little later.
  await p.patch([{ id, path: "Here.txt" }], []); c.move(id, { rows: 3, lt: now + 60_000, was: "Phone.txt" }); await s.go(); await s.go(); assert.deepEqual(both(), ["Here.txt", 3, "Here.txt", 3]);
  // Two new names: the later one.
  await p.patch([{ id, path: "Mine.txt" }], []); c.move(id, { path: "Theirs.txt", was: "Here.txt", lt: now + 120_000 }); await s.go(); await s.go(); assert.deepEqual(both(), ["Theirs.txt", 3, "Theirs.txt", 3]);
  // A new name that reaches the cloud after a move that was made later.
  c.room.meta([{ ...HERE, id, path: "Late.txt", was: "Theirs.txt", lt: 5, rows: 20 }], []); await s.go(); assert.deepEqual(both(), ["Late.txt", 3, "Late.txt", 3]);
  // Back to the old name, before the cloud has said anything about the new one.
  await p.patch([{ id, path: "New.txt" }], []); await p.patch([{ id, path: "Late.txt", rows: 6 }], []); await s.go(); await s.go(); assert.deepEqual(both(), ["Late.txt", 6, "Late.txt", 6]);
  // An older app says nothing about the name it knew. Then the later one counts, as it always did.
  c.move(id, { path: "Old app.txt", lt: now + 200_000 }); await s.go(); assert.deepEqual(both(), ["Old app.txt", 6, "Old app.txt", 6]);
  await stop();
});
test("in the web app too, a new name and a move that cross each other both count", async () => {
  const c = await cloud(), { id } = await c.add("One.txt", "1"), now = Date.now();
  await browser(c, async (store, has) => {
    const both = () => JSON.stringify([has(id)!.path, has(id)!.rows, c.doc(id)!.path, c.doc(id)!.rows]), hear = () => (store as unknown as { pull(): Promise<void> }).pull();
    await store.patch([{ id, rows: 7 }], []); c.move(id, { path: "Phone.txt", was: "One.txt", lt: now + 1 }); await hear(); await until("both", () => both() === '["Phone.txt",7,"Phone.txt",7]', 3000);
    await store.patch([{ id, path: "Here.txt" }], []); c.move(id, { rows: 3, was: "Phone.txt", lt: Date.now() + 60_000 }); await hear(); await until("both again", () => both() === '["Here.txt",3,"Here.txt",3]', 3000);
    // Without having heard of it, so that only the cloud can put the two together.
    await store.patch([{ id, rows: 9 }], []); c.room.meta([{ ...HERE, id, path: "Unheard.txt", was: "Here.txt", lt: 5 }], []); await until("the cloud", () => c.doc(id)!.rows === 9, 3000); await hear(); assert.equal(both(), '["Unheard.txt",9,"Unheard.txt",9]');
  });
});
test("a wall comes down from the cloud in portions, each with the groups it needs", async () => {
  const c = await cloud(); for (let i = 0; i < 40; i++) await c.add(`F${i % 5}/${i}.txt`, `t${i}`, { grp: `group${i % 5}` });
  c.room.meta([], [0, 1, 2, 3, 4].map((i) => ({ id: `group${i}`, name: `F${i}`, x: i * 100, y: 7, lt: 9, gone: false }))); // after the documents, so they come last
  const groups = new Set<string>(), docs: string[] = [];
  for (let since = 0, more = true; more;) { const r = c.room.changes(since, 7); for (const g of r.groups) groups.add(g.id); for (const d of r.docs) { docs.push(d.id); assert.ok(groups.has(d.grp), "its group came with it"); } assert.ok(r.seq > since || !r.more); since = r.seq; more = !!r.more; }
  assert.equal(new Set(docs).size, 40); assert.equal(docs.length, 40); assert.equal("more" in c.room.changes(0), false, "an older app gets everything at once");
  c.page = 7; const dir = await folder("portions"), { p, s, stop } = await synced(c, dir); assert.equal(p.live().length, 40); assert.deepEqual([...p.groups.values()].filter((g) => /^group/.test(g.id)).map((g) => g.x).sort((a, b) => a - b), [0, 100, 200, 300, 400]); assert.ok(c.asked >= 6);
  const was = c.asked; await s.go(); assert.equal(c.asked, was + 1); await stop();
  await browser(c, async (_store, has) => { assert.equal(docs.every((id) => has(id)), true); });
});
test("11. what other programs do is synced without waiting", async () => {
  const c = await cloud(), dir = await folder("soon"); await put(dir, { "One.txt": "1" }); const { stop } = await synced(c, dir, { watch: true }); await sleep(300);
  await put(dir, { "Photo.txt": "from the camera" }); await until("the photo to go up", () => c.docs().some((d) => d.path === "Photo.txt"), 6000); await stop();
});
test("12. what couldn't be remembered is remembered later", async () => {
  const saved = new Map<string, Row>(); let full = false, closed = false;
  const keeper: Keeper = { load: async () => null, save: async ({ docs, gone }) => { if (full) throw new Error("database or disk is full"); for (const d of docs) saved.set(d.id, structuredClone(d)); for (const id of gone) saved.delete(id); }, close: () => { closed = true; } };
  const dir = await folder("full"); await put(dir, { "One.txt": "1", "Two.txt": "2" }); const p = await open(dir, { keeper }), { id } = row(p, "One.txt"); await p.flush();
  full = true; await p.patch([{ id, rows: 9 }], []); await p.remove([row(p, "Two.txt").id]); await p.flush().catch(() => {}); full = false; await p.flush(); assert.deepEqual([...saved.values()].map((d) => [d.path, d.rows]), [["One.txt", 9]]);
  await p.patch([{ id, rows: 3 }], []); full = true; await p.close().catch(() => {}); assert.ok(closed, "the memory is put away all the same");
});
test("12. a move that the other devices weren't told about is told at the next start", { skip }, async () => {
  const dir = await folder("untold"), file = path.join(tmp, "dbs", "untold.db"), { SqliteKeeper } = await get("keep"), layout = path.join(dir, ".wall/layout"); await put(dir, { "One.txt": "1" }); let p = await open(dir, { keeper: new SqliteKeeper(file) }); const { id } = row(p, "One.txt"); await fs.mkdir(layout, { recursive: true });
  await fs.chmod(layout, 0o500); await p.patch([{ id, rows: 9 }], []); await p.close(); await fs.chmod(layout, 0o700); assert.deepEqual(await fs.readdir(layout), []);
  p = await open(dir, { keeper: new SqliteKeeper(file) }); await until("the news", async () => (await fs.readdir(layout)).some((f) => f.endsWith(".json")));
});

// ── A folder in the browser ─────────────────────────────────────────────────

/** A folder as Chrome gives it to a page, on a disk that doesn't tell capitals apart and can be full. */
function picked(files: Map<string, Uint8Array>, disk: { full: boolean }): FileSystemDirectoryHandle {
  const real = (f: string) => [...files.keys()].find((k) => k.toLowerCase() === f.toLowerCase()), missing = () => new DOMException("not there", "NotFoundError");
  const dir = (at: string): unknown => ({
    getDirectoryHandle: async (d: string) => dir(`${at}${d}/`), removeEntry: async (f: string) => { const k = real(at + f); if (!k) throw missing(); files.delete(k); },
    getFileHandle: async (f: string, o?: { create?: boolean }) => { if (!real(at + f)) { if (!o?.create) throw missing(); files.set(at + f, new Uint8Array()); } const k = real(at + f)!; return { getFile: async () => new File([files.get(k)! as BlobPart], f, { lastModified: 1 }), createWritable: async () => { let got = new Uint8Array(); return { write: async (b: Uint8Array) => { if (disk.full) throw new DOMException("full", "QuotaExceededError"); got = b as Uint8Array<ArrayBuffer>; }, close: async () => { files.set(k, got); }, abort: async () => {} }; } }; },
  });
  return dir("") as FileSystemDirectoryHandle;
}
test("14. when only the capitals of a name change, the file is never gone in between", async () => {
  const { PickedDisk } = await get("picked"), files = new Map([["Draft.md", bytes("a chapter")]]), disk = { full: true }, d = new PickedDisk(picked(files, disk)), all = () => [...files].map(([f, b]) => [f, str(b)]);
  await assert.rejects(d.move("Draft.md", "draft.md")); assert.deepEqual(all(), [["Draft.md", "a chapter"]]);
  await assert.rejects(d.write("New.md", bytes("x"), null)); assert.deepEqual([...files.keys()], ["Draft.md"], "no empty file stays behind");
  disk.full = false; await d.move("Draft.md", "draft.md"); assert.deepEqual(all(), [["draft.md", "a chapter"]]);
});

// ── Deleting ────────────────────────────────────────────────────────────────

test("15. what is deleted in the cloud stays on this computer, edited or not", async () => {
  const c = await cloud(), dir = await folder("deleted"); await put(dir, { "One.txt": "first", "Two.txt": "second" }); const { p, s, said, stop } = await synced(c, dir), one = row(p, "One.txt"), two = row(p, "Two.txt");
  await put(dir, { "One.txt": "edited here, and nobody has looked yet" }); c.room.remove(one.id, 1, "Phone"); c.room.remove(two.id, 1, "Phone"); await s.go();
  assert.ok(await there(dir, "One.txt")); assert.equal(await text(dir, "One.txt"), "edited here, and nobody has looked yet"); assert.equal(await text(dir, "Two.txt"), "second"); assert.match(said.join(" "), /and 1 more were deleted in the cloud/); await s.go(); assert.equal(c.docs().filter((d) => !d.gone).length, 0, "and nobody sends it up again"); await stop();
});
/** The web app, as far as it is needed without a window. */
async function browser(c: Cloud, job: (store: InstanceType<M["web"]["WebStore"]>, has: (id: string) => Doc | undefined) => Promise<void>): Promise<void> {
  const g = globalThis as Record<string, unknown>, was = globalThis.fetch, had = ["addEventListener", "document", "location", "WebSocket", "window", "setInterval", "Worker"].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const), set = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, writable: true, value });
  set("addEventListener", () => {}); set("document", { addEventListener() {} }); set("location", { host: "x", origin: c.url }); set("window", g); set("WebSocket", class { readyState = 0; }); set("setInterval", () => 0); set("Worker", class { onmessage?: (e: object) => void; postMessage({ n }: { n: number }) { this.onmessage?.({ data: { n, skim: null } }); } terminate() {} }); globalThis.fetch = (u, o) => was(typeof u === "string" && u.startsWith("/") ? c.url + u : u, o);
  try { const { WebStore } = await get("web"), store = new WebStore(WALL); await store.load(); await job(store, (id) => (store as unknown as { docs: Map<string, Doc> }).docs.get(id)); await sleep(300); }
  finally { globalThis.fetch = was; for (const [k, o] of had) if (o) Object.defineProperty(g, k, o); else delete g[k]; }
}
test("15. what is deleted from a wall in the cloud can be put back", async () => {
  const c = await cloud(), d = await c.add("Notes/One.txt", "words"), live = () => c.docs().filter((q) => !q.gone);
  c.room.meta([], [{ id: d.grp, name: "Notes", x: 0, y: 0, lt: 1, gone: false }]);
  await browser(c, async (store) => { await store.remove([d.id]); assert.equal(live().length, 0); await store.putBack([{ ...d }]); const [back] = live(); assert.deepEqual([back!.path, back!.hash, back!.grp], ["Notes/One.txt", d.hash, d.grp]); });
});
test("the web app sends the date a file has, and the time of an edit is when it was made", async () => {
  const c = await cloud(), old = Date.UTC(2019, 4, 6), { id, hash } = await c.add("Two.txt", "2");
  await browser(c, async (store, has) => {
    const made = await store.create("Old.txt", bytes("from 2019"), null, undefined, old); assert.equal(c.doc(made.id)!.at, old); assert.equal(has(made.id)!.at, old); const now = await store.create("New.txt", bytes("x"), null); assert.ok(Math.abs(c.doc(now.id)!.at - Date.now()) < 5000);
    await store.remove([made.id]); await store.putBack([{ ...made }]); assert.equal(c.docs().find((d) => !d.gone && d.path === "Old.txt")!.at, old, "putting it back doesn't make it new");
    // The line was down for a moment.
    c.busy = 1; const t = Date.now(); await store.write(id, bytes("2 and more"), hash); assert.ok(Date.now() - t > 1000); assert.ok(c.doc(id)!.at - t < 500, "when it was written, not when it got through");
  });
});
test("9 and 10. in the browser too, a folder keeps its name and a slow clock loses nothing", async () => {
  const c = await cloud(), { id } = await c.add("Who?/Two.txt", "2", { lt: Date.now() + 200_000 });
  await browser(c, async (store) => { await store.patch([{ id, path: "Who?/Three.txt" }], []); await until("the new name", () => c.doc(id)!.path === "Who?/Three.txt", 3000); });
});

test("a new file never takes the place of a deleted one because the disk gave it the same number", async () => {
  // Many Linux systems do. Here every file gets the same one.
  const { LocalDisk } = await get("disk"), { Place } = await get("place"), dir = await folder("numbers"), disk = new LocalDisk(dir), walk = disk.walk.bind(disk); disk.walk = (found, stop) => walk((files) => found(files.map((e) => ({ ...e, key: "1311" }))), stop);
  await put(dir, { "Contracts/Lease.txt": "the lease" }); const p = await Place.open(disk, { device: "Mac", name: "W", watch: false }); opened.push(p); await p.scan(); const { id } = row(p, "Contracts/Lease.txt");
  await fs.rm(path.join(dir, "Contracts/Lease.txt")); await put(dir, { "Downloads/holiday.jpg": "a beach, and much larger" }); await p.scan(); assert.notEqual(row(p, "Downloads/holiday.jpg").id, id);
  const { LocalDisk: Real } = await get("disk"); assert.match((await new Real(dir).stat("Downloads/holiday.jpg"))!.key!, /^\d+-\d+$/, "the moment it was made is a part of what it is known by");
});

// ── Shapes ──────────────────────────────────────────────────────────────────

test("a shape is remembered, and stays with its document", async () => {
  const dir = await folder("shapes"), file = path.join(tmp, "dbs", "shapes.db"), { SqliteKeeper } = await get("keep"); await put(dir, { "One.txt": "1" }); let p = await open(dir, { keeper: new SqliteKeeper(file) }); const { id } = row(p, "One.txt");
  await p.patch([{ id, shape: "oval" }], []); assert.equal(p.docs.get(id)!.shape, "oval"); await p.close(); p = await open(dir, { keeper: new SqliteKeeper(file) }); assert.equal(row(p, "One.txt").shape, "oval");
  // A change that doesn't mention it leaves it alone, also when it says so with nothing. Empty takes it away, and nonsense is no shape.
  await p.patch([{ id, rows: 3 }, { id, shape: undefined, path: "Two.txt" }], []); assert.deepEqual([row(p, "Two.txt").shape, row(p, "Two.txt").rows], ["oval", 3]);
  await put(dir, { "Two.txt": "someone else" }); const { copied } = await p.write(id, bytes("mine"), "an old stamp"); assert.equal(row(p, copied!).shape, "oval", "a copy next to it looks the same");
  await p.patch([{ id, shape: "" }], []); assert.equal(p.docs.get(id)!.shape, ""); await p.patch([{ id, shape: "url(http://x)" }], []); assert.equal(p.docs.get(id)!.shape, "");
});
test("a shape goes to other devices through the storage, and older versions don't take it away", async () => {
  const dir = await folder("shape-notes"); await put(dir, { "One.txt": "1" }); const a = await open(dir, { device: "Studio" }), b = await open(dir, { device: "Laptop" }), { id } = row(a, "One.txt"), layout = path.join(dir, ".wall/layout");
  await a.patch([{ id, shape: "torn 12" }], []); await until("the notes", () => there(layout)); await until("the shape", async () => { await b.scan(); return row(b, "One.txt").shape === "torn 12"; });
  const { path: f, grp, col, ord } = row(b, "One.txt"), old = (more: unknown[]) => put(layout, { "older.json": JSON.stringify({ format: 1, device: "Old", groups: [], docs: [[id, f, grp, col, ord, 7, 0, 0, Date.now() + 5000, ...more]] }) });
  await old([]); await b.scan(); assert.deepEqual([row(b, "One.txt").rows, row(b, "One.txt").shape], [7, "torn 12"]);
});
test("a shape goes to the cloud and back, and a device that knows no shapes doesn't take it away", async () => {
  const c = await cloud(), dir = await folder("shape-sync"); await put(dir, { "One.txt": "1", "Two.txt": "2" }); const { p, s, stop } = await synced(c, dir), { id } = row(p, "One.txt");
  await p.patch([{ id, shape: "oval" }], []); await s.go(); assert.equal(c.doc(id)!.shape, "oval"); c.move(id, { rows: 7 }); assert.equal(c.doc(id)!.shape, "oval"); await s.go(); assert.deepEqual([p.docs.get(id)!.rows, p.docs.get(id)!.shape], [7, "oval"]);
  c.move(id, { shape: "torn 9" }); const two = await c.add("Three.txt", "3", { shape: "circle" }); await s.go(); assert.equal(p.docs.get(id)!.shape, "torn 9"); assert.equal(row(p, "Three.txt").shape, "circle"); c.move(id, { shape: "nonsense" }); assert.equal(c.doc(id)!.shape, "");
  c.move(id, { shape: "" }); await s.go(); assert.equal(p.docs.get(id)!.shape, ""); assert.equal("shape" in c.doc(row(p, "Two.txt").id)!, false, "nobody has said anything about this one");
  // A cloud from before there were shapes says nothing about them.
  const real = c.room.changes.bind(c.room); c.room.changes = (since) => { const r = real(since); return { ...r, docs: r.docs.map(({ shape: _, ...d }) => d) }; }; await p.patch([{ id, shape: "arch" }], []); await s.go(); c.move(id, { rows: 5 }); await s.go(); assert.deepEqual([p.docs.get(id)!.rows, p.docs.get(id)!.shape], [5, "arch"]); c.room.changes = real;
  await browser(c, async (store, has) => { assert.equal(has(id)!.shape, "arch"); await store.patch([{ id, rows: 8 }], []); await store.patch([{ id: two.id, shape: "stamp 4" }], []); await until("the move", () => c.doc(id)!.rows === 8 && c.doc(two.id)!.shape === "stamp 4", 3000); assert.equal(c.doc(id)!.shape, "arch"); });
  await stop();
});
test("a cloud from before there were shapes gets a place for them, and keeps what it had", async () => {
  const sqlite = new DatabaseSync(":memory:"); sqlite.exec("CREATE TABLE docs (id TEXT PRIMARY KEY, path TEXT NOT NULL, grp TEXT NOT NULL, col TEXT NOT NULL, ord TEXT NOT NULL, n_rows INTEGER NOT NULL, fit INTEGER NOT NULL, folded INTEGER NOT NULL, lt INTEGER NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, rev INTEGER NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL, gone INTEGER NOT NULL, seq INTEGER NOT NULL); INSERT INTO docs VALUES ('document1','One.txt','g','a0','a0',4,0,0,5,'h',1,1,'Me',1,0,1)");
  await room(sqlite); const r = await room(sqlite); assert.equal("shape" in r.changes(0).docs[0]!, false);
  r.meta([{ id: "document1", path: "One.txt", ...HERE, lt: 6, shape: "oval" }], []); r.commit({ id: "document2", base: 0, hash: HEX(1), size: 1, by: "Mac", meta: { path: "Two.txt", ...HERE, lt: 1, shape: "circle" } }); assert.deepEqual(r.changes(0).docs.map((d) => [d.path, d.shape, d.gone]), [["One.txt", "oval", false], ["Two.txt", "circle", false]]);
});

// ── A folder from a stranger ────────────────────────────────────────────────

const wallFile = (docs: Record<string, unknown>[], groups: Record<string, unknown>[] = []) => JSON.stringify({ format: 1, id: "strangerwall1234", name: "S", link: null, tombs: [], docs: docs.map((d) => ({ grp: "g1", col: "a0", ord: "a0", rows: 2, fit: false, min: false, lt: 5, hash: "", size: 1, rev: 0, by: "S", at: 1, gone: false, mtime: 1, ...d })), groups });
test("S1. ids and paths that came with a folder lead nowhere else", async () => {
  const { LocalDisk } = await get("disk"), home = await folder("home"), dir = path.join(home, "a/Shared"); await put(home, { "secret/s.txt": "secret", "Documents/Letter.txt": "dear", "a/Shared/One.txt": "1", "a/Shared/.wall/wall.json": wallFile([{ id: "../../../../Documents", path: "One.txt" }, { id: "document2", path: "x/../../../secret/s.txt" }, { id: "document3", path: "../../secret/s.txt" }]) });
  const p = await open(dir); for (const d of p.live()) assert.match(d.id, /^[A-Za-z0-9_-]+$/); assert.deepEqual(names(p), ["One.txt"]);
  p.add({ ...row(p, "One.txt"), id: "../up", path: "Two.txt" }); p.add({ ...row(p, "One.txt"), id: "document4", path: "../../secret/s.txt" }); assert.deepEqual(names(p), ["One.txt"]);
  const d = new LocalDisk(dir); for (const f of ["../../secret/s.txt", "/etc/hosts", "x/../../../secret/s.txt", "a//b"]) { await assert.rejects(d.read(f), /leads out/, f); await assert.rejects(async () => d.notes.write(`versions/${f}`, bytes("x")), /leads out/); }
  assert.equal(await text(home, "Documents/Letter.txt"), "dear");
});
test("S1. a link inside the drawer is not followed, and only versions are cleared away", { skip }, async () => {
  const home = await folder("drawer"), dir = path.join(home, "Shared"); await put(home, { "Documents/Letter.txt": "dear", "Shared/One.txt": "1" }); const p = await open(dir), { id } = row(p, "One.txt"), at = path.join(dir, ".wall/versions", id);
  await fs.mkdir(path.dirname(at), { recursive: true }); await fs.symlink(path.join(home, "Documents"), at);
  await assert.rejects(p.write(id, bytes("2"), (await p.read(id)).stamp), /is a link/); assert.deepEqual(await fs.readdir(path.join(home, "Documents")), ["Letter.txt"]);
  await fs.rm(at); let { stamp } = await p.read(id); await put(at, { "my own notes.txt": "keep" });
  for (let i = 0; i < 50; i++) ({ stamp } = await p.write(id, bytes(`n ${i}`), stamp)); assert.equal(await text(at, "my own notes.txt"), "keep");
});
test("S1. a row from the cloud can't write outside the folder either", { skip }, async () => {
  const c = await cloud(), home = await folder("cloudhome"), dir = path.join(home, "Shared"); await put(home, { "Shared/One.txt": "1", "Other/x.txt": "x" }); await fs.symlink(path.join(home, "Other"), path.join(dir, "Way"));
  const real = c.room.changes.bind(c.room); await c.add("Way/new.txt", "planted"); const bad = { ...(await c.add("Fine.txt", "planted")), id: "document9", path: "../Other/up.txt" }; c.room.changes = (since) => { const r = real(since); return since ? r : { ...r, docs: [...r.docs, bad] }; };
  const { s, stop } = await synced(c, dir); assert.deepEqual(await fs.readdir(path.join(home, "Other")), ["x.txt"]); assert.equal(await text(dir, "Fine.txt"), "planted"); assert.match(s.status.error ?? "", /new\.txt/); await stop();
});
test("S6. numbers that make no sense don't stop the wall", async () => {
  const { Lattice } = await get("lattice"), dir = await folder("numbers"), far = Date.now() + 1e12; await put(dir, { "A/One.txt": "1", "B/Two.txt": "2" });
  const r = await room(); r.meta([], [{ id: "group1", name: "g", x: 1e300, y: -1e300, lt: far, gone: false }]); const [g] = r.changes(0).groups; assert.ok(Math.abs(g!.x) <= 1e6 && Math.abs(g!.y) <= 1e6 && g!.lt < Date.now() + 86_400_000);
  const p = await open(dir), one = { ...row(p, "A/One.txt") }, was = { ...p.groups.get(one.grp)! };
  await put(dir, { ".wall/layout/stranger.json": JSON.stringify({ format: 1, device: "S", groups: [[one.grp, "Far", 1e300, 0, far, 0], ["../g", "x", 0, 0, far, 0], ["group2", "Fine", 3, 4, far, 0]], docs: [[one.id, one.path, one.grp, "a0", "a0", 1e300, 0, 0, far]] }) }); await p.scan();
  assert.deepEqual([p.groups.get(one.grp)!.x, p.groups.get(one.grp)!.name], [was.x, was.name]); assert.equal(p.docs.get(one.id)!.rows, one.rows); assert.equal(p.groups.has("../g"), false); assert.equal(p.groups.has("group2"), false, "nothing hangs in it");
  await put(dir, { ".wall/layout/stranger2.json": JSON.stringify({ format: 1, device: "S", groups: [["group2", "Fine", 3, 4, far, 0]], docs: [[one.id, one.path, "group2", "a0", "a0", 2, 0, 0, far]] }) }); await p.scan();
  assert.ok(p.groups.get("group2")!.lt < Date.now() + 2 * 86_400_000 && p.docs.get(one.id)!.lt < Date.now() + 2 * 86_400_000, "a time far ahead doesn't win for ever");
  // What was saved before this was checked.
  const old = await folder("old"); await put(old, { "One.txt": "1", ".wall/wall.json": wallFile([{ id: "document1", path: "One.txt", rows: 1e300 }], [{ id: "g1", name: "n", x: 1e300, y: 0, lt: 5, gone: false }]) }); const q = await open(old); assert.ok(Math.abs(q.groups.get("g1")!.x) <= 1e6);
  const l = new Lattice(); l.setGroup({ id: "g", name: "", x: 1e6, y: 0, lt: 0, gone: false }); l.setDoc({ id: "d", path: "d.txt", gone: false, ...HERE, grp: "g" }); l.update(); l.setGroup({ id: "g", name: "", x: Infinity, y: NaN, lt: 0, gone: false }); l.update(); assert.ok(l.bodies.every((b) => Number.isFinite(b.x) && Number.isFinite(b.y)));
});
test("S8. links that leave the folder aren't followed, and it says which", { skip }, async () => {
  const home = await folder("links"), dir = path.join(home, "Open/Shared"); await put(home, { ".ssh/id_rsa.txt": "key", "Else/x.txt": "x", "Open/Shared/One.txt": "1", "Open/Shared/Sub/Two.txt": "2", "Open/Shared/.hidden/h.txt": "h" });
  for (const [to, at] of [[".ssh", "extra"], ["Else", "else"], [".ssh/id_rsa.txt", "key.txt"], ["Open/Shared/.hidden", "inner"], ["Open/Shared/Sub", "again"]] as const) await fs.symlink(path.join(home, to), path.join(dir, at));
  const p = await open(dir); assert.deepEqual(names(p), ["One.txt", "Sub/Two.txt"]); assert.deepEqual(p.blind, ["else", "extra", "inner", "key.txt"]);
  for (const f of ["extra/id_rsa.txt", "key.txt", "else/x.txt", "inner/h.txt"]) { await assert.rejects(p.disk.read(f), /link/, f); assert.equal(await p.disk.stat(f), null); } await assert.rejects(p.disk.write("else/new.txt", bytes("x"), null), /link/); assert.deepEqual(await fs.readdir(path.join(home, "Else")), ["x.txt"]);
  // What a link had brought in until version 0.2.1 isn't taken for deleted.
  p.add({ ...row(p, "One.txt"), id: "document1", path: "else/x.txt" }); await p.scan(); await sleep(4300); await p.scan(); assert.ok(names(p).includes("else/x.txt"));
});

// ── A cloud that forgot ─────────────────────────────────────────────────────

test("a cloud that comes back empty gets everything again, instead of being taken for in step", async () => {
  const c = await cloud(), dir = await folder("emptied"); await put(dir, { "One.txt": "1", "Two.txt": "2", "Sub/Three.txt": "3" });
  const { p, s, said, stop } = await synced(c, dir); assert.equal(c.docs().length, 3); await c.edit(row(p, "One.txt").id, "1 from a phone"); await s.go(); assert.equal(await text(dir, "One.txt"), "1 from a phone");
  c.room = await room(); c.files.clear(); await s.go(); assert.equal(s.status.state, "ok", s.status.error); assert.deepEqual(c.docs().filter((d) => !d.gone).map((d) => d.path).sort(), ["One.txt", "Sub/Three.txt", "Two.txt"]); assert.equal(c.files.size, 3); assert.equal(c.room.changes(0).name, "W");
  assert.deepEqual(names(p), ["One.txt", "Sub/Three.txt", "Two.txt"]); assert.match(said.join(" "), /emptied or put back/);
  const { id } = row(p, "Two.txt"); await p.write(id, bytes("2, and more"), (await p.read(id)).stamp); await s.go(); assert.equal(c.doc(id)!.size, 11); assert.equal(said.length, 1, "it is said once"); await stop();
});
test("a cloud that was put back from a backup catches up, and what was written since then isn't doubled", async () => {
  const c = await cloud(), db = new DatabaseSync(":memory:"), a = await folder("back-a"), b = await folder("back-b"); c.room = await room(db); await put(a, { "One.txt": "first", "Two.txt": "2", "Outside.txt": "o" });
  const A = await synced(c, a), B = await synced(c, b), { id } = row(A.p, "One.txt"); assert.deepEqual(names(B.p), ["One.txt", "Outside.txt", "Two.txt"]);
  const backup = path.join(await folder("backup"), "wall.db"); db.prepare("VACUUM INTO ?").run(backup);
  // After the backup: one is edited in the app and one outside of it, and one is new.
  await A.p.write(id, bytes("first, and second"), (await A.p.read(id)).stamp); await put(a, { "Outside.txt": "written by another program", "New.txt": "n" }); await A.p.scan(); await A.s.go(); await B.s.go(); assert.equal(await text(b, "One.txt"), "first, and second");
  const older = new DatabaseSync(backup); opened.push(older); c.room = await room(older);
  await A.s.go(); await B.s.go(); await A.s.go(); await B.s.go(); assert.deepEqual([A.s.status.state, B.s.status.state], ["ok", "ok"]);
  assert.equal(await text(a, "One.txt"), "first, and second"); assert.equal(await text(b, "One.txt"), "first, and second"); assert.deepEqual(names(A.p), names(B.p)); assert.ok(names(A.p).includes("New.txt")); assert.equal(names(A.p).filter((q) => q.startsWith("One")).length, 1, "its earlier version is no other document");
  // What another program wrote over left no earlier version here, so both are kept.
  const both = await Promise.all(names(A.p).filter((q) => q.startsWith("Outside")).map((q) => text(a, q))); assert.ok(both.includes("written by another program"), both.join()); await A.stop(); await B.stop();
});
test("if one device writes on past the old count before the other one comes back, both still end up the same", async () => {
  for (const how of ["emptied", "older"]) {
    const c = await cloud(), db = new DatabaseSync(":memory:"), a = await folder(`past-a-${how}`), b = await folder(`past-b-${how}`); c.room = await room(db); await put(a, Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`n${i}.md`, `note ${i}`])));
    const A = await synced(c, a), B = await synced(c, b), say = async (name: string, t: string) => { await put(a, { [name]: t }); await A.p.scan(); await A.s.go(); };
    const rows = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('facts', 'docs', 'groups', 'versions')").all() as { name: string }[]).map(({ name }) => [name, db.prepare(`SELECT * FROM ${name}`).all() as Record<string, string | number | null>[]] as const);
    await say("n0.md", "written after the backup"); await say("n2.md", "this as well"); await B.s.go();
    if (how === "emptied") { c.room = await room(); c.files.clear(); } else for (const [t, all] of rows) { db.exec(`DELETE FROM ${t}`); for (const r of all) db.prepare(`INSERT INTO ${t} VALUES (${Object.keys(r).map(() => "?").join(",")})`).run(...Object.values(r)); }
    await A.s.go(); for (let i = 0; i < 12; i++) await say("n1.md", `A goes on writing ${"on and ".repeat(i)}on`); assert.ok(c.room.changes(0).seq > B.p.link!.cursor, "the count alone wouldn't tell"); for (let i = 0; i < 2; i++) { await B.s.go(); await A.s.go(); }
    const all = async (dir: string) => Object.fromEntries(await Promise.all((await fs.readdir(dir)).filter((q) => q.endsWith(".md")).sort().map(async (q) => [q, await text(dir, q)] as const))), one = await all(a), two = await all(b);
    assert.deepEqual(one, two, how); assert.deepEqual([A.s.status.state, B.s.status.state], ["ok", "ok"]); assert.ok(Object.values(one).includes("written after the backup") && Object.values(one).includes("this as well"), JSON.stringify(one)); assert.equal(one["n1.md"], `A goes on writing ${"on and ".repeat(11)}on`); if (how === "emptied") assert.equal(Object.keys(one).length, 5, "what B had was only an earlier version, and no other document"); await A.stop(); await B.stop();
  }
});
test("the web app loads everything again if the cloud came back empty or older, and what is being written isn't lost", async () => {
  const c = await cloud(), kept = await c.add("Kept.txt", "kept"), edited = await c.add("Edited.txt", "first"); for (let i = 0; i < 20; i++) await c.edit(edited.id, `draft ${i}`);
  await browser(c, async (store, has) => {
    const at = () => (store as unknown as { cursor: number }).cursor, told: string[] = [], rows: Doc[] = []; store.on((e) => { if (e.type === "notice") told.push(e.text); if (e.type === "rows") rows.push(...e.docs); }); assert.ok(at() > 20);
    c.room = await room(); await c.add("Kept.txt", "kept, from the backup", { id: kept.id }); store.syncNow(); await until("the older cloud", () => at() < 10); assert.equal(has(kept.id)!.size, 21); assert.equal(has(edited.id)!.gone, true); assert.ok(rows.some((d) => d.id === edited.id && d.gone), "the window hears that it is gone"); assert.match(told.join(), /emptied or put back/); assert.equal(told.length, 1);
    // Somebody was writing in it all the while.
    const r = await store.write(edited.id, bytes("an hour of work"), edited.hash); assert.match(r.copied!, /Edited \(your edits/); assert.equal(str(c.files.get(c.docs().find((d) => d.path === r.copied)!.hash)!), "an hour of work"); assert.equal(has(r.id)!.gone, false);
    // Another cloud whose count is past the old one.
    c.room = await room(); while (c.room.changes(0).seq < 60) await c.add(`More ${n}.txt`, "x"); store.syncNow(); await until("the other cloud", () => at() >= 60); assert.equal(has(kept.id)!.gone, true); assert.equal(told.length, 2);
  });
});
test("the web app comes back with an upload the cloud can't take just now, and with one it has forgotten", async () => {
  const c = await cloud(), one = await c.add("One.txt", "first"), two = await c.add("Two.txt", "second"); await browser(c, async (store, has) => {
    c.busy = 1; const t = Date.now(), r = await store.write(one.id, bytes("first, and more"), one.hash); assert.equal(r.copied, undefined); assert.equal(c.busy, 0); assert.ok(Date.now() - t > 1000); assert.equal(str(c.files.get(c.doc(one.id)!.hash)!), "first, and more");
    c.room = await room(); await c.add("One.txt", "first", { id: one.id }); const s = await store.write(two.id, bytes("second, and more"), two.hash); assert.match(s.copied!, /Two \(your edits/); assert.equal(has(two.id)!.gone, true); assert.ok(c.docs().some((d) => d.path === s.copied));
  });
});
test("a cloud that went on after a backup, so that its count is past the old one, is recognised as well", async () => {
  const c = await cloud(), dir = await folder("epoch"); await put(dir, { "One.txt": "1" }); const { p, s, stop } = await synced(c, dir), seq = p.link!.cursor; c.room = await room(); while (c.room.changes(0).seq <= seq + 5) await c.add(`Other ${n}.txt`, "x");
  await s.go(); assert.equal(s.status.state, "ok"); assert.ok(c.doc(row(p, "One.txt").id)); assert.ok(names(p).length > 5); await stop();
});
test("a document the cloud doesn't know starts a comparison, and isn't stuck for ever", async () => {
  const c = await cloud(), dir = await folder("unknown"); await put(dir, { "One.txt": "1", "Two.txt": "2" }); const { p, s, stop } = await synced(c, dir), one = row(p, "One.txt"), real = c.room.changes.bind(c.room);
  // An older cloud that doesn't say which one it is, and lost one document without its count going back.
  const fresh = await room(); for (const d of c.docs()) if (d.id !== one.id) fresh.commit({ id: d.id, base: 0, hash: d.hash, size: d.size, by: d.by, meta: { ...HERE, path: d.path, grp: d.grp, col: d.col, ord: d.ord, lt: d.lt } }); while (fresh.changes(0).seq < real(0).seq) fresh.meta([], [{ id: "groupgroup1", name: "g", x: 0, y: 0, lt: fresh.changes(0).seq + 1, gone: false }]);
  const says = fresh.changes.bind(fresh); fresh.changes = (...a) => { const { epoch: _, ...r } = says(...a); return r; }; c.room = fresh; await p.write(one.id, bytes("1 and more"), (await p.read(one.id)).stamp); await s.go();
  assert.equal(s.status.state, "ok", s.status.error); assert.equal(str(c.files.get(c.doc(one.id)!.hash)!), "1 and more"); await stop();
});
test("contents that are here already keep the date they have here, whatever the cloud says", async () => {
  const c = await cloud(), dir = await folder("dates"), old = new Date(Date.UTC(2018, 1, 3)); await put(dir, { "One.txt": "the same" }); await fs.utimes(path.join(dir, "One.txt"), old, old);
  // As an older version left it: the time it was sent.
  const p = await open(dir, { wall: { id: WALL, name: "W" } }), { id } = row(p, "One.txt"); await c.add("One.txt", "the same", { id }); assert.ok(c.doc(id)!.at > old.getTime() + 1e10); await p.close();
  const { p: q, s, stop } = await synced(c, dir), d = row(q, "One.txt"); assert.equal(s.status.state, "ok"); assert.equal(d.id, id); assert.ok(d.cloud); assert.equal(d.at, old.getTime());
  await q.run(() => q.replaceNow(d, bytes("the same"), c.doc(id)!)); assert.equal(d.at, old.getTime()); await stop();
});
test("many moves go to the cloud in lots", async () => {
  const c = await cloud(), dir = await folder("lots"); await put(dir, Object.fromEntries(Array.from({ length: 1100 }, (_, i) => [`${i % 40}/f${i}.txt`, "x"]))); const { p, s, stop } = await synced(c, dir); c.lots.length = 0;
  for (const d of p.live()) p.set(d, { rows: 9, lt: d.lt + 1 }); await s.go(); assert.equal(s.status.state, "ok", s.status.error); assert.deepEqual(c.lots.map(([d]) => d), [1000, 100]); assert.ok(c.docs().every((d) => d.rows === 9)); await stop();
});

// ── What the app writes for itself ──────────────────────────────────────────

test("what is remembered is put aside only if it is broken, not because it can't be opened right now", async () => {
  const { SqliteKeeper } = await get("keep"), dir = await folder("kept"), file = path.join(tmp, "dbs", "kept.db"), asides = async () => (await fs.readdir(path.dirname(file))).filter((f) => f.startsWith("kept.db.damaged")).length;
  await put(dir, Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`f${i}.txt`, `text ${i}`]))); let p = await open(dir, { keeper: new SqliteKeeper(file) }); const { id } = row(p, "f7.txt"); await p.close();
  // Not a file at all for a moment, as when a disk or a rule is in the way.
  await fs.rename(file, `${file}.away`); await fs.mkdir(file); assert.throws(() => new SqliteKeeper(file), /Nothing of it is lost/); await fs.rmdir(file); await fs.rename(`${file}.away`, file); assert.equal(await asides(), 0);
  p = await open(dir, { keeper: new SqliteKeeper(file) }); assert.equal(row(p, "f7.txt").id, id); await p.close();
  // Somebody else's text in the middle of it, which shows only when everything is read.
  const h = await fs.open(file, "r+"), { size } = await h.stat(); for (let at = 4096 * 3; at < size; at += 4096) await h.write(Buffer.alloc(4096, 0x5a), 0, 4096, at); await h.close();
  const keeper = new SqliteKeeper(file); p = await open(dir, { keeper }); assert.equal(p.live().length, 400); assert.match(keeper.damaged, /damaged/); assert.equal(await asides(), 1); await p.close(); p = await open(dir, { keeper: new SqliteKeeper(file) }); assert.equal(p.live().length, 400);
  await fs.writeFile(path.join(tmp, "dbs", "none.db"), "this is no database, whatever it is called ".repeat(60)); const none = new SqliteKeeper(path.join(tmp, "dbs", "none.db")); opened.push(none); assert.match(none.damaged, /damaged/);
});
test("settings survive a broken file, and one that can't be read isn't taken for a first start", { skip }, async () => {
  const { keepFile, readKept } = await get("own"), dir = await folder("own"), file = path.join(dir, "in/settings.json"); assert.equal(readKept(file), null);
  await keepFile(file, { device: "a", n: 1 }); await keepFile(file, { device: "a", n: 2 }); await keepFile(file, { device: "a", n: 2 }); assert.deepEqual(readKept(file), { device: "a", n: 2 }); assert.equal((await fs.stat(file)).mode & 0o777, 0o600); assert.equal((await fs.stat(`${file}.before`)).mode & 0o777, 0o600);
  for (const bad of ["", "{\"device\": \"a", "null", "[]"]) { await fs.writeFile(file, bad); assert.deepEqual(readKept(file), { device: "a", n: 1 }, JSON.stringify(bad)); assert.equal(await text(`${file}.damaged`), bad); await keepFile(file, { device: "a", n: 2 }); assert.deepEqual(JSON.parse(await text(`${file}.before`)), { device: "a", n: 1 }, "a broken one never becomes the good one"); }
  await fs.chmod(file, 0); assert.throws(() => readKept(file), /EACCES/); await fs.chmod(file, 0o600); assert.deepEqual(readKept(file), { device: "a", n: 2 }); assert.deepEqual((await fs.readdir(path.dirname(file))).sort(), ["settings.json", "settings.json.before", "settings.json.damaged"]);
});
test("a computer that was set up from a copy of another one gets an id of its own, and they hear from each other", async () => {
  const { SqliteKeeper } = await get("keep"), dir = await folder("twins"), one = path.join(tmp, "dbs", "twin-a.db"), two = path.join(tmp, "dbs", "twin-b.db"), layout = path.join(dir, ".wall/layout"); await put(dir, Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`A/f${i}.txt`, "x"])));
  const share = (p: Place) => (p as unknown as { share(): Promise<void> }).share(), spot = (p: Place) => { const [g] = [...p.groups.values()]; return [g!.name, g!.x]; }, move = async (p: Place, x: number) => { const [g] = [...p.groups.values()]; await p.patch([], [{ id: g!.id, name: `At ${x}`, x, y: 40 }]); await share(p); };
  let a = await open(dir, { device: "samesamesame", keeper: new SqliteKeeper(one) }); await share(a); await a.close();
  const ids: string[] = [], ear = (p: Place) => p.on((e: PlaceEvent) => { if (e.type === "twin") ids.push(e.id); });
  // Opening it again and again is no reason for another id.
  for (let i = 0; i < 3; i++) { a = await open(dir, { device: "samesamesame", keeper: new SqliteKeeper(one) }); ear(a); await move(a, i); await a.scan(); await a.scan(); await a.close(); } assert.deepEqual(ids, []); assert.equal((await fs.readdir(layout)).length, 1); await fs.copyFile(one, two);
  a = await open(dir, { device: "samesamesame", keeper: new SqliteKeeper(one) }); ear(a); const b = await open(dir, { device: "samesamesame", keeper: new SqliteKeeper(two) }); ear(b);
  await move(a, 111); await b.scan(); await share(b); await a.scan(); assert.equal(ids.length, 1); assert.notEqual(ids[0], "samesamesame"); assert.deepEqual(spot(b), ["At 111", 111]);
  await move(b, 222); await a.scan(); assert.deepEqual(spot(a), ["At 222", 222]); await move(a, 333); await b.scan(); assert.deepEqual(spot(b), ["At 333", 333]); assert.equal(ids.length, 1, "once is enough"); assert.equal((await fs.readdir(layout)).length, 2);
});
test("a file that could be a program is shown and not opened, unless somebody at the computer says so", async () => {
  const { openHere } = await get("handoff"), did: string[] = [], as = (yes: boolean) => ({ ask: async (m: string, d: string) => { did.push(`${m} ${d}`); return yes; }, open: async (f: string) => { did.push(`open ${f}`); return ""; }, show: (f: string) => { did.push(`show ${f}`); } });
  for (const f of ["/a/Plan.docx", "/a/page.html"]) { await openHere(f, as(false)); assert.deepEqual(did.splice(0), [`open ${f}`]); }
  for (const f of ["Update.command", "a.terminal", "a.bat", "a.lnk", "a.app", "a.js", "a.sh", "noending", "Plan.docx.exe"]) { await openHere(`/a/${f}`, as(false)); const [asked, then] = did.splice(0); assert.match(asked!, /could be a program/); assert.equal(then, `show /a/${f}`); }
  await openHere("/a/Update.command", as(true)); assert.equal(did.splice(0)[1], "open /a/Update.command"); await openHere("/a/Plan\u202excod.exe", as(false)); assert.match(did[0]!, /^Open Planxcod\.exe\?/); await assert.rejects(openHere("/a/x.pdf", { ...as(true), open: async () => "no program for it" }), /no program/);
});

