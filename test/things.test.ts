import assert from "node:assert/strict";
import test from "node:test";
import { arrange, Lattice, ROWS_PER_PAGE, UNIT } from "../shared/lattice.ts";
import { wrongShape } from "../shared/shape.ts";
import { boxOf, CLOSED, dressed, fillIn, isShut, onShelves, SETS, slotsFor, SPINE_EDGE, spineKind, spineWide, thickOf, THINGS, toBox, toSet, wrongSvg } from "../shared/things.ts";
import { holds, MOST_RULES, readRules, type Rule, said, saidOf, wrongWhen } from "../shared/rules.ts";
import { LOOKS, readTheme, writeTheme } from "../shared/theme.ts";
import type { Doc, Group } from "../shared/types.ts";

test("things, backdrops and closed views: what is known is kept, anything else is dropped", () => {
  for (const k of Object.keys(THINGS)) { assert.equal(wrongShape(k), ""); assert.equal(wrongShape(`${k} matte`), ""); assert.equal(toBox(k), k); }
  for (const k of Object.keys(SETS)) assert.equal(toSet(k), k);
  for (const k of Object.keys(CLOSED)) { assert.equal(toBox(k), k); assert.equal(toBox(`${k} open`), `${k} open`); }
  for (const bad of ["case shiny", "sofa", "url(http://x)", "like ../../x", 5, null, {}, "__proto__", "constructor", "toString"]) { assert.equal(toSet(bad), ""); assert.equal(toBox(bad), ""); if (typeof bad === "string") assert.notEqual(wrongShape(bad), "", bad); }
  assert.ok(isShut("spines") && !isShut("spines open") && !isShut("") && !isShut(undefined)); assert.equal(boxOf("spines open"), "spines");
  assert.deepEqual(dressed({}), {}); assert.deepEqual(dressed({ set: "oak", box: "nonsense" }), { set: "oak", box: "" });
});

test("spines: a longer book is thicker, up to a point, and shelves hold every one of them in order", () => {
  assert.ok(thickOf("book", 400) > thickOf("book", 10)); assert.equal(thickOf("book", 1e6), 44); assert.equal(thickOf("case", 900), thickOf("case", 1));
  for (const n of [0, NaN, -3]) assert.ok(Number.isFinite(thickOf("book", n || 1)));
  assert.equal(spineKind("case matte"), "case"); assert.equal(spineKind(""), "paperback"); assert.equal(spineKind("frame"), "paperback");
  const wide = Array.from({ length: 300 }, (_, i) => spineWide("book", (i * 37) % 900)), rows = onShelves(wide, 2000);
  assert.deepEqual(rows.flat(), wide.map((_, i) => i)); assert.ok(rows.every((r) => r.reduce((s, i) => s + wide[i]!, 0) <= 2000)); assert.deepEqual(onShelves([], 100), [[]]); assert.deepEqual(onShelves([500, 500], 100), [[0], [1]]);
});

function wall(count: number, box: string) {
  const files = Array.from({ length: count }, (_, i) => ({ id: `d${i}`, path: `Films/${String(i).padStart(3, "0")}.jpg` })), a = arrange(files, "Wall", (d) => `g${d}`), l = new Lattice();
  const g = (b: string): Group => ({ ...a.groups[0]!, box: b, lt: 1, gone: false }) as unknown as Group;
  l.setGroup(g(box)); for (const f of files) l.setDoc({ ...f, ...a.places.get(f.id)!, lt: 1, stamp: "h", hash: "h", size: 1, rev: 0, by: "", at: 0, gone: false } as Doc); l.update();
  return { l, g, id: a.groups[0]!.id, files };
}
const at = (l: Lattice, id: string) => l.bodies.find((b) => b.id === id)!;
test("a closed area takes the room of its spines, and opens to the same places as before", () => {
  for (const count of [1, 5, 40, 260]) {
    const { l, g, id, files } = wall(count, ""), before = files.map((f) => l.rect(f.id));
    l.setGroup(g("spines")); l.update();
    const b = at(l, id), room = b.w * UNIT - SPINE_EDGE * 2, shelves = onShelves(files.map((f) => l.spineOf(f.id)), room);
    assert.ok(b.box); assert.ok(b.w <= 16); assert.equal(b.h, shelves.length * ROWS_PER_PAGE); assert.equal(l.within(id).length, count);
    l.setGroup(g("box")); l.update(); assert.deepEqual([at(l, id).w, at(l, id).h], [4, ROWS_PER_PAGE]);
    l.setGroup(g("box open")); l.update(); assert.equal(at(l, id).box, undefined); assert.deepEqual(files.map((f) => l.rect(f.id)), before);
  }
});
test("wider spines make a closed shelf wider", () => { const { l, id } = wall(12, "spines"), was = at(l, id).w; l.spineOf = () => 170; l.rebind(); l.update(); assert.ok(at(l, id).w > was); });

test("a thing takes a whole place, a folded one doesn't, and it gives the room back", () => {
  const { l, files } = wall(20, ""), rows = () => files.map((f) => l.slot(f.id)!.rows); assert.ok(rows().every((r) => r === 2));
  l.leastOf = () => 4; l.rebind(); l.update(); assert.ok(rows().every((r) => r === 4)); l.leastOf = () => 1; l.rebind(); l.update(); assert.ok(rows().every((r) => r === 2));
});
test("drawings of one's own: scripts and addresses are refused, and titles can't break out", () => {
  const ok = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 816 1096"><text>{{title}}</text></svg>`; assert.equal(wrongSvg(ok), "");
  for (const bad of ["<b>no</b>", ok.replace("<text>", "<script>1</script><text>"), ok.replace("<text>", `<image href="https://x.test/a.png"/><text>`), ok.replace("<text>", `<rect fill="url(https://x.test)"/><text>`), ok.replace("<text>", "<foreignObject/><text>"), ok + "x".repeat(70000), 7]) assert.notEqual(wrongSvg(bad), "", String(bad).slice(0, 90));
  const out = fillIn(ok, slotsFor(`</text><script>alert(1)</script> & "x"`, 3, "")); assert.ok(!/<script/i.test(out)); assert.ok(out.includes("&#60;"));
});

test("rules: conditions, the first that fits, and what an area agrees on", () => {
  const yes: [string, string][] = [["all", "a.txt"], ["pictures", "x/a.JPG"], ["ends mp4 mkv", "x/a.mkv"], ["in contracts", "Home/Contracts/2024/a.pdf"], ["named draft", "x/My Draft 2.docx"], ["pdf, not in Archive", "x/a.pdf"], ["in Work/Contracts", "Work/Contracts/a.pdf"]], no: [string, string][] = [["ends mp4", "mp4/a.txt"], ["in contract", "Contracts/a.pdf"], ["named draft", "Draft/a.docx"], ["pdf, not in Archive", "Archive/a.pdf"], ["in a.pdf", "x/a.pdf"]];
  for (const [w, p] of yes) { assert.equal(wrongWhen(w), "", w); assert.ok(holds({ when: w }, p), `${w} ${p}`); }
  for (const [w, p] of no) assert.ok(!holds({ when: w }, p), `${w} ${p}`);
  for (const w of ["", "sofas", "ends", "pdf,", "constructor", 5, "not", "x".repeat(300)]) assert.notEqual(wrongWhen(w), "", String(w));
  const rules: Rule[] = [{ when: "in Signed", behind: "leather" }, { when: "pdf", as: "book", behind: "oak" }];
  assert.equal(said(rules, "as", "Signed/a.pdf"), "book"); assert.equal(said(rules, "behind", "Signed/a.pdf"), "leather"); assert.equal(said(rules, "closed", "a.pdf"), undefined);
  assert.equal(saidOf(rules, "behind", ["a.pdf", "b.pdf", "c.txt"]), "oak"); assert.equal(saidOf(rules, "behind", ["a.pdf", "c.txt"]), undefined); assert.equal(saidOf(rules, "behind", []), undefined);
});
test("rules from elsewhere: what can't be used is left out, and said", () => {
  const { rules, notes } = readRules([{ when: "pictures", as: "case shiny" }, { when: "pictures", as: "case matte", behind: "url(x)", evil: 1 }, null, { when: "nope", as: "book" }, { when: "all", as: "like abc" }, { when: "all", closed: "like abc" }, { when: "all", as: "plain" }]);
  assert.deepEqual(rules, [{ when: "pictures", as: "case matte" }, { when: "all", as: "plain" }]); assert.ok(notes.length >= 8); assert.equal(readRules(Array(99).fill({ when: "all", as: "book" })).rules.length, MOST_RULES); assert.deepEqual(readRules("x").rules, []);
  for (const [k, t] of Object.entries(LOOKS)) { const back = readTheme(writeTheme(t)); assert.deepEqual(back.notes, [], k); assert.deepEqual(back.theme, t, k); }
});
