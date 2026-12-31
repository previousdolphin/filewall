// Several people in one folder, with different access to parts of it. What the app writes down must never tell anybody
// more than the storage itself lets them see. Access is taken away with the file system's own permissions.
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import test, { after, before } from "node:test";
import { LocalDisk } from "../desktop/disk.ts";
import { stillThat } from "../desktop/storages.ts";
import { idOf } from "../shared/disk.ts";
import { Hub } from "../shared/hub.ts";
import { Place } from "../shared/place.ts";
import { Proposals } from "../shared/proposals.ts";
import { S3Disk } from "../shared/s3.ts";
import { DavDisk } from "../shared/webdav.ts";

const bytes = (s: string) => new TextEncoder().encode(s), str = (b: Uint8Array) => new TextDecoder().decode(b), root = process.getuid?.() === 0, skip = (root || process.platform === "win32") && "this account can open everything";
let tmp = "", n = 0;
const opened: Place[] = [];
before(async () => { tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "wall-share-"))); });
after(async () => { for (const p of opened) await p.close().catch(() => {}); await open(tmp); await fs.rm(tmp, { recursive: true, force: true }); });

const FILES = { "Plan.md": "# plan", "Handbook/Rules.md": "wash your hands", "Payroll/Salaries.md": "Mira 91000", "Payroll/Bonus round.md": "Joss 500", "Projects/Alpha/Brief.md": "brief one" };
const folder = async (files: Record<string, string> = FILES) => { const dir = path.join(tmp, String(++n)); for (const [p, t] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true }); await fs.writeFile(path.join(dir, p), t); } return dir; };
const come = async (dir: string, device: string, who = device) => { const place = await Place.open(new LocalDisk(dir), { device: `${device}'s Mac`, deviceId: device.toLowerCase(), who: { id: `person${who.toLowerCase()}`, name: who }, name: "Company", watch: false }); opened.push(place); await place.scan(); const hub = new Hub(() => {}); hub.add(place, "folder", dir, null); const all = new Proposals(hub, { device, deviceId: device.toLowerCase(), changed: () => {} }); await all.look(place.id); return { place, all, at: (p: string) => { const d = place.live().find((q) => q.path === p); assert.ok(d, `${p} is on the wall`); return d; }, names: () => place.live().map((d) => d.path).sort() }; };
const told = (p: Place) => (p as unknown as { share(): Promise<void> }).share();
/** Nobody but the owner of a folder is let in, or let write. */
const shut = (dir: string, name: string) => fs.chmod(path.join(dir, name), 0o000), open = async (dir: string): Promise<void> => { await fs.chmod(dir, 0o755).catch(() => {}); for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) if (e.isDirectory()) await open(path.join(dir, e.name)); };
const only = async (dir: string) => { for (const e of await fs.readdir(dir, { withFileTypes: true, recursive: true })) await fs.chmod(path.join(e.parentPath, e.name), e.isDirectory() ? 0o555 : 0o444); await fs.chmod(dir, 0o555); };
/** Everything somebody can read in a folder, with the names of the files. */
const all = async (dir: string): Promise<string> => { let out = ""; for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) { const f = path.join(dir, e.name); out += `${path.relative(tmp, f)}\n`; out += e.isDirectory() ? await all(f) : `${await fs.readFile(f, "utf8").catch(() => "")}\n`; } return out; };
const SECRET = /Salaries|Mira|Bonus|Joss|Layoffs/;

test("nothing about a restricted folder can be read outside of it: versions, suggestions, names of files and groups", { skip }, async () => {
  const dir = await folder(), ann = await come(dir, "Ann"), pay = ann.at("Payroll/Salaries.md"), bonus = ann.at("Payroll/Bonus round.md");
  const { stamp } = await ann.place.read(pay.id); await ann.place.write(pay.id, bytes("Mira 95000"), stamp);
  await ann.place.patch([{ id: bonus.id, path: "Payroll/Bonus for Joss.md" }], [{ id: pay.grp, name: "Layoffs in March" }]);
  await ann.all.make(ann.place.id, "Ann", false, "tidy", [{ do: "move", doc: pay.id, path: pay.path, to: "Payroll/Mira.md" }, { do: "move", doc: ann.at("Plan.md").id, path: "Plan.md", to: "The plan.md" }]);
  await told(ann.place);
  assert.match(await all(path.join(dir, "Payroll")), /Mira 91000[^]*Layoffs in March|Layoffs in March[^]*Mira 91000/, "all of it is kept, beside the documents");
  await shut(dir, "Payroll");
  const seen = await all(dir); assert.doesNotMatch(seen, SECRET); assert.match(seen, /The plan\.md/);
  const ben = await come(dir, "Ben"); assert.deepEqual(ben.names(), ["Handbook/Rules.md", "Plan.md", "Projects/Alpha/Brief.md"]);
  const [one] = ben.all.list(); assert.equal(one!.parts, 1); assert.equal(one!.hidden, 1, "there is more to it, and that is all one learns");
  assert.doesNotMatch(JSON.stringify([ben.place.live(), [...ben.place.groups.values()].map((g) => g.name), await ben.all.show(one!.id)]), SECRET);
  await ben.all.accept(one!.id); assert.ok(ben.names().includes("The plan.md"));
  await fs.chmod(path.join(dir, "Payroll"), 0o755); await ann.place.scan(); await ann.all.look(ann.place.id); const [mine] = ann.all.list(); assert.equal(mine!.open, 1); assert.equal(mine!.yes, 1);
  await ann.all.accept(mine!.id); assert.ok(ann.names().includes("Payroll/Mira.md")); assert.deepEqual(ann.all.list(), []);
});

test("earlier versions stay with the people who could read them, and are found from the new place", { skip }, async () => {
  const dir = await folder(), ann = await come(dir, "Ann"), d = ann.at("Payroll/Salaries.md"), { stamp } = await ann.place.read(d.id); await ann.place.write(d.id, bytes("nothing in here any more"), stamp);
  await ann.place.patch([{ id: d.id, path: "Handbook/Money.md" }], []);
  const [, old] = await ann.place.versions(d.id); assert.equal(str(await ann.place.readVersion(d.id, old!.hash)), "Mira 91000", "whoever could read it still can");
  await fs.rename(path.join(dir, "Handbook/Money.md"), path.join(dir, "Money.md")); await ann.place.scan(); assert.equal(ann.at("Money.md").id, d.id); assert.equal((await ann.place.versions(d.id)).length, 2);
  await shut(dir, "Payroll"); assert.doesNotMatch(await all(dir), SECRET, "cleaning a file and then showing it to more people doesn't show them what was in it");
  const ben = await come(dir, "Ben"); assert.equal((await ben.place.versions(ben.at("Money.md").id)).length, 1); await fs.chmod(path.join(dir, "Payroll"), 0o755);
});

test("what was being written when its folder went away isn't put where other people can read it", async () => {
  const dir = await folder(), ann = await come(dir, "Ann"), d = ann.at("Payroll/Salaries.md"), { stamp } = await ann.place.read(d.id);
  await fs.rm(path.join(dir, "Payroll"), { recursive: true }); await ann.place.scan();
  await assert.rejects(ann.place.write(d.id, bytes("Mira 99000"), stamp), /isn't there any more/); assert.doesNotMatch(await all(dir), SECRET);
});

test("two storages never have one id for two files, and a copy of a synced folder isn't synced", async () => {
  const one = await folder(), two = await folder({ "Plan.md": "another plan" }), a = await come(one, "Ann"); await told(a.place);
  await fs.cp(path.join(one, ".wall"), path.join(two, ".wall"), { recursive: true }); await fs.writeFile(path.join(two, ".wall/place.json"), JSON.stringify({ id: "anotherplace1234" }));
  const id = a.at("Plan.md").id; await fs.writeFile(path.join(two, ".wall/layout/x~all.json"), JSON.stringify({ format: 2, device: "x", docs: [[id, idOf("anotherplace1234/Plan.md"), "group1", "a", "a", 5, 0, 0, 9, null]], groups: [["group1", 0, 0, 0, 9, 0]] }));
  const b = await Place.open(new LocalDisk(two), { device: "Mac", deviceId: "mac", name: "Two", watch: false, elsewhere: (q) => a.place.docs.has(q) }); opened.push(b); await b.scan(); assert.notEqual(b.live()[0]!.id, id);
  const c = await Place.open(new LocalDisk(two), { device: "Mac", deviceId: "mac2", name: "Two", watch: false }); opened.push(c); await c.scan(); assert.equal(c.live()[0]!.id, id, "it would have had it");
  const at = { url: "https://x.example", key: "", where: "/a" }; assert.equal(stillThat(at, "/a", () => true), true); assert.equal(stillThat(at, "/b", () => true), false, "a copy"); assert.equal(stillThat(at, "/b", () => false), true, "it was moved"); assert.equal(stillThat({ url: "", key: "" }, "/b", () => true), true, "from before");
});

test("a file in the drawer that is far too large isn't read", async () => {
  const dir = await folder({ "a.md": "a" }), big = path.join(dir, ".wall/layout/big.json"); await fs.mkdir(path.dirname(big), { recursive: true }); await fs.writeFile(big, "["); await fs.truncate(big, 3_000_000_000);
  const at = performance.now(), a = await come(dir, "Ann"); assert.equal(a.names().length, 1); assert.ok(performance.now() - at < 5000);
});

test("everybody has a wall of their own, and one person's computers have the same", async () => {
  const dir = await folder(), ann = await come(dir, "Ann"), id = ann.at("Plan.md").id, spot = (p: Place) => { const d = p.docs.get(id)!; return [d.rows, d.min]; };
  await ann.place.patch([{ id, rows: 9 }], []); await told(ann.place);
  const ben = await come(dir, "Ben"); assert.deepEqual(spot(ben.place), [9, false], "it starts out like the wall that is there");
  assert.deepEqual(ben.place.others.map((p) => [p.name, p.device]), [["Ann", "Ann's Mac"]]);
  await ben.place.patch([{ id, rows: 3 }], []); await told(ben.place); assert.equal((await fs.readdir(path.join(dir, ".wall/layout"))).length, 1, "nothing is written before it is known whose it is");
  await ben.place.settle(null); await told(ben.place); await ann.place.scan(); assert.deepEqual([spot(ann.place), spot(ben.place)], [[9, false], [3, false]]);
  await ann.place.patch([{ id, min: true }], []); await told(ann.place); await ben.place.scan(); assert.deepEqual(spot(ben.place), [3, false]);
  const laptop = await come(dir, "Laptop", "Lee"); assert.equal(laptop.place.others.length, 2); await laptop.place.settle("personann"); assert.deepEqual(spot(laptop.place), [9, true]);
  await laptop.place.patch([{ id, min: false, rows: 5 }], []); await told(laptop.place); await ann.place.scan(); await ben.place.scan(); assert.deepEqual([spot(ann.place), spot(ben.place)], [[5, false], [3, false]]);
  await assert.rejects(laptop.place.settle("personzoe"));
});

test("a folder that can only be read has a wall all the same, and says in plain words what isn't allowed", { skip }, async () => {
  const dir = await folder(); await only(dir);
  const cara = await come(dir, "Cara"), d = cara.at("Plan.md"); assert.equal(cara.names().length, 5); assert.equal(cara.place.shutOut, true);
  await cara.place.patch([{ id: d.id, rows: 12 }], []); await told(cara.place); assert.equal(cara.at("Plan.md").rows, 12, "arranging is always possible");
  const { stamp } = await cara.place.read(d.id);
  for (const job of [() => cara.place.write(d.id, bytes("mine"), stamp), () => cara.place.create("New.md", bytes("x"), null), () => cara.place.remove([d.id])]) await assert.rejects(job, (e: Error) => { assert.match(e.message, /isn't allowed|aren't allowed/); assert.doesNotMatch(e.message, /EACCES|\.tmp|\/private/); return true; });
  assert.equal(await fs.readFile(path.join(dir, "Plan.md"), "utf8"), "# plan"); assert.deepEqual(cara.names().length, 5);
  assert.equal(await cara.place.mayChange(d.id), false);
});

test("a file that may only be read stays as it is, although its folder would let another take its place", { skip }, async () => {
  const dir = await folder(), file = path.join(dir, "Plan.md"); await fs.chmod(file, 0o444); const before = await fs.stat(file), ann = await come(dir, "Ann"), d = ann.at("Plan.md"), { stamp } = await ann.place.read(d.id);
  await assert.rejects(ann.place.write(d.id, bytes("mine"), stamp), /can be read, and changing it isn't allowed/); const after = await fs.stat(file); assert.equal(await fs.readFile(file, "utf8"), "# plan"); assert.equal(after.ino, before.ino); assert.equal(after.mode, before.mode); assert.equal(await ann.place.mayChange(d.id), false);
});
test("saving changes nobody's rights, and a file with two names keeps both", { skip }, async () => {
  const dir = await folder(), d = new LocalDisk(dir), was = process.umask(0o022), file = path.join(dir, "Plan.md"), other = path.join(dir, "Handbook/Rules.md");
  try {
    for (const mode of [0o664, 0o600, 0o640]) { await fs.chmod(file, mode); await d.write("Plan.md", bytes(`as ${mode}`), (await d.stat("Plan.md"))!.stamp); assert.equal((await fs.stat(file)).mode & 0o777, mode); }
    const twin = path.join(dir, "Twin.md"); await fs.link(other, twin); await d.write("Handbook/Rules.md", bytes("short"), (await d.stat("Handbook/Rules.md"))!.stamp); assert.equal(await fs.readFile(twin, "utf8"), "short"); assert.equal((await fs.stat(twin)).nlink, 2);
    // Everybody who may write in a folder may write in its drawer.
    await fs.chmod(path.join(dir, "Payroll"), 0o770); await d.notes.write("versions/a/one", bytes("x"), "Payroll"); for (const p of [".wall", ".wall/versions", ".wall/versions/a"]) assert.equal((await fs.stat(path.join(dir, "Payroll", p))).mode & 0o777, 0o770, p);
    assert.deepEqual((await fs.readdir(dir)).filter((f) => f.endsWith(".tmp")), []);
  } finally { process.umask(was); }
});
test("a folder that is gone as a whole isn't deleted in the cloud before somebody says so", async () => {
  const dir = await folder(), ann = await come(dir, "Ann"), told: string[] = []; ann.place.link = { url: "https://example.com", cursor: 0 }; ann.place.on((e) => { if (e.type === "vanished") told.push(...e.ids); });
  await fs.rm(path.join(dir, "Payroll"), { recursive: true }); await fs.rm(path.join(dir, "Plan.md")); await ann.place.scan(); await new Promise((r) => setTimeout(r, 4300)); await ann.place.scan();
  assert.equal(told.length, 2); assert.ok(ann.names().includes("Payroll/Salaries.md")); assert.ok(!ann.names().includes("Plan.md"), "one that was deleted by itself is gone");
  await ann.place.confirmVanished(); assert.deepEqual(ann.names(), ["Handbook/Rules.md", "Projects/Alpha/Brief.md"]);
});
test("a bucket with a folder that is closed to a key shows all the others", async () => {
  const xml = (keys: string[], dirs: string[]) => `<ListBucketResult>${keys.map((k) => `<Contents><Key>${k}</Key><Size>4</Size><LastModified>2026-01-01T00:00:00Z</LastModified><ETag>"e"</ETag></Contents>`).join("")}${dirs.map((d) => `<CommonPrefixes><Prefix>${d}/</Prefix></CommonPrefixes>`).join("")}<IsTruncated>false</IsTruncated></ListBucketResult>`, put: Record<string, string>[] = [];
  const disk = new S3Disk({ endpoint: "https://s3.example.com", bucket: "b", region: "r", prefix: "", id: "", secret: "" }, async (method, name, query, headers) => {
    if (method === "PUT") { put.push(headers); return new Response(null, { status: 200, headers: { etag: '"n"' } }); }
    if (method === "HEAD") return name === "Legal/a.md" ? new Response(null, { status: 200, headers: { etag: '"e"', "content-length": "4", "content-type": "text/markdown", "x-amz-meta-owner": "legal" } }) : new Response(null, { status: 403 });
    if (query.prefix?.startsWith("Payroll")) return new Response("<Error><Code>AccessDenied</Code></Error>", { status: 403 });
    return new Response(query.prefix ? xml(["Legal/a.md"], []) : xml(["top.md"], ["Legal", "Payroll"]));
  });
  const files: string[] = [], { blind } = await disk.walk((l) => { files.push(...l.map((e) => e.path)); }, () => false); assert.deepEqual(files.sort(), ["Legal/a.md", "top.md"]); assert.deepEqual(blind, ["Payroll"]);
  await disk.write("Legal/a.md", bytes("new"), "e"); assert.equal(put[0]!["content-type"], "text/markdown"); assert.equal(put[0]!["x-amz-meta-owner"], "legal");
  await disk.write("Legal/New.md", bytes("new"), null); assert.equal(put[1]!["if-none-match"], "*", "a key that may write and not list can still add a file");
});
test("a server that says what somebody may do is believed", async () => {
  const says = (rights: string) => new DavDisk({ url: "https://cloud.example.com/dav/", user: "", password: "" }, async () => new Response(`<d:multistatus xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:response><d:href>/dav/a.md</d:href><d:propstat><d:prop>${rights}</d:prop></d:propstat></d:response></d:multistatus>`, { status: 207 })).may("a.md");
  assert.equal(await says("<oc:permissions>SRG</oc:permissions>"), false); assert.equal(await says("<oc:permissions>SRGDNVW</oc:permissions>"), true); assert.equal(await says("<oc:permissions/>"), true, "a server that doesn't say leaves it to the first try");
});
