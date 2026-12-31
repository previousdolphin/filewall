// The engine over every kind of storage. The folder is always tested. For the servers, start rclone first:
//   rclone serve s3 <empty dir> --addr 127.0.0.1:9101 --auth-key test-id,test-secret
//   rclone serve webdav <empty dir> --addr 127.0.0.1:9102 --user ann --pass secret
import assert from "node:assert/strict";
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
import { ask } from "../shared/net.ts";
import { Place, type Row } from "../shared/place.ts";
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

test("a storage with more in it than a wall can hold shows what fits, says so, and doesn't shuffle", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "huge-")); for (let i = 0; i < 60; i++) { await fs.mkdir(path.join(dir, `Folder ${i % 6}`), { recursive: true }); await fs.writeFile(path.join(dir, `Folder ${i % 6}`, `File ${i}.txt`), `${i}`); }
  const p = await Place.open(new LocalDisk(dir), { device: "Studio", name: "Archive", watch: false, most: 25 }), said: string[] = []; p.on((e) => { if (e.type === "notice") said.push(e.text); }); await p.scan(); const was = names(p); assert.equal(was.length, 25); assert.equal(p.full, true);
  await p.scan(); lose(p); await p.scan(); assert.deepEqual(names(p), was); assert.equal(said.length, 1); assert.match(said[0]!, /more than 25 files/);
  for (let i = 0; i < 60; i++) if (i % 6) await fs.rm(path.join(dir, `Folder ${i % 6}`, `File ${i}.txt`)); await p.scan(); lose(p); await p.scan(); assert.equal(p.full, false); await p.confirmVanished(); assert.equal(names(p).length, 10); await p.close();
});

test("an unplugged drive empties nothing and says so once", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "gone-")), d = new LocalDisk(dir); await d.write("a.txt", bytes("x"), null);
  const p = await Place.open(d, { device: "S", name: "Stick", watch: false }), said: string[] = []; p.on((e) => { if (e.type === "notice") said.push(e.text); }); await p.scan();
  await fs.rename(dir, `${dir}-away`); await p.scan(); await p.scan(); assert.equal(p.docs.size, 1); await fs.rename(`${dir}-away`, dir); await p.scan();
  assert.equal(said.length, 2, said.join(" | ")); assert.match(said[0]!, /Can't reach Stick/); assert.equal(said[1], "Stick is back."); await p.close();
});

test("files that are still in someone's cloud are listed without being fetched", async () => {
  const dir = await fs.mkdtemp(path.join(tmp, "away-")), d = new LocalDisk(dir), h = await fs.open(path.join(dir, "Far.docx"), "w"); await h.truncate(50_000); await h.close(); await d.write("Near.txt", bytes("x"), null);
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
