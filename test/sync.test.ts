// Two computers, one wall, and the cloud half in between. It runs in here, unless WALL_URL says where another one is,
// for example Cloudflare's own runtime:
//   npm run web, and then WALL_URL=http://127.0.0.1:5178 WALL_KEY=… node --test test/sync.test.ts
import test, { after, afterEach, before } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import type { AddressInfo } from "node:net";
import * as path from "node:path";
import { start } from "../cloud/server.ts";
import { LocalDisk } from "../desktop/disk.ts";
import { SqliteKeeper } from "../desktop/keep.ts";
import { Sync } from "../desktop/sync.ts";
import { sha256 } from "../shared/disk.ts";
import type { Answer } from "../shared/find.ts";
import { Place, type PlaceOptions } from "../shared/place.ts";
import { HOW, skim } from "../shared/skim.ts";

const KEY = process.env.WALL_KEY ?? "local-test-key-000000000000"; let URL_ = process.env.WALL_URL ?? "", server: ReturnType<typeof start> | null = null;
const text = (s: string) => new TextEncoder().encode(s), str = (b: Uint8Array) => new TextDecoder().decode(b);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let tmp = "";
before(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), "wall-")); if (URL_) return;
  const here = (server = start({ data: path.join(tmp, "cloud"), app: path.join(tmp, "nothing"), key: KEY })); await new Promise<void>((ok) => here.listen(0, "127.0.0.1", ok)); URL_ = `http://127.0.0.1:${(here.address() as AddressInfo).port}`;
});
after(async () => { if (server) { (server as typeof server & { hangUp(): void }).hangUp(); server.close(); server.closeAllConnections(); } await fs.rm(tmp, { recursive: true, force: true }); });
/** What still runs when a test is over is stopped, also if the test failed. Otherwise nobody would ever hear about it, because the syncs go on. */
const running = new Set<{ stop?(): void; close?(): Promise<void> }>(), lately = <T extends { stop?(): void; close?(): Promise<void> }>(what: T): T => { running.add(what); return what; };
afterEach(async () => { const all = [...running]; running.clear(); for (const r of all) r.stop?.(); for (const r of all) await r.close?.().catch(() => {}); });

/** Opens a folder the way the app does, on a computer with this name. */
async function open(dir: string, device: string, wall?: PlaceOptions["wall"]) { const p = await Place.open(new LocalDisk(dir), { device, name: path.basename(dir), keeper: new SqliteKeeper(path.join(tmp, "app", `${path.basename(dir)}.db`)), watch: false, wall }); lately(p); await p.scan(); return p; }

async function pair(files: Record<string, string>) {
  const dirA = await fs.mkdtemp(path.join(tmp, "a-")), dirB = await fs.mkdtemp(path.join(tmp, "b-"));
  for (const [p, t] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dirA, p)), { recursive: true }); await fs.writeFile(path.join(dirA, p), t); }
  const a = await open(dirA, "Studio Mac");
  const sa = lately(new Sync(a, URL_, KEY)); await sa.start(); assert.equal(sa.status.state, "ok", sa.status.error);
  const b = await open(dirB, "Laptop", { id: a.id, name: a.name });
  const sb = lately(new Sync(b, URL_, KEY)); await sb.start(); assert.equal(sb.status.state, "ok", sb.status.error);
  const settle = async () => { for (let i = 0; i < 3; i++) { await a.scan(); await sa.go(); await b.scan(); await sb.go(); } };
  const names = async (d: string) => (await fs.readdir(d, { recursive: true })).map((n) => n.replaceAll(path.sep, "/")).filter((n) => !n.startsWith(".wall") && n.includes(".")).sort();
  return { a, b, sa, sb, dirA, dirB, settle, names, stop: async () => { sa.stop(); sb.stop(); await a.close(); await b.close(); } };
}
const byPath = (f: Place, p: string) => { const d = f.live().find((q) => q.path === p); assert.ok(d, `${p} is on the wall`); return d; };

test("a folder goes up and comes down the same on a second computer", async () => {
  const t = await pair({ "One.txt": "first", "Part Two/Two.md": "# second", "Part Two/Three.txt": "third", "~$One.docx": "lock", "half.crdownload": "x" });
  assert.deepEqual(await t.names(t.dirB), ["One.txt", "Part Two/Three.txt", "Part Two/Two.md"]);
  assert.equal(await fs.readFile(path.join(t.dirB, "Part Two/Two.md"), "utf8"), "# second");
  const place = (f: Place) => f.live().map((d) => [d.path, d.grp, d.col, d.ord]).sort();
  assert.deepEqual(place(t.a), place(t.b));
  assert.deepEqual([...t.a.groups.values()].map((g) => [g.name, g.x, g.y]).sort(), [...t.b.groups.values()].map((g) => [g.name, g.x, g.y]).sort());
  await t.stop();
});

test("an edit made in another program travels, and the doorbell brings it over by itself", async () => {
  const t = await pair({ "One.txt": "first" });
  await fs.writeFile(path.join(t.dirA, "One.txt"), "first, edited in Word");
  await t.a.scan(); await t.sa.go();
  for (let i = 0; i < 40 && (await fs.readFile(path.join(t.dirB, "One.txt"), "utf8")) === "first"; i++) await sleep(100);
  assert.equal(await fs.readFile(path.join(t.dirB, "One.txt"), "utf8"), "first, edited in Word");
  assert.equal(byPath(t.b, "One.txt").by, "Studio Mac");
  const v = await t.b.versions(byPath(t.b, "One.txt").id);
  assert.equal(v.length, 2); assert.equal(str(await t.b.readVersion(byPath(t.b, "One.txt").id, v[1]!.hash)), "first");
  await t.stop();
});

test("a file from 2019 is from 2019 everywhere, and an edited one from when it was edited", async () => {
  const old = Date.UTC(2019, 4, 6), files = { "Letters/Old.txt": "2019", "New.txt": "new" }, dirs = [await fs.mkdtemp(path.join(tmp, "d-")), await fs.mkdtemp(path.join(tmp, "d-"))] as const; for (const [p, t] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dirs[0], p)), { recursive: true }); await fs.writeFile(path.join(dirs[0], p), t); }
  await fs.utimes(path.join(dirs[0], "Letters/Old.txt"), old / 1000, old / 1000);
  const a = await open(dirs[0], "Studio Mac"), sa = lately(new Sync(a, URL_, KEY)); await sa.start(); assert.equal(sa.status.state, "ok", sa.status.error); const b = await open(dirs[1], "Laptop", { id: a.id, name: a.name }), sb = lately(new Sync(b, URL_, KEY)); await sb.start(); assert.equal(sb.status.state, "ok", sb.status.error);
  const there = async () => { const r = await fetch(`${URL_}/api/w/${a.id}/changes?since=0`, { headers: { authorization: `Bearer ${KEY}` } }); return ((await r.json()) as { docs: { path: string; at: number }[] }).docs.find((d) => d.path === "Letters/Old.txt")!.at; }, dates = async () => [byPath(a, "Letters/Old.txt").at, await there(), byPath(b, "Letters/Old.txt").at];
  assert.deepEqual(await dates(), [old, old, old]); await b.scan(); await sb.go(); await a.scan(); await sa.go(); assert.deepEqual(await dates(), [old, old, old]);
  // Edited in another program, which gives the file a date of its own.
  const edit = Date.UTC(2023, 7, 9); await fs.writeFile(path.join(dirs[1], "Letters/Old.txt"), "2019, looked over in 2023"); await fs.utimes(path.join(dirs[1], "Letters/Old.txt"), edit / 1000, edit / 1000);
  await b.scan(); await sb.go(); await sa.go(); assert.deepEqual(await dates(), [edit, edit, edit]); assert.equal(await fs.readFile(path.join(dirs[0], "Letters/Old.txt"), "utf8"), "2019, looked over in 2023");
});

test("edits on both sides at once: both are kept, on both computers, with nothing lost", async () => {
  const t = await pair({ "One.txt": "first" });
  await fs.writeFile(path.join(t.dirA, "One.txt"), "from the studio"); await fs.writeFile(path.join(t.dirB, "One.txt"), "from the laptop");
  await t.settle();
  const [na, nb] = [await t.names(t.dirA), await t.names(t.dirB)];
  assert.deepEqual(na, nb); assert.equal(na.length, 2, na.join());
  const both = async (d: string, n: string[]) => (await Promise.all(n.map((f) => fs.readFile(path.join(d, f), "utf8")))).sort();
  assert.deepEqual(await both(t.dirA, na), ["from the laptop", "from the studio"]); assert.deepEqual(await both(t.dirB, nb), ["from the laptop", "from the studio"]);
  const copy = t.a.live().find((d) => d.path !== "One.txt")!, orig = byPath(t.a, "One.txt");
  assert.equal(copy.grp, orig.grp); assert.equal(copy.col, orig.col); assert.ok(copy.ord > orig.ord, "the copy stands under the original");
  await t.stop();
});

test("saving from the wall after the file changed underneath keeps both", async () => {
  const t = await pair({ "One.txt": "first" }), d = byPath(t.a, "One.txt"), base = (await t.a.read(d.id)).stamp;
  await fs.writeFile(path.join(t.dirA, "One.txt"), "changed by another program");
  const r = await t.a.write(d.id, text("typed on the wall"), base);
  assert.ok(r.copied); assert.equal(str((await t.a.read(r.id)).bytes), "typed on the wall"); assert.equal(str((await t.a.read(d.id)).bytes), "changed by another program");
  const ok = await t.a.write(r.id, text("typed on the wall, more"), r.stamp);
  assert.equal(ok.copied, undefined); assert.equal(t.a.docs.get(r.id)!.hash, await sha256(text("typed on the wall, more")));
  await t.stop();
});

test("a rename in Finder stays the same document everywhere", async () => {
  const t = await pair({ "One.txt": "first", "Two.txt": "second" }), id = byPath(t.a, "One.txt").id;
  await fs.mkdir(path.join(t.dirA, "Moved")); await fs.rename(path.join(t.dirA, "One.txt"), path.join(t.dirA, "Moved/Uno.txt"));
  await t.settle();
  assert.equal(byPath(t.a, "Moved/Uno.txt").id, id); assert.equal(byPath(t.b, "Moved/Uno.txt").id, id);
  assert.deepEqual(await t.names(t.dirB), ["Moved/Uno.txt", "Two.txt"]);
  await t.stop();
});

test("two files that are given one name on two computers get one name each, and it stays at that", async () => {
  // Whichever computer syncs first, and whichever of the two documents has the lower id.
  for (const turn of [0, 1]) for (const [mine, theirs] of [["One.txt", "Two.txt"], ["Two.txt", "One.txt"]] as const) {
    const t = await pair({ "One.txt": "first", "Two.txt": "second" }), sides = [[t.a, t.sa], [t.b, t.sb]] as const, order = turn ? [...sides].reverse() : sides;
    await fs.rename(path.join(t.dirA, mine), path.join(t.dirA, "Plan.txt")); await fs.rename(path.join(t.dirB, theirs), path.join(t.dirB, "Plan.txt"));
    for (const [f] of sides) { await f.scan(); await f.scan(); }
    for (let i = 0; i < 4; i++) for (const [f, s] of order) { await s.go(); await f.scan(); }
    const texts = async (d: string) => Promise.all((await t.names(d)).map(async (n) => `${n}: ${await fs.readFile(path.join(d, n), "utf8")}`)), here = await texts(t.dirA);
    assert.deepEqual(await t.names(t.dirA), ["Plan 2.txt", "Plan.txt"]); assert.deepEqual(await texts(t.dirB), here);
    const seq = t.a.link!.cursor; for (const [f, s] of order) { await s.go(); await f.scan(); await s.go(); }
    assert.equal(t.a.link!.cursor, seq, "nobody goes on renaming"); await t.stop();
  }
});

test("a delete stays on the computer it was made on, and an edit from elsewhere doesn't bring the file back", async () => {
  const t = await pair({ "One.txt": "first", "Two.txt": "second", "Three.txt": "third" });
  await t.a.remove([byPath(t.a, "One.txt").id, byPath(t.a, "Two.txt").id]);
  await fs.writeFile(path.join(t.dirB, "Two.txt"), "second, worked on");
  await t.b.scan(); await t.sa.go(); await t.sb.go(); await t.settle();
  assert.deepEqual(await t.names(t.dirB), ["One.txt", "Three.txt", "Two.txt"]); assert.deepEqual(await t.names(t.dirA), ["Three.txt"]);
  assert.equal((await fs.readdir(path.join(t.dirA, ".wall/trash"))).length, 2, "the deleted files are recoverable");
  assert.deepEqual(await t.sa.bring([...t.a.apart.keys()]), []); assert.deepEqual(await t.names(t.dirA), ["One.txt", "Three.txt", "Two.txt"]); assert.equal(await fs.readFile(path.join(t.dirA, "Two.txt"), "utf8"), "second, worked on");
  await t.stop();
});

test("a file that disappears for a moment, the way Word saves, is not a delete", async () => {
  const t = await pair({ "One.txt": "first" }), id = byPath(t.a, "One.txt").id;
  await fs.rename(path.join(t.dirA, "One.txt"), path.join(t.dirA, "~WRL0001.tmp")); await t.a.scan();
  assert.equal(byPath(t.a, "One.txt").id, id);
  await fs.writeFile(path.join(t.dirA, "One.txt"), "first, saved by Word"); await fs.rm(path.join(t.dirA, "~WRL0001.tmp")); await t.a.scan();
  assert.equal(byPath(t.a, "One.txt").id, id); assert.equal(byPath(t.a, "One.txt").lost, undefined);
  await t.stop();
});

test("when most of the folder vanishes at once, nothing is deleted elsewhere", async () => {
  const t = await pair(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`${i}.txt`, `text ${i}`])));
  let asked = 0; t.a.on((e) => { if (e.type === "vanished") asked = e.ids.length; });
  for (let i = 0; i < 11; i++) await fs.rm(path.join(t.dirA, `${i}.txt`));
  await t.a.scan(); for (const d of t.a.live()) if (d.lost) d.lost -= 10_000; await t.a.scan(); await t.sa.go(); await t.sb.go();
  assert.equal(asked, 11); assert.equal((await t.names(t.dirB)).length, 12);
  await t.stop();
});

test("moves made offline on both sides both land", async () => {
  const t = await pair({ "One.txt": "1", "Two.txt": "2", "Three.txt": "3" });
  const [a1, b2] = [byPath(t.a, "One.txt"), byPath(t.b, "Two.txt")];
  await t.a.patch([{ id: a1.id, rows: 2, ord: "Zz" }], []); await t.b.patch([{ id: b2.id, min: true, path: "Second.txt" }], []);
  await t.settle();
  for (const f of [t.a, t.b]) { assert.equal(f.docs.get(a1.id)!.rows, 2); assert.equal(f.docs.get(b2.id)!.min, true); assert.equal(f.docs.get(b2.id)!.path, "Second.txt"); }
  assert.deepEqual(await t.names(t.dirA), ["One.txt", "Second.txt", "Three.txt"]);
  await t.stop();
});

test("offline work waits, says so, and goes up later", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "o-")); await fs.writeFile(path.join(dir, "One.txt"), "first");
  const f = await open(dir, "Plane"), s = lately(new Sync(f, "http://127.0.0.1:9", KEY));
  await s.start(); assert.equal(s.status.state, "offline"); assert.equal(s.status.pending, 1); s.stop();
  const s2 = lately(new Sync(f, URL_, KEY)); await s2.start(); assert.equal(s2.status.state, "ok"); assert.equal(s2.status.pending, 0); s2.stop();
  const s3 = lately(new Sync(f, URL_, "wrong-key-wrong-key-wrong")); await s3.start(); assert.equal(s3.status.state, "refused"); s3.stop(); await f.close();
});

test("a wall reopened later remembers its layout and what it had synced", async () => {
  const t = await pair({ "One.txt": "first", "Two.txt": "second" }), id = byPath(t.a, "One.txt").id;
  await t.a.patch([{ id, rows: 3 }], []); await t.stop();
  const again = await open(t.dirA, "Studio Mac");
  assert.equal(again.docs.get(id)!.rows, 3); assert.equal(again.id, t.a.id); assert.ok(again.docs.get(id)!.cloud);
  await again.close();
});

test("what has been read here can be found in the cloud by someone who has none of the files", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "w-")), keeper = new SqliteKeeper(path.join(tmp, "app", "words.db")), ask = async (method: string, at: string, body?: unknown) => { const r = await fetch(`${URL_}/api/w/${p.id}${at}`, { method, headers: { authorization: `Bearer ${KEY}` }, ...(body ? { body: JSON.stringify(body) } : {}) }); return r.status === 204 ? null : r.json(); };
  await fs.writeFile(path.join(dir, "Birds.md"), "# Birds\n\nA cormorant, then another Cormorant."); await fs.writeFile(path.join(dir, "Fish.txt"), "Herring only."); await fs.writeFile(path.join(dir, "漁.txt"), "港の古い帳簿");
  const p = await Place.open(new LocalDisk(dir), { device: "Studio Mac", name: "Words", keeper, watch: false }); lately(p); await p.scan();
  const read = async () => { for (const d of p.live()) keeper.keepSkims([{ id: d.id, stamp: d.stamp, skim: await skim(d.path, (await p.read(d.id)).bytes) }], HOW); };
  await read();
  const s = lately(new Sync(p, URL_, KEY, (id) => keeper.skimOf(id))); await s.start(); assert.equal(s.status.state, "ok", s.status.error);
  const said = async (q: string) => ((await ask("POST", "/find", { q, parts: [] })) as Answer).best.map(({ id, n }) => ({ id, n }));
  const birds = byPath(p, "Birds.md"), fish = byPath(p, "Fish.txt");
  assert.deepEqual(await said("cormorant"), [{ id: birds.id, n: 2 }]); assert.deepEqual(await said("herr"), [{ id: fish.id, n: 1 }]); assert.deepEqual(await said("/cormorants?,/i"), [{ id: birds.id, n: 1 }], "a pattern too"); assert.deepEqual(await said("古い"), [{ id: byPath(p, "漁.txt").id, n: 1 }]);
  const looks = (await ask("POST", "/looks", [birds.id, "nobody"])) as { id: string; look: string }[]; assert.equal(looks.length, 1); assert.ok(looks[0]!.look.length > 4);
  assert.deepEqual(await ask("GET", "/skims"), [], "everything has been read");
  // A change goes up first. Until someone has read it, nobody claims to know what is in it.
  await fs.writeFile(path.join(dir, "Fish.txt"), "Now with a cormorant."); await p.scan(); await s.go(); assert.deepEqual(await ask("GET", "/skims"), [fish.id]);
  await read(); s.learned([fish.id]); await s.go(); assert.equal((await said("cormorant")).length, 2); assert.deepEqual(await said("herring"), []);
  await fs.rm(path.join(dir, "Birds.md")); await p.scan(); for (const d of p.live()) if (d.lost) d.lost -= 10_000; await p.scan(); await s.go(); assert.deepEqual((await said("another")).map((d) => d.id), [birds.id], "deleted here, and still in the cloud"); assert.deepEqual(await s.deleteThere([birds.id], true), []); assert.deepEqual((await said("another")).map((d) => d.id), [], "what is deleted there can't be found there any more");
  s.stop(); await p.close();
});
