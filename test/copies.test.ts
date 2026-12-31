// A folder that is also in the cloud exists twice, and each copy is let go of by itself. Deleting one never deletes the
// other, and before the last one goes, somebody is asked.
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
import { Place, type PlaceEvent, type PlaceOptions } from "../shared/place.ts";
import type { Changes, Doc, Where } from "../shared/types.ts";

const KEY = "local-test-key-000000000000", text = (s: string) => new TextEncoder().encode(s), str = (b: Uint8Array) => new TextDecoder().decode(b);
let tmp = "", url = "", server: ReturnType<typeof start>;
before(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), "copies-")); server = start({ data: path.join(tmp, "cloud"), app: path.join(tmp, "nothing"), key: KEY }); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
after(async () => { (server as typeof server & { hangUp(): void }).hangUp(); server.close(); server.closeAllConnections(); await fs.rm(tmp, { recursive: true, force: true }); });
const running = new Set<{ stop?(): void; close?(): Promise<void> }>(), lately = <T extends { stop?(): void; close?(): Promise<void> }>(what: T): T => { running.add(what); return what; };
afterEach(async () => { const all = [...running]; running.clear(); for (const r of all) r.stop?.(); for (const r of all) await r.close?.().catch(() => {}); });

interface Computer { p: Place; s: Sync; dir: string; said: string[]; events: PlaceEvent[]; names(): Promise<string[]>; look(): Promise<void>; off(): Promise<void>; id(path: string): string }
async function computer(name: string, o: { dir?: string; files?: Record<string, string>; wall?: PlaceOptions["wall"]; url?: string } = {}): Promise<Computer> {
  const dir = o.dir ?? (await fs.mkdtemp(path.join(tmp, "c-")));
  for (const [f, t] of Object.entries(o.files ?? {})) { await fs.mkdir(path.dirname(path.join(dir, f)), { recursive: true }); await fs.writeFile(path.join(dir, f), t); }
  const p = lately(await Place.open(new LocalDisk(dir), { device: name, name: "Papers", keeper: new SqliteKeeper(path.join(tmp, "app", `${path.basename(dir)}.db`)), watch: false, wall: o.wall })), said: string[] = [], events: PlaceEvent[] = [];
  p.on((e) => { events.push(e); if (e.type === "notice") said.push(e.text); });
  await p.scan();
  const s = lately(new Sync(p, o.url ?? url, KEY)); await s.start();
  // A file that went missing counts as gone a few seconds later. Here nobody waits for that.
  const look = async () => { await p.scan(); for (const d of p.live()) if (d.lost) d.lost -= 10_000; await p.scan(); await s.go(); };
  return { p, s, dir, said, events, look, names: async () => (await fs.readdir(dir, { recursive: true })).map((n) => n.split(path.sep).join("/")).filter((n) => !n.startsWith(".wall") && n.includes(".")).sort(), off: async () => { s.stop(); await p.close(); }, id: (f) => { const d = p.live().find((q) => q.path === f); assert.ok(d, `${f} is on the wall of ${name}`); return d.id; } };
}
const ask = async (wall: string, method: string, at: string, json?: unknown) => fetch(`${url}/api/w/${wall}${at}`, { method, headers: { authorization: `Bearer ${KEY}`, "x-wall-by": "Phone" }, ...(json ? { body: JSON.stringify(json) } : {}) });
const cloudOf = async (wall: string): Promise<Doc[]> => ((await (await ask(wall, "GET", "/changes?since=0&copies=1")).json()) as Changes).docs;
const inCloud = async (wall: string) => (await cloudOf(wall)).filter((d) => !d.gone).map((d) => d.path).sort();
const fromPhone = async (wall: string, f: string) => { const d = (await cloudOf(wall)).find((q) => q.path === f && !q.gone)!; assert.equal((await ask(wall, "DELETE", `/docs/${d.id}?base=${d.rev}&there=1`)).status, 200); return d; };

test("deleting a file on one computer leaves the cloud's copy and the other computer's", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }), one = a.id("One.txt");
  await a.p.remove([one]); await a.s.go(); await b.look(); await a.look();
  assert.deepEqual(await a.names(), ["Two.txt"]); assert.deepEqual(await b.names(), ["One.txt", "Two.txt"]); assert.deepEqual(await inCloud(a.p.id), ["One.txt", "Two.txt"]);
  assert.deepEqual([...a.p.apart.values()].map((d) => d.path), ["One.txt"]); assert.equal(b.p.apart.size, 0);
  // Somebody works on it elsewhere. It still doesn't come back here by itself.
  await fs.writeFile(path.join(b.dir, "One.txt"), "first, and more"); await b.look(); await a.look(); assert.deepEqual(await a.names(), ["Two.txt"]);
});

test("a file deleted in Finder is told about, and comes back with one click, as it is now and where it hung", async () => {
  const a = await computer("Studio Mac", { files: { "Notes/One.txt": "first", "Notes/Two.txt": "second" } }), one = a.id("Notes/One.txt"); await a.p.patch([{ id: one, rows: 3 }], []); await a.s.go();
  await fs.rm(path.join(a.dir, "Notes/One.txt")); await a.look();
  const e = a.events.find((q) => q.type === "apart"); assert.ok(e?.type === "apart"); assert.deepEqual([e.ids, e.names, e.lost], [[one], ["One.txt"], []]);
  const d = (await cloudOf(a.p.id)).find((q) => q.id === one)!; assert.equal(d.gone, false);
  await fetch(`${url}/api/w/${a.p.id}/docs/${one}?base=${d.rev}&hash=${await sha256(text("from the phone"))}`, { method: "PUT", headers: { authorization: `Bearer ${KEY}` }, body: text("from the phone") });
  await a.s.go(); assert.deepEqual(await a.names(), ["Notes/Two.txt"]);
  assert.deepEqual(await a.s.bring([one]), []); assert.equal(await fs.readFile(path.join(a.dir, "Notes/One.txt"), "utf8"), "from the phone"); assert.equal(a.p.docs.get(one)!.rows, 3); assert.equal(a.p.apart.size, 0);
  await a.look(); assert.deepEqual(await inCloud(a.p.id), ["Notes/One.txt", "Notes/Two.txt"]);
});

test("the last file of a group goes, and the group stays as it was in the cloud", async () => {
  const a = await computer("Studio Mac", { files: { "Letters/One.txt": "1", "Bills/Two.txt": "2" } }), d = a.p.docs.get(a.id("Letters/One.txt"))!, name = a.p.groups.get(d.grp)!.name;
  await a.p.remove([d.id]); await a.look(); const c = (await (await ask(a.p.id, "GET", "/changes?since=0&copies=1")).json()) as Changes; assert.deepEqual(c.groups.filter((g) => g.id === d.grp).map((g) => [g.name, g.gone]), [[name, false]]);
});

test("a file that is put back from the trash is the same document, and one with new contents is its next version", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), [one, two] = [a.id("One.txt"), a.id("Two.txt")];
  await fs.rm(path.join(a.dir, "One.txt")); await fs.rm(path.join(a.dir, "Two.txt")); await a.p.scan(); for (const d of a.p.live()) d.lost! -= 10_000; await a.p.scan(); await a.p.confirmVanished(); await a.s.go(); assert.equal(a.p.apart.size, 2);
  await fs.writeFile(path.join(a.dir, "One.txt"), "first"); await fs.writeFile(path.join(a.dir, "Two.txt"), "second, written anew"); await a.look();
  assert.deepEqual([a.id("One.txt"), a.id("Two.txt"), a.p.apart.size], [one, two, 0]);
  const c = await cloudOf(a.p.id); assert.deepEqual(c.map((d) => [d.path, d.rev, d.gone]).sort(), [["One.txt", 1, false], ["Two.txt", 2, false]]);
  assert.equal(((await (await ask(a.p.id, "GET", `/docs/${two}/versions`)).json()) as unknown[]).length, 2);
});

test("one that comes back old after it was worked on elsewhere doesn't take the place of the newer one", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "2" } }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }), one = a.id("One.txt");
  await a.p.remove([one]); await a.s.go(); await fs.writeFile(path.join(b.dir, "One.txt"), "first, and more"); await b.look(); await a.look();
  await fs.writeFile(path.join(a.dir, "One.txt"), "first"); await a.look(); await a.look(); await b.look();
  for (const c of [a, b]) { assert.deepEqual(await c.names(), ["One.txt", "Two.txt"]); assert.equal(await fs.readFile(path.join(c.dir, "One.txt"), "utf8"), "first, and more"); }
});

test("deleting in the cloud leaves the file on every computer, and nobody sends it up again by itself", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }), one = a.id("One.txt");
  await fromPhone(a.p.id, "One.txt"); for (let i = 0; i < 2; i++) { await a.look(); await b.look(); }
  for (const c of [a, b]) { assert.deepEqual(await c.names(), ["One.txt", "Two.txt"]); assert.equal(c.p.docs.get(one)!.alone, true); assert.equal(c.said.filter((s) => /One\.txt was deleted in the cloud/.test(s)).length, 1, "it is said once"); assert.equal(c.s.status.state, "ok"); assert.equal(c.s.status.pending, 0); }
  assert.deepEqual(await inCloud(a.p.id), ["Two.txt"]);
  // Working on it changes nothing about that.
  await fs.writeFile(path.join(a.dir, "One.txt"), "first, worked on"); await a.look(); assert.deepEqual(await inCloud(a.p.id), ["Two.txt"]);
  // Asked to, it goes up again as the same document, and the other computer joins in.
  await a.s.sendUp([one]); assert.deepEqual(await inCloud(a.p.id), ["One.txt", "Two.txt"]); await b.look(); await a.look();
  for (const c of [a, b]) { assert.equal(c.p.docs.get(one)!.alone, undefined); assert.equal(await fs.readFile(path.join(c.dir, "One.txt"), "utf8"), "first, worked on"); assert.deepEqual(await c.names(), ["One.txt", "Two.txt"]); }
});

test("what the phone deletes and puts back is one document everywhere", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first" } }), one = a.id("One.txt"), d = await fromPhone(a.p.id, "One.txt"); await a.look(); assert.equal(a.p.docs.get(one)!.alone, true);
  const r = await fetch(`${url}/api/w/${a.p.id}/docs/${one}?base=${d.rev}&hash=${d.hash}&back=1`, { method: "PUT", headers: { authorization: `Bearer ${KEY}` }, body: text("first") }); assert.equal(r.status, 200); assert.equal(((await r.json()) as Doc).gone, false);
  await a.look(); assert.equal(a.p.docs.get(one)!.alone, undefined); assert.deepEqual(await a.names(), ["One.txt"]); assert.deepEqual(await inCloud(a.p.id), ["One.txt"]);
});

test("the cloud knows which computers have a copy, and says so before the last one goes", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), one = a.id("One.txt"), two = a.id("Two.txt");
  const where = async () => (await (await ask(a.p.id, "POST", "/where", { ids: [one, two, "nobody12"] })).json()) as Where, on = async (id: string) => { const w = await where(); return w.docs.find((d) => d.id === id)!.on.map((h) => w.holders.find((q) => q.id === h)!.name).sort(); };
  await a.s.go(); assert.deepEqual(await on(one), ["Studio Mac"]);
  const b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }); await b.s.go(); assert.deepEqual(await on(one), ["Laptop", "Studio Mac"]);
  await a.p.remove([one]); await a.s.go(); assert.deepEqual(await on(one), ["Laptop"]); assert.deepEqual(await on(two), ["Laptop", "Studio Mac"]);
  // Moving a window doesn't change who has the file, not even for a computer that is switched off.
  await b.off(); await a.p.patch([{ id: two, rows: 2 }], []); await a.s.go(); assert.deepEqual(await on(two), ["Laptop", "Studio Mac"]);
  // New contents do: a computer that is switched off has the ones from before.
  await fs.writeFile(path.join(a.dir, "Two.txt"), "second, and more"); await a.look(); await a.s.go(); assert.deepEqual(await on(two), ["Studio Mac"]);
  assert.deepEqual((await where()).docs.find((d) => d.id === "nobody12"), undefined);
  // It is remembered over a restart, on both sides.
  await a.off(); const again = await computer("Studio Mac", { dir: a.dir }); await again.s.go(); assert.deepEqual([...again.p.apart.keys()], [one]); assert.deepEqual(await on(one), ["Laptop"]);
});

test("before a file is deleted here, it is certain whether there is another copy", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second", "Three.txt": "third" } }), [one, two, three] = [a.id("One.txt"), a.id("Two.txt"), a.id("Three.txt")];
  assert.deepEqual(await a.s.others([one, two]), { only: [], unsure: [], on: [] });
  // Changed a moment ago: it goes up first, and then the answer is yes again.
  await fs.writeFile(path.join(a.dir, "Two.txt"), "second, and more"); await a.p.scan(); assert.deepEqual(await a.s.others([two]), { only: [], unsure: [], on: [] }); assert.equal((await cloudOf(a.p.id)).find((d) => d.id === two)!.rev, 2);
  await fromPhone(a.p.id, "One.txt"); assert.deepEqual(await a.s.others([one, three]), { only: [one], unsure: [], on: [] }, "deleted on the phone a moment ago, and not heard of here");
  a.s.stop(); const lost = lately(new Sync(a.p, "http://127.0.0.1:9", KEY)); assert.deepEqual(await lost.others([three]), { only: [], unsure: [three], on: [] });
});

test("the cloud's copy can be deleted from here too, but the last one only on purpose", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }), [one, two] = [a.id("One.txt"), a.id("Two.txt")];
  await b.s.go(); await a.p.remove([one, two]); await b.p.remove([two]); await a.s.go(); await b.s.go();
  assert.deepEqual(await a.s.deleteThere([one, two]), [two], "nobody else has that one"); assert.deepEqual(await inCloud(a.p.id), ["Two.txt"]); assert.deepEqual([...a.p.apart.keys()], [two]);
  assert.deepEqual(await a.s.deleteThere([two], true), []); assert.deepEqual(await inCloud(a.p.id), []); assert.equal(a.p.apart.size, 0);
  await b.look(); assert.equal(b.p.apart.size, 0, "there is nothing left to bring back"); assert.deepEqual(await b.names(), ["One.txt"]);
});

test("if the cloud is emptied, everything goes up again, and what was only there is named", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }); await a.p.remove([a.id("One.txt")]); await a.s.go(); assert.equal(a.p.apart.size, 1); await a.off();
  const other = start({ data: path.join(tmp, "other"), app: path.join(tmp, "nothing"), key: KEY }); await new Promise<void>((ok) => other.listen(0, "127.0.0.1", ok)); const at = `http://127.0.0.1:${(other.address() as AddressInfo).port}`;
  try {
    const again = await computer("Studio Mac", { dir: a.dir, url: at }); assert.equal(again.s.status.state, "ok"); assert.equal(again.p.apart.size, 0); assert.match(again.said.join(" "), /One\.txt/); assert.ok(again.p.live()[0]!.cloud); again.s.stop();
  } finally { (other as typeof other & { hangUp(): void }).hangUp(); other.close(); other.closeAllConnections(); }
});

test("what was deleted while the app was closed stays away, also if somebody works on it elsewhere", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }), one = a.id("One.txt");
  await a.off(); await fs.rm(path.join(a.dir, "One.txt")); await fs.writeFile(path.join(b.dir, "One.txt"), "first, and more"); await b.look();
  const again = await computer("Studio Mac", { dir: a.dir }); await again.look(); await again.look();
  assert.deepEqual(await again.names(), ["Two.txt"]); assert.deepEqual([...again.p.apart.keys()], [one]); assert.deepEqual(again.p.live().map((d) => d.path), ["Two.txt"]);
});

test("a file that is deleted in the very moment in which its news arrives doesn't come back, and the cloud hears of it", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }), one = a.id("One.txt"), real = globalThis.fetch;
  // Deleted in the cloud and kept on both. The laptop works on it and sends it up again.
  await fromPhone(a.p.id, "One.txt"); await a.look(); await b.look(); await fs.writeFile(path.join(b.dir, "One.txt"), "first, and more"); await b.look();
  let asked!: () => void, go!: () => void; const on = new Promise<void>((ok) => { asked = ok; }), held = new Promise<void>((ok) => { go = ok; });
  globalThis.fetch = (async (u: string, init: RequestInit) => { if (String(u).includes("/files/")) { asked(); await held; } return real(u, init); }) as typeof fetch;
  // The cloud tells the other computer at once, so this has to be in place before it goes up.
  try { await b.s.sendUp([one]); const run = a.s.go(); await on; await a.p.remove([one]); go(); await run; } finally { globalThis.fetch = real; }
  await a.look(); await b.look(); assert.deepEqual(await a.names(), ["Two.txt"]); assert.deepEqual([...a.p.apart.keys()], [one]);
  const w = (await (await ask(a.p.id, "POST", "/where", { ids: [one] })).json()) as Where; assert.deepEqual(w.docs[0]!.on, [b.p.deviceId]);
  await fs.writeFile(path.join(b.dir, "One.txt"), "first, and still more"); await b.look(); await a.look(); assert.deepEqual(await a.names(), ["Two.txt"]);
});

test("a file that is deleted while it goes up is only in the cloud, and can be brought back", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first" } }), real = globalThis.fetch;
  await fs.writeFile(path.join(a.dir, "Film.txt"), "a long film"); await a.p.scan(); const film = a.id("Film.txt");
  globalThis.fetch = (async (u: string, init: RequestInit) => { const r = await real(u, init); if (init?.method === "PUT") await a.p.remove([film]); return r; }) as typeof fetch;
  try { await a.s.go(); } finally { globalThis.fetch = real; }
  await a.look(); assert.deepEqual(await a.names(), ["One.txt"]); assert.deepEqual([...a.p.apart.keys()], [film]); assert.deepEqual(await inCloud(a.p.id), ["Film.txt", "One.txt"]);
  assert.deepEqual(await a.s.bring([film]), []); assert.equal(await fs.readFile(path.join(a.dir, "Film.txt"), "utf8"), "a long film");
});

test("what was deleted on a computer and in the cloud doesn't come back there when the phone puts it back", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), one = a.id("One.txt");
  await a.p.remove([one]); await a.s.go(); const d = await fromPhone(a.p.id, "One.txt"); await a.look(); assert.equal(a.p.apart.size, 0);
  const now = (await cloudOf(a.p.id)).find((q) => q.id === one)!;
  await fetch(`${url}/api/w/${a.p.id}/docs/${one}?base=${now.rev}&hash=${d.hash}&back=1`, { method: "PUT", headers: { authorization: `Bearer ${KEY}` }, body: text("first") });
  await a.look(); assert.deepEqual(await a.names(), ["Two.txt"]); assert.deepEqual([...a.p.apart.keys()], [one], "it can be brought back again");
});

test("a copy that stayed behind doesn't take the place of a newer one, and work on it isn't lost", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "monday", "Two.txt": "second" } }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }), [one, two] = [a.id("One.txt"), a.id("Two.txt")];
  await a.off(); await fs.writeFile(path.join(b.dir, "One.txt"), "monday and tuesday"); await b.look(); await fromPhone(a.p.id, "One.txt"); await b.look();
  const again = await computer("Studio Mac", { dir: a.dir }); assert.ok(again.p.docs.get(one)!.alone);
  await again.s.sendUp([one]); await again.look(); await b.look();
  for (const c of [again, b]) assert.equal(await fs.readFile(path.join(c.dir, "One.txt"), "utf8"), "monday and tuesday", "the newer one came back");
  // The other way round: somebody goes on writing in the copy that stayed, and then the old one is put back in the cloud.
  const d = await fromPhone(a.p.id, "Two.txt"); await again.look(); await fs.writeFile(path.join(again.dir, "Two.txt"), "second, and an hour of work"); await again.look();
  const now = (await cloudOf(a.p.id)).find((q) => q.id === two)!; await fetch(`${url}/api/w/${a.p.id}/docs/${two}?base=${now.rev}&hash=${d.hash}&back=1`, { method: "PUT", headers: { authorization: `Bearer ${KEY}` }, body: text("second") });
  await again.look(); await again.look(); assert.equal(await fs.readFile(path.join(again.dir, "Two.txt"), "utf8"), "second, and an hour of work"); assert.deepEqual(await again.names(), ["One.txt", "Two.txt"]);
});

test("a file gets a new name just after another program wrote in it, and what was written still goes up", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first" } }), one = a.id("One.txt");
  await fs.writeFile(path.join(a.dir, "One.txt"), "first, and more"); await a.p.patch([{ id: one, path: "New.txt" }], []); await a.look();
  const d = (await cloudOf(a.p.id)).find((q) => q.id === one)!; assert.equal(d.path, "New.txt"); assert.equal(d.hash, await sha256(text("first, and more"))); assert.deepEqual((await a.p.versions(one)).map((v) => v.hash)[0], d.hash);
});

test("a computer that stops syncing doesn't count as another copy any more", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first" } }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }), one = a.id("One.txt");
  await a.look(); assert.deepEqual(await b.s.others([one]), { only: [], unsure: [], on: [] });
  assert.equal(await a.s.leave(), true); const w = (await (await ask(a.p.id, "POST", "/where", { ids: [one] })).json()) as Where; assert.deepEqual(w.docs[0]!.on, [b.p.deviceId]);
});

test("one that is deleted in the cloud while it is brought back is the only copy, and says so", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), one = a.id("One.txt"), real = globalThis.fetch;
  await a.p.remove([one]); await a.s.go(); let asked!: () => void, go!: () => void; const on = new Promise<void>((ok) => { asked = ok; }), held = new Promise<void>((ok) => { go = ok; });
  globalThis.fetch = (async (u: string, init: RequestInit) => { if (String(u).includes("/files/")) { asked(); await held; } return real(u, init); }) as typeof fetch;
  try { const back = a.s.bring([one]); await on; await fromPhone(a.p.id, "One.txt"); await a.s.go(); go(); await back; } finally { globalThis.fetch = real; }
  await a.look(); assert.deepEqual(await a.names(), ["One.txt", "Two.txt"]); assert.equal(a.p.docs.get(one)!.alone, true); assert.deepEqual(await inCloud(a.p.id), ["Two.txt"]);
  await a.s.sendUp([one]); assert.deepEqual(await inCloud(a.p.id), ["One.txt", "Two.txt"]);
});

test("after a file is gone everywhere, another one of the same name is a document of its own", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), one = a.id("One.txt");
  await a.p.remove([one]); await a.s.go(); assert.deepEqual(await a.s.deleteThere([one], true), []); await a.off();
  const again = await computer("Studio Mac", { dir: a.dir }); await fs.writeFile(path.join(a.dir, "One.txt"), "something else"); await again.look(); assert.notEqual(again.id("One.txt"), one);
  // The phone puts the old one back. It is in the cloud then, and doesn't push itself in front of the new one here.
  const now = (await cloudOf(a.p.id)).find((q) => q.id === one)!; await fetch(`${url}/api/w/${a.p.id}/docs/${one}?base=${now.rev}&hash=${now.hash}&back=1`, { method: "PUT", headers: { authorization: `Bearer ${KEY}` }, body: text("first") });
  await again.look(); await again.look(); assert.equal(await fs.readFile(path.join(a.dir, "One.txt"), "utf8"), "something else"); assert.deepEqual(await again.names(), ["One.txt", "Two.txt"]); assert.deepEqual([...again.p.apart.keys()], [one]);
});

test("a file that moves to another folder stays the same document, whichever of the two folders is looked at first", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Notes/Two.txt": "second" } }), one = a.id("One.txt"), glance = (dir: string) => (a.p as unknown as { glance(dirs: string[]): Promise<void> }).glance([dir]);
  await fs.rename(path.join(a.dir, "One.txt"), path.join(a.dir, "Notes/Uno.txt")); await glance("Notes"); await glance("");
  assert.equal(a.id("Notes/Uno.txt"), one); assert.equal(a.p.docs.size, 2); await a.look(); assert.deepEqual(await inCloud(a.p.id), ["Notes/Two.txt", "Notes/Uno.txt"]);
  // A copy beside the original is a new document.
  await fs.copyFile(path.join(a.dir, "Notes/Uno.txt"), path.join(a.dir, "Uno.txt")); await glance(""); assert.equal(a.p.docs.size, 3); assert.equal(a.id("Notes/Uno.txt"), one);
});

const phoneSends = async (wall: string, id: string, t: string, more = "") => { const d = (await cloudOf(wall)).find((q) => q.id === id)!; const r = await fetch(`${url}/api/w/${wall}/docs/${id}?base=${d.rev}&hash=${await sha256(text(t))}${more}`, { method: "PUT", headers: { authorization: `Bearer ${KEY}` }, body: text(t) }); assert.equal(r.status, 200); };
const pair = async (files: Record<string, string>) => { const a = await computer("Studio Mac", { files }), b = await computer("Laptop", { wall: { id: a.p.id, name: "Papers" } }); await b.s.go(); await a.s.go(); return { a, b, wall: a.p.id }; };
const inside = (c: Computer, f: string) => fs.readFile(path.join(c.dir, f), "utf8");

test("after the cloud's copy is deleted, a computer counts only if it says that it still has the file, as it is here", async () => {
  const { a, b, wall } = await pair({ "One.txt": "first", "Two.txt": "second", "Three.txt": "third" }), [one, two, three] = [a.id("One.txt"), a.id("Two.txt"), a.id("Three.txt")];
  // One is deleted on the laptop and then in the cloud, two the other way round, and three is worked on there.
  await b.p.remove([one]); await b.s.go(); for (const f of ["One.txt", "Two.txt", "Three.txt"]) await fromPhone(wall, f); await a.s.go(); await b.s.go();
  assert.deepEqual(await a.s.others([two, three]), { only: [], unsure: [], on: ["Laptop"] }); assert.deepEqual(await a.s.others([one]), { only: [one], unsure: [], on: [] });
  await b.p.remove([two]); await fs.writeFile(path.join(b.dir, "Three.txt"), "something else altogether"); await b.look();
  assert.deepEqual((await a.s.others([one, two, three])).only.sort(), [one, two, three].sort());
});

test("computers that share one folder have one copy between them", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), one = a.id("One.txt"), wall = a.p.id;
  const p = lately(await Place.open(new LocalDisk(a.dir), { device: "Laptop", name: "Papers", keeper: new SqliteKeeper(path.join(tmp, "app", "beside.db")), watch: false })); await p.scan(); const s = lately(new Sync(p, url, KEY)); await s.start();
  a.p.beside.add(p.deviceId); p.beside.add(a.p.deviceId); await fromPhone(wall, "One.txt"); await a.s.go(); await s.go(); await a.s.go();
  assert.deepEqual(await a.s.others([one]), { only: [one], unsure: [], on: [] });
});

test("the texts of a Scrivener project count only where the project is, and come back as files of their own", async () => {
  const { a, b } = await pair({ "One.txt": "first" }), row = { id: "chapter12", path: "Novel.scriv/Draft/Chapter 1.rtf" };
  const meta = encodeURIComponent(JSON.stringify({ path: row.path, grp: "loose", col: "a0", ord: "a0", rows: 4, fit: false, min: false, lt: Date.now() })), words = text("{\\rtf1 one}");
  assert.equal((await fetch(`${url}/api/w/${a.p.id}/docs/${row.id}?base=0&hash=${await sha256(words)}`, { method: "PUT", headers: { authorization: `Bearer ${KEY}`, "x-wall-meta": meta }, body: words })).status, 200);
  await a.s.go(); await b.s.go(); assert.deepEqual(await b.names(), ["One.txt"]); assert.deepEqual(b.p.missed, [], "nobody deleted it here");
  const w = (await (await ask(a.p.id, "POST", "/where", { ids: [row.id] })).json()) as Where; assert.deepEqual(w.docs[0]!.on, []);
  assert.deepEqual(await b.s.bring([row.id]), []); assert.deepEqual(await b.names(), ["Chapter 1.rtf", "One.txt"]); await b.s.go(); await a.s.go(); assert.deepEqual(await a.names(), ["Chapter 1.rtf", "One.txt"]);
});

test("a new file isn't taken for a deleted one because both have the same size and date", async () => {
  const { a, b } = await pair({ "scan-001.txt": "PAGE ONE", "Two.txt": "second" }), when = new Date(1_700_000_000_000), one = path.join(a.dir, "scan-001.txt"); await fs.utimes(one, when, when); await a.look();
  await fs.writeFile(path.join(a.dir, "scan-002.txt"), "PAGE TWO"); await fs.utimes(path.join(a.dir, "scan-002.txt"), when, when); await fs.rm(one); await a.look(); await b.look();
  assert.equal(await inside(b, "scan-002.txt"), "PAGE TWO"); assert.equal(await inside(b, "scan-001.txt"), "PAGE ONE");
});

test("a file that was changed in two places and can't be written to is copied once, however often it is tried", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async () => {
  const { a, wall } = await pair({ "One.txt": "first", "Two.txt": "second" }), one = a.id("One.txt"), file = path.join(a.dir, "One.txt");
  await fs.writeFile(file, "from the train"); await a.p.scan(); await phoneSends(wall, one, "from the desk"); await fs.chmod(file, 0o444);
  for (let i = 0; i < 4; i++) await a.look(); assert.equal((await a.names()).length, 3); assert.equal(await inside(a, "One.txt"), "from the train");
  await fs.chmod(file, 0o644); await a.look(); assert.equal(await inside(a, "One.txt"), "from the desk"); assert.equal((await a.names()).length, 3);
});

test("what is brought back is in step again, and somebody else's new file of an old name arrives", async () => {
  const { a, b } = await pair({ "One.txt": "first" });
  await fs.writeFile(path.join(b.dir, "Untitled.txt"), "nothing yet"); await b.p.scan(); await b.p.remove([b.id("Untitled.txt")]);
  await fs.writeFile(path.join(a.dir, "Untitled.txt"), "the plan for the summer"); await a.look(); await b.look(); assert.equal(await inside(b, "Untitled.txt"), "the plan for the summer"); assert.deepEqual(b.p.missed, []);
  const id = b.id("Untitled.txt"); await b.p.remove([id]); await b.s.go(); assert.deepEqual(await b.s.bring([id]), []); await fs.writeFile(path.join(b.dir, "Untitled.txt"), "the plan, and more"); await b.look(); await a.look();
  assert.equal(b.p.docs.get(id)!.alone, undefined); assert.equal(await inside(a, "Untitled.txt"), "the plan, and more");
});

test("a copy that stayed here keeps the name it got here when it goes up again", async () => {
  const { a, b, wall } = await pair({ "One.txt": "first", "Two.txt": "second" }), one = a.id("One.txt"); await b.p.remove([b.id("One.txt")]); await b.s.go();
  await fromPhone(wall, "One.txt"); await a.s.go(); await a.p.patch([{ id: one, path: "Contract, signed.txt", rows: 9 }], []); await a.s.sendUp([one]); await a.look();
  assert.deepEqual(await inCloud(wall), ["Contract, signed.txt", "Two.txt"]); assert.deepEqual(await a.names(), ["Contract, signed.txt", "Two.txt"]); assert.equal(a.p.docs.get(one)!.rows, 9);
});

test("if somebody goes back to an earlier version in the cloud, a copy that stayed behind doesn't undo that", async () => {
  const { a, wall } = await pair({ "One.txt": "monday", "Two.txt": "second" }), one = a.id("One.txt"); await fs.writeFile(path.join(a.dir, "One.txt"), "monday and nonsense"); await a.look();
  await fromPhone(wall, "One.txt"); await a.s.go(); await phoneSends(wall, one, "monday and nonsense", "&back=1"); await phoneSends(wall, one, "monday"); await a.look(); await a.look();
  assert.equal(await inside(a, "One.txt"), "monday"); assert.equal((await cloudOf(wall)).find((d) => d.id === one)!.hash, await sha256(text("monday")));
});

test("a file that Dropbox has brought already isn't brought a second time by the cloud", async () => {
  const { a, b, wall } = await pair({ "One.txt": "first" });
  await fs.writeFile(path.join(a.dir, "New.txt"), "new"); await a.look(); await fs.writeFile(path.join(b.dir, "New.txt"), "new"); await b.s.go(); await b.look(); await a.look();
  assert.deepEqual(await b.names(), ["New.txt", "One.txt"]); assert.deepEqual(await inCloud(wall), ["New.txt", "One.txt"]);
});

test("the same cloud under a new address is still the same, and after a stay in another one nothing comes back that was deleted here", async () => {
  const { a, wall } = await pair({ "One.txt": "first", "Two.txt": "second" }); await a.p.remove([a.id("One.txt")]); await a.s.go(); a.s.stop();
  const next = lately(new Sync(a.p, url.replace("127.0.0.1", "localhost"), KEY)); await next.start(); assert.equal(next.status.state, "ok"); assert.deepEqual(await a.names(), ["Two.txt"]); assert.equal(a.p.missed.length, 1); assert.deepEqual(a.said.filter((s) => /used before/.test(s)), []); next.stop();
  const other = start({ data: path.join(tmp, "detour"), app: path.join(tmp, "nothing"), key: KEY }); await new Promise<void>((ok) => other.listen(0, "127.0.0.1", ok));
  try { const away = lately(new Sync(a.p, `http://127.0.0.1:${(other.address() as AddressInfo).port}`, KEY)); await away.start(); assert.equal(away.status.state, "ok"); assert.ok(a.said.some((s) => /used before/.test(s))); away.stop(); } finally { (other as typeof other & { hangUp(): void }).hangUp(); other.close(); other.closeAllConnections(); }
  const back = lately(new Sync(a.p, url, KEY)); await back.start(); assert.equal(back.status.state, "ok"); assert.deepEqual(await a.names(), ["Two.txt"]); assert.deepEqual(a.p.missed.map((d) => d.path), ["One.txt"]); assert.deepEqual(await inCloud(wall), ["One.txt", "Two.txt"]);
});

test("a computer with an older version isn't told what was deleted in the cloud, and its copies don't count", async () => {
  const { a, wall } = await pair({ "One.txt": "first", "Two.txt": "second" }), two = a.id("Two.txt"); await fromPhone(wall, "One.txt");
  const old = (await (await fetch(`${url}/api/w/${wall}/changes?since=0`, { headers: { authorization: `Bearer ${KEY}`, "x-wall-by": "Laptop" } })).json()) as Changes; assert.deepEqual(old.docs.map((d) => d.path), ["Two.txt"]);
  const w = (await (await ask(wall, "POST", "/where", { ids: [two] })).json()) as Where; assert.deepEqual(w.docs[0]!.on.map((h) => w.holders.find((q) => q.id === h)!.name), ["Studio Mac"]);
});

test("what an older version deleted here without a note is found and listed after the update", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first", "Two.txt": "second" } }), one = a.id("One.txt"); await a.s.go(); await a.off();
  // As version 0.3.0 leaves it: the row is gone, and so is the mark that somebody keeps track.
  const k = new SqliteKeeper(path.join(tmp, "app", `${path.basename(a.dir)}.db`)), was = (await k.load())!, { copies: _, ...facts } = was.facts; k.save({ facts, docs: [], gone: [one], groups: [] }); k.close(); await fs.rm(path.join(a.dir, "One.txt"));
  const again = await computer("Studio Mac", { dir: a.dir }); assert.deepEqual(again.p.missed.map((d) => d.path), ["One.txt"]); assert.deepEqual(await again.names(), ["Two.txt"]); assert.deepEqual(await again.s.deleteThere([one]), [one], "it is the last copy");
});

test("a file written anew under a deleted name doesn't push aside what somebody else wrote in between", async () => {
  for (const heard of [false, true]) {
    const { a, b, wall } = await pair({ "One.txt": "first" }), one = a.id("One.txt");
    await fs.writeFile(path.join(b.dir, "One.txt"), "from the laptop"); await b.p.scan();
    await fs.writeFile(path.join(a.dir, "One.txt"), "from the studio"); await a.look();
    await b.p.remove([one]); if (heard) await b.s.go();
    await fs.writeFile(path.join(b.dir, "One.txt"), "written anew"); await b.look(); await b.look(); await a.look(); await a.look();
    for (const c of [a, b]) assert.deepEqual((await Promise.all((await c.names()).map((f) => inside(c, f)))).sort(), ["from the studio", "written anew"], `${c.p.device}, ${heard}`);
    assert.equal((await inCloud(wall)).length, 2);
  }
});

test("a file that is opened while it gets another name is read all the same", async () => {
  const a = await computer("Studio Mac", { files: { "One.txt": "first" } }), one = a.id("One.txt"), disk = a.p.disk as unknown as { move(...x: unknown[]): Promise<unknown> }, move = disk.move.bind(disk); let read: Promise<{ bytes: Uint8Array }> | undefined;
  disk.move = async (...x) => { const r = await move(...x); read = a.p.read(one); await new Promise((ok) => setTimeout(ok, 40)); return r; };
  await a.p.patch([{ id: one, path: "Uno.txt" }], []); assert.equal(new TextDecoder().decode((await read!).bytes), "first");
  await fs.rm(path.join(a.dir, "Uno.txt")); await assert.rejects(a.p.read(one), "one that is gone still says so");
});

test("a folder without a cloud goes on as before", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "plain-")); await fs.writeFile(path.join(dir, "One.txt"), "first"); await fs.writeFile(path.join(dir, "Two.txt"), "second");
  const p = lately(await Place.open(new LocalDisk(dir), { device: "Studio Mac", name: "Plain", watch: false })), kinds: string[] = []; p.on((e) => kinds.push(e.type)); await p.scan();
  await p.remove([p.at("One.txt")!.id]); assert.equal(p.apart.size, 0); assert.equal((await fs.readdir(path.join(dir, ".wall/trash"))).length, 1);
  await fs.rm(path.join(dir, "Two.txt")); await p.scan(); p.live()[0]!.lost! -= 10_000; await p.scan(); assert.ok(!kinds.includes("apart"));
  assert.equal(str(text("x")), "x");
});
