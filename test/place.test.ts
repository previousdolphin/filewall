// The engine over every kind of storage. The folder is always tested. For the servers, start rclone first:
//   rclone serve s3 <empty dir> --addr 127.0.0.1:9101 --auth-key test-id,test-secret
//   rclone serve webdav <empty dir> --addr 127.0.0.1:9102 --user ann --pass secret
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import test, { after, before } from "node:test";
import { LocalDisk } from "../desktop/disk.ts";
import { HandOff } from "../desktop/handoff.ts";
import { SqliteKeeper } from "../desktop/keep.ts";
import { Changed, type Disk, folderIs } from "../shared/disk.ts";
import { Hub } from "../shared/hub.ts";
import { Lattice } from "../shared/lattice.ts";
import { ask } from "../shared/net.ts";
import { Place, type Row } from "../shared/place.ts";
import { Proposals } from "../shared/proposals.ts";
import { S3Disk, s3From } from "../shared/s3.ts";
import { DavDisk, davFrom } from "../shared/webdav.ts";
import { Zip } from "../shared/zip.ts";

const bytes = (s: string) => new TextEncoder().encode(s), str = (b: Uint8Array) => new TextDecoder().decode(b), sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const up = (url: string) => fetch(url).then(() => true, () => false), S3 = process.env.WALL_S3 ?? "http://127.0.0.1:9101", DAV = process.env.WALL_DAV ?? "http://127.0.0.1:9102";
let tmp = "", n = 0;
before(async () => { tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "wall-place-"))); }); // a Mac's temporary folder is itself behind a link
after(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

interface Kind { name: string; on: boolean; make(): Promise<() => Disk> }
const kinds: Kind[] = [
  { name: "a folder", on: true, make: async () => { const dir = await fs.mkdtemp(path.join(tmp, "f-")); return () => new LocalDisk(dir); } },
  { name: "a bucket", on: await up(S3), make: async () => { const at = s3From({ address: S3, bucket: `wall-${Date.now()}-${++n}`, id: "test-id", secret: "test-secret" }), d = new S3Disk(at); await (d as unknown as { call(m: string, k: null): Promise<unknown> }).call("PUT", null); return () => new S3Disk({ ...at }); } },
  { name: "a server", on: await up(DAV), make: async () => { const root = new DavDisk({ url: DAV, user: "ann", password: "secret" }), dir = `box ${Date.now()} ${++n}`; await (root as unknown as { call(m: string, p: string): Promise<unknown> }).call("MKCOL", dir); return () => new DavDisk({ url: `${DAV}/${encodeURIComponent(dir)}`, user: "ann", password: "secret" }); } },
];
const FILES: Record<string, string> = { "One.txt": "first", "Novel/Chapter 1.md": "# one", "Novel/Chapter 2.md": "# two", "Novel/Drafts/Old & new + (1) – é.txt": "draft", "Photos/a.jpg": "not really", "odd.xyz": "?", "node_modules/x/index.js": "no", ".hidden/y.txt": "no", "~$One.docx": "no", "Book.scriv/project.scrivx": "one thing" };
const names = (p: Place) => p.live().map((d) => d.path).sort(), row = (p: Place, name: string): Row => { const d = p.live().find((q) => q.path === name); assert.ok(d, `${name} is on the wall, among ${names(p).join(", ")}`); return d; };
const lose = (p: Place) => { for (const d of p.live()) if (d.lost) d.lost -= 10_000; };

for (const kind of kinds) {
  const it = (what: string, fn: (d: () => Disk) => Promise<void>) => test(`${kind.name}: ${what}`, { skip: !kind.on && "no server is running" }, async () => fn(await kind.make()));
  const fill = async (d: Disk, files = FILES) => { for (const [p, t] of Object.entries(files)) await d.write(p, bytes(t), null); };
  const open = async (d: Disk, device = "Studio", keep?: string) => { const p = await Place.open(d, { device, name: "Box", watch: false, ...(keep ? { keeper: new SqliteKeeper(path.join(tmp, `${keep}.db`)) } : {}) }); await p.scan(); return p; };

  it("everything in it is found, and machinery is left alone", async (disk) => {
    await fill(disk());
    const p = await open(disk());
    assert.deepEqual(names(p), ["Book.scriv", "Novel/Chapter 1.md", "Novel/Chapter 2.md", "Novel/Drafts/Old & new + (1) – é.txt", "One.txt", "Photos/a.jpg", "odd.xyz"]);
    assert.deepEqual([...p.groups.values()].map((g) => g.name).sort(), ["Box", "Drafts", "Novel", "Photos"]);
    assert.equal(str((await p.read(row(p, "Novel/Drafts/Old & new + (1) – é.txt").id)).bytes), "draft");
    await p.close();
  });

  it("writes only over what it has read, and keeps the version before", async (disk) => {
    const d = disk();
    await fill(d, { "One.txt": "first" });
    const p = await open(disk()), id = row(p, "One.txt").id, { stamp } = await p.read(id), r = await p.write(id, bytes("second"), stamp);
    assert.equal(r.copied, undefined); assert.equal(str((await d.read("One.txt")).bytes), "second");
    const v = await p.versions(id); assert.equal(v.length, 2); assert.equal(str(await p.readVersion(id, v[1]!.hash)), "first");
    await sleep(1100); await d.write("One.txt", bytes("someone else"), (await d.stat("One.txt"))!.stamp);
    const s = await p.write(id, bytes("mine"), r.stamp); assert.ok(s.copied); assert.equal(str((await p.read(s.id)).bytes), "mine"); assert.equal(str((await p.read(id)).bytes), "someone else");
    await assert.rejects(d.write("One.txt", bytes("x"), "not-that"), Changed); await assert.rejects(d.write("One.txt", bytes("x"), null), Changed);
    await p.close();
  });

  it("follows what happens outside: new, changed, moved and deleted files", async (disk) => {
    const d = disk();
    await fill(d); const p = await open(disk()), id = row(p, "One.txt").id, grp = row(p, "Novel/Chapter 1.md").grp;
    await sleep(1100);
    await d.write("Novel/Chapter 3.md", bytes("# three"), null); await d.write("Novel/New/Deep/x.txt", bytes("x"), null); await d.write("odd.xyz", bytes("?!"), (await d.stat("odd.xyz"))!.stamp); await d.move("One.txt", "Letters/Uno.txt"); await d.trash("Photos/a.jpg");
    const before = row(p, "odd.xyz").stamp; await p.scan(); lose(p); await p.scan();
    assert.deepEqual(names(p), ["Book.scriv", "Letters/Uno.txt", "Novel/Chapter 1.md", "Novel/Chapter 2.md", "Novel/Chapter 3.md", "Novel/Drafts/Old & new + (1) – é.txt", "Novel/New/Deep/x.txt", "odd.xyz"]);
    assert.equal(row(p, "Letters/Uno.txt").id, id, "a moved file is still the same document"); assert.notEqual(row(p, "odd.xyz").stamp, before); assert.equal(row(p, "Novel/Chapter 3.md").grp, grp, "a new file joins its folder");
    assert.equal(p.groups.get(row(p, "Novel/New/Deep/x.txt").grp)!.name, "New / Deep");
    await p.close();
  });

  it("a Scrivener project hangs as its texts, in the order of its binder", async (disk) => {
    const item = (id: string, type: string, title: string, kids = "") => `<BinderItem UUID="${id}" Type="${type}"><Title>${title}</Title>${kids ? `<Children>${kids}</Children>` : ""}</BinderItem>`;
    const binder = (list: string) => `<?xml version="1.0"?><ScrivenerProject><Binder>${list}</Binder></ScrivenerProject>`, all = (last: string) => binder(item("A", "DraftFolder", "Manuscript", item("B", "Folder", "Part &amp; parcel", item("C", "Text", "Zebra") + item("D", "Text", "Aardvark") + item("E", "Text", "Aardvark")) + item("F", "Text", last)) + item("G", "TrashFolder", "Trash", item("H", "Text", "Gone")));
    const d = disk(), home = "Books/Novel.scriv", text = (id: string, words: string) => ({ [`${home}/Files/Data/${id}/content.rtf`]: `{\\rtf1 ${words}}`, [`${home}/Files/Data/${id}/content.styles`]: "no" });
    await fill(d, { [`${home}/Novel.scrivx`]: all("What?"), ...text("B", "part"), ...text("C", "zebra"), ...text("D", "first"), ...text("E", "second"), ...text("F", "what"), ...text("H", "gone"), "Books/Plan.md": "# plan" });
    const p = await open(disk()), part = `${home}/Manuscript/Part & parcel`;
    assert.deepEqual(names(p), ["Books/Plan.md", `${part}/Aardvark 2.rtf`, `${part}/Aardvark.rtf`, `${part}/Part & parcel.rtf`, `${part}/Zebra.rtf`, `${home}/Manuscript/What?.rtf`].sort());
    const ids = p.live().filter((q) => q.path.startsWith(part)), at = new Map(ids.map((q) => [q.path.slice(part.length + 1), `${q.ord} ${q.col}`]));
    assert.deepEqual([...at].sort((a, b) => (a[1] < b[1] ? -1 : 1)).map((q) => q[0]), ["Part & parcel.rtf", "Zebra.rtf", "Aardvark.rtf", "Aardvark 2.rtf"], "the binder decides the order, not the alphabet");
    const what = row(p, `${home}/Manuscript/What?.rtf`), r = await p.read(what.id); assert.equal(str(r.bytes), "{\\rtf1 what}"); assert.equal(r.stamp, what.stamp);
    assert.equal(p.groups.get(row(p, `${part}/Zebra.rtf`).grp)!.name, "Part & parcel");
    await assert.rejects(p.remove([what.id]), /Scrivener/); await p.patch([{ id: what.id, path: `${home}/Manuscript/Why.rtf` }], []); assert.equal(p.docs.get(what.id)!.path, `${home}/Manuscript/What?.rtf`, "names are Scrivener's to change");
    const beside = await p.create(`${home}/Manuscript/Untitled.md`, bytes("x"), null); assert.equal(beside.path, "Books/Untitled.md", "nothing is ever put inside a project");
    // Renamed and rewritten in Scrivener.
    await sleep(1100); const map = `${home}/Novel.scrivx`; await d.write(map, bytes(all("Why!")), (await d.stat(map))!.stamp); const f = `${home}/Files/Data/C/content.rtf`, was = row(p, `${part}/Zebra.rtf`).stamp; await d.write(f, bytes("{\\rtf1 stripes}"), (await d.stat(f))!.stamp);
    await p.scan(); assert.equal(p.docs.get(what.id)!.path, `${home}/Manuscript/Why!.rtf`, "still the same document"); assert.notEqual(row(p, `${part}/Zebra.rtf`).stamp, was); assert.equal(str((await p.read(row(p, `${part}/Zebra.rtf`).id)).bytes), "{\\rtf1 stripes}");
    await p.close();
  });

  it("a document that is really a folder reads like a file", async (disk) => {
    const d = disk(); await fill(d, { "Letter.rtfd/TXT.rtf": "{\\rtf1 Dear Ann}", "Letter.rtfd/sketch.png": "png", "Letter.rtfd/junk.dat": "no", "Some.app/Contents/run": "no" });
    const p = await open(disk()), l = { ...row(p, "Letter.rtfd") }; assert.deepEqual(names(p), ["Letter.rtfd", "Some.app"]);
    const r = await p.read(l.id), z = new Zip(r.bytes); assert.equal(r.stamp, l.stamp); assert.deepEqual(z.names, ["TXT.rtf", "sketch.png"]); assert.equal(await z.text("TXT.rtf"), "{\\rtf1 Dear Ann}");
    await sleep(1100); await d.write("Letter.rtfd/TXT.rtf", bytes("{\\rtf1 Dear Bob, }"), (await d.stat("Letter.rtfd/TXT.rtf"))!.stamp); await p.scan(); assert.notEqual(row(p, "Letter.rtfd").stamp, l.stamp, "a change inside is a change");
    await p.close();
  });

  it("renames, creates, and removes", async (disk) => {
    await fill(disk()); const p = await open(disk()), id = row(p, "Novel/Chapter 1.md").id;
    await p.patch([{ id, path: "Novel/Chapter 2.md" }], []); assert.equal(p.docs.get(id)!.path, "Novel/Chapter 2 2.md", "never over another file");
    await p.patch([{ id, path: "Novel/CHAPTER 2 2.md" }], []); assert.equal(p.docs.get(id)!.path, "Novel/CHAPTER 2 2.md");
    const made = await p.create("Novel/Chapter 2.md", bytes("# again"), null); assert.equal(made.path, "Novel/Chapter 2 3.md"); assert.equal(made.grp, row(p, "Novel/Chapter 2.md").grp);
    await p.remove([made.id]); await p.scan(); assert.ok(!names(p).includes("Novel/Chapter 2 3.md")); assert.ok(names(p).includes("Novel/CHAPTER 2 2.md"));
    await p.close();
  });

  it("a file can be worked on in another program, and what is saved there comes back", async (disk) => {
    const d = disk(); await fill(d, { "Notes/One.txt": "first" });
    const p = await open(disk()), hub = new Hub(() => {}), said: string[] = [], away = new HandOff(path.join(tmp, `lent ${++n}`), hub, (t) => said.push(t)); hub.add(p, "bucket", "somewhere", { x: 0, y: 0 });
    const { id } = row(p, "Notes/One.txt"), file = await away.open(id); assert.equal(path.basename(file), "One.txt"); assert.equal(await fs.readFile(file, "utf8"), "first");
    // Saved twice, the second time by swapping files, the way Word does it.
    await fs.writeFile(file, "second"); for (let i = 0; i < 80 && str((await d.read("Notes/One.txt")).bytes) !== "second"; i++) await sleep(50); assert.equal(str((await d.read("Notes/One.txt")).bytes), "second");
    await fs.writeFile(`${file}.new`, "third"); await fs.rename(`${file}.new`, file); await away.close(); assert.equal(str((await d.read("Notes/One.txt")).bytes), "third");
    assert.equal((await p.versions(id)).length, 3); assert.deepEqual(said, []); await assert.rejects(fs.stat(file));
    // Changed on both sides: both are kept, and it says so.
    const again = await away.open(id); await sleep(1100); await d.write("Notes/One.txt", bytes("someone else"), (await d.stat("Notes/One.txt"))!.stamp); await fs.writeFile(again, "mine"); await away.close();
    assert.equal(str((await d.read("Notes/One.txt")).bytes), "someone else"); assert.match(said[0]!, /Both are on the wall/); assert.equal(names(p).length, 2);
    await p.close();
  });

  it("two devices that open the same storage end up with the same wall", async (disk) => {
    await fill(disk()); const a = await open(disk(), "Studio"), b = await open(disk(), "Laptop"), see = (p: Place) => JSON.stringify([p.live().map((d) => [d.path, d.grp, d.col, d.ord, d.rows, d.min]).sort(), [...p.groups.values()].filter((g) => !g.gone).map((g) => [g.id, g.name, g.x, g.y]).sort()]);
    assert.equal(a.id, b.id); assert.equal(see(a), see(b), "arranged alike without talking");
    const one = row(a, "One.txt"), two = row(b, "odd.xyz"); await a.patch([{ id: one.id, grp: "mine1234", col: "a0", ord: "a0", rows: 2 }], [{ id: "mine1234", name: "Mine", x: 40, y: 3 }]); await b.patch([{ id: two.id, min: true }], []); await sleep(4000); // shared after 2.5 seconds, plus the time a slow server takes
    await b.scan(); await a.scan(); assert.equal(see(a), see(b)); assert.equal(b.groups.get("mine1234")!.name, "Mine"); assert.equal(row(a, "odd.xyz").min, true);
    await a.close(); await b.close();
    const c = await open(disk(), "Studio"); assert.equal(see(c), see(a), "and a device that has forgotten everything finds its own layout again"); await c.close();
  });

  it("remembers, and only looks for what is different", async (disk) => {
    await fill(disk()); const key = `keep-${++n}`, a = await open(disk(), "Studio", key), was = names(a); await a.patch([{ id: row(a, "One.txt").id, rows: 3 }], []); await a.close();
    const b = await Place.open(disk(), { device: "Studio", name: "Box", watch: false, keeper: new SqliteKeeper(path.join(tmp, `${key}.db`)) }); assert.deepEqual(names(b), was, "there before anything is read"); assert.equal(row(b, "One.txt").rows, 3);
    let told = 0; b.on((e) => { if (e.type === "rows") told += e.docs.length; }); await b.scan(); assert.equal(told, 0); await b.close();
  });
}

test("a layout that didn't get through the first time is sent again", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "locked-")), d = new LocalDisk(dir); await d.write("One.txt", bytes("x"), null);
  const write = d.notes.write; let tries = 0; d.notes.write = async (name, b) => { if (name.startsWith("layout/") && ++tries <= 2) throw new Error("someone else has it locked"); return write(name, b); };
  const p = await Place.open(d, { device: "S", name: "B", watch: false }); await p.scan();
  await p.patch([{ id: row(p, "One.txt").id, rows: 3 }], []); for (let i = 0; i < 160 && tries < 3; i++) await sleep(50);
  assert.equal(tries, 3); await sleep(100); const [note] = await d.notes.list("layout"); assert.ok(note); assert.equal(JSON.parse(str((await d.notes.read(`layout/${note.name}`))!)).docs[0][5], 3); await p.close();
});

test("a folder that can't be read is not a folder that was emptied", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "blind-")), d = new LocalDisk(dir); for (let i = 0; i < 20; i++) await d.write(`${i % 2 ? "Open" : "Shut"}/${i}.txt`, bytes("x"), null);
  const p = await Place.open(d, { device: "S", name: "B", watch: false }); await p.scan(); assert.equal(p.docs.size, 20);
  const look = d.look.bind(d); d.look = async (q) => { if (q === "Shut") throw new Error("EACCES"); return look(q); }; await fs.rm(path.join(dir, "Open/1.txt"));
  await p.scan(); lose(p); await p.scan(); assert.equal(p.docs.size, 19); await p.close();
});

test("files that can't be looked at aren't gone, however they are asked for", { skip: (process.getuid?.() === 0 || process.platform === "win32") && "this account can open everything" }, async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "listed-")), d = new LocalDisk(dir); for (let i = 0; i < 40; i++) await d.write(`${i < 5 ? "Few" : i < 30 ? "Many" : "Open"}/${i}.txt`, bytes("x"), null);
  const p = await Place.open(d, { device: "S", name: "B", watch: false }); await p.scan(); let asked = 0; p.on((e) => { if (e.type === "vanished") asked += e.ids.length; });
  // The names in it can be read, and nothing else.
  for (const f of ["Few", "Many"]) await fs.chmod(path.join(dir, f), 0o444);
  try {
    await assert.rejects(d.stat("Few/0.txt"), /aren't allowed|keeps it closed/); await assert.rejects(d.stat("Few/new.txt")); assert.equal(await d.stat("Open/new.txt"), null);
    await p.scan(); assert.deepEqual(p.blind.sort(), ["Few/0.txt", "Few/1.txt", "Few/2.txt", "Few/3.txt", "Few/4.txt", "Many"]); lose(p); await p.scan(); assert.equal(p.docs.size, 40);
    await (p as unknown as { glance(dirs: string[]): Promise<void> }).glance(["Few", "Many"]); lose(p); await (p as unknown as { glance(dirs: string[]): Promise<void> }).glance(["Few", "Many"]); assert.equal(p.docs.size, 40);
  } finally { for (const f of ["Few", "Many"]) await fs.chmod(path.join(dir, f), 0o755); }
  // A list that leaves some out without a word: each is asked for by its name before it counts as gone.
  const walk = d.walk.bind(d); d.walk = (found, stop) => walk((files) => found(files.filter((e) => !e.path.startsWith("Few/"))), stop); await fs.rm(path.join(dir, "Few/0.txt"));
  await p.scan(); lose(p); await p.scan(); assert.equal(p.docs.size, 39); assert.equal(asked, 0);
  d.walk = walk; await p.scan(); assert.equal(p.live().filter((q) => q.lost).length, 0); await p.close();
});

test("before many files are deleted everywhere, somebody is asked", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "asked-")), d = new LocalDisk(dir); for (let i = 0; i < 100; i++) await d.write(`F${i % 4}/${i}.txt`, bytes("x"), null);
  const p = await Place.open(d, { device: "S", name: "B", watch: false }); await p.scan(); p.link = { url: "https://wall.example", cursor: 1 }; for (const q of p.live()) p.set(q, { cloud: { rev: 1, hash: "h", lt: 0, stamp: q.stamp } });
  let asked: string[] = []; p.on((e) => { if (e.type === "vanished") asked = e.ids; }); const rm = async (from: number, to: number) => { for (let i = from; i < to; i++) await fs.rm(path.join(dir, `F${i % 4}/${i}.txt`)); await p.scan(); lose(p); await p.scan(); };
  await rm(0, 20); assert.deepEqual([asked.length, p.tombs.length, p.docs.size], [0, 20, 80]); await rm(20, 41); assert.deepEqual([asked.length, p.tombs.length, p.docs.size], [21, 20, 80]); await p.confirmVanished(); assert.deepEqual([p.tombs.length, p.docs.size], [41, 59]);
  // Another file under the same name with other capitals: on many disks the old name still leads somewhere.
  const old = p.at("F3/99.txt")!; await fs.rm(path.join(dir, "F3/99.txt")); await sleep(20); await fs.writeFile(path.join(dir, "F3/99.TXT"), "something else, and longer"); await p.scan(); lose(p); await p.scan(); assert.deepEqual([!!p.at("F3/99.txt"), !!p.at("F3/99.TXT"), p.docs.size], [false, true, 59]); assert.ok(old);
  await p.close();
});

test("a list of files that breaks off in the middle is no list", async () => {
  const names = Array.from({ length: 20 }, (_, i) => `File ${i}.txt`), ok = (body: string, status = 200) => new Response(body, { status }), at = "Tue, 01 Dec 2026 10:00:00 GMT";
  let cut = 1, more = "";
  const s3 = () => `<?xml version="1.0"?><ListBucketResult><IsTruncated>${more ? "true" : "false"}</IsTruncated>${names.map((n) => `<Contents><Key>${encodeURIComponent(n)}</Key><LastModified>2026-12-01T10:00:00Z</LastModified><ETag>"${n.length}"</ETag><Size>1</Size></Contents>`).join("")}</ListBucketResult>`;
  const dav = () => `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response>${names.map((n) => `<d:response><d:href>/${encodeURIComponent(n)}</d:href><d:propstat><d:prop><d:resourcetype/><d:getcontentlength>1</d:getcontentlength><d:getlastmodified>${at}</d:getlastmodified></d:prop></d:propstat></d:response>`).join("")}</d:multistatus>\n`;
  const part = (s: string) => s.slice(0, Math.floor(s.length * cut));
  const disks: [string, Disk][] = [["a bucket", new S3Disk({ endpoint: "https://s3.example", bucket: "b", region: "auto", prefix: "", id: "", secret: "" }, async (m, name) => (m === "GET" && name === null ? ok(part(s3())) : m === "GET" || m === "HEAD" ? ok("", 404) : ok("")))], ["a server", new DavDisk({ url: "https://dav.example/", user: "", password: "" }, async (m, name) => (m === "PROPFIND" && !name ? ok(part(dav()), 207) : m === "PROPFIND" || m === "GET" ? ok("", 404) : ok("", 201)))]];
  for (const [what, disk] of disks) {
    cut = 1; more = ""; const p = await Place.open(disk, { device: "S", name: "B", watch: false }), said: string[] = []; p.on((e) => { if (e.type === "notice") said.push(e.text); }); await p.scan(); assert.equal(p.docs.size, 20, what);
    cut = 0.6; await p.scan(); lose(p); await p.scan(); assert.equal(p.docs.size, 20); assert.equal(p.live().filter((q) => q.lost).length, 0); assert.match(said[0]!, /incomplete/);
    if (disk instanceof S3Disk) { cut = 1; more = "x"; await assert.rejects(disk.walk(() => {}, () => false), /stopped in the middle/); more = ""; }
    cut = 1; await p.scan(); assert.match(said[1]!, /is back/); await p.close();
  }
});

test("a storage with more in it than a wall can hold shows what fits, says so, and doesn't shuffle", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "huge-")); for (let i = 0; i < 60; i++) { await fs.mkdir(path.join(dir, `Folder ${i % 6}`), { recursive: true }); await fs.writeFile(path.join(dir, `Folder ${i % 6}`, `File ${i}.txt`), `${i}`); }
  const p = await Place.open(new LocalDisk(dir), { device: "Studio", name: "Archive", watch: false, most: 25 }), said: string[] = []; p.on((e) => { if (e.type === "notice") said.push(e.text); }); await p.scan(); const was = names(p); assert.equal(was.length, 25); assert.equal(p.full, true);
  await p.scan(); lose(p); await p.scan(); assert.deepEqual(names(p), was); assert.equal(said.length, 1); assert.match(said[0]!, /more than 25 files/);
  for (let i = 0; i < 60; i++) if (i % 6) await fs.rm(path.join(dir, `Folder ${i % 6}`, `File ${i}.txt`)); await p.scan(); lose(p); await p.scan(); assert.equal(p.full, false); await p.confirmVanished(); assert.equal(names(p).length, 10); await p.close();
});

test("a new folder goes where the whole wall says there is room, although only its groups are looked at", async (t) => {
  const dir = await fs.mkdtemp(path.join(tmp, "room-")), put = async (p: string) => { await fs.mkdir(path.dirname(path.join(dir, p)), { recursive: true }); await fs.writeFile(path.join(dir, p), p); };
  for (let i = 0; i < 90; i++) await put(`Work/Client ${i % 9}/${i % 4 ? "Letters" : "Plans"}/${i}.${["md", "jpg", "xyz"][i % 3]}`);
  const p = await Place.open(new LocalDisk(dir), { device: "Studio", name: "Box", watch: false }), sizes = (p as unknown as { sizes: Map<string, { w: number; h: number }> }).sizes; t.after(() => p.close()); await p.scan();
  const whole = () => { const l = new Lattice(); for (const g of p.groups.values()) l.setGroup(g); for (const d of p.docs.values()) l.setDoc(d); return l.update(); };
  let seed = 7; const any = (k: number) => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) % k;
  for (let round = 0; round < 12; round++) {
    // Whatever somebody does with the wall: taller windows, folded ones, others in another group, groups moved and shut.
    const all = p.live(), gs = [...p.groups.values()].filter((g) => !g.gone);
    await p.patch(Array.from({ length: 6 }, () => { const d = all[any(all.length)]!, to = all[any(all.length)]!; return { id: d.id, ...[{ rows: 1 + any(9) }, { min: !d.min }, { grp: to.grp, col: to.col, ord: `${to.ord}V` }][any(3)] }; }), [{ id: gs[any(gs.length)]!.id, x: any(80), y: any(80) }, { id: gs[any(gs.length)]!.id, box: ["spines", "spines open", ""][any(3)]! }]);
    if (round % 3 === 2) { const d = p.live()[any(p.docs.size)]!; await p.remove([d.id]); }
    const before = whole(), name = `Work/New ${round}/a.md`; await put(name); await p.scan(); const g = p.groups.get(row(p, name).grp)!, me = whole().group(g.id)!;
    const inside = before.bodies.filter((b) => [...(p as unknown as { inGrp: Map<string, Set<string>> }).inGrp.get(b.id) ?? []].some((id) => p.docs.get(id)!.path.startsWith("Work/"))), at = before.openSpot(Math.min(...inside.map((b) => b.x)), Math.max(...inside.map((b) => b.y + b.h)) + 2, me.w, me.h);
    assert.deepEqual([g.x, g.y], [at.x, at.y], `round ${round}`); for (const b of whole().bodies) { const s = sizes.get(b.id); if (s) assert.deepEqual([b.name, s.w, s.h], [b.name, b.w, b.h]); }
  }
  // Several at once: none of them lands on another, so all of them hang where it is written that they do.
  for (let i = 0; i < 12; i++) await put(`${i % 2 ? "Work" : "Play"}/Lot ${i}/Part ${i % 3}/b${i}.md`);
  await p.scan(); const all = whole(); for (const d of p.live()) if (d.path.includes("/Lot ")) { const g = p.groups.get(d.grp)!, b = all.group(g.id)!; assert.deepEqual([d.path, b.x, b.y], [d.path, g.x, g.y]); }
});

test("while the first files are being hung everything else goes on, and nobody sees half of them", async (t) => {
  const COUNT = 30_000, dir = await fs.mkdtemp(path.join(tmp, "first-")), disk = new LocalDisk(dir), saved: number[] = []; disk.walk = async (found) => { found(Array.from({ length: COUNT }, (_, i) => ({ path: `Year ${i % 60}/Box ${i % 700}/${i}.md`, size: 9, mtime: 1000 + i, stamp: `s${i}`, key: `k${i}` }))); return { blind: [], drawers: [] }; };
  const p = await Place.open(disk, { device: "Studio", name: "Box", watch: false, keeper: { load: async () => null, save: async ({ docs }) => { if (docs.length) saved.push(docs.length); } } }), hub = new Hub(() => {}); hub.add(p, "folder", dir, { x: 0, y: 0 }); t.after(() => p.close());
  // The app is asked for everything all the while, as by a window that opens, and wants to save.
  let turns = 0; const seen = new Set<number>(), asks = setInterval(() => { if (p.filling) turns++; seen.add(hub.rows().docs.length); void p.flush(); }, 1); try { await p.scan(); } finally { clearInterval(asks); }
  assert.ok(turns >= 3, `${turns} turns`); assert.deepEqual([...seen].filter((k) => k && k !== COUNT), []); assert.deepEqual(saved.filter((k) => k !== COUNT), []); assert.equal(p.filling, false);
  await p.flush(); assert.deepEqual(saved, [COUNT]); assert.equal(hub.rows().docs.length, COUNT);
});

test("an unplugged drive empties nothing and says so once", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "gone-")), d = new LocalDisk(dir); await d.write("a.txt", bytes("x"), null);
  const p = await Place.open(d, { device: "S", name: "Stick", watch: false }), said: string[] = []; p.on((e) => { if (e.type === "notice") said.push(e.text); }); await p.scan();
  await fs.rename(dir, `${dir}-away`); await p.scan(); await p.scan(); assert.equal(p.docs.size, 1); await fs.rename(`${dir}-away`, dir); await p.scan();
  assert.equal(said.length, 2, said.join(" | ")); assert.match(said[0]!, /Can't reach Stick/); assert.equal(said[1], "Stick is back."); await p.close();
});

test("files that are still in someone's cloud are listed without being fetched", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "away-")), d = new LocalDisk(dir), far = path.join(dir, "Far.docx"); await fs.writeFile(far, ""); if (process.platform === "win32") execFileSync("fsutil", ["sparse", "setflag", far]); /* A file with a length and nothing on the disk, as the drives leave it. */ await fs.truncate(far, 50_000); await d.write("Near.txt", bytes("x"), null);
  let reads = 0; const read = d.read.bind(d); d.read = async (q) => { reads++; return read(q); };
  const p = await Place.open(d, { device: "S", name: "B", watch: false }); await p.scan(); assert.equal(row(p, "Far.docx").away, true); assert.equal(row(p, "Near.txt").away, undefined); assert.equal(reads, 0);
  await p.read(row(p, "Far.docx").id); assert.equal(row(p, "Far.docx").away, undefined); await p.close();
});

test("iCloud Drive holds what Finder shows in it: Desktop, Documents and the folders of apps, but no links that lead out", async () => {
  const home = await fs.mkdtemp(path.join(tmp, "mac-")), root = path.join(home, "Library/Mobile Documents/com~apple~CloudDocs"), put = async (f: string, t = "words") => { await fs.mkdir(path.dirname(path.join(home, f)), { recursive: true }); await fs.writeFile(path.join(home, f), t); };
  await put("Library/Mobile Documents/com~apple~CloudDocs/Essay.txt"); await put("Library/Mobile Documents/com~apple~CloudDocs/Later/.Letter.docx.icloud", "a stand-in"); await put("Library/Mobile Documents/com~apple~CloudDocs/Later/.Kept.txt.icloud", "a stand-in"); await put("Library/Mobile Documents/com~apple~CloudDocs/Later/Kept.txt");
  await put("Library/Mobile Documents/com~apple~Pages/Documents/Speech.pages"); await put("Library/Mobile Documents/iCloud~md~obsidian/Documents/Vault/Note.md"); await put("Library/Mobile Documents/iCloud~com~example~game/Documents/save.dat");
  await put("Documents/Novel/Chapter.txt"); await put("Documents/Own wall/Apart.txt"); await put("Elsewhere/One.txt"); await put("Alone.txt");
  const link = (to: string, at: string) => fs.symlink(path.join(home, to), path.join(root, at));
  await link("Documents", "Documents"); await link("Documents/Novel", "The novel"); await link("Documents/Own wall", "On the wall by itself"); await link("Elsewhere", "Work"); await link("Alone.txt", "Alone.txt"); await link("", "Round in circles"); await link("Not plugged in", "Drive"); await fs.symlink(root, path.join(home, "Documents", "Back to the start")); await link("Library/Mobile Documents/com~apple~CloudDocs/Later", "Shortcut");
  const p = await Place.open(new LocalDisk(root, undefined, () => [path.join(home, "Documents", "Own wall")]), { device: "Studio", name: "iCloud Drive" }); await p.scan();
  const all = ["Documents/Novel/Chapter.txt", "Essay.txt", "Later/Kept.txt", "Later/Letter.docx", "Obsidian/Vault/Note.md", "Pages/Speech.pages"];
  assert.deepEqual(names(p), all); assert.equal(row(p, "Later/Letter.docx").away, true); assert.deepEqual(p.blind, ["Alone.txt", "Drive", "Round in circles", "Work"]);
  for (const [name, real] of [["Documents/Novel/Chapter.txt", "Documents/Novel/Chapter.txt"], ["Obsidian/Vault/Note.md", "Library/Mobile Documents/iCloud~md~obsidian/Documents/Vault/Note.md"]] as const) { const { id } = row(p, name), { stamp } = await p.read(id); await p.write(id, bytes(`new ${name}`), stamp); assert.equal(await fs.readFile(path.join(home, real), "utf8"), `new ${name}`); }
  // Changes over there are noticed, and looking again changes nothing.
  await put("Documents/Novel/Later.txt"); await put("Library/Mobile Documents/com~apple~Pages/Documents/Second.pages");
  for (let i = 0; i < 100 && names(p).length < all.length + 2; i++) await sleep(50);
  const more = [...all, "Documents/Novel/Later.txt", "Pages/Second.pages"].sort(); assert.deepEqual(names(p), more); await p.scan(); assert.deepEqual(names(p), more); assert.equal(p.live().filter((d) => d.lost).length, 0);
  await p.close();
});

test("a wall from version 0.1 keeps its layout and what it had synced", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "old-")); await fs.mkdir(path.join(dir, ".wall")); await fs.writeFile(path.join(dir, "One.txt"), "first"); const st = await fs.stat(path.join(dir, "One.txt"));
  await fs.writeFile(path.join(dir, ".wall/wall.json"), JSON.stringify({ format: 1, id: "oldwall123456789", name: "Old", link: { url: "https://x.example", cursor: 7 }, tombs: [], docs: [{ id: "doc1", path: "One.txt", grp: "g1", col: "a0", ord: "a0", rows: 2, fit: false, min: false, lt: 5, hash: "h1", size: 5, rev: 3, by: "Me", at: 1, gone: false, mtime: st.mtimeMs, ino: 1, cloud: { rev: 3, hash: "h1", lt: 5 } }], groups: [{ id: "g1", name: "Named", x: 9, y: 4, lt: 5, gone: false }] }));
  const p = await Place.open(new LocalDisk(dir), { device: "S", name: "Old", watch: false }); await p.scan(); const d = row(p, "One.txt");
  assert.deepEqual([p.id, d.id, d.rows, d.cloud!.stamp === d.stamp, p.link!.cursor, p.groups.get("g1")!.x], ["oldwall123456789", "doc1", 2, true, 7, 9]); await p.close();
});

test("changes are noticed by themselves, without looking at everything", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "watch-")), d = new LocalDisk(dir); await d.write("A/one.txt", bytes("1"), null); await d.write("B/two.txt", bytes("2"), null);
  let walks = 0; const walk = d.walk.bind(d); d.walk = async (f, s) => { walks++; return walk(f, s); }; const p = await Place.open(d, { device: "S", name: "B" }); await p.scan(); assert.equal(walks, 1);
  const until = async (what: string, ok: () => boolean) => { for (let i = 0; i < 80 && !ok(); i++) await sleep(50); assert.ok(ok(), what); };
  await fs.writeFile(path.join(dir, "A/new.md"), "# new"); await until("a new file", () => names(p).includes("A/new.md")); await fs.writeFile(path.join(dir, "B/two.txt"), "2, changed"); await until("a change", () => row(p, "B/two.txt").size === 10);
  await fs.mkdir(path.join(dir, "C/D"), { recursive: true }); await fs.writeFile(path.join(dir, "C/D/deep.txt"), "deep"); await until("a new folder", () => names(p).includes("C/D/deep.txt")); const id = row(p, "A/one.txt").id; await fs.rename(path.join(dir, "A"), path.join(dir, "A2")); await until("a renamed folder", () => names(p).includes("A2/one.txt"));
  assert.equal(row(p, "A2/one.txt").id, id); assert.equal(walks, 1, "it only looked where something happened"); await p.close();
});

test("addresses are worked out from what people have at hand", async () => {
  const at = (address: string, bucket = "docs") => { const { id: _, secret: _s, ...r } = s3From({ address, bucket, id: "a", secret: "b" }); return r; };
  assert.deepEqual(at("eu-west-1"), { endpoint: "https://s3.eu-west-1.amazonaws.com", bucket: "docs", region: "eu-west-1", prefix: "" });
  assert.deepEqual(at("0123456789abcdef0123456789abcdef", "docs/novel"), { endpoint: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com", bucket: "docs", region: "auto", prefix: "novel" });
  assert.deepEqual(at("https://acc.r2.cloudflarestorage.com/docs", ""), { endpoint: "https://acc.r2.cloudflarestorage.com", bucket: "docs", region: "auto", prefix: "" });
  assert.deepEqual(at("s3.us-west-004.backblazeb2.com"), { endpoint: "https://s3.us-west-004.backblazeb2.com", bucket: "docs", region: "us-west-004", prefix: "" });
  await assert.rejects(davFrom({ address: "http://cloud.example.com", user: "a", password: "b" }), /https/);
  assert.deepEqual(["Novel", "node_modules", ".git", "Photos Library.photoslibrary", "Library"].map(folderIs), ["open", "skip", "skip", "one", "open"]);
});

test("a line that breaks in the middle of a file is asked again, and a save is never sent twice", async () => {
  const file = Buffer.alloc(400_000, "salt "), asked: string[] = [], server = createServer((q, r) => {
    asked.push(q.method!); q.resume();
    r.writeHead(200, { etag: '"one"', "last-modified": new Date(0).toUTCString(), "content-length": file.length });
    if (q.method === "PUT" || asked.length < 3) { r.write(file.subarray(0, 50_000)); setTimeout(() => r.destroy(), 30); } else r.end(file);
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/a.txt`, got = await ask(() => [at, {}]); assert.deepEqual(Buffer.from(await got.arrayBuffer()), file); assert.equal(got.headers.get("etag"), '"one"'); assert.equal(asked.length, 3);
    asked.length = 0; assert.equal((await ask(() => [at, { method: "PUT", body: "new" }])).status, 200); assert.deepEqual(asked, ["PUT"]);
  } finally { server.close(); }
});
test("a look at a bucket asks once for each top folder, however many drawers there are, and still sees a suggestion where there was none", async () => {
  const keys = new Map<string, string>(), asked: string[] = []; let during: (() => Promise<unknown>) | null = null;
  const send = async (method: string, name: string | null, query: Record<string, string>, _h: Record<string, string>, body?: Uint8Array | null) => {
    const tag = (k: string) => `"${keys.get(k)!.length}-${k.length}"`;
    if (name === null) {
      const at = query.prefix ?? "", dirs = new Set<string>(), files: string[] = []; asked.push(at);
      for (const k of [...keys.keys()].filter((q) => q.startsWith(at)).sort()) { const i = query.delimiter ? k.indexOf("/", at.length) : -1; if (i >= 0) dirs.add(k.slice(0, i + 1)); else files.push(k); }
      const answer = new Response(`<ListBucketResult><IsTruncated>false</IsTruncated>${files.map((k) => `<Contents><Key>${encodeURIComponent(k)}</Key><Size>${keys.get(k)!.length}</Size><LastModified>2026-01-01T00:00:00Z</LastModified><ETag>${tag(k)}</ETag></Contents>`).join("")}${[...dirs].map((d) => `<CommonPrefixes><Prefix>${encodeURIComponent(d)}</Prefix></CommonPrefixes>`).join("")}</ListBucketResult>`);
      if (at === "Top/" && during) { const go = during; during = null; await go(); } return answer;
    }
    if (method === "PUT") { keys.set(name, new TextDecoder().decode(body!)); return new Response("", { headers: { etag: tag(name) } }); }
    if (!keys.has(name)) return new Response(null, { status: 404 }); if (method === "DELETE") { keys.delete(name); return new Response(null, { status: 204 }); }
    return new Response(method === "HEAD" ? null : keys.get(name)!, { headers: { etag: tag(name), "content-length": String(keys.get(name)!.length) } });
  };
  for (let i = 0; i < 60; i++) { keys.set(`Top/F${i}/doc.md`, "salt"); keys.set(`Top/F${i}/.wall/versions/id${i}/1~${"a".repeat(64)}~S`, "v"); }
  const device = async (name: string) => { const disk = new S3Disk({ endpoint: "https://s3.example", bucket: "b", region: "r", prefix: "", id: "", secret: "" }, send as ConstructorParameters<typeof S3Disk>[1]), place = await Place.open(disk, { device: name, deviceId: name.toLowerCase(), name: "Box", watch: false }), hub = new Hub(() => {}), all = new Proposals(hub, { device: name, deviceId: name.toLowerCase(), changed: () => {} }); hub.add(place, "bucket", "b", { x: 0, y: 0 }); return { place, all, look: async () => { await place.scan(); await all.look(place.id); }, suggest: (p: string) => all.make(place.id, "Ann", false, "tidy", [{ do: "move", doc: place.at(p)!.id, path: p, to: p.replace("doc", "plan") }]) }; };
  const a = await device("One"), b = await device("Two"); await a.look(); await (a.place as unknown as { share(): Promise<void> }).share(); await b.look(); await b.look(); asked.length = 0; await b.look();
  assert.equal(b.place.drawers.size, 61); assert.ok(asked.length <= 6, `${asked.length} lists: ${asked.join(" ")}`);
  await a.suggest("Top/F7/doc.md"); await b.look(); assert.deepEqual(b.all.list().map((s) => s.say), ["tidy"]); asked.length = 0; await b.look(); assert.ok(asked.length <= 7, `${asked.length} lists with one folder that has suggestions`);
  // Written here while the walk was past that folder already. It mustn't vanish until the next one.
  during = () => a.suggest("Top/F9/doc.md"); await a.look(); assert.ok([...a.place.asking].includes("Top/F9")); assert.equal(a.all.list().length, 2);
  asked.length = 0; assert.equal((await b.place.versions(b.place.at("Top/F3/doc.md")!.id)).length, 1); assert.ok(asked.length <= 3, `${asked.length} lists for the earlier versions of one document`); await a.place.close(); await b.place.close();
});

