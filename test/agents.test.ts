// An agent comes in through the real gate and the real socket, to a real folder.
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { PassThrough } from "node:stream";
import test, { after, before } from "node:test";
import { connect } from "node:net";
import { type Allowed, Agents } from "../desktop/agents.ts";
import { bridge, meeting, nameOf } from "../desktop/bridge.ts";
import { LocalDisk } from "../desktop/disk.ts";
import { readWord } from "../shared/blood.ts";
import { Gate } from "../shared/gate.ts";
import { NOTHING } from "../shared/find.ts";
import { Hub } from "../shared/hub.ts";
import { Place } from "../shared/place.ts";
import { Proposals } from "../shared/proposals.ts";
import { setup, TOOLS } from "../shared/tools.ts";
import { readView } from "../shared/views.ts";

const built = path.join(import.meta.dirname, "../blood/built"), bytes = (s: string) => new TextEncoder().encode(s), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let tmp = "", gate: WebAssembly.Module, word: WebAssembly.Module, n = 0;
before(async () => { tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "wa-"))); gate = new WebAssembly.Module(await fs.readFile(path.join(built, "gate.wasm"))); word = new WebAssembly.Module(await fs.readFile(path.join(built, "read.wasm"))); });
after(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

const FILES: Record<string, string> = { "Notes.md": "# Notes\nsalt and pepper\n", "Letters/Ann.md": "Dear Ann", "Letters/Bob.txt": "Dear Bob\r\nsalt\r\n", "Letters/Copy.md": "Dear Ann", "Private/Diary.md": "salt, but secret", ".hidden/x.md": "no" };
interface Answer { result?: { content?: { text: string }[]; isError?: boolean; tools?: { name: string }[] }; error?: { message: string } }

async function open(allowed: Partial<Allowed>, asks: (what: string, data: unknown) => unknown = () => { throw new Error("nobody asked for that"); }) {
  const dir = path.join(tmp, `w${++n}`), data = path.join(tmp, `d${n}`);
  await fs.mkdir(data);
  for (const [p, t] of Object.entries(FILES)) { await fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true }); await fs.writeFile(path.join(dir, p), t); }
  const place = await Place.open(new LocalDisk(dir), { device: "Studio", name: "Box", watch: false }), hub = new Hub(() => {}), did: string[] = [];
  const all = new Proposals(hub, { device: "Studio", deviceId: "studio", changed: () => {} }); hub.drawer = (id) => void all.look(id);
  hub.add(place, "folder", dir, { x: 0, y: 0 }); await place.scan();
  const agents = new Agents({ data, hub: () => hub, proposals: () => all, find: (q) => { const ids = place.live().filter((d) => FILES[d.path]?.includes(q.replace(/^-/, ""))).map((d) => d.id); return [q.startsWith("-") ? { ...NOTHING, no: ids.join("\n") } : { ...NOTHING, best: ids.map((id) => ({ id, n: 1 })) }]; }, words: (id) => FILES[place.docs.get(id)?.path ?? ""], word: (b) => readWord(word, b), ask: async (what, _by, d) => asks(what, d), changed: () => {}, did: (_b, say) => { did.push(say); } }, { on: true, level: 0, folders: [], ...allowed });
  await agents.start();
  const input = new PassThrough(), output = new PassThrough(), over = bridge(data, path.join(built, "gate.wasm"), "1", input, output), waiting = new Map<number, (a: Answer) => void>(), notes: string[] = [];
  let text = "", id = 0;
  output.on("data", (c) => { text += String(c); let i; while ((i = text.indexOf("\n")) >= 0) { const m = JSON.parse(text.slice(0, i)) as Answer & { id?: number; method?: string }; text = text.slice(i + 1); if (m.method) notes.push(m.method); else waiting.get(m.id!)?.(m); } });
  const send = (method: string, params: unknown) => new Promise<Answer>((ok) => { waiting.set(++id, ok); input.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
  await send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude-code", version: "1" } });
  input.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  const use = async (name: string, args: object = {}) => { const r = await send("tools/call", { name, arguments: args }), t = r.result?.content?.[0]?.text ?? r.error?.message ?? ""; return { bad: !!r.error || !!r.result?.isError, text: t, get json() { return JSON.parse(t) as any; } }; };
  return { dir, data, place, hub, all, agents, send, use, notes, did, id: (p: string) => place.live().find((d) => d.path === p)!.id, read: (p: string) => fs.readFile(path.join(dir, p), "utf8"), close: async () => { input.end(); await over; agents.stop(); await place.close(); } };
}

test("looks around, and can't change anything until that is allowed", async () => {
  const w = await open({});
  try {
    assert.deepEqual((await w.send("tools/list", {})).result!.tools!.map((t) => t.name).sort(), TOOLS.filter((t) => t.level === 0).map((t) => t.name).sort());
    assert.equal((await w.use("overview")).json.documents, 5);
    assert.deepEqual((await w.use("search", { query: "salt" })).json.results.map((r: { path: string }) => r.path).sort(), ["Box/Letters/Bob.txt", "Box/Notes.md", "Box/Private/Diary.md"]);
    const without = (await w.use("search", { query: "-salt" })).json.results.map((r: { path: string }) => r.path);
    assert.ok(without.length > 0 && !without.some((p: string) => /Bob|Notes|Diary/.test(p)), String(without));
    assert.equal((await w.use("fetch", { id: w.id("Letters/Bob.txt") })).json.text, "Dear Bob\nsalt\n");
    assert.deepEqual((await w.use("list_folder", { folder: "Box" })).json.folders, ["Letters", "Private"]);
    assert.equal((await w.use("duplicates")).json.duplicates[0].documents.length, 2);
    const no = await w.use("edit_document", { id: w.id("Notes.md"), find: "salt", replace: "x" });
    assert.ok(no.bad); assert.match(no.text, /not change anything/); assert.equal(await w.read("Notes.md"), FILES["Notes.md"]);
    assert.deepEqual(w.agents.now().here, ["Claude Code"]);
    await w.agents.set({ level: 2 }); await sleep(50);
    assert.ok(w.notes.includes("notifications/tools/list_changed")); assert.equal((await w.send("tools/list", {})).result!.tools!.length, TOOLS.length);
  } finally { await w.close(); }
});

test("stays in the folders it was given", async () => {
  const w = await open({ level: 2 });
  try {
    await w.agents.set({ folders: [`${w.place.id}/Letters/`] });
    assert.equal((await w.use("overview")).json.documents, 3);
    assert.deepEqual((await w.use("search", { query: "salt" })).json.results.map((r: { path: string }) => r.path), ["Box/Letters/Bob.txt"]);
    for (const [tool, args] of [["fetch", { id: w.id("Private/Diary.md") }], ["set_aside", { ids: [w.id("Notes.md")] }], ["create_document", { path: "Box/Private/New.md", text: "x" }], ["create_document", { path: "Box/Letters/../Private/New.md", text: "x" }], ["create_document", { path: "/etc/New.md", text: "x" }], ["create_document", { path: "Box/.wall/New.md", text: "x" }], ["move_documents", { moves: [`${w.id("Letters/Ann.md")} -> Box/Private/Ann.md`] }]] as const) assert.ok((await w.use(tool, args)).bad, `${tool} ${JSON.stringify(args)}`);
    assert.deepEqual((await fs.readdir(path.join(w.dir, "Private"))).sort(), ["Diary.md"]);
  } finally { await w.close(); }
});

test("changes are asked for, written down, and can be taken back", async () => {
  const seen: { title: string; lines: string[] }[] = []; let yes = false;
  const w = await open({ level: 1 }, (what, d) => { assert.equal(what, "allow"); seen.push(d as (typeof seen)[0]); return yes; });
  try {
    const bob = w.id("Letters/Bob.txt"), edit = { id: bob, find: "Dear Bob\nsalt", replace: "Dear Bob\nsugar" };
    const no = await w.use("edit_document", edit); assert.ok(no.bad); assert.match(no.text, /said no/); assert.equal(await w.read("Letters/Bob.txt"), FILES["Letters/Bob.txt"]);
    assert.deepEqual(seen[0]!.lines, ["- Dear Bob", "- salt", "+ Dear Bob", "+ sugar"]);
    yes = true;
    const did = await w.use("edit_document", edit); assert.ok(!did.bad, did.text); assert.equal(await w.read("Letters/Bob.txt"), "Dear Bob\r\nsugar\r\n");
    const made = (await w.use("create_document", { path: "Box/Letters/New.md", text: "hello" })).json; assert.equal(await w.read("Letters/New.md"), "hello");
    assert.ok((await w.use("create_document", { path: "Box/letters/new.md", text: "x" })).bad, "never over another file, whatever its letters");
    const [ann, copy] = [w.id("Letters/Ann.md"), w.id("Letters/Copy.md")], moves = [`${ann} -> Box/Mail/Ann 1`, `${copy} -> Box/Mail/Ann 2.md`];
    assert.equal((await w.use("move_documents", { moves, only_check: true })).json.would_move, 2); assert.equal(await w.read("Letters/Ann.md"), "Dear Ann");
    assert.ok((await w.use("move_documents", { moves: [moves[0]!, `${copy} -> Box/Notes.md`] })).bad); assert.equal(await w.read("Letters/Ann.md"), "Dear Ann");
    const moved = (await w.use("move_documents", { moves })).json; assert.equal(moved.done, 2); assert.equal(await w.read("Mail/Ann 1.md"), "Dear Ann");
    await w.use("set_aside", { ids: [w.id("Notes.md")] }); assert.equal(await w.read("Set aside/Notes.md"), FILES["Notes.md"]);
    const inside = (await w.use("set_aside", { ids: [w.id("Mail/Ann 1.md")] })).json; assert.equal(await w.read("Mail/Set aside/Ann 1.md"), "Dear Ann", "the same people can read it as before");
    await w.agents.set({ folders: [`${w.place.id}/Private/`] }); assert.ok((await w.use("undo", { number: inside.change })).bad, "a change somewhere else can't be undone from here"); assert.doesNotMatch((await w.use("undo", {})).text, /Ann|Notes/); assert.equal(await w.read("Mail/Set aside/Ann 1.md"), "Dear Ann");
    await w.agents.set({ folders: [] }); await w.use("undo", { number: inside.change }); assert.equal(await w.read("Mail/Ann 1.md"), "Dear Ann");

    await w.use("undo"); assert.equal(await w.read("Notes.md"), FILES["Notes.md"]);
    await w.use("undo", { number: moved.change }); assert.equal(await w.read("Letters/Ann.md"), "Dear Ann"); assert.equal(await w.read("Letters/Copy.md"), "Dear Ann");
    await w.use("undo", { number: did.json.change }); assert.equal(await w.read("Letters/Bob.txt"), FILES["Letters/Bob.txt"]);
    assert.ok((await w.use("undo", { number: did.json.change })).bad, "only once");
    await w.use("undo", { number: made.change }); assert.equal(await w.read("Letters/Set aside/New.md"), "hello", "nothing is ever deleted");
    assert.equal(w.agents.now().log.filter((e) => e.undone).length, 5);
    await w.agents.saved(); const kept = JSON.parse(await fs.readFile(path.join(w.data, "agents.json"), "utf8")) as unknown[]; assert.equal(kept.length, w.agents.now().log.length);
  } finally { await w.close(); }
});

test("undo leaves alone what someone wrote since", async () => {
  const w = await open({ level: 2 });
  try {
    const id = w.id("Notes.md"), e = (await w.use("edit_document", { id, find: "salt", replace: "sugar" })).json, { stamp } = await w.place.read(id);
    await w.place.write(id, bytes("mine now"), stamp);
    assert.ok((await w.use("undo", { number: e.change })).bad); assert.equal(await w.read("Notes.md"), "mine now");
  } finally { await w.close(); }
});

test("undo without a number never reaches past the newest change to an older one", async () => {
  const w = await open({ level: 2 }, () => true);
  try {
    const aside = (await w.use("set_aside", { ids: [w.id("Notes.md")] })).json; await w.use("group", { ids: [w.id("Letters/Ann.md"), w.id("Letters/Bob.txt")], name: "Both" });
    const no = await w.use("undo"); assert.ok(no.bad); assert.match(no.text, /give its number/); assert.equal(await w.read("Set aside/Notes.md"), FILES["Notes.md"]);
    await w.use("undo", { number: aside.change }); assert.equal(await w.read("Notes.md"), FILES["Notes.md"]);
  } finally { await w.close(); }
});
test("a look goes to the window, and what is wrong with it comes back", async () => {
  const w = await open({}, (what, d) => { assert.equal(what, "look"); return d === null ? { how: "like this" } : d === "bad" ? { ok: false, notes: ["That isn't a look."] } : { ok: true, notes: ["Text is hard to read."] }; });
  try {
    assert.equal((await w.use("get_look")).json.how, "like this"); const bad = await w.use("try_look", { look: "bad" }); assert.ok(bad.bad); assert.equal(bad.text, "That isn't a look.");
    assert.deepEqual((await w.use("try_look", { look: "{}" })).json.could_be_better, ["Text is hard to read."]);
  } finally { await w.close(); }
});

test("nobody gets in without the key, or when it is off", async () => {
  const w = await open({ level: 2 });
  try {
    const got = await new Promise<string>((ok) => { let s = ""; const c = connect(meeting(w.data)); c.on("data", (d) => { s += String(d); }).on("close", () => ok(s)).on("error", () => {}); c.write('{"hello":"Thief","key":"guess"}\n{"call":1,"tool":"overview","args":{}}\n'); });
    assert.equal(got, ""); assert.deepEqual(w.agents.now().here, ["Claude Code"]);
    if (process.platform !== "win32") { assert.equal((await fs.stat(path.join(w.data, "agents.key"))).mode & 0o777, 0o600); assert.equal((await fs.stat(meeting(w.data))).mode & 0o777, 0o600); }
    await w.agents.set({ on: false }); await sleep(50);
    const r = await w.use("overview"); assert.ok(r.bad); assert.match(r.text, /isn't open/);
    await w.agents.set({ on: true }); assert.ok(!(await w.use("overview")).bad, "comes back by itself");
  } finally { await w.close(); }
});

test("the gate takes nonsense", () => {
  const g = Gate.open(gate, setup("1"), 2), parts = ['{"jsonrpc":"2.0",', '"id":1', '"method":"tools/call"', ',"params":{', "}}", "\u0000", "[", "é", '"\\ud800"', "1e999", "null", "\t", " ".repeat(500), '"name":"fetch"', '"arguments":', "{}"];
  let seed = 7; const r = (m: number) => (seed = (seed * 16807) % 2147483647) % m;
  for (let i = 0; i < 4000; i++) g.hear(Array.from({ length: r(9) }, () => parts[r(parts.length)]).join("").replace(/\n/g, ""));
  g.hear('{"jsonrpc":"2.0","id":"a","method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}'); g.hear('{"jsonrpc":"2.0","method":"notifications/initialized"}');
  const long = "x".repeat(300_000), said = g.hear(JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "create_document", arguments: { path: "a\tb\nc", text: long } } }));
  assert.equal(said.length, 1); assert.ok("call" in said[0]!); assert.equal(said[0].args.path, "a\tb\nc"); assert.equal((said[0].args.text as string).length, long.length);
});

test("names of agents", () => { assert.equal(nameOf({ name: "claude-ai" }), "Claude AI"); assert.equal(nameOf({ name: "x", title: "My <b>Agent</b>" }), "My bAgentb"); assert.equal(nameOf(undefined), ""); });

test("saves a view as a file, adds to it, and stays in its folders", async () => {
  const asked: { title: string; lines: string[] }[] = [], w = await open({ level: 1 }, (_what, d) => { asked.push(d as (typeof asked)[0]); return true; });
  try {
    const [ann, bob, notes] = [w.id("Letters/Ann.md"), w.id("Letters/Bob.txt"), w.id("Notes.md")], made = (await w.use("save_view", { path: "Box/Letters/Board pack", ids: [ann, notes], note: "Start here" })).json; assert.equal(made.documents, 2); assert.equal(made.path, "Box/Letters/Board pack.wall");
    assert.match(asked[0]!.title, /save a view of 2 documents as Box\/Letters\/Board pack\.wall/); assert.deepEqual(asked[0]!.lines, ["Letters/Ann.md", "Notes.md"]);
    const v = readView(await fs.readFile(path.join(w.dir, "Letters/Board pack.wall")))!; assert.deepEqual([...v.docs.keys()].sort(), [ann, notes].sort()); assert.equal(v.note, "Start here"); assert.equal(v.groups.size, 2);
    const seen = (await w.use("fetch", { id: made.id })).json; assert.deepEqual(seen.documents.map((d: { path: string }) => d.path).sort(), ["Box/Letters/Ann.md", "Box/Notes.md"]); assert.equal(seen.closed, 0); assert.equal(seen.note, "Start here");
    assert.equal((await w.use("save_view", { path: "Box/Letters/Board pack.wall", ids: [ann, bob] })).json.added, 1); assert.equal(await w.read("Letters/Ann.md"), "Dear Ann", "the documents are as they were");
    await w.agents.set({ folders: [`${w.place.id}/Letters/`] }); assert.ok((await w.use("save_view", { path: "Box/New", ids: [ann] })).bad); assert.ok((await w.use("save_view", { path: "Box/Letters/New", ids: [ann, notes] })).bad);
    const part = (await w.use("fetch", { id: made.id })).json; assert.equal(part.documents.length, 2); assert.equal(part.closed, 1); assert.doesNotMatch(JSON.stringify(part), /Notes/, "what lies outside is only counted");
    await w.agents.set({ level: 0 }); assert.ok((await w.use("save_view", { path: "Box/Letters/New", ids: [ann] })).bad); assert.deepEqual((await fs.readdir(path.join(w.dir, "Letters"))).filter((f) => f.endsWith(".wall") && f !== ".wall"), ["Board pack.wall"]);
  } finally { await w.close(); }
});
