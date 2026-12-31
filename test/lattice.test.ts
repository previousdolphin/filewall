import test from "node:test";
import assert from "node:assert/strict";
import { idOf } from "../shared/disk.ts";
import { applyDrop, arrange, dropAt, Lattice, PAGE_W, CELL_H, ROW, UNIT, roomFor, type Patch, type Rect } from "../shared/lattice.ts";
import type { Doc, Group } from "../shared/types.ts";
import { cleanPath, copyPath, freePath, byName } from "../shared/paths.ts";

let n = 0; const id = () => `i${n++}`;
let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const one = () => 1;

/** A wall as the app holds it: rows, and the lattice that is kept in step with them. */
function wall(paths: string[], pages: (id: string) => number = one) {
  const files = paths.map((path) => ({ id: id(), path })), a = arrange(files, "Book", (d) => idOf(`${files[0]!.id}${d}`)), l = new Lattice(pages);
  const docs = new Map<string, Doc>(files.map((f) => [f.id, { ...f, ...a.places.get(f.id)!, lt: 1, stamp: "h", hash: "h", size: 1, rev: 0, by: "", at: 0, gone: false }])), groups = new Map<string, Group>(a.groups.map(({ w: _w, h: _h, ...g }) => [g.id, { ...g, lt: 1, gone: false }]));
  for (const g of groups.values()) l.setGroup(g);
  for (const d of docs.values()) l.setDoc(d);
  l.update();
  const doc = (d: Doc) => { docs.set(d.id, d); l.setDoc(d); }, group = (g: Group) => { groups.set(g.id, g); l.setGroup(g); };
  const apply = (p: Patch, lt = 2) => { for (const q of p.docs) doc({ ...docs.get(q.id)!, ...q }); for (const q of p.groups) group({ name: "", x: 0, y: 0, gone: false, ...groups.get(q.id), ...q, lt }); l.update(); };
  const put = (g: string, x: number, y: number, lt: number) => { group({ ...groups.get(g)!, x, y, lt: Infinity }); l.update(); for (const r of l.makeRoom(g)) group({ ...groups.get(r.id)!, ...r, lt }); group({ ...groups.get(g)!, lt }); l.update(); };
  const rects = () => [...docs.keys()].map((k) => ({ id: k, rect: l.rect(k)! }));
  return { docs, groups, l, files, plan: a, doc, group, apply, put, rects, named: (name: string) => l.bodies.find((b) => b.name === name)! };
}
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function noOverlap(w: { rects(): { id: string; rect: Rect }[] }) {
  // Sorted by their left edge, so only near neighbours have to be compared.
  const r = w.rects().sort((a, b) => a.rect.x - b.rect.x);
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length && r[j]!.rect.x < r[i]!.rect.x + r[i]!.rect.w; j++) assert.ok(!overlap(r[i]!.rect, r[j]!.rect), `${r[i]!.id} overlaps ${r[j]!.id}`);
}
const many = Array.from({ length: 200 }, (_, i) => `${["", "Part One", "Part Two", "Notes", "Letters/1890"][i % 5]}/Chapter ${i}.docx`.replace(/^\//, ""));
/** A drive as people really have them: folders in folders, a few with a lot in them, all kinds of files. */
function drive(count: number): string[] {
  const dirs = [""], ext = ["docx", "docx", "pdf", "jpg", "jpg", "png", "txt", "md", "xlsx", "zip"];
  while (dirs.length < count / 11) { const p = dirs[Math.floor(rnd() ** 1.7 * dirs.length)]!; if (p.split("/").length < 7) dirs.push(`${p ? `${p}/` : ""}Folder ${dirs.length}`); }
  return Array.from({ length: count }, (_, i) => `${dirs[Math.floor(rnd() ** 2 * dirs.length)]}/File ${i}.${ext[Math.floor(rnd() * ext.length)]}`.replace(/^\//, ""));
}

test("folders become groups, and files read left to right in name order", () => {
  const w = wall(["Ch 10.docx", "Ch 2.docx", "Ch 1.docx", "Notes/a.md"]);
  assert.deepEqual(w.l.bodies.map((g) => g.name).sort(), ["Book", "Notes"]);
  assert.deepEqual(w.l.inOrder(w.docs.keys()).map((i) => w.docs.get(i)!.path).filter((p) => !p.includes("/")), ["Ch 1.docx", "Ch 2.docx", "Ch 10.docx"]);
});

test("a whole drive: every file has a place, each folder an area of its own, and nothing overlaps", () => {
  for (const size of [40, 700, 6000]) {
    const w = wall(drive(size));
    assert.equal(w.plan.places.size, size); noOverlap(w);
    for (const g of w.plan.groups) { const b = w.l.group(g.id)!; assert.deepEqual([b.x, b.y, b.w, b.h], [g.x, g.y, g.w, g.h], "it stands where it was planned"); }
    const b = w.l.bounds; assert.ok(b.w / b.h > 0.5 && b.w / b.h < 4, `an odd shape: ${(b.w / b.h).toFixed(2)}`);
    // Take each big top folder: what is inside it doesn't reach into another one.
    const areas = new Map<string, Rect>(); for (const [k, d] of w.docs) { const top = d.path.split("/")[0]!, r = w.l.rect(k)!; if (!d.path.includes("/")) continue; const a = areas.get(top); areas.set(top, a ? { x: Math.min(a.x, r.x), y: Math.min(a.y, r.y), w: Math.max(a.x + a.w, r.x + r.w) - Math.min(a.x, r.x), h: Math.max(a.y + a.h, r.y + r.h) - Math.min(a.y, r.y) } : { ...r }); }
    const big = [...areas].filter(([k]) => new Set([...w.docs.values()].filter((d) => d.path.startsWith(`${k}/`)).map((d) => d.grp)).size > 14); for (const [i, a] of big) for (const [j, c] of big) if (i < j) assert.ok(!overlap(a, c), `${i} runs into ${j}`);
  }
});

test("a long document with all its pages out is spread like a contact sheet, and everything around it makes room", () => {
  const sizes = new Map<string, number>(), w = wall([...Array.from({ length: 8 }, (_, i) => `Novel/Chapter ${i}.docx`), "Notes/a.md", "Notes/b.md", "Letters/c.md"], (i) => sizes.get(i) ?? 1), ids = [...w.docs.keys()];
  for (const [i, n] of [[1, 40], [2, 3], [3, 7], [6, 300]] as const) sizes.set(ids[i]!, n);
  const before = w.l.rect(ids[1]!)!;
  for (const i of [1, 2, 3, 6]) { w.doc({ ...w.docs.get(ids[i]!)!, fit: true }); w.l.recount(ids[i]!); }
  w.l.update(); noOverlap(w);
  const pages = (i: number) => { const r = w.l.rect(ids[i]!)!; return [r.w / PAGE_W, r.h / CELL_H]; };
  assert.deepEqual(pages(1), [9, 5]); assert.deepEqual(pages(2), [1, 3], "a short one hangs in one column"); assert.deepEqual(pages(3), [4, 2]); assert.deepEqual(pages(6), [24, 13]); assert.deepEqual(pages(0), [1, 1]);
  assert.deepEqual([w.l.rect(ids[1]!)!.x, w.l.rect(ids[1]!)!.y], [before.x, before.y], "it unfolds from where it was");
  // Whatever part of the wall is asked for, the same windows are found as by looking at each of them.
  const all = w.rects(), b = w.l.bounds;
  for (let k = 0; k < 300; k++) { const r = { x: b.x + rnd() * b.w, y: b.y + rnd() * b.h, w: rnd() * 6000, h: rnd() * 6000 }, got: string[] = []; w.l.inside(r, (i, x, y, rows, wide) => { got.push(i); assert.deepEqual({ x, y, w: wide * PAGE_W, h: rows * ROW }, w.l.rect(i)); }); assert.deepEqual(got.sort(), all.filter((q) => overlap(q.rect, r)).map((q) => q.id).sort()); }
  // Dropping beside it, and under it.
  const long = w.l.rect(ids[1]!)!, g = w.l.groupOf(ids[1]!)!, hand = new Set([ids[8]!]);
  const beside = dropAt(w.l, long.x + long.w - 20, long.y + 300, hand, 4); assert.equal(beside.kind, "column"); assert.equal(beside.mark.x, long.x + long.w); w.apply(applyDrop(w.l, w.docs, [ids[8]!], beside, id)); assert.equal(w.l.rect(ids[8]!)!.x, long.x + long.w); noOverlap(w);
  const under = dropAt(w.l, long.x + long.w / 2, long.y + long.h - 40, new Set([ids[9]!]), 4); assert.equal(under.kind, "stack"); assert.equal(under.mark.w, long.w); w.apply(applyDrop(w.l, w.docs, [ids[9]!], under, id)); assert.deepEqual([w.l.rect(ids[9]!)!.x, w.l.rect(ids[9]!)!.y], [long.x, long.y + long.h]); noOverlap(w); assert.equal(w.l.groupOf(ids[9]!), w.l.group(g.id));
  // Folded again, everything is where it was.
  for (const i of [1, 2, 3, 6]) w.doc({ ...w.docs.get(ids[i]!)!, fit: false }); w.l.update(); noOverlap(w); assert.deepEqual(w.l.rect(ids[1]!), before);
});

test("the same files give the same wall everywhere", () => { const files = drive(900).map((path) => ({ id: idOf(path), path })), see = (f: typeof files) => { const a = arrange(f, "Book", idOf); return JSON.stringify([[...a.places].sort(), a.groups.sort((p, q) => (p.id < q.id ? -1 : 1))]); }; assert.equal(see(files), see([...files].reverse())); });

test("only what is asked for is visited, however large the wall is", () => {
  const w = wall(drive(6000)), all = w.rects();
  for (let i = 0; i < 60; i++) {
    const b = w.l.bounds, r = { x: b.x + rnd() * b.w, y: b.y + rnd() * b.h, w: rnd() * 9000, h: rnd() * 9000 }, hit = new Set<string>(); w.l.inside(r, (k) => hit.add(k));
    assert.deepEqual([...hit].sort(), all.filter((q) => overlap(q.rect, r)).map((q) => q.id).sort());
  }
});

test("200 windows never overlap, through 400 random moves, folds and unfolds", () => {
  const pages = new Map<string, number>(), w = wall(many, (i) => pages.get(i) ?? 1);
  for (const k of w.docs.keys()) { pages.set(k, 1 + Math.floor(rnd() * 9)); w.l.recount(k); }
  w.l.update(); noOverlap(w);
  for (let step = 0; step < 400; step++) {
    const all = [...w.docs.keys()], pick = all[Math.floor(rnd() * all.length)]!, d = w.docs.get(pick)!, b = w.l.bounds;
    const ids = rnd() < 0.2 ? [...new Set([pick, all[Math.floor(rnd() * all.length)]!, all[Math.floor(rnd() * all.length)]!])] : [pick], roll = rnd();
    if (roll < 0.15) { w.doc({ ...d, fit: !d.fit, min: false }); w.l.update(); }
    else if (roll < 0.25) { w.doc({ ...d, min: !d.min }); w.l.update(); }
    else w.apply(applyDrop(w.l, w.docs, ids, dropAt(w.l, b.x + (rnd() * 1.2 - 0.1) * b.w, b.y + (rnd() * 1.2 - 0.1) * b.h, new Set(ids), 4), id), 2 + step);
    let seen = 0; w.l.inside(w.l.bounds, () => { seen++; }); assert.equal(seen, 200);
    if (step % 10 === 0) noOverlap(w);
  }
  noOverlap(w);
  // Kept in step for 400 changes, it is still exactly what you get by starting over.
  const f = new Lattice((i) => pages.get(i)!); for (const g of w.groups.values()) f.setGroup(g); for (const d of w.docs.values()) f.setDoc(d); f.update();
  for (const { id: k, rect } of w.rects()) assert.deepEqual(f.rect(k), rect);
});

test("dropping between two windows puts it exactly there and moves nothing else in the group's other columns", () => {
  const w = wall(["1.docx", "2.docx", "3.docx", "4.docx", "5.docx", "6.docx", "7.docx", "8.docx"]), g = w.l.bodies[0]!, was = g.cols.map((c) => [...c.ids]);
  assert.ok(was.length >= 3);
  const moving = was[2]![0]!, r = w.l.frame(g), d = dropAt(w.l, r.x + PAGE_W / 2, r.y + CELL_H, new Set([moving]), 4); assert.equal(d.kind, "stack");
  const p = applyDrop(w.l, w.docs, [moving], d, id); assert.equal(p.docs.length, 1); w.apply(p);
  assert.deepEqual(w.l.bodies[0]!.cols[0]!.ids, [was[0]![0], moving, ...was[0]!.slice(1)]); assert.deepEqual(w.l.bodies[0]!.cols[1]!.ids, was[1]);
});

test("two people putting different windows in the same spot still gives a clean wall", () => {
  const w = wall(["1.docx", "2.docx", "3.docx", "4.docx", "5.docx", "6.docx"]), g = w.l.bodies[0]!, r = w.l.frame(g), [a, b] = [g.cols[1]!.ids[0]!, g.cols[2]!.ids[0]!], ps = [a, b].map((m) => applyDrop(w.l, w.docs, [m], dropAt(w.l, r.x + 400, r.y + CELL_H, new Set([m]), 4), id));
  for (const p of ps) w.apply(p);
  assert.equal(w.docs.get(a)!.ord, w.docs.get(b)!.ord, "both really did pick the same place"); noOverlap(w);
  // and something can still be dropped between those two
  const c = w.l.bodies[0]!.cols[0]!, mv = c.ids[0]!, y = w.l.rect(b < a ? b : a)!.y + CELL_H; w.apply(applyDrop(w.l, w.docs, [mv], dropAt(w.l, r.x + 400, y, new Set([mv]), 4), id)); noOverlap(w);
});

test("a group that grows pushes what is below it down, and it comes back when the group shrinks", () => {
  let long = ""; const w = wall(["A/1.docx", "A/2.docx", "B/1.docx", "C/1.docx", "D/1.docx", "E/1.docx"], (i) => (i === long ? 17 : 1)), before = w.l.bodies.map((g) => ({ id: g.id, x: g.x, y: g.y })), top = w.l.bodies[0]!, at = [top.x, top.y];
  long = top.cols[0]!.ids[0]!; w.doc({ ...w.docs.get(long)!, fit: true }); w.l.update();
  assert.deepEqual([w.l.group(top.id)!.x, w.l.group(top.id)!.y], at, "the one that grew stays put"); noOverlap(w);
  for (const g of before) { const now = w.l.group(g.id)!; assert.ok(now.x >= g.x && now.y >= g.y, "nothing jumps up or left"); }
  w.doc({ ...w.docs.get(long)!, fit: false }); w.l.update(); assert.deepEqual(before.map((g) => { const b = w.l.group(g.id)!; return { id: g.id, x: b.x, y: b.y }; }), before);
});

test("a group stays exactly where it is put, 300 times over, and what was there makes room", () => {
  const pages = new Map<string, number>(), w = wall(many, (i) => pages.get(i) ?? 1);
  for (const k of w.docs.keys()) pages.set(k, 1 + Math.floor(rnd() * 5));
  for (let step = 0; step < 300; step++) {
    const l = w.l, g = l.bodies[Math.floor(rnd() * l.bodies.length)]!, b = l.bounds, x = Math.round((b.x + rnd() * b.w) / UNIT), y = Math.round((b.y + rnd() * b.h) / ROW);
    if (step % 3 === 0) { const d = [...w.docs.values()][Math.floor(rnd() * w.docs.size)]!; w.doc({ ...d, fit: !d.fit }); }
    w.put(g.id, x, y, 10 + step); const r = l.group(g.id)!; assert.deepEqual([r.x, r.y], [x, y]); noOverlap(w);
  }
});

test("a group that is pushed aside goes back when there is room", () => {
  const w = wall(["A/1.docx", "B/1.docx"]), [a, b] = [...w.groups.values()].sort((p, q) => byName(p.name, q.name)) as [Group, Group], at = () => { const g = w.l.group(b.id)!; return [g.x, g.y]; }, before = at();
  w.group({ ...a, x: b.x, y: b.y - 1, lt: 5 }); w.l.update(); assert.notDeepEqual(at(), before); w.group({ ...a, lt: 6 }); w.l.update(); assert.deepEqual(at(), before);
});

test("many files that arrive at once fill a group evenly", () => {
  const w = wall(["1.docx", "2.docx", "3.docx"]), d = [...w.docs.values()], spots = roomFor(d, d[0]!.grp, Array.from({ length: 500 }, () => 4)); assert.equal(new Set(spots.map((s) => `${s.col} ${s.ord}`)).size, 500);
  spots.forEach((s, i) => w.doc({ ...d[0]!, id: `new${i}`, ...s, rows: 4 })); w.l.update(); const g = w.l.bodies[0]!, high = g.cols.map((c) => c.rows); assert.ok(high.filter((h) => h === Math.max(...high)).length >= high.length - 1, high.join()); assert.ok(g.cols.length > 20 && g.cols.length < 45); noOverlap(w);
});

test("paths from elsewhere can't leave the folder", () => {
  assert.equal(cleanPath("../../etc/passwd"), "etc/passwd");
  assert.equal(cleanPath("/abs/x.docx"), "abs/x.docx");
  assert.equal(cleanPath("C:\\Windows\\a.docx"), "C-/Windows/a.docx");
  assert.equal(cleanPath("a/..\\..\\b.md"), "a/b.md");
  assert.equal(cleanPath("a/con.txt"), "a/_con.txt");
  assert.equal(cleanPath(".wall/wall.json"), "wall/wall.json");
  assert.equal(freePath("a/B.docx", new Set(["a/b.docx", "a/b 2.docx"])), "a/B 3.docx");
  assert.match(copyPath("a/Ch 1.docx", "Studio Mac", new Date(2026, 11, 28, 21, 59)), /^a\/Ch 1 \(Studio Mac, Dec 28 9\.59 PM\)\.docx$/);
});

test("a document that turns out to be as long as it was thought to be moves nothing, and one that isn't moves what it has to", () => {
  const sizes = new Map<string, number>(), w = wall(drive(3000), (i) => sizes.get(i) ?? 1), ids = [...w.docs.keys()], slots = () => JSON.stringify([w.rects(), w.l.bounds]), was = slots(), at = [w.l.rev, w.l.frames];
  for (const i of ids.slice(0, 200)) w.l.recount(i); w.l.update(); assert.deepEqual([w.l.rev, w.l.frames, slots()], [...at, was]);
  // Whatever is changed, it ends up like a wall that was made from the same rows at once.
  const again = () => { const l = new Lattice((i) => sizes.get(i) ?? 1); for (const g of w.groups.values()) l.setGroup(g); for (const d of w.docs.values()) l.setDoc(d); l.update(); return JSON.stringify([ids.map((id) => [id, l.rect(id)]), l.bounds, l.inOrder(ids)]); };
  let quiet = 0;
  for (let i = 0; i < 60; i++) {
    const k = ids[Math.floor(rnd() * ids.length)]!, d = w.docs.get(k)!, mate = [...w.docs.values()].find((q) => q.grp === d.grp && q.id !== k), before = w.l.frames;
    if (i % 3 === 0 && mate) { w.doc({ ...d, col: mate.col, ord: mate.ord }); w.doc({ ...mate, col: d.col, ord: d.ord }); } else if (i % 3 === 1) { sizes.set(k, 1 + Math.floor(rnd() * 5)); w.doc({ ...d, fit: true }); w.l.recount(k); } else w.doc({ ...d, rows: 1 + Math.floor(rnd() * 6) });
    w.l.update(); if (w.l.frames === before) quiet++; assert.equal(JSON.stringify([ids.map((id) => [id, w.l.rect(id)]), w.l.bounds, w.l.inOrder(ids)]), again());
  }
  assert.ok(quiet > 5, `only ${quiet} changes stayed inside their group`);
});
