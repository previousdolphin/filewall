// Files that are damaged, or made to do harm. None of them may stop the app, fill the memory, or run on forever.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { deflateRawSync, deflateSync, gunzipSync, inflateRawSync } from "node:zlib";
import { Readers } from "../desktop/readers.ts";
// @ts-expect-error it is plain JavaScript
import { FUSES, setFuses } from "../scripts/fuses.mjs";
import { command } from "../desktop/connect.ts";
import { binder, Bundles } from "../shared/bundles.ts";
import type { Disk, Entry } from "../shared/disk.ts";
import { readDoc } from "../shared/doc.ts";
import { readIwork } from "../shared/iwork.ts";
import { mailHtml, readMail } from "../shared/mail.ts";
import { addressOf, unescape } from "../shared/net.ts";
import { Box } from "../shared/ole.ts";
import { Place as Shelf, type Place, type Row } from "../shared/place.ts";
import { readRtf } from "../shared/rtf.ts";
import { s3From } from "../shared/s3.ts";
import { setPage } from "../shared/sketch.ts";
import type { Skim } from "../shared/skim.ts";
import { type ReadingRoom, type SkimKeeper, Skimmer } from "../shared/skimmer.ts";
import { davFrom } from "../shared/webdav.ts";
import { inflateWith, unpack, Zip, zipUp } from "../shared/zip.ts";
import { inline } from "../src/pages/odf.ts";

const text = (s: string) => new TextEncoder().encode(s), MB = 1024 * 1024, box = mkdtempSync(join(tmpdir(), "wall-hostile-"));
test.after(() => rmSync(box, { recursive: true, force: true }));
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Runs it on a thread of its own, as something that never ends can't be stopped from here. */
async function ends(code: string, data: unknown, ms = 20_000): Promise<string> {
  const { Worker } = await import("node:worker_threads"), at = (p: string) => new URL(p, import.meta.url).href;
  const w = new Worker(`const { workerData: d, parentPort: p } = require("node:worker_threads"); (async () => { try { ${code.replace(/from\("([^"]+)"\)/g, (_, p: string) => `(await import(${JSON.stringify(at(p))}))`)}; p.postMessage("done"); } catch (e) { p.postMessage(e.message); } })();`, { eval: true, workerData: data });
  try { return await new Promise((ok) => { w.on("message", ok); w.on("error", (e) => ok(String(e))); setTimeout(() => ok("never ends"), ms); }); } finally { await w.terminate(); }
}
/** A zip whose parts are squeezed, and say whatever they are told to say about their size. */
function squeezed(parts: [name: string, body: Uint8Array, says?: number][]): Uint8Array {
  const raw = parts.map(([n, b]): [string, Uint8Array] => [n, new Uint8Array(deflateRawSync(b))]), out = zipUp(raw), v = new DataView(out.buffer);
  let p = v.getUint32(out.length - 6, true);
  for (const [n, b, says] of parts) { v.setUint16(p + 10, 8, true); v.setUint32(p + 24, says ?? b.length, true); p += 46 + text(n).length; }
  return out;
}

// ── Small files that unpack into very large ones ────────────────────────────

test("a part of a zip that says it is small can't unpack into something huge", async () => {
  const bomb = squeezed([["a", new Uint8Array(60 * MB), 10], ["b", text("fine")], ["c", new Uint8Array(3000), 10]]);
  assert.ok(bomb.length < 100_000);
  for (const node of [false, true]) {
    if (node) inflateWith(inflateRawSync);
    const z = new Zip(bomb);
    await assert.rejects(async () => z.bytes("a"), /too big to show/); assert.equal(await z.text("b"), "fine");
    assert.equal((await z.bytes("c"))!.length, 3000, "one that only counts badly is still read");
  }
});
test("all parts of a zip together have a limit, however often one of them is read", async () => {
  const z = new Zip(squeezed([["one", text("1"), 390 * MB], ["two", text("2"), 390 * MB], ["three", text("3"), 390 * MB]]));
  for (let i = 0; i < 5; i++) assert.equal(await z.text("one"), "1"); // it said it would be large, and it isn't
  const large = new Zip(squeezed([["one", new Uint8Array(150 * MB)], ["two", text("2")]])); for (let i = 0; i < 8; i++) assert.equal((await large.bytes("one"))!.length, 150 * MB); assert.equal(await large.text("two"), "2", "a picture that is used again and again doesn't use up the room");
  const at = new Zip(squeezed([["one", text("1"), 390 * MB], ["two", text("2"), 390 * MB], ["three", text("3"), 390 * MB]])), all = await Promise.allSettled(["one", "two", "three"].map(async (n) => at.bytes(n)));
  assert.deepEqual(all.map((r) => r.status), ["fulfilled", "fulfilled", "rejected"], "three at once are counted before any of them is there");
});
test("a packed picture is dropped as soon as it is too big", async () => {
  await assert.rejects(unpack(new Uint8Array(deflateSync(new Uint8Array(50 * MB))), "deflate", 40 * MB), /too big to show/);
  assert.equal((await unpack(new Uint8Array(deflateSync(text("a drawing"))), "deflate", 40 * MB)).length, 9);
  assert.match(readFileSync(new URL("../src/pages/pictures.ts", import.meta.url), "utf8"), /unpack\(b\.bytes, "deflate", MOST\)/);
});

// ── A file that brings everything down ──────────────────────────────────────

const row = (id: string, mtime: number): Row => ({ id, path: `${id}.txt`, size: 10, mtime, stamp: `s-${id}` }) as unknown as Row;
const shelf = (rows: Row[]) => ({ docs: new Map(rows.map((r) => [r.id, r])), live: () => rows, on: () => () => {} }) as unknown as Place;
/** Keeps what it is given, as the real ones do: one row for each name. */
class Memory implements SkimKeeper {
  rows = new Map<string, { stamp: string; how: number; skim: Skim }>();
  skimmed(how: number) { return new Map([...this.rows].filter(([, r]) => r.how === how).map(([id, r]) => [id, r.stamp])); }
  keepSkims(list: { id: string; stamp: string; skim: Skim }[], how: number) { for (const { id, stamp, skim } of list) this.rows.set(id, { stamp, how, skim }); }
}
test("a file that brings the app down is tried once more on its own, and then left alone", async () => {
  const rows = Array.from({ length: 9 }, (_, i) => row(i === 4 ? "killer" : `f${i}`, i)), keeper = new Memory(), good: Skim = { text: "read", pages: 1, look: "" };
  /** One life of the app. It ends when the killer is read: from then on nothing answers, and nothing is tidied up. */
  const live = async (): Promise<{ tried: string[]; died: boolean }> => {
    const tried: string[] = [], busy = new Set<string>(); let died = false;
    const room: ReadingRoom = { most: 1, near: true, read: async (d) => { if (died) return new Promise(() => {}); tried.push(d.id); busy.add(d.id); if (d.id === "killer") { died = true; return new Promise(() => {}); } await nap(5); if (died) return new Promise(() => {}); busy.delete(d.id); return good; } };
    const s = await Skimmer.start(shelf(rows), keeper, room, () => {}); await nap(700);
    if (!died) s.stop(); else (s as unknown as { stopped: boolean }).stopped = true;
    return { tried, died };
  };
  assert.equal((await live()).died, true);
  const second = await live(); assert.equal(second.died, true); assert.equal(second.tried.at(-1), "killer", "it comes last, when everything else has been read");
  const third = await live(); assert.equal(third.died, false, "a third start leaves it alone"); assert.ok(!third.tried.includes("killer"));
  assert.deepEqual([...keeper.rows].filter(([, r]) => r.skim.text === "read").map(([id]) => id).sort(), rows.map((r) => r.id).filter((id) => id !== "killer").sort(), "the others are read all the same");
  const fourth = await live(); assert.deepEqual(fourth.tried, []);
  (rows[4] as { stamp: string }).stamp = "changed"; assert.ok((await live()).tried.includes("killer"), "until it changes");
});
test("quitting in the middle of a file says nothing against it", async () => {
  const keeper = new Memory(), s = await Skimmer.start(shelf([row("slow", 1)]), keeper, { most: 1, near: true, read: () => new Promise(() => {}) }, () => {});
  await nap(50); const noted = () => [...keeper.rows.values()].find((r) => r.how < 0)!.stamp; assert.match(noted(), /slow/); s.stop(); await nap(10); assert.equal(noted(), "[]");
});
/** A real storage in memory, whose line can drop. */
async function lineTo(n: number) {
  const files = new Map<string, Entry>(Array.from({ length: n }, (_, i) => [`F${i % 9}/n${i}.md`, { path: `F${i % 9}/n${i}.md`, size: 20, mtime: 1e12 + i, stamp: `s${i}` }])), w = { up: true, shut: new Set<string>(), files };
  const disk = { pace: 60, flat: true, walk: async (f: (e: Entry[]) => void) => { if (!w.up) throw new Error("no line"); f([...files.values()]); return { blind: [], drawers: [] }; }, stat: async (p: string) => files.get(p) ?? null, read: async (p: string) => { if (!w.up || w.shut.has(p)) throw new Error("the connection dropped"); return { bytes: text(p), entry: files.get(p)! }; }, write: async () => {}, move: async () => {}, trash: async () => {}, notes: { list: async () => [], read: async () => { if (!w.up) throw new Error("no line"); return null; }, write: async () => {}, remove: async () => {}, copy: async () => {} } } as unknown as Disk;
  const place = await Shelf.open(disk, { device: "S", name: "B", watch: false }); await place.scan();
  const read = async (d: Row): Promise<Skim> => ({ text: new TextDecoder().decode((await disk.read(d.path)).bytes), pages: 1, look: "" }), until = async (what: () => boolean) => { for (let i = 0; i < 400 && !what(); i++) await nap(5); };
  return { ...w, w, place, read, until };
}
test("contents that can't be had right now aren't taken for empty ones, and are read when the storage is back", async () => {
  const { w, place, read, until } = await lineTo(400), keeper = new Memory(), of = () => [...keeper.rows.values()].filter((r) => r.how > 0); let asked = 0;
  const s = await Skimmer.start(place, keeper, { most: 1, near: true, read: async (d) => { asked++; if (asked === 60) w.up = false; await nap(0); return read(d); } }, () => {});
  await until(() => !w.up); await nap(700); const then = asked; assert.ok(then < 80, `after a few tries it waits, and doesn't go through all of them: ${then}`); assert.ok(of().length < 70 && of().every((r) => r.skim.text), "nothing is noted as read that wasn't");
  await place.scan(); await nap(50); assert.equal(asked, then, "still away"); w.up = true; await place.scan(); await until(() => s.count[0] === 400); await nap(500);
  assert.deepEqual(s.count, [400, 400]); assert.equal(of().length, 400); assert.ok(of().every((r) => r.skim.text)); s.stop(); await place.close();
});
test("files that can't be opened hold up nobody, and are given up after a few tries until they change", async () => {
  const { w, place, read, until } = await lineTo(200), keeper = new Memory(), tried = new Map<string, number>(); for (let i = 150; i < 200; i++) w.shut.add(`F${i % 9}/n${i}.md`);
  const s = await Skimmer.start(place, keeper, { most: 1, near: true, read: async (d) => { tried.set(d.path, (tried.get(d.path) ?? 0) + 1); return read(d); } }, () => {}); await until(() => s.count[0] === 150); assert.deepEqual(s.count, [150, 200], "the newest ones can't be opened, and the others are read all the same");
  for (let i = 0; i < 8; i++) { await place.scan(); await nap(60); } assert.deepEqual(s.count, [150, 150]); assert.equal(Math.max(...tried.values()), 5);
  w.shut.clear(); const f = w.files.get("F6/n195.md")!; w.files.set(f.path, { ...f, stamp: "new" }); await place.scan(); await until(() => s.count[0] === 151); assert.deepEqual(s.count, [151, 151]); s.stop(); await place.close();
});
test("what was read and can't be written down is kept, tried again, and brings nothing down", async () => {
  const { place, read, until } = await lineTo(300), keeper = new Memory(), keep = keeper.keepSkims.bind(keeper); let full = true, asked = 0; keeper.keepSkims = (l, how) => { if (full) throw new Error("database or disk is full"); keep(l, how); };
  const s = await Skimmer.start(place, keeper, { most: 1, near: true, read: async (d) => { asked++; return read(d); } }, () => {}); await nap(700); assert.ok(asked < 300, "it doesn't go on reading into memory"); assert.equal(keeper.rows.size, 0);
  full = false; (s as unknown as { save(): void }).save(); await until(() => s.count[0] === 300); await nap(500); assert.equal([...keeper.rows.values()].filter((r) => r.how > 0).length, 300); s.stop(); await place.close();
});
test("how much has been read is always the sum of all documents, whatever happens to them", async () => {
  const { place, read, until } = await lineTo(60), rnd = (n: number) => Math.floor(Math.random() * n), have = new Memory(), s = await Skimmer.start(place, have, { most: 2, near: true, read }, () => {}); await until(() => s.count[0] === 60);
  for (let k = 0; k < 300; k++) {
    const d = place.live()[rnd(place.docs.size)]!, what = rnd(6); let gone = false;
    if (what === 0) place.set(d, { stamp: `n${k}` }); else if (what === 1) place.set(d, { away: d.away ? undefined : true }); else if (what === 2) place.set(d, { lost: d.lost ? undefined : 1 }); else if (what === 3) place.set(d, { size: rnd(2) ? 20 : 9e9 }); else if (what === 4 && place.docs.size > 20) { place.forget(d); gone = true; } else place.add({ ...d, id: `made${k}`, path: `made/${k}.md` });
    if (!gone) place.publish([d.id, `made${k}`]); if (rnd(3) === 0) await nap(1);
  }
  await nap(100); const all = place.live().filter((d) => !d.away && !d.lost && d.size < 1e9); assert.deepEqual(s.count, [all.length, all.length]); assert.equal(place.distant, place.live().filter((d) => d.away).length); s.stop(); await place.close();
});
test("the thread that reads tells a file it can't get from one it can't make sense of", async () => {
  const r = new Readers(fileURLToPath(new URL("../desktop/reader.ts", import.meta.url))), file = join(box, "torn.docx"); writeFileSync(file, "this is no document");
  assert.equal(await r.read({ path: "gone.md", file: join(box, "gone.md") }), undefined); assert.equal(await r.read({ path: "torn.docx", file }), null); r.stop();
});
test("a file that wants all the memory only loses its thread", async () => {
  const file = join(box, "reader.mjs"); writeFileSync(file, `import { parentPort as p } from "node:worker_threads"; p.on("message", ({ n, path }) => { if (path === "bad") { const all = []; for (;;) all.push(new Array(1e6).fill(n + 0.5)); } p.postMessage({ n, skim: { text: path, pages: 1, look: "" } }); }); p.postMessage({ ready: true });`);
  const r = new Readers(file, 100); assert.equal(await r.read({ path: "bad" }), null, "it counts as a file that can't be read, even as the first one"); assert.equal((await r.read({ path: "good" }))!.text, "good"); r.stop();
  assert.match(readFileSync(new URL("../desktop/reader.ts", import.meta.url), "utf8"), /postMessage\(\{ ready: true \}\)/);
});

// ── Files that never end ────────────────────────────────────────────────────

test("a Pages document whose lengths have no end is given up", async () => {
  const chunk = (...b: number[]) => new Uint8Array([0, b.length & 255, b.length >> 8, 0, ...b]);
  for (const body of [new Uint8Array(4), chunk(255, 255, 255), chunk(...Array<number>(40).fill(255))]) assert.equal(await ends('await from("../shared/iwork.ts").readIwork(d)', zipUp([["Index/Document.iwa", body]])), "done");
  // 64 MB promised by five bytes.
  const from = process.memoryUsage().arrayBuffers, liar = chunk(128, 128, 128, 32, 0), many = new Uint8Array(liar.length * 40); for (let i = 0; i < 40; i++) many.set(liar, i * liar.length);
  await readIwork(zipUp([["Index/Document.iwa", many]])); assert.ok(process.memoryUsage().arrayBuffers - from < 100 * MB);
});
test("a letter full of open brackets is read at once", () => {
  const letter = (html: string) => readMail(text(`Subject: x\r\nContent-Type: multipart/alternative; boundary="a"\r\n\r\n--a\r\nContent-Type: text/plain\r\n\r\nwords\r\n--a\r\nContent-Type: text/html\r\n\r\n${html}\r\n--a--\r\n`)), from = performance.now();
  for (const s of ["<", "<style", "<title>", "<style></title>", "&nbsp;", "<body "]) mailHtml(letter(s.repeat(120_000)));
  assert.ok(performance.now() - from < 3000, `${Math.round(performance.now() - from)} ms`);
  for (const [html, kept] of [["<html><head><STYLE>p{}</style><title>x</title></head><body>&nbsp;<p> </p></body></html>", false], ["<p>hi</p>", true], ["<style>p{}</style>.", true], ["<style>open", true], ["<p", true], ["<p><img src=x></p>", true], [" \n&nbsp;", false]] as const) assert.equal(!!letter(html).html, kept, html);
});
test("letters and Apple's documents are read away from the window", async () => {
  const sent: { got?: { html: string; picture: Uint8Array | null } | string; error?: string }[] = [], self = { postMessage: (m: (typeof sent)[number]) => sent.push(m), onmessage: null as unknown as (e: { data: object }) => Promise<void> };
  (globalThis as { self?: unknown }).self = self; await import("../src/pages/apart.ts");
  await self.onmessage({ data: { kind: "mail", path: "a.eml", bytes: text("Subject: Salt & rope\r\n\r\nwords") } }); assert.match(sent[0]!.got as string, /Salt &amp; rope/);
  await self.onmessage({ data: { kind: "iwork", path: "a.pages", bytes: zipUp([["index.xml", text('<?xml version="1.0"?><sf:p>Salt</sf:p>')], ["preview.jpg", text("a picture")]]) } });
  const w = sent[1]!.got as { html: string; picture: Uint8Array }; assert.equal(w.html, "<p>Salt</p>"); assert.equal(w.picture.buffer.byteLength, 9, "only the picture goes back, not the whole file");
  for (const f of ["shelf.ts", "office-pages.ts"]) assert.doesNotMatch(readFileSync(new URL(`../src/pages/${f}`, import.meta.url), "utf8"), /readMail|readIwork/, f);
});
test("an old Office file whose tables lead back to themselves is given up", () => {
  const make = (shift: number, small = 6) => { const b = new Uint8Array(1536 + 512 * 20), v = new DataView(b.buffer); v.setUint32(0, 0xe011cfd0, true); v.setUint16(30, shift, true); v.setUint16(32, small, true); v.setInt32(48, -2, true); v.setInt32(60, -2, true); return b; }; // every entry is 0, and so is the way to the next table
  const from = performance.now(), b = new Box(make(9)); assert.ok(performance.now() - from < 500, "it is done at once"); assert.ok((b as unknown as { fat: number[] }).fat.length <= 128 * 23);
  // Names have 32 letters at most, whatever they claim.
  const dir = make(9), v = new DataView(dir.buffer); v.setInt32(48, 1, true); v.setInt32(76, 0, true); v.setInt32(512 + 4, -2, true); v.setUint16(1024 + 64, 65535, true); assert.equal((new Box(dir) as unknown as { entries: { name: string }[] }).entries[0]!.name.length, 31);
  for (const [a, c] of [[0, 6], [31, 6], [30, 6], [9, 31]] as const) assert.throws(() => new Box(make(a, c)), /damaged/);
});
test("a Scrivener binder that is never closed, or has no bottom, is read at once", async () => {
  const from = performance.now(), item = (t: string, inside = "") => `<BinderItem UUID="A" Type="Text"><Title>${t}</Title><Children>${inside}</Children></BinderItem>`;
  for (const s of ["<Binder>".repeat(200_000), `<Binder>${"<BinderItem ".repeat(200_000)}</Binder>`, `<Binder>${"<Title>".repeat(200_000)}</Binder>`]) assert.deepEqual(binder(s), []);
  assert.deepEqual(binder(`<Binder>${"<BinderItem>".repeat(200_000)}</Binder>`), [], "folders without end"); assert.deepEqual(binder(`<Binder>${"<BinderItem>".repeat(60)}${"</BinderItem>".repeat(60)}</Binder>`), [], "deeper than anyone goes"); assert.equal(binder(`<Binder>${"<BinderItem>".repeat(30)}${"</BinderItem>".repeat(30)}</Binder>`).length, 1); assert.deepEqual(binder(`<Binder>${"<BinderItem/>".repeat(60_000)}</Binder>`), [], "too many of them");
  // Thousands of texts with one name, and two whose name is too long to tell them apart.
  const long = "x".repeat(300), xml = `<Binder>${item("Same").repeat(20_000)}${item(long).repeat(3)}</Binder>`, at = "N.scriv", list: Entry[] = [["N.scriv/N.scrivx", xml.length], ["N.scriv/Files/Data/A/content.rtf", 5]].map(([path, size]) => ({ path: String(path), size: Number(size), mtime: 1, stamp: "s" }));
  const disk = (size = xml.length) => new Bundles({ pace: 1, notes: {}, inside: async () => list.map((e, i) => (i ? e : { ...e, size })), look: async () => null, read: async () => ({ bytes: text(xml), entry: list[0]! }) } as unknown as Disk);
  const names = (await disk().look!(at))!.files.map((e) => e.path); assert.equal(names.length, 20_003); assert.equal(new Set(names).size, 20_003); assert.deepEqual(names.slice(0, 2), ["N.scriv/Same.rtf", "N.scriv/Same 2.rtf"]); assert.match(names.at(-1)!, /x 3\.rtf$/);
  assert.equal(await disk(40 * MB).look!(at), null, "too large to be a binder"); assert.ok(performance.now() - from < 6000, `${Math.round(performance.now() - from)} ms`);
});
test("an RTF file can't send its reader back to where it was", async () => {
  assert.equal(await ends('from("../shared/rtf.ts").readRtf(d)', text("{\\rtf1 before\\bin-9 after}")), "done"); assert.match(readRtf(text("{\\rtf1 before\\bin-9 after}")).parts[0]!.html, /beforeafter/);
  assert.throws(() => readRtf(text(`{\\rtf1 \\trowd${"\\cellx9".repeat(999)}${"\\row".repeat(5000)}}`)), /too big to show/);
});
test("letters as large as a house don't hold up the rough picture of a page", async () => {
  assert.equal(await ends('from("../shared/sketch.ts").setPage(d)', [{ text: "", size: 16, cells: [[{ text: "words", size: 1e308 }]] }]), "done"); assert.equal(setPage([{ text: "words ".repeat(60_000), size: 16 }]).pages, 100);
});
test("an old Word file can't claim more text than it has", async () => {
  const b = new Uint8Array(gunzipSync(readFileSync(join(import.meta.dirname, "files/Ledger.doc.gz")))), html = readDoc(b).parts[0]!.html, main = (new Box(b) as unknown as { entries: { name: string; start: number }[] }).entries.find((e) => e.name === "WordDocument")!, v = new DataView(b.buffer), at = (main.start + 1) * 512;
  const table = new Box(b).stream(v.getUint16(at + 10, true) & 0x200 ? "1Table" : "0Table")!, from = v.getInt32(at + 0x9a + 33 * 8, true); assert.equal(table[from], 2); // the list of pieces
  const start = b.findIndex((_, i) => i % 64 === 0 && b.subarray(i, i + 64).every((q, k) => q === table[k])), many = (v.getInt32(start + from + 1, true) - 4) / 12;
  v.setInt32(start + from + 5 + many * 4, 0x7fffffff, true); v.setInt32(at + 0x4c, 0x7ffffff0, true); v.setInt32(at + 0x9a + 6 * 8 + 4, 0, true); // and no sections that end sooner
  assert.equal(await ends('from("../shared/doc.ts").readDoc(d)', b), "done"); assert.ok(html.length > 100);
});
test("a letter that doesn't exist stays the way it is written", () => { assert.equal(unescape("&#x110000;&#99999999999;&#xe9;&amp;"), "&#x110000;&#99999999999;é&"); });
test("a picture written into a file can't end the quotes around it", () => {
  assert.equal(inline("data:image/png;base64,iVBORw0KGgo="), "data:image/png;base64,iVBORw0KGgo=");
  for (const s of ['data:image/png;base64,x"onerror="alert(1)', "data:image/png;base64,x)<img>", "data:text/html,x", "javascript:x"]) assert.equal(inline(s), "", s);
});

// ── Addresses ───────────────────────────────────────────────────────────────

test("only a computer nearby may be reached without https", async () => {
  const ok = (a: string) => { try { return !!addressOf(a, "x"); } catch { return false; } };
  for (const a of ["cloud.example.com", "https://10.evil.com", "http://localhost:9000", "http://nas.local/dav", "http://127.0.0.1", "http://10.0.0.7", "http://192.168.1.4:9000", "http://172.16.0.1", "http://172.31.255.1", "http://[::1]:9000", "http://[fd12:3456::1]", "http://[fe80::1]", " HTTP://localhost "]) assert.ok(ok(a), a);
  for (const a of ["http://cloud.example.com", "http://10.evil.com", "http://192.168.1.4.evil.com", "http://127.0.0.1.evil.com", "http://localhost.evil.com", "http://172.32.0.1", "http://172.15.0.1", "http://11.0.0.1", "http://169.254.169.254", "http://[2001:db8::1]", "http://fd.evil.com", "http://10.0.0.1@evil.com", "http://evil.com#.local"]) assert.ok(!ok(a), a);
  await assert.rejects(davFrom({ address: "http://10.evil.com", user: "a", password: "b" }), /https, or your password/); assert.throws(() => s3From({ address: "http://minio.example.com", bucket: "b", id: "a", secret: "b" }), /https, or your files/);
  assert.equal(s3From({ address: "http://127.0.0.1:9000", bucket: "b", id: "a", secret: "b" }).endpoint, "http://127.0.0.1:9000");
});

// ── The packaged app ────────────────────────────────────────────────────────

test("the packaged app can't be used to run other programs' code", () => {
  const row = (s: string, version = 1) => Buffer.concat([Buffer.from("...dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX"), Buffer.from([version, s.length]), Buffer.from(`${s}...`)]), two = Buffer.concat([row("101100011"), row("101100011")]);
  assert.equal(setFuses(two), 2); assert.deepEqual(two, Buffer.concat([row("010001011"), row("010001011")])); assert.equal(FUSES.length, 5);
  // Except on Windows, where an agent's end of the door is started that way. Shut there, no agent could get in at all.
  const win = row("101100011"); setFuses(win, "win32"); assert.deepEqual(win, row("110001011")); for (const p of ["darwin", "linux"]) { const b = row("101100011"); setFuses(b, p); assert.deepEqual(b, row("010001011")); }
  const c = command({ exe: "FileWall", app: null, bridge: "bridge.cjs", data: () => "data" }); assert.equal(!!c.env?.ELECTRON_RUN_AS_NODE, process.platform === "win32"); assert.equal(c.args.includes("--mcp"), process.platform !== "win32");
  assert.throws(() => setFuses(row("101100011", 2)), /new way/); assert.throws(() => setFuses(row("1011")), /no switch/); assert.throws(() => setFuses(row("r01100011")), /no switch/); assert.throws(() => setFuses(Buffer.from("nothing")), /no switches/);
  const script = readFileSync(new URL("../scripts/package.mjs", import.meta.url), "utf8"); assert.ok(script.indexOf("fuse(programOf(") > 0 && script.indexOf("fuse(programOf(") < script.indexOf('spawnSync("codesign"'), "before it is signed"); assert.doesNotMatch(script, /"Wall shows/);
});
