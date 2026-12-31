// Shared views: the file, two people changing it at once, and what somebody sees who can't open everything in it.
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import test, { after, before } from "node:test";
import { LocalDisk } from "../desktop/disk.ts";
import { Hub } from "../shared/hub.ts";
import { Place } from "../shared/place.ts";
import type { Doc } from "../shared/types.ts";
import { addTo, hanging, keyIn, LARGEST_VIEW, lay, makeView, mergeViews, newView, readView, type Shared, wayTo, writeView } from "../shared/views.ts";
import { SharedStore, type Under } from "../src/stores/shared.ts";
import type { Store, StoreEvent } from "../src/stores/store.ts";

const skip = (process.getuid?.() === 0 || process.platform === "win32") && "this account can open everything", str = (b: Uint8Array) => new TextDecoder().decode(b), bytes = (s: string) => new TextEncoder().encode(s), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let tmp = "", n = 0;
const places: Place[] = [];
before(async () => { tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "wall-views-"))); });
const open = async (dir: string): Promise<void> => { await fs.chmod(dir, 0o755).catch(() => {}); for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) if (e.isDirectory()) await open(path.join(dir, e.name)); };
after(async () => { for (const p of places) await p.close().catch(() => {}); await open(tmp); await fs.rm(tmp, { recursive: true, force: true }); });

const FILES = { "Plan.md": "plan", "Legal/Offer Meyer.md": "offer", "Legal/Drafts/Lease.md": "lease", "Payroll/Salaries.md": "Mira 91000", "Payroll/Bonus round.md": "Joss" };
const folder = async (files: Record<string, string> = FILES) => { const dir = path.join(tmp, String(++n)); for (const [p, t] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true }); await fs.writeFile(path.join(dir, p), t); } return dir; };
/** Somebody with a folder on their wall, the way the app has it: the storage, the wall over it, and what the wall hears. */
async function come(dir: string, who: string) {
  const heard: StoreEvent[] = [], docs = new Map<string, Doc>(), fns = new Set<(e: StoreEvent) => void>(), hub = new Hub((e) => { if (e.type === "rows") for (const d of e.docs) if (d.gone) docs.delete(d.id); else docs.set(d.id, d); heard.push(e as StoreEvent); for (const f of [...fns]) f(e as StoreEvent); });
  const place = await Place.open(new LocalDisk(dir), { device: `${who}'s Mac`, deviceId: who.toLowerCase(), who: { id: `person${who.toLowerCase()}`, name: who }, name: path.basename(dir), watch: false });
  places.push(place); hub.add(place, "folder", dir, { x: 0, y: 0 }); await place.scan();
  if (place.others.length) await place.settle(null);
  const base = { kind: "web", on: (f: (e: StoreEvent) => void) => { fns.add(f); return () => fns.delete(f); }, read: (id: string) => hub.read(id), write: (id: string, b: Uint8Array, s: string) => hub.write(id, b, s), create: (p: string, b: Uint8Array, _s: null, part?: string) => hub.create(p, b, null, part), patch: (d: never[], g: never[]) => hub.patch(d, g), remove: (ids: string[]) => hub.remove(ids) } as unknown as Store;
  const under: Under = { id: "wall", name: "wall", parts: new Map(), docs, syncs: new Map() }, at = (p: string) => { const d = [...docs.values()].find((q) => q.path === p); assert.ok(d, `${who} has ${p}`); return d; };
  return { place, hub, base, under, docs, at, part: place.id, look: async (p: string, o = {}) => { const s = await SharedStore.open(base, under, at(p), o); return s; } };
}
type Somebody = Awaited<ReturnType<typeof come>>;
const make = (p: Somebody, name: string, dir: string, paths: string[], names = false) => { const v = lay(newView("", {}), paths.map((q) => p.at(q))); return makeView(p.base, { name, head: { by: "Ann", note: "For Tuesday", names }, ...v, dir, part: p.part, docOf: (id) => p.docs.get(id) }); };
const seen = (s: SharedStore) => s.info().docs.map((d) => (d.shut ? `(${d.path})` : d.path)).sort();

test("the way from a view to a document is the same for everybody who has both", () => {
  assert.equal(wayTo("", "Plan.md"), "Plan.md"); assert.equal(wayTo("Legal", "Legal/Offer.md"), "Offer.md"); assert.equal(wayTo("Legal", "Legal/Drafts/Lease.md"), "Drafts/Lease.md");
  assert.equal(wayTo("Legal/Drafts", "Payroll/a.md"), "../../Payroll/a.md"); assert.equal(wayTo("Legal", "Legalese/a.md"), "../Legalese/a.md"); assert.equal(wayTo("A", "A"), "../A");
  const top = { part: "one", path: "Company/Legal/Board.wall" }, sub = { part: "two", path: "Board.wall" };
  assert.equal(keyIn("v", top, { part: "one", path: "Company/Legal/Drafts/Ü.md" }), keyIn("v", sub, { part: "two", path: "Drafts/U\u0308.md" }), "also if the letters are put together another way");
  assert.notEqual(keyIn("v", top, { part: "one", path: "a.md" }), keyIn("w", top, { part: "one", path: "a.md" }), "another view calls it something else");
});

test("a view file from somebody else can't bring in anything that isn't a view", () => {
  for (const bad of ["", "null", "[]", "{", '{"format":1}', '{"format":2,"id":"abcdefghijkl","docs":[],"groups":[]}', '{"format":1,"id":"../../x","docs":[],"groups":[]}', '{"format":1,"id":"abcdefghijkl","docs":{},"groups":[]}']) assert.equal(readView(bytes(bad)), null, bad);
  assert.equal(readView(new Uint8Array(LARGEST_VIEW + 1)), null);
  const v = readView(bytes(JSON.stringify({ format: 1, id: "abcdefghijkl", note: `a\u202eb\u0000${"x".repeat(9000)}`, by: "<b>Ann</b>\nBen", lt: 9e99, names: "yes", rule: "rm -rf /", docs: [["abcdefghijk1", "k/", "../g", "<", 5, -4, 1, 1, 1e99, "javascript:alert(1)", { a: 1 }, 0], ["no id"], 7, null, ["abcdefghijk2", "", "abcdefghijkg", "a0", "a0", 1e9, 0, 0, "x", null, "Name\u202e", 0], ["__proto__", "", "", "", "", 1]], groups: [["abcdefghijkg", "G\ng", "NaN", 1e300, 1, 0, "url(javascript:x)", "like abcdef"], ["constructor"]] })))!;
  assert.ok(v); assert.equal(v.note.length, 2000); assert.doesNotMatch(v.note, /[\u0000\u202e]/); assert.equal(v.by, "<b>Ann</b> Ben", "text, which is only ever shown as text"); assert.equal(v.rule, ""); assert.equal(v.names, false); assert.ok(v.lt < Date.now() + 2 * 86_400_000);
  assert.deepEqual([...v.docs.keys()], ["abcdefghijk1", "abcdefghijk2"]); const [a, b] = [...v.docs.values()]; assert.equal(a!.key, ""); assert.equal(a!.col, "a0"); assert.equal(a!.rows, 1); assert.equal(a!.shape, ""); assert.equal(a!.name, ""); assert.ok(Number.isSafeInteger(b!.rows)); assert.ok(b!.rows < 1e7); assert.doesNotMatch(b!.name, /\u202e/);
  const [g] = [...v.groups.values()]; assert.equal(g!.name, "G g"); assert.ok(Number.isFinite(g!.x) && Number.isFinite(g!.y)); assert.doesNotMatch(g!.set, /javascript/);
  v.groups.delete("constructor"); v.names = true; assert.deepEqual(readView(writeView(v)), v, "what is written can be read again, and is the same");
});

test("two people change a view at once, and both changes are in it", () => {
  const at = (id: string, lt: number, o = {}) => ({ id, key: "", grp: "grpaaaaaaaaa", col: "a0", ord: "a0", rows: 4, fit: false, min: false, shape: "", name: "", gone: false, lt, ...o }), v = (docs: ReturnType<typeof at>[], o = {}): Shared => ({ ...newView("abcdefghijkl", {}), docs: new Map(docs.map((d) => [d.id, d])), ...o });
  const ann = v([at("one", 5, { col: "a5" }), at("two", 1), at("three", 1)], { note: "old", lt: 3 }), ben = v([at("one", 2), at("two", 7, { gone: true }), at("three", 1), at("four", 6)], { note: "new", lt: 4 });
  for (const m of [mergeViews(ann, ben), mergeViews(ben, ann)]) { assert.equal(m.docs.get("one")!.col, "a5"); assert.equal(m.docs.get("two")!.gone, true); assert.ok(m.docs.has("four")); assert.equal(m.note, "new"); assert.equal(hanging(m), 3); }
});

test("whoever opened only a part of the folder finds the same documents in a view", async () => {
  const dir = await folder(), ann = await come(dir, "Ann"); await make(ann, "Offers", "Legal", ["Legal/Offer Meyer.md", "Legal/Drafts/Lease.md", "Plan.md"]);
  const ben = await come(path.join(dir, "Legal"), "Ben"), s = await ben.look("Offers.wall");
  assert.deepEqual(seen(s), ["()", "Drafts/Lease.md", "Offer Meyer.md"], "the one above that folder is an empty place without a name"); assert.equal(s.shut, 1); assert.equal(s.name, "Offers"); assert.equal(s.v.by, "Ann");
  await assert.rejects(s.read(s.info().docs.find((d) => d.shut)!.id), /can’t open this one/);
  // Renamed while Ann has the view open: the next time it is saved, the way to it is written down again.
  const a = await ann.look("Legal/Offers.wall", { free: () => true }); await ann.hub.patch([{ id: ann.at("Legal/Drafts/Lease.md").id, path: "Legal/Drafts/Lease 2026.md" }], []);
  a.say({ note: "changed" }); await a.keep(); a.stop(); s.stop(); await ben.place.scan();
  const t = await ben.look("Offers.wall"); assert.deepEqual(seen(t), ["()", "Drafts/Lease 2026.md", "Offer Meyer.md"]); t.stop();
});

test("a view tells no names of closed documents, unless its maker wrote them in", { skip }, async () => {
  const dir = await folder(), ann = await come(dir, "Ann"), all = ["Plan.md", "Payroll/Salaries.md", "Payroll/Bonus round.md"]; await make(ann, "Board", "", all); await make(ann, "Named", "", all, true);
  assert.doesNotMatch(await fs.readFile(path.join(dir, "Board.wall"), "utf8"), /Salaries|Bonus|Payroll|Plan/); assert.match(await fs.readFile(path.join(dir, "Named.wall"), "utf8"), /Salaries/);
  await fs.chmod(path.join(dir, "Payroll"), 0o000);
  const ben = await come(dir, "Ben"), s = await ben.look("Board.wall"); assert.deepEqual(seen(s), ["()", "()", "Plan.md"]); assert.equal(s.shut, 2); s.stop();
  const q = await ben.look("Named.wall"); assert.deepEqual(seen(q), ["(Bonus round)", "(Salaries)", "Plan.md"]);
  // Access is given: the outlines become documents, in their places.
  const was = q.info().docs.find((d) => d.path === "Salaries")!; await fs.chmod(path.join(dir, "Payroll"), 0o755); await ben.place.scan(); const now = q.info().docs.find((d) => d.path === "Payroll/Salaries.md")!; assert.ok(now); assert.deepEqual([now.grp, now.col, now.ord], [was.grp, was.col, was.ord]); assert.equal(q.shut, 0); q.stop();
});

test("what somebody else moves in a view is theirs until they save it for everyone", async () => {
  const dir = await folder(), ann = await come(dir, "Ann"); await make(ann, "Board", "", ["Plan.md", "Legal/Offer Meyer.md"]);
  const ben = await come(dir, "Ben"), s = await ben.look("Board.wall"), file = path.join(dir, "Board.wall"), first = await fs.readFile(file, "utf8"), id = ben.at("Plan.md").id;
  await s.patch([{ id, rows: 9 }], []); await wait(900); assert.equal(await fs.readFile(file, "utf8"), first); assert.equal(s.changed, true); assert.equal(s.info().docs.find((d) => d.id === id)!.rows, 9); s.stop();
  // Coming back to it, the changes are there again.
  const again = await ben.look("Board.wall", { mine: s.v }); assert.equal(again.info().docs.find((d) => d.id === id)!.rows, 9); assert.equal(again.changed, true);
  // Meanwhile Ann takes the other one out. Then Ben saves, and both are in it.
  const a = await ann.look("Board.wall", { free: () => true }); await a.remove([ann.at("Legal/Offer Meyer.md").id]); await a.keep(); a.stop(); assert.ok(await fs.stat(path.join(dir, "Legal/Offer Meyer.md")), "the file itself stays");
  await ben.place.scan(); await again.share(); assert.equal(again.changed, false); assert.equal(again.keeping, "kept"); const v = readView(await fs.readFile(file))!; assert.equal(hanging(v), 1); assert.equal([...v.docs.values()].find((d) => !d.gone)!.rows, 9);
  await again.patch([{ id, rows: 3 }], []); await again.keep(); assert.equal([...readView(await fs.readFile(file))!.docs.values()].find((d) => !d.gone)!.rows, 3, "from then on it goes to everybody"); again.stop();
  const c = await ben.look("Board.wall"); await c.patch([{ id, rows: 7 }], []); await c.drop(); assert.equal(c.info().docs.find((d) => d.id === id)!.rows, 3, "or it can be forgotten"); assert.equal(c.changed, false); c.stop();
});

test("somebody who may only read a view can move things in it, and it stays as it is for the others", { skip }, async () => {
  const dir = await folder(), ann = await come(dir, "Ann"); await make(ann, "Board", "Legal", ["Legal/Offer Meyer.md"]); const ben = await come(dir, "Ben"), file = path.join(dir, "Legal/Board.wall"), first = await fs.readFile(file, "utf8"); await fs.chmod(file, 0o444);
  const s = await ben.look("Legal/Board.wall"); await s.patch([{ id: ben.at("Legal/Offer Meyer.md").id, rows: 9 }], []); await s.share(); assert.equal(s.keeping, "here"); assert.match(s.why, /isn't allowed/); assert.equal(s.info().docs[0]!.rows, 9); assert.equal(await fs.readFile(file, "utf8"), first); s.stop();
});

test("documents are added once, and a view with a rule takes in what fits", async () => {
  const dir = await folder(), ann = await come(dir, "Ann"); await make(ann, "Board", "", ["Plan.md"]); const add = () => addTo(ann.base, ann.at("Board.wall"), [ann.at("Plan.md"), ann.at("Legal/Offer Meyer.md")]);
  assert.equal(await add(), 1); await ann.place.scan(); assert.equal(await add(), 0); const s = await ann.look("Board.wall"); assert.deepEqual(seen(s), ["Legal/Offer Meyer.md", "Plan.md"]); s.stop();
  await makeView(ann.base, { name: "All of Legal", head: { rule: "in Legal" }, docs: [], groups: [], dir: "", part: ann.part, docOf: () => undefined }); const r = await ann.look("All of Legal.wall"); assert.deepEqual(seen(r), ["Legal/Drafts/Lease.md", "Legal/Offer Meyer.md"]);
  await fs.writeFile(path.join(dir, "Legal/New one.md"), "new"); await ann.place.scan(); await wait(900); assert.ok(seen(r).includes("Legal/New one.md")); assert.ok(!seen(r).some((p) => p.endsWith(".wall"))); r.stop();
});
