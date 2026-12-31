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
interface Room { changes(since: number): Changes; commit(c: { id: string; base: number; hash: string; size: number; by: string; meta: Omit<Meta, "id"> | null }): { ok: boolean; doc: Doc }; meta(docs: Meta[], groups: Group[]): number; remove(id: string, base: number, by: string): { ok: boolean; doc: Doc } | null; versions(id: string): Version[]; setName(name: string): void; unread(): string[] }
interface M { disk: typeof import("../desktop/disk.ts"); place: typeof import("../shared/place.ts"); keep: typeof import("../desktop/keep.ts"); hub: typeof import("../shared/hub.ts"); handoff: typeof import("../desktop/handoff.ts"); sync: typeof import("../desktop/sync.ts"); room: { Room: new (ctx: object, env: object) => Room }; picked: typeof import("../src/stores/picked.ts"); web: typeof import("../src/stores/web.ts"); writing: typeof import("../src/stores/writing.ts"); drafts: typeof import("../src/stores/drafts.ts"); leave: typeof import("../desktop/leave.ts"); versions: typeof import("../shared/versions.ts"); shared: typeof import("../shared/disk.ts"); lattice: typeof import("../shared/lattice.ts") }
const FILES: Record<keyof M, string> = { disk: "desktop/disk.ts", place: "shared/place.ts", keep: "desktop/keep.ts", hub: "shared/hub.ts", handoff: "desktop/handoff.ts", sync: "desktop/sync.ts", room: "cloud/room.ts", picked: "src/stores/picked.ts", web: "src/stores/web.ts", writing: "src/stores/writing.ts", drafts: "src/stores/drafts.ts", leave: "desktop/leave.ts", versions: "shared/versions.ts", shared: "shared/disk.ts", lattice: "shared/lattice.ts" };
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
interface Cloud { url: string; room: Room; files: Map<string, Uint8Array>; /** As if a phone had made it. */ add(p: string, t: string, m?: Partial<Meta>): Promise<Doc>; edit(id: string, t: string): Promise<Doc>; doc(id: string): Doc | undefined; docs(): Doc[]; most: number; /** What a phone sends when it moves something. */ move(id: string, to: Partial<Meta>): void }
async function room(sqlite = new DatabaseSync(":memory:")): Promise<Room> {
  const { Room } = await get("room");
  (globalThis as Record<string, unknown>).WebSocketRequestResponsePair ??= class {};
  const exec = (q: string, ...given: (string | number | null)[]) => { if (/CREATE TABLE/.test(q)) { sqlite.exec(q); return null; } const all = sqlite.prepare(q).all(...given); return { toArray: () => all, one: () => all[0] }; };
  return new Room({ storage: { sql: { exec } }, setWebSocketAutoResponse() {}, getWebSockets: () => [] }, {});
}
const HERE = { grp: "phonegroup", col: "a0", ord: "a0", rows: 4, fit: false, min: false };
async function cloud(): Promise<Cloud> {
  const r = await room(), { sha256 } = await get("shared"), files = new Map<string, Uint8Array>();
  const commit = async (id: string, b: Uint8Array, by: string, meta: Omit<Meta, "id"> | null) => { const hash = await sha256(b); files.set(hash, b); const now = c.doc(id); return r.commit({ id, base: now?.rev ?? 0, hash, size: b.length, by, meta }).doc; };
  const c: Cloud = {
    url: "", room: r, files, most: Infinity, docs: () => r.changes(0).docs, doc: (id) => r.changes(0).docs.find((d) => d.id === id),
    add: (p, t, m = {}) => commit(m.id ?? `phonedoc${++n}`, bytes(t), "Phone", { path: p, ...HERE, lt: Date.now(), ...m }), edit: (id, t) => commit(id, bytes(t), "Phone", null),
    move: (id, to) => { const { path: p, grp, col, ord, rows, fit, min, lt } = c.doc(id)!; r.meta([{ id, path: p, grp, col, ord, rows, fit, min, lt: Math.max(Date.now(), lt + 1), ...to }], []); },
  };
  const server = createServer((q, a) => void (async () => {
    const u = new URL(q.url!, "http://x"), [, , , , what = "", id = ""] = u.pathname.split("/"), body: Buffer[] = [];
    for await (const b of q) body.push(b as Buffer);
    const all = Buffer.concat(body), json = (v: unknown, status = 200) => { a.writeHead(status, { "content-type": "application/json" }); a.end(JSON.stringify(v)); }, by = decodeURIComponent(String(q.headers["x-wall-by"] ?? "")), base = Number(u.searchParams.get("base"));
    if (!what) { r.setName((JSON.parse(all.toString()) as { name: string }).name); json({}); }
    else if (what === "changes") json(r.changes(Number(u.searchParams.get("since"))));
    else if (what === "meta") { const m = JSON.parse(all.toString()) as { docs: Meta[]; groups: Group[] }; json({ seq: r.meta(m.docs, m.groups) }); }
    else if (what === "skims") { if (q.method === "GET") json(r.unread()); else json({}); }
    else if (what === "files") { const f = files.get(id); if (f) a.end(f); else json({ error: "There is no such file." }, 404); }
    else if (what === "docs" && q.method === "DELETE") { const d = r.remove(id, base, by); if (d) json(d.doc, d.ok ? 200 : 409); else json({ error: "There is no such document." }, 404); }
    else if (what === "docs" && q.method === "PUT") {
      if (all.length > c.most) { json({ error: "That file is too large." }, 413); return; }
      const hash = u.searchParams.get("hash")!, m = q.headers["x-wall-meta"]; files.set(hash, new Uint8Array(all));
      const d = r.commit({ id, base, hash, size: all.length, by, meta: m ? (JSON.parse(decodeURIComponent(String(m))) as Omit<Meta, "id">) : null }); json(d.doc, d.ok ? 200 : 409);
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

test("15. a file that was edited here a moment ago survives being deleted elsewhere", async () => {
  const c = await cloud(), dir = await folder("deleted"); await put(dir, { "One.txt": "first", "Two.txt": "second" }); const { p, s, said, stop } = await synced(c, dir), one = row(p, "One.txt"), two = row(p, "Two.txt");
  await put(dir, { "One.txt": "edited here, and nobody has looked yet" }); c.room.remove(one.id, 1, "Phone"); c.room.remove(two.id, 1, "Phone"); await s.go();
  assert.ok(await there(dir, "One.txt")); assert.equal(await text(dir, "One.txt"), "edited here, and nobody has looked yet"); assert.equal(await there(dir, "Two.txt"), false); assert.match(said.join(" "), /One\.txt was deleted on another device/); await stop();
});
/** The web app, as far as it is needed without a window. */
async function browser(c: Cloud, job: (store: InstanceType<M["web"]["WebStore"]>, has: (id: string) => Doc | undefined) => Promise<void>): Promise<void> {
  const g = globalThis as Record<string, unknown>, was = globalThis.fetch, had = ["addEventListener", "document", "location", "WebSocket", "window", "setInterval", "Worker"].map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const), set = (k: string, value: unknown) => Object.defineProperty(g, k, { configurable: true, writable: true, value });
  set("addEventListener", () => {}); set("document", { addEventListener() {} }); set("location", { host: "x", origin: c.url }); set("window", g); set("WebSocket", class { readyState = 0; }); set("setInterval", () => 0); set("Worker", class { postMessage() {} terminate() {} }); globalThis.fetch = (u, o) => was(typeof u === "string" && u.startsWith("/") ? c.url + u : u, o);
  try { const { WebStore } = await get("web"), store = new WebStore(WALL); await store.load(); await job(store, (id) => (store as unknown as { docs: Map<string, Doc> }).docs.get(id)); await sleep(300); }
  finally { globalThis.fetch = was; for (const [k, o] of had) if (o) Object.defineProperty(g, k, o); else delete g[k]; }
}
test("15. what is deleted from a wall in the cloud can be put back", async () => {
  const c = await cloud(), d = await c.add("Notes/One.txt", "words"), live = () => c.docs().filter((q) => !q.gone);
  c.room.meta([], [{ id: d.grp, name: "Notes", x: 0, y: 0, lt: 1, gone: false }]);
  await browser(c, async (store) => { await store.remove([d.id]); assert.equal(live().length, 0); await store.putBack([{ ...d }]); const [back] = live(); assert.deepEqual([back!.path, back!.hash, back!.grp], ["Notes/One.txt", d.hash, d.grp]); });
});
test("9 and 10. in the browser too, a folder keeps its name and a slow clock loses nothing", async () => {
  const c = await cloud(), { id } = await c.add("Who?/Two.txt", "2", { lt: Date.now() + 200_000 });
  await browser(c, async (store) => { await store.patch([{ id, path: "Who?/Three.txt" }], []); await until("the new name", () => c.doc(id)!.path === "Who?/Three.txt", 3000); });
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
