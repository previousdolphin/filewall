// Suggestions: nothing changes until somebody says yes, and any number of computers can share the folder they lie in.
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import test, { after, before } from "node:test";
import { type Allowed, Agents } from "../desktop/agents.ts";
import { LocalDisk } from "../desktop/disk.ts";
import { Hub } from "../shared/hub.ts";
import { Place } from "../shared/place.ts";
import { differ, editsOf, fit, linesOf, MOST_OPEN, type Op, Proposals, sound } from "../shared/proposals.ts";
import { sha256 } from "../shared/disk.ts";

let tmp = "", n = 0;
before(async () => { tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "ws-"))); });
const opened: Place[] = [];
after(async () => { for (const p of opened) await p.close().catch(() => {}); await fs.rm(tmp, { recursive: true, force: true }); });
const FILES: Record<string, string> = { "Notes.md": "# Notes\nsalt and pepper\n\nend\n", "Letters/Bob.txt": "Dear Bob\r\nsalt\r\n\r\nBest,\r\nAnn\r\n", "Letters/Ann.md": "Dear Ann" };
const bytes = (s: string) => new TextEncoder().encode(s), hash = (s: string) => sha256(bytes(s));

async function folder(files = FILES) { const dir = path.join(tmp, `f${++n}`); for (const [p, t] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true }); await fs.writeFile(path.join(dir, p), t); } return dir; }
/** One computer that has the folder open. `answer` is what the person says when they are asked; undefined means nobody is there. */
async function computer(dir: string, name: string, answer: (what: string, data: unknown) => unknown = () => { throw new Error("nobody there"); }, allowed: Partial<Allowed> = {}, saves?: () => unknown) {
  const data = path.join(tmp, `d${++n}`); await fs.mkdir(data);
  const place = await Place.open(new LocalDisk(dir), { device: name, deviceId: name.toLowerCase(), name: "Box", watch: false }), hub = new Hub(() => {}), all = new Proposals(hub, { device: name, deviceId: name.toLowerCase(), changed: () => {} });
  opened.push(place); hub.add(place, "folder", dir, { x: 0, y: 0 }); await place.scan(); await all.look(place.id);
  const agents = new Agents({ data, hub: () => hub, proposals: () => all, find: () => [], words: () => undefined, word: () => null, ask: async (what, _by, d) => (what === "save" ? (saves?.() ?? true) : answer(what, d)), changed: () => {}, did: () => {} }, { on: false, level: 1, folders: [], ...allowed });
  agents.allowed.on = true;
  const use = async (tool: string, args: object) => { const r = await agents.call("Claude Code", tool, args as Record<string, unknown>); return { ...r, get json() { return JSON.parse(r.text) as any; } }; };
  return { place, hub, all, agents, use, id: (p: string) => place.at(p)!.id, look: async () => { await place.scan(); await all.look(place.id); }, close: () => place.close() };
}
const read = (dir: string, p: string) => fs.readFile(path.join(dir, p), "utf8");
const everything = async (dir: string) => { const out: Record<string, string> = {}; for (const f of (await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile())) { const p = path.relative(dir, path.join(f.parentPath, f.name)); if (!p.split(path.sep).includes(".wall")) out[p] = await read(dir, p); } return out; };
/** Every suggestion and answer, whichever folder's drawer it is in. */
const drawers = async (dir: string) => (await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile() && e.parentPath.endsWith(path.join(".wall", "proposals"))).map((e) => path.join(e.parentPath, e.name)).sort((a, b) => (path.basename(a) < path.basename(b) ? -1 : 1));
const drawer = async (dir: string) => (await drawers(dir)).map((f) => path.basename(f));

test("nobody answers: no document changes, the suggestion survives a restart, and yes still works later", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"), was = await everything(dir);
  const r = (await a.use("edit_document", { id: a.id("Letters/Bob.txt"), find: "salt", replace: "sugar" })).json;
  assert.match(r.waiting, /^[0-9a-f]{8}$/); assert.match(r.say, /Nothing has changed yet/); assert.deepEqual(await everything(dir), was);
  assert.equal((await a.use("suggestions", {})).json.suggestions[0].state, "waiting");
  await a.close();

  const b = await computer(dir, "Studio"), [one] = b.all.list();
  assert.equal(one!.by, "Claude Code"); assert.deepEqual(one!.docs, [b.id("Letters/Bob.txt")]);
  const shown = await b.all.show(one!.id); assert.equal(shown.ops[0]!.state, "ready"); assert.deepEqual(shown.ops[0]!.lines, ["  Dear Bob", "- salt", "+ sugar", "  ", "  Best,"]);
  await b.agents.answer(one!.id, true);
  assert.equal(await read(dir, "Letters/Bob.txt"), FILES["Letters/Bob.txt"]!.replace("salt", "sugar"), "its line ends are as they were");
  assert.equal(b.all.list().length, 0); assert.equal((await b.use("suggestions", {})).json.suggestions[0].state, "accepted");
  assert.equal((await b.place.versions(b.id("Letters/Bob.txt"))).length, 2, "the text before is kept");
  await b.agents.undo(); assert.deepEqual(await everything(dir), was); assert.equal((await b.use("suggestions", {})).json.suggestions[0].state, "accepted, then undone");
  await b.close();
});

test("another computer sees it, says yes, and the first one hears of it", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"), b = await computer(dir, "Laptop");
  await a.use("edit_document", { id: a.id("Notes.md"), find: "salt", replace: "sugar" });
  await b.look(); const [s] = b.all.list(); assert.equal((await b.all.show(s!.id)).device, "Studio");
  await b.agents.answer(s!.id, true); assert.match(await read(dir, "Notes.md"), /sugar and pepper/);
  await a.look(); assert.equal(a.all.list().length, 0); assert.equal(a.all.list(true)[0]!.yes, 1);
  // No on one, yes on the other: the file has changed, so yes is what counts.
  await a.all.decline(s!.id); assert.equal(a.all.list(true)[0]!.yes, 1);
  await a.close(); await b.close();
});

test("the document changed since: what still fits goes in beside the other change, and the rest is left alone", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"), id = a.id("Notes.md");
  await a.use("edit_document", { id, find: "salt", replace: "sugar" }); await a.use("edit_document", { id, find: "salt and pepper", replace: "nothing" });
  const [second, first] = a.all.list();
  await fs.writeFile(path.join(dir, "Notes.md"), "# My notes\nsalt and pepper\n\nend, really\n"); await a.look();
  assert.equal((await a.all.show(first!.id)).ops[0]!.state, "changed"); await a.agents.answer(first!.id, true);
  assert.equal(await read(dir, "Notes.md"), "# My notes\nsugar and pepper\n\nend, really\n");
  assert.equal((await a.all.show(second!.id)).ops[0]!.state, "misfit"); await assert.rejects(a.agents.answer(second!.id, true), /has changed since/);
  assert.equal(await read(dir, "Notes.md"), "# My notes\nsugar and pepper\n\nend, really\n"); assert.equal(a.all.list().length, 1, "it stays open");
  await a.agents.answer(second!.id, false); assert.equal(a.all.list().length, 0);
  await a.close();
});

test("yes twice, or after a crash between the file and the answer, does it once", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"), b = await computer(dir, "Laptop");
  await a.use("edit_document", { id: a.id("Notes.md"), find: "salt", replace: "sea salt" }); await b.look(); const id = a.all.list()[0]!.id;
  await Promise.all([a.agents.answer(id, true), a.agents.answer(id, true)]); await b.agents.answer(id, true);
  assert.equal((await read(dir, "Notes.md")).match(/sea salt/g)!.length, 1); assert.doesNotMatch(await read(dir, "Notes.md"), /sea sea/);
  for (const f of await drawers(dir)) if (path.basename(f).includes("~")) await fs.rm(f);
  await fs.appendFile(path.join(dir, "Notes.md"), "more\n");
  const c = await computer(dir, "Third"); assert.equal((await c.all.show(id)).ops[0]!.state, "already"); await c.agents.answer(id, true); assert.equal((await read(dir, "Notes.md")).match(/salt/g)!.length, 1);
  for (const x of [a, b, c]) await x.close();
});

test("many moves: some are accepted, taken names stay open, and all of it can be taken back", async () => {
  const files = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`In/${i}.md`, `text ${i}`])), dir = await folder(files), a = await computer(dir, "Studio"), was = await everything(dir);
  assert.ok((await a.use("move_documents", { moves: Array.from({ length: 60 }, (_, i) => `${a.id(`In/${i}.md`)} -> Box/Out/${i} done.md`) })).json.waiting); assert.deepEqual(await everything(dir), was);
  const { id } = a.all.list()[0]!; assert.equal((await drawer(dir)).length, 1, "one file, however many moves");
  await fs.mkdir(path.join(dir, "Out")); await fs.writeFile(path.join(dir, "Out/7 done.md"), "mine"); await a.look();
  const told = await a.agents.answer(id, true, [5, 6, 7]); assert.match(told, /2 of 3 done/); assert.equal(await read(dir, "Out/7 done.md"), "mine"); assert.equal(await read(dir, "Out/5 done.md"), "text 5"); assert.equal(await read(dir, "In/7.md"), "text 7");
  assert.equal(a.all.list()[0]!.open, 58);
  await a.agents.answer(id, true); assert.equal(a.all.list()[0]!.open, 1); assert.equal(await read(dir, "Out/59 done.md"), "text 59");
  await a.agents.undo(); await a.agents.undo(); await fs.rm(path.join(dir, "Out"), { recursive: true }); assert.deepEqual(await everything(dir), was);
  await a.close();
});

test("a new file never replaces one, and the person can answer in the list while the agent still waits", async () => {
  const dir = await folder(); let go: (v: unknown) => void = () => {};
  const a = await computer(dir, "Studio", () => new Promise((ok) => { go = ok; })), making = a.use("create_document", { path: "Box/Letters/New.md", text: "hello" });
  while (!a.all.list().length) await new Promise((r) => setTimeout(r, 5));
  await a.agents.answer(a.all.list()[0]!.id, true); const r = (await making).json; assert.equal(r.path, "Box/Letters/New.md"); assert.ok(r.change); assert.equal(await read(dir, "Letters/New.md"), "hello"); go(false);
  assert.deepEqual(a.all.settled(a.id("Letters/New.md")).map((l) => l.docs), [[]], "the suggestion that made it is a part of its history");
  const again = a.use("create_document", { path: "Box/Letters/Two.md", text: "x" }); while (!a.all.list().length) await new Promise((q) => setTimeout(q, 5));
  await fs.writeFile(path.join(dir, "Letters/two.md"), "mine"); await a.look(); await assert.rejects(a.agents.answer(a.all.list()[0]!.id, true), /already/); assert.equal(await read(dir, "Letters/two.md"), "mine");
  go(false); assert.match((await again).text, /said no/); assert.equal(a.all.list().length, 0);
  await a.close();
});

test("the same files in any order, twice, or cut in half give the same state", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"), id = a.id("Notes.md");
  for (const [f, r] of [["salt", "sugar"], ["pepper", "thyme"], ["end", "fin"], ["Notes", "List"]]) await a.use("edit_document", { id, find: f, replace: r });
  const l = a.all.list(); await a.agents.answer(l[0]!.id, true); await a.agents.answer(l[1]!.id, false); await a.agents.answer(l[2]!.id, true); await a.agents.undo();
  const want = JSON.stringify(a.all.list(true)), names = await drawer(dir), from = path.join(dir, ".wall/proposals"); await a.close();
  for (let round = 0; round < 25; round++) {
    const to = await folder({}); await fs.mkdir(path.join(to, ".wall/proposals"), { recursive: true }); await fs.copyFile(path.join(dir, ".wall/place.json"), path.join(to, ".wall/place.json"));
    const c = await computer(to, "Laptop"), order = [...names, ...names].sort(() => Math.random() - 0.5);
    for (const f of order) {
      const whole = await fs.readFile(path.join(from, f)), at = path.join(to, ".wall/proposals", f);
      if (Math.random() < 0.5 && !(await fs.stat(at).catch(() => null))) { await fs.writeFile(at, whole.subarray(0, Math.floor(Math.random() * whole.length))); await c.all.look(c.place.id); await new Promise((r) => setTimeout(r, 2)); }
      await fs.writeFile(at, whole); if (Math.random() < 0.3) await c.all.look(c.place.id);
    }
    await fs.writeFile(path.join(to, ".wall/proposals", names[0]!.replace(".json", " (conflicted copy).json")), "{}");
    await c.all.look(c.place.id); assert.equal(JSON.stringify(c.all.list(true)), want); await c.close();
  }
});

test("forged ones do nothing, whatever is in them", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"), was = await everything(dir), doc = a.id("Notes.md"), base = await hash(FILES["Notes.md"]!), good = { format: 1, by: "x", agent: true, device: "d", at: Date.now(), salt: "s", say: "s" };
  const bad: unknown[] = [null, 1, [], {}, { ...good }, { ...good, ops: [] }, { ...good, format: 2, ops: [{ do: "create", path: "a.md", text: "" }] }, { ...good, at: "now", ops: [{ do: "create", path: "a.md", text: "" }] }, ...[
    { do: "delete", doc, path: "Notes.md" }, { do: "create", path: "../out.md", text: "x" }, { do: "create", path: ".wall/place.json", text: "x" }, { do: "create", path: "a/.hidden/b.md", text: "x" }, { do: "create", path: "/etc/x.md", text: "x" }, { do: "create", path: "run.command", text: "x" }, { do: "create", path: "a.md", text: 5 },
    { do: "move", doc, path: "Notes.md", to: "../Notes.md" }, { do: "move", doc, path: "Notes.md", to: "Notes.command" }, { do: "move", doc: "../x", path: "Notes.md", to: "b.md" }, { do: "move", doc, path: "Notes.md", to: ".wall/b.md" },
    { do: "edit", doc, path: "Notes.md", base: "zz", after: base, edits: [["a", "b", 1]] }, { do: "edit", doc, path: "Notes.md", base, after: base, edits: [["", "b", 1]] }, { do: "edit", doc, path: "Notes.md", base, after: base, edits: [["a", "b", 1e99]] }, { do: "edit", doc, path: "Notes.md", base, after: base, edits: "x" }, { do: "edit", doc, path: "Will.docx", base, after: base, edits: [["a", "b", 1]] },
  ].map((o) => ({ ...good, ops: [o] })), { ...good, ops: Array.from({ length: 1001 }, () => ({ do: "create", path: "a.md", text: "" })) }];
  await fs.mkdir(path.join(dir, ".wall/proposals"), { recursive: true });
  for (const v of bad) { assert.equal(sound(v), null, JSON.stringify(v)?.slice(0, 120)); const b = bytes(JSON.stringify(v)); await fs.writeFile(path.join(dir, ".wall/proposals", `${await sha256(b)}.json`), b); }
  const fine = { ...good, by: "Jo\u202e\n<b>", ops: [{ do: "create", path: "a.md", text: "x" }] }; await fs.writeFile(path.join(dir, ".wall/proposals", `${"0".repeat(64)}.json`), JSON.stringify(fine)); // not its own name
  await a.look(); assert.deepEqual(a.all.list(true), []); assert.doesNotMatch(sound(fine)!.by, /[\n\u202e]/);
  // A yes that nobody here gave hides a suggestion. It doesn't touch a file.
  await a.use("edit_document", { id: doc, find: "salt", replace: "sugar" }); const { id } = a.all.list()[0]!; await fs.writeFile(path.join(dir, `.wall/proposals/${id}~yes~zzzzzzzzz~evil.json`), JSON.stringify({ ops: { 0: { doc: "../../x", made: 7 }, 99: {} } }));
  await a.look(); assert.equal(a.all.list().length, 0); assert.deepEqual(await everything(dir), was);
  await a.close();
});

test("an agent sees only suggestions about its own folders, and can't bury the list", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"); await a.use("edit_document", { id: a.id("Notes.md"), find: "salt", replace: "sugar" }); await a.use("edit_document", { id: a.id("Letters/Ann.md"), find: "Ann", replace: "Anna" });
  a.agents.allowed.folders = [`${a.place.id}/Letters/`]; assert.deepEqual((await a.use("suggestions", {})).json.suggestions.map((s: { about: string }) => s.about), ["edit Box/Letters/Ann.md"]);
  const ops: Op[] = [{ do: "create", path: "a.md", text: "" }]; for (let i = a.all.list().length; i < MOST_OPEN; i++) await a.all.make(a.place.id, "x", true, "s", ops);
  const r = await a.use("edit_document", { id: a.id("Letters/Ann.md"), find: "Dear", replace: "Hi" }); assert.ok(!r.good); assert.match(r.text, /waiting already/);
  await a.close();
});

test("a storage that can't be written to asks like before", async () => {
  const dir = await folder(); let asked = 0; const a = await computer(dir, "Studio", () => { asked++; return false; }); await fs.rm(path.join(dir, ".wall/proposals"), { recursive: true, force: true }); await fs.writeFile(path.join(dir, ".wall/proposals"), "in the way");
  assert.match((await a.use("edit_document", { id: a.id("Notes.md"), find: "salt", replace: "sugar" })).text, /said no/); assert.equal(asked, 1); assert.equal(await read(dir, "Notes.md"), FILES["Notes.md"]); await a.close();
});

// Found by an attack on the first version of this, in which each of them did harm.

test("a file that took the name of another is never taken for it, on a computer that sees both for the first time", async () => {
  const dir = await folder({ "a.md": "contract: pay 100 on Monday" }), a = await computer(dir, "Studio"), id = a.id("a.md");
  await a.place.write(id, bytes("contract: pay 200 on Monday"), a.place.docs.get(id)!.stamp);
  await a.hub.patch([{ id, path: "b.md" }], []); await a.hub.create("a.md", bytes("shopping: salt on Monday"), null, a.place.id);
  await a.use("edit_document", { id, find: "Monday", replace: "Friday" }); await a.use("move_documents", { moves: [`${id} -> Box/Contract.md`] }); await a.close();
  const b = await computer(dir, "Laptop"); assert.equal(b.id("b.md"), id, "the same id on both"); assert.equal(b.id("a.md"), a.id("a.md"));
  assert.equal((await b.place.versions(id)).length, 2, "with its earlier versions"); assert.equal((await b.place.versions(b.id("a.md"))).length, 1);
  for (const l of b.all.list()) await b.agents.answer(l.id, true);
  assert.deepEqual(await everything(dir), { "Contract.md": "contract: pay 200 on Friday", "a.md": "shopping: salt on Monday" }); await b.close();
});

test("the same on a computer that knew the file before, whatever arrives first", async () => {
  for (const first of ["files", "layout"]) {
    const dir = await folder({ "a.md": "contract", "c.md": "else" }), other = await folder({}), b0 = await (async () => { await fs.cp(dir, other, { recursive: true }); const a = await computer(dir, "Studio"); await a.close(); await fs.cp(path.join(dir, ".wall"), path.join(other, ".wall"), { recursive: true }); return computer(other, "Laptop"); })(), a = await computer(dir, "Studio"), id = a.id("a.md");
    assert.equal(b0.id("a.md"), id); await a.hub.patch([{ id, path: "b.md" }], []); await a.hub.create("a.md", bytes("a new one"), null, a.place.id); await a.close();
    const files = async () => { for (const f of ["a.md", "b.md"]) await fs.writeFile(path.join(other, f), await read(dir, f)); }, layout = () => fs.cp(path.join(dir, ".wall/layout"), path.join(other, ".wall/layout"), { recursive: true });
    await (first === "files" ? files : layout)(); await b0.look(); await (first === "files" ? layout : files)(); await b0.look();
    assert.equal(b0.id("b.md"), id, `${first} first`); assert.equal(b0.place.live().length, 3); assert.notEqual(b0.id("a.md"), id); assert.equal(b0.id("a.md"), a.id("a.md")); await b0.close();
  }
});

test("where two computers disagree about an id, only the contents decide, and otherwise nobody", async () => {
  const dir = await folder({ "a.md": "contract salt", "b.md": "list salt" }), a = await computer(dir, "Studio"), base = await hash("contract salt"), op = (doc: string, p: string): Op => ({ do: "edit", doc, path: p, base, after: await_, edits: [["salt", "sugar", 1]] }), await_ = await hash("contract sugar");
  const from = async (ops: Op[]) => { const b = bytes(JSON.stringify({ format: 1, by: "x", agent: true, device: "Other", from: "other", at: Date.now(), salt: String(Math.random()), say: "s", ops })), id = await sha256(b); await fs.mkdir(path.join(dir, ".wall/proposals"), { recursive: true }); await fs.writeFile(path.join(dir, `.wall/proposals/${id}.json`), b); await a.look(); return id; };
  const wrong = await from([op(a.id("b.md"), "c.md")]); assert.equal((await a.all.show(wrong)).ops[0]!.state, "misfit"); await assert.rejects(a.agents.answer(wrong, true)); assert.equal(await read(dir, "b.md"), "list salt");
  const right = await from([op(a.id("b.md"), "a.md")]); assert.equal((await a.all.show(right)).ops[0]!.path, "a.md"); await a.agents.answer(right, true); assert.equal(await read(dir, "a.md"), "contract sugar"); assert.equal(await read(dir, "b.md"), "list salt"); await a.close();
});

test("names that make room for each other, and a ring that can't", async () => {
  const dir = await folder({ "a.md": "A", "b.md": "B", "c.md": "C" }), a = await computer(dir, "Studio"), [x, y, z] = ["a.md", "b.md", "c.md"].map((f) => a.id(f)) as [string, string, string], chain = [`${x} -> Box/b.md`, `${y} -> Box/c.md`, `${z} -> Box/d.md`];
  await a.use("move_documents", { moves: chain }); await a.agents.answer(a.all.list()[0]!.id, true); assert.deepEqual(await everything(dir), { "b.md": "A", "c.md": "B", "d.md": "C" });
  await a.agents.undo(); assert.deepEqual(await everything(dir), { "a.md": "A", "b.md": "B", "c.md": "C" });
  assert.match((await a.use("move_documents", { moves: [`${x} -> Box/b.md`, `${y} -> Box/c.md`, `${z} -> Box/a.md`] })).text, /ring/);
  a.agents.allowed.level = 2; await a.use("move_documents", { moves: chain }); assert.deepEqual(await everything(dir), { "b.md": "A", "c.md": "B", "d.md": "C" }); await a.close();
});

test("a clock that is wrong revives nothing", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"); await a.use("edit_document", { id: a.id("Notes.md"), find: "salt", replace: "sugar" }); const { id } = a.all.list()[0]!, real = Date.now;
  try { Date.now = () => real() + 40 * 86_400_000; await a.agents.answer(id, true); await a.agents.undo(); } finally { Date.now = real; }
  const b = await computer(dir, "Laptop"); assert.equal(b.all.list(true)[0]!.undone, 1); assert.equal(b.all.list(true)[0]!.yes, 0); await a.close(); await b.close();
});

test("what is being typed is saved before a yes, and somebody else's save in between is kept", async () => {
  const dir = await folder(); let ok = true; const a: Awaited<ReturnType<typeof computer>> = await computer(dir, "Studio", undefined, {}, async () => { if (ok) await a.place.write(a.id("Notes.md"), bytes("# Notes\nsalt and pepper\n\nend, typed\n"), a.place.docs.get(a.id("Notes.md"))!.stamp); return ok; });
  await a.use("edit_document", { id: a.id("Notes.md"), find: "salt", replace: "sugar" }); const { id } = a.all.list()[0]!;
  ok = false; await assert.rejects(a.agents.answer(id, true), /can't be saved/); assert.equal(await read(dir, "Notes.md"), FILES["Notes.md"]); ok = true;
  // Between reading and writing, another program saves.
  const disk = a.place.disk, was = disk.write.bind(disk); let once = true;
  disk.write = async (p, b, base) => { if (once && p === "Notes.md" && new TextDecoder().decode(b).includes("sugar")) { once = false; await fs.writeFile(path.join(dir, p), "# Notes\nsalt and pepper\n\nend, typed, and more\n"); } return was(p, b, base); };
  await a.agents.answer(id, true); assert.equal(await read(dir, "Notes.md"), "# Notes\nsugar and pepper\n\nend, typed, and more\n"); assert.equal(Object.keys(await everything(dir)).length, 3, "no copy beside it"); await a.close();
});

test("all that fit leaves out what might be in there already", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"); await a.use("edit_document", { id: a.id("Letters/Ann.md"), find: "Dear", replace: "Dear, dear" }); const { id } = a.all.list()[0]!;
  await fs.writeFile(path.join(dir, "Letters/Ann.md"), "Dear Ann, hello"); await a.look(); assert.equal((await a.all.show(id)).ops[0]!.unsure, true);
  await assert.rejects(a.agents.answer(id, true, undefined, true), /have a look/); assert.equal(await read(dir, "Letters/Ann.md"), "Dear Ann, hello"); await a.agents.answer(id, true); assert.equal(await read(dir, "Letters/Ann.md"), "Dear, dear Ann, hello"); await a.close();
});

test("what a sync service has only announced is counted, and forged answers change nothing", async () => {
  const dir = await folder(), a = await computer(dir, "Studio"), was = await everything(dir); await a.use("edit_document", { id: a.id("Notes.md"), find: "salt", replace: "sugar" }); const { id } = a.all.list()[0]!, at = path.join(dir, ".wall/proposals");
  await fs.writeFile(path.join(at, `.${"ab".repeat(32)}.json.icloud`), "x"); await a.look(); assert.equal(a.all.late(), 1); await fs.rm(path.join(at, `.${"ab".repeat(32)}.json.icloud`)); await a.look(); assert.equal(a.all.late(), 0);
  const evil = "wicked"; await fs.mkdir(path.join(dir, `.wall/versions/${a.id("Notes.md")}`), { recursive: true });
  for (const said of ["no", "yes", "undone"]) await fs.writeFile(path.join(at, `${id}~${said}~${(Date.now() + 9e9).toString(36)}~evil.json`), JSON.stringify({ takes: [7, "../x"], ops: { 0: { doc: a.id("Notes.md"), before: await hash(evil), after: await hash(FILES["Notes.md"]!) } } }));
  await a.look(); await assert.rejects(a.agents.undo(), /nothing to undo/); assert.deepEqual(await everything(dir), was); await a.close();
});

test("two texts as passages: whatever was written comes out again", () => {
  const words = ["a", "b", "c", "", "salt", "a"], text = () => Array.from({ length: Math.floor(Math.random() * 14) }, () => words[Math.floor(Math.random() * words.length)]).join("\n");
  for (let i = 0; i < 4000; i++) { const was = text(), is = text(), e = editsOf(was, is); if (was && was !== is) assert.equal(fit(was, e), is, JSON.stringify([was, is, e])); }
  assert.deepEqual(editsOf("one\ntwo\nthree", "one\n2\nthree"), [["two", "2", 1]]); assert.deepEqual(differ(["a"], ["a"]), []); assert.deepEqual(linesOf("a\nb\nc", "a\nc\nd"), ["  a", "- b", "  c", "+ d"]);
});
