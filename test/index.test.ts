// The index that makes a wall the same on every computer that opens the folder.
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import test, { after, before } from "node:test";
import { LocalDisk } from "../desktop/disk.ts";
import { inTurn, Place } from "../shared/place.ts";
import { depthFor, pieceOf } from "../shared/pieces.ts";

let tmp = "", n = 0; const opened: Place[] = [];
before(async () => { tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "wi-"))); });
after(async () => { for (const p of opened) await p.close().catch(() => {}); await fs.rm(tmp, { recursive: true, force: true }); });
async function folder(files: Record<string, string>) { const dir = path.join(tmp, `f${++n}`); await fs.mkdir(dir); await add(dir, files); return dir; }
async function add(dir: string, files: Record<string, string>) { for (const [f, t] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true }); await fs.writeFile(path.join(dir, f), t); } }
const open = async (dir: string, device: string) => { const p = await Place.open(new LocalDisk(dir), { device, deviceId: device.toLowerCase(), name: "Box", watch: false }); opened.push(p); await p.scan(); return p; };
const share = (p: Place) => (p as unknown as { share(): Promise<void> }).share();
/** Everything a person can see of where things hang. */
const see = (p: Place) => JSON.stringify([p.live().map((d) => [d.id, d.path, d.grp, d.col, d.ord, d.rows]).sort(), [...p.groups.values()].filter((g) => !g.gone).map((g) => [g.id, g.name, g.x, g.y]).sort()]);
const many = (k: number, dir = (i: number) => `F${i % 7}`) => Object.fromEntries(Array.from({ length: k }, (_, i) => [`${dir(i)}/${i}.md`, `t${i}`]));
const notes = async (dir: string) => new Map(await Promise.all((await fs.readdir(path.join(dir, ".wall/layout"))).sort().map(async (f) => [f, (await fs.stat(path.join(dir, ".wall/layout", f))).mtimeMs] as const)));

test("a computer that opens the folder for the first time shows the same wall, also where nobody moved anything", async () => {
  const dir = await folder(many(30)), a = await open(dir, "Studio");
  // Files that came one after the other hang in another order than if they had all been there at once.
  const later: Record<string, string>[] = [{ "F2/zz.md": "z", "New/one.md": "1" }, { "F2/aa.md": "a" }, { "Other/x.md": "x", "New/a.md": "2" }]; for (const more of later) { await add(dir, more); await a.scan(); }
  await a.patch([{ id: a.at("F1/1.md")!.id, rows: 9 }], [{ id: a.at("F3/3.md")!.grp, x: 400, y: 70 }]); await share(a);
  const b = await open(dir, "Laptop"); assert.equal(see(b), see(a));
  // And it stays the same when it is opened again, and when the first one hears from it.
  await share(b); await a.scan(); assert.equal(see(a), see(b)); await b.scan(); assert.equal(see(b), see(a));
});

/** A folder that Studio has arranged: a group with a name, a larger window, an earlier version. */
async function arranged() {
  const dir = await folder(many(12, () => "Notes")), a = await open(dir, "Studio"), d = a.at("Notes/3.md")!; await a.patch([{ id: d.id, rows: 9 }], [{ id: d.grp, name: "My own name", x: 77, y: 55 }]);
  await a.write(d.id, new TextEncoder().encode("second"), d.stamp); await share(a); await a.close();
  const tag = path.join(dir, ".wall/place.json"), id = a.id;
  const view = async (p: Place) => { const q = p.at("Notes/3.md")!, g = p.groups.get(q.grp)!; return [p.id === id, g.name, g.x, q.rows, (await p.versions(q.id)).length]; };
  return { dir, tag, id, view, pieces: async (fn: (s: Record<string, unknown>) => void) => { const f = path.join(dir, ".wall/layout/studio.json"), s = JSON.parse(await fs.readFile(f, "utf8")) as Record<string, unknown>; fn(s); await fs.writeFile(f, JSON.stringify(s)); }, tagIs: async () => (JSON.parse(await fs.readFile(tag, "utf8")) as { id: string }).id };
}
const all = [true, "My own name", 77, 9, 2];

test("the name tag of a storage is never replaced because it couldn't be read, and what hangs in it is found again", async () => {
  // Lost, but every piece of the index says where it belongs.
  const w = await arranged(); await fs.rm(w.tag); assert.deepEqual(await w.view(await open(w.dir, "Laptop")), all);
  // An index from before that said nothing, and a tag that is late, torn, or can't be read.
  for (const how of ["not here", "a stand-in", "half of it", "an error"]) {
    const v = await arranged(), whole = await fs.readFile(v.tag); await v.pieces((s) => { delete s.place; });
    if (how === "a stand-in") await fs.rename(v.tag, path.join(v.dir, ".wall/.place.json.icloud")); else if (how === "half of it") await fs.writeFile(v.tag, whole.subarray(0, 9)); else if (how === "not here") await fs.rm(v.tag);
    const disk = new LocalDisk(v.dir), read = disk.notes.read; let broken = how === "an error"; disk.notes.read = async (name, at) => { if (broken && name === "place.json") throw Object.assign(new Error("EIO: i/o error"), { code: "EIO" }); return read(name, at); };
    const p = await Place.open(disk, { device: "Laptop", deviceId: "laptop", name: "Box", watch: false }), told: string[] = [], rows = new Map<string, boolean>(); opened.push(p); p.on((e) => { if (e.type === "notice" || e.type === "settled") told.push(e.type); if (e.type === "rows") for (const d of e.docs) rows.set(d.id, !d.gone); }); await p.scan();
    assert.equal(p.docs.size, 12, how); assert.ok(p.unsure, how); await p.scan(); assert.deepEqual(told, ["notice"], how);
    // What happens in the meantime stays: a window that was moved, and what was saved in a file.
    const early = p.at("Notes/5.md")!, was = early.id; await p.patch([{ id: was, rows: 4 }], []); await p.write(was, new TextEncoder().encode("early"), early.stamp); await share(p); assert.deepEqual([...(await notes(v.dir)).keys()], ["studio.json"], how);
    if (how === "a stand-in") await fs.rm(path.join(v.dir, ".wall/.place.json.icloud")); broken = false; await fs.writeFile(v.tag, whole);
    await p.scan(); assert.deepEqual(await v.view(p), all, how); assert.equal(await v.tagIs(), v.id); assert.deepEqual(told, ["notice", "settled"]); assert.equal(p.unsure, 0);
    const now = p.at("Notes/5.md")!; assert.equal(now.rows, 4); assert.equal(p.docs.size, 12); assert.equal((await p.versions(now.id)).length, 2); assert.deepEqual([...rows].filter(([, on]) => on).map(([id]) => id).sort(), p.live().map((d) => d.id).sort(), "nothing is left on the wall twice");
    // Somebody who was writing in it at that moment goes on in the same document.
    assert.equal((await p.write(was, new TextEncoder().encode("later"), now.stamp)).copied, undefined); assert.equal(p.docs.size, 12); assert.equal(await fs.readFile(path.join(v.dir, "Notes/5.md"), "utf8"), "later"); await share(p); assert.deepEqual([...(await notes(v.dir)).keys()], ["laptop.json", "studio.json"]);
    assert.deepEqual(await v.view(await open(v.dir, "Third")), all, how);
  }
});

test("a storage nobody has arranged gets a name tag, one after a day without an answer as well, and two at once agree", async () => {
  const dir = await folder(many(3)), [a, b] = await Promise.all([Place.open(new LocalDisk(dir), { device: "A", deviceId: "aaaaaaaa", name: "Box", watch: false }), Place.open(new LocalDisk(dir), { device: "B", deviceId: "bbbbbbbb", name: "Box", watch: false })]); opened.push(a, b); assert.equal(a.id, b.id); assert.equal(a.unsure + b.unsure, 0);
  const v = await arranged(); await v.pieces((s) => { delete s.place; }); await fs.rm(v.tag); const p = await open(v.dir, "Laptop"); assert.ok(p.unsure); p.unsure = Date.now() - 25 * 3_600_000; await p.scan(); assert.equal(p.unsure, 0); assert.equal(await v.tagIs(), p.id); assert.equal(p.docs.size, 12);
  // A wall from the cloud is only brought down where nothing hangs yet.
  await assert.rejects(Place.open(new LocalDisk(v.dir), { device: "C", name: "Box", watch: false, wall: { id: "fromthecloud", name: "Cloud" } }), /belongs to another wall/); assert.equal(await v.tagIs(), p.id);
  const empty = await folder({}), e = await open(empty, "Laptop"); await share(e); const c = await Place.open(new LocalDisk(empty), { device: "Laptop", deviceId: "laptop", name: "Box", watch: false, wall: { id: "fromthecloud", name: "Cloud" } }); opened.push(c); assert.equal((JSON.parse(await fs.readFile(path.join(empty, ".wall/place.json"), "utf8")) as { id: string }).id, "fromthecloud");
});

test("moving one window on a large wall writes one small file", async () => {
  assert.deepEqual([4000, 4001, 64_001].map(depthFor), [0, 1, 2]); const per = new Map<number, number>(); for (let i = 0; i < 64_000; i++) { const k = pieceOf(`id${i}`, 1); per.set(k, (per.get(k) ?? 0) + 1); } assert.equal(per.size, 16); assert.ok(Math.max(...per.values()) < 5000, "even pieces");
  const dir = await folder(many(4100, (i) => `F${i % 41}`)), a = await open(dir, "Studio"); await share(a); const was = await notes(dir); assert.equal(was.size, 17); await new Promise((r) => setTimeout(r, 20));
  await a.patch([{ id: a.at("F1/1.md")!.id, rows: 7 }], []); await share(a); const now = await notes(dir); assert.deepEqual([...now].filter(([f, t]) => was.get(f) !== t).length, 1); assert.deepEqual([...now.keys()], [...was.keys()]);
  const b = await open(dir, "Laptop"); assert.equal(see(b), see(a)); assert.equal(b.at("F1/1.md")!.rows, 7);
});

test("an index from version 0.2.1 is read, and replaced once the wall outgrows one file", async () => {
  const dir = await folder(many(20)), a = await open(dir, "Studio"), d = a.at("F1/1.md")!, g = a.groups.get(d.grp)!;
  await add(dir, { ".wall/layout/old.json": JSON.stringify({ format: 1, device: "Old", docs: [[d.id, d.path, d.grp, d.col, d.ord, 8, 0, 0, 5, null]], groups: [[g.id, g.name, 90, 80, 5, 0, null, null]] }) });
  await a.scan(); assert.equal(a.at("F1/1.md")!.rows, 8); assert.equal(a.groups.get(d.grp)!.x, 90);
  await share(a); assert.deepEqual([...(await notes(dir)).keys()], ["old.json", "studio.json"]); await add(dir, many(4200)); await a.scan(); await share(a); const names = [...(await notes(dir)).keys()]; assert.ok(!names.includes("studio.json") && names.includes("old.json") && names.includes("studio~groups.json")); assert.equal(names.length, 18);
});

test("a computer whose files are still on their way says nothing against the others' groups", async () => {
  const dir = await folder(many(40)), a = await open(dir, "Studio"); await a.patch([], [...a.groups.values()].map((g, i) => ({ id: g.id, x: i * 50, y: 3 }))); await share(a); const want = see(a);
  const half = await folder({}); await fs.cp(path.join(dir, ".wall"), path.join(half, ".wall"), { recursive: true }); await add(half, { "F1/1.md": "t1" });
  const b = await open(half, "Laptop"); await share(b); await fs.cp(path.join(half, ".wall/layout"), path.join(dir, ".wall/layout"), { recursive: true }); await a.scan(); assert.equal(see(a), want);
  await fs.cp(dir, half, { recursive: true, preserveTimestamps: true }); await b.scan(); await share(a); await fs.cp(path.join(dir, ".wall/layout"), path.join(half, ".wall/layout"), { recursive: true }); await b.scan();
  assert.deepEqual([...b.groups.values()].filter((g) => !g.gone).map((g) => [g.x, g.y]).sort(), [...a.groups.values()].filter((g) => !g.gone).map((g) => [g.x, g.y]).sort());
});

test("two computers that each opened it on their own settle on one id for each file", async () => {
  const dir = await folder({ "a.md": "A", "b.md": "B" }), a = await open(dir, "Studio"), b = await open(dir, "Laptop"), names = (p: Place) => p.live().map((d) => [d.path, d.id]).sort();
  for (const [p, id] of [[a, "zz1"], [b, "aa1"]] as const) { const d = p.at("a.md")!, q = p as unknown as { dropRow(d: object): void }; q.dropRow(d); p.add({ ...d, id }); } // as if place.json hadn't been shared yet
  for (let i = 0; i < 4; i++) { await share(a); await share(b); await a.scan(); await b.scan(); }
  assert.deepEqual(names(a), names(b)); assert.equal(a.at("a.md")!.id, "aa1"); assert.equal(a.live().length, 2);
});

test("above four thousand files, a window in a new group is found although the groups were heard first", async () => {
  const who = { id: "personann", name: "Ann" }, come = async (dir: string, device: string) => { const p = await Place.open(new LocalDisk(dir), { device, deviceId: device.toLowerCase(), who, name: "Box", watch: false }); opened.push(p); await p.scan(); return p; };
  const dir = await folder(many(4100, (i) => `F${i % 41}`)), a = await come(dir, "Studio"); await share(a); const b = await come(dir, "Laptop"), layout = path.join(dir, ".wall/layout"), d = a.at("F1/1.md")!, was = await notes(dir);
  await a.patch([{ id: d.id, grp: "agroupofitsown1", col: "a0", ord: "a0" }], [{ id: "agroupofitsown1", name: "Its own", x: 900, y: 900 }]); await share(a);
  // The files travel one by one.
  const now = await notes(dir), piece = [...now].filter(([f, t]) => was.get(f) !== t && !f.endsWith("~groups.json")).map(([f]) => f); assert.equal(piece.length, 1); const at = path.join(layout, piece[0]!), text = await fs.readFile(at); await fs.rm(at); await b.scan(); assert.notEqual(b.docs.get(d.id)!.grp, "agroupofitsown1");
  await fs.writeFile(at, text); await b.scan(); assert.equal(b.docs.get(d.id)!.grp, "agroupofitsown1"); assert.equal(b.groups.get("agroupofitsown1")!.x, 900);
});

test("new names go in an order that never needs a name before it is free", () => {
  for (let round = 0; round < 500; round++) {
    const k = 12, at = Array.from({ length: k }, (_, i) => `n${i}`), to = [...at, "x1", "x2", "x3"].sort(() => Math.random() - 0.5).slice(0, k), list = at.map((_, i) => ({ id: String(i), path: to[i]! })), out = inTurn(list, (id) => at[+id]); assert.equal(new Set(out).size, k);
    const held = new Map(at.map((p, i) => [p, String(i)])); let stuck = 0; for (const m of out) { const has = held.get(m.path); if (has && has !== m.id) { stuck++; continue; } held.delete(at[+m.id]!); held.set(m.path, m.id); }
    // What is left over is nothing but rings.
    const left = list.filter((m) => held.get(m.path) !== m.id); assert.equal(left.length, stuck); for (const m of left) { let q = m, steps = 0; do { q = list[at.indexOf(q.path)]!; steps++; } while (q && !left.includes(q) && steps < k); assert.ok(q); }
  }
});
