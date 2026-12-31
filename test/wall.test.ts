// What the wall does while other things go on: files come and go, texts are read, pages are drawn.
import assert from "node:assert/strict";
import test from "node:test";
import { doc, draw, open } from "./windowless.ts";
import { type Answer, NOTHING } from "../shared/find.ts";

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms)), some = (...ids: string[]): Answer[] => [{ ...NOTHING, best: ids.map((id) => ({ id, n: 2, bit: "rope" })) }];
/** An index that needs a while, and says how often it was asked and stopped. */
function slow(ms: number, answer: () => Answer[]) { const all = { asked: 0, stopped: 0, find: async (_q: string, _parts: unknown, stop?: AbortSignal) => { all.asked++; stop?.addEventListener("abort", () => { all.stopped++; }); await sleep(ms); return answer(); } }; return all; }
const FILES = () => [doc("1", "Boats/Agenda.md"), doc("2", "Boats/Bill.md"), doc("3", "Boats/Contract.md"), doc("4", "Boats/Rope list.md")];

test("an answer comes although texts are read and pages are drawn all the time", async () => {
  const index = slow(120, () => some("1", "3")), { wall, say } = open(FILES(), index.find), until = performance.now() + 1500; let answered = 0, i = 0;
  wall.look("rope");
  while (performance.now() < until) { say({ type: "read", ids: ["2"] }); draw("2.s", [`page ${i++}`]); await sleep(40); if (!answered && wall.find!.on.size === 2) answered = performance.now(); }
  assert.ok(answered && answered < until - 900, "within half a second or so"); assert.equal(index.stopped, 0, "nobody stopped it for the same question"); assert.ok(index.asked >= 2 && index.asked <= 4, `it is asked again, but not all the time: ${index.asked}`);
  wall.look("ropes"); await sleep(200); const before = index.stopped; wall.look("rope ladder"); await sleep(10); assert.equal(index.stopped, before + 1, "another question ends the one before"); wall.look("");
});

test("what was found stays true while files come, go and change their names", async () => {
  const { wall, say } = open(FILES(), async () => some("1", "3")); wall.look("rope"); await sleep(200); assert.deepEqual(wall.hits().sort(), ["1", "3", "4"]);
  say({ type: "rows", docs: [{ ...wall.docs.get("3")!, gone: true }, doc("5", "Boats/New rope.md"), { ...wall.docs.get("2")!, path: "Boats/Rope bill.md" }], groups: [] });
  await sleep(300); assert.deepEqual(wall.hits().sort(), ["1", "2", "4", "5"]); assert.ok(wall.hits().every((id) => wall.docs.has(id))); wall.look("");
});

test("nothing is found or lost because somebody came closer", async () => {
  // The two words stand on both sides of the end of a page.
  const { wall } = open(FILES(), async () => some("1")); wall.look("\"north quay\""); await sleep(200); assert.deepEqual(wall.hits(), ["1"]);
  draw("1.s", ["the boat leaves the north", "quay on Monday"]); await sleep(300); assert.deepEqual(wall.hits(), ["1"]);
  draw("2.s", ["typed a moment ago: north quay"]); await sleep(300); assert.deepEqual(wall.hits().sort(), ["1", "2"], "and what the index hasn't read yet is found on the page"); wall.look("");
});

test("in the list, a selection is what can be seen", async () => {
  const { wall } = open(FILES(), async () => some("3")); wall.turnList(true); wall.sel = new Set(["1", "2"]); assert.deepEqual(wall.chosen(), ["1", "2"]);
  wall.look("rope"); await sleep(200); assert.deepEqual(wall.rows().sort(), ["3", "4"]); wall.sel.add("4"); wall.bump(); await sleep(5); assert.deepEqual(wall.chosen(), ["4"], "and nothing from before that search"); assert.deepEqual([...wall.sel], ["4"]); wall.look("");
});

test("a page that is as long as it was thought to be moves nothing", async () => {
  const { wall } = open(FILES(), async () => some()); draw("1.s", ["one"]); draw("2.s", ["one"]); await sleep(20); const was = [wall.l.rev, wall.l.frames]; draw("3.s", ["one"]); draw("4.s", ["one"]); assert.deepEqual([wall.l.rev, wall.l.frames], was);
});

test("folder and kind are counted once, until a file changes", async () => {
  const { wall, say } = open(FILES(), async () => some()), t = wall.tally(); assert.deepEqual(t.dirs, [["Boats", 4]]); say({ type: "rows", docs: [{ ...wall.docs.get("1")!, rows: 9 }], groups: [] }); assert.equal(wall.tally(), t);
  say({ type: "rows", docs: [doc("9", "Boats/Sails/x.pdf")], groups: [] }); assert.deepEqual(wall.tally().dirs, [["Boats", 5], ["Boats/Sails", 1]]);
});

test("getting ready for a search in small steps gives the same as counting at once, and never something old", async () => {
  const many = () => Array.from({ length: 6000 }, (_, i) => doc(`d${i}`, `Boats/${i % 7 ? "Sails" : "Ropes"}/${i} rope.${i % 3 ? "md" : "pdf"}`)), a = open(many(), async () => some()), b = open(many(), async () => some());
  await a.wall.readyToFind(); assert.deepEqual(a.wall.tally(), b.wall.tally()); a.wall.look("rope"); b.wall.look("rope"); assert.equal(a.wall.hits().length, 6000); assert.deepEqual(a.wall.hits().sort(), b.wall.hits().sort());
  // A file comes while it is getting ready.
  const c = open(many(), async () => some()), ready = c.wall.readyToFind(); c.say({ type: "rows", docs: [doc("new1", "Boats/New/rope.md")], groups: [] }); await ready; assert.ok(c.wall.tally().dirs.some(([d]) => d === "Boats/New")); c.wall.look("rope"); assert.ok(c.wall.hits().includes("new1"));
  for (const w of [a, b, c]) w.wall.look("");
});
