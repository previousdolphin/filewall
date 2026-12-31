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

test("new names go in an order that never needs a name before it is free", () => {
  for (let round = 0; round < 500; round++) {
    const k = 12, at = Array.from({ length: k }, (_, i) => `n${i}`), to = [...at, "x1", "x2", "x3"].sort(() => Math.random() - 0.5).slice(0, k), list = at.map((_, i) => ({ id: String(i), path: to[i]! })), out = inTurn(list, (id) => at[+id]); assert.equal(new Set(out).size, k);
    const held = new Map(at.map((p, i) => [p, String(i)])); let stuck = 0; for (const m of out) { const has = held.get(m.path); if (has && has !== m.id) { stuck++; continue; } held.delete(at[+m.id]!); held.set(m.path, m.id); }
    // What is left over is nothing but rings.
    const left = list.filter((m) => held.get(m.path) !== m.id); assert.equal(left.length, stuck); for (const m of left) { let q = m, steps = 0; do { q = list[at.indexOf(q.path)]!; steps++; } while (q && !left.includes(q) && steps < k); assert.ok(q); }
  }
});
