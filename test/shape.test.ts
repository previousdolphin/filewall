import assert from "node:assert/strict";
import test from "node:test";
import { folderIs, isSystem } from "../shared/disk.ts";
import { insights, nameless, sameFiles, stem, themes } from "../shared/insights.ts";
import { outline, type Piece, puzzle, SHAPES, toShape, wrongShape } from "../shared/shape.ts";
import { LOOKS, hardToRead, readTheme, writeTheme } from "../shared/theme.ts";
import type { Doc } from "../shared/types.ts";

const points = (d: string) => [...d.matchAll(/([MLQC])([^MLQCZ]*)/g)].map((m) => { const n = m[2]!.trim().split(/ /).map(Number); return n.slice(-2) as [number, number]; }), numbers = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

test("every shape is drawn, stays in reach, and is the same everywhere", () => {
  for (const k of Object.keys(SHAPES)) for (const [w, h] of [[816, 1096], [816, 274], [816, 60_000], [3264, 1096]] as const) for (const more of ["", " 0", " 999", " -5"]) {
    const d = outline(k + more, w, h, "abc"); assert.match(d, /^M[-\d. MLQCZ]+Z$/, `${k}${more} ${w}x${h}`); assert.ok(!d.includes("NaN"));
    const n = numbers(d); for (let i = 0; i < n.length; i += 2) assert.ok(n[i]! >= -245 && n[i]! <= w + 245 && n[i + 1]! >= -245 && n[i + 1]! <= h + 245, `${k} reaches too far`);
    assert.equal(d, outline(k + more, w, h, "abc"));
  }
  assert.notEqual(outline("torn", 816, 1096, "a"), outline("torn", 816, 1096, "b"));
});

test("outlines of one's own", () => {
  assert.equal(outline("path M0 0 L100 0 l0 100 H0 Z", 816, 1000, ""), "M0 0L816 0L816 1000L0 1000Z");
  assert.equal(outline("path M0,0h100v50t-50 50z", 100, 100, "").endsWith("Z"), true);
  assert.equal(outline("path M0 0 L9999 0 L0 -9999", 100, 100, ""), "M0 0L344.8 0L0 -244.8Z");
  for (const bad of ["path", "path hello", "path M0 0", "path M0 0 A1 1 0 0 0 5 5 L1 1", "path M0 0 L1", 'path M0 0 L1 1 L2 2") ; }', "url(x)", "nosuch", "constructor", "toString", "oval url(x)", "torn 5;", `path M0 0${" L1 1".repeat(2000)}`]) { assert.ok(wrongShape(bad), bad.slice(0, 40)); assert.equal(toShape(bad), ""); assert.equal(outline(bad, 100, 100, ""), ""); }
  for (const none of [undefined, null, 5, {}, []]) assert.equal(toShape(none), "");
  assert.equal(outline("plain", 1, 1, ""), "");
});

test("puzzle pieces fit: where one has a tab, its neighbour has the same hole", () => {
  const all: Piece[] = []; for (let c = 0; c < 4; c++) { let y = 0; for (let r = 0; r < 4; r++) { const h = 274 * (1 + ((c * 3 + r) % 4)); all.push({ id: `${c}${r}`, x: c * 816, y, w: 816, h }); y += h; } }
  const cut = puzzle(all), world = new Map(all.map((p) => [p.id, points(outline(cut.get(p.id)!, p.w, p.h, p.id)).map(([x, y]) => `${Math.round(p.x + x)},${Math.round(p.y + y)}`)]));
  let tabs = 0;
  for (const p of all) for (const [i, side] of cut.get(p.id)!.split(" ").slice(1).entries()) for (const t of side.split(",").map(Number).filter(Boolean)) {
    // The middle of the tab, in the world. Exactly one other piece has to pass through there as well.
    const at = Math.abs(t) / 100, [x, y] = i === 0 ? [p.x + at * p.w, p.y] : i === 1 ? [p.x + p.w, p.y + at * p.h] : i === 2 ? [p.x + at * p.w, p.y + p.h] : [p.x, p.y + at * p.h], near = (id: string) => world.get(id)!.filter((q) => { const [a, b] = q.split(",").map(Number) as [number, number]; return Math.hypot(a - x, b - y) < 170; }).length;
    assert.ok(all.some((o) => o !== p && near(o.id) >= 4), `${p.id} side ${i} fits something`); tabs++;
  }
  assert.ok(tabs >= 40); assert.equal(tabs % 2, 0);
});

test("looks can be read, and a look can carry a shape", () => {
  for (const [k, t] of Object.entries(LOOKS)) { assert.deepEqual(hardToRead(t), [], k); const back = readTheme(JSON.parse(writeTheme(t))); assert.deepEqual(back.notes, [], k); }
  assert.equal(readTheme({ name: "x", light: { board: "#ffffff", bar: "#ffffff", ink: "#000000", act: "#0000aa" }, shape: "torn 4" }).theme.shape, "torn 4");
  assert.equal(readTheme({ name: "x", shape: "url(x)" }).theme.shape, undefined);
});

test("names", () => {
  for (const n of ["Letter final.docx", "Letter (2).docx", "Letter v3.docx", "Copy of Letter.docx", "letter_FINAL_final2.docx", "Letter 2024-03-01.docx", "Letter - Copy.docx", "Letter draft 2 (1).docx"]) assert.equal(stem(`a/${n}`), "letter", n);
  assert.equal(stem("Chapter 2.docx"), "chapter 2"); assert.equal(stem("Renewal.docx"), "renewal");
  for (const n of ["Untitled.md", "IMG_1234.jpg", "Scan 003.pdf", "Screenshot 2026-12-30 at 8.36.21 PM.png", "Document (3).docx", "DSC00012.jpg", "20240301_123456.jpg", "download.pdf", "3f2b8c1e-aaaa-bbbb-cccc-1234567890ab.pdf"]) assert.ok(nameless(n), n);
  for (const n of ["Notes.md", "Image rights.docx", "Tax 2024.pdf", "Book of hours.pdf", "Bill.pdf", "Photo of Ann.jpg", "Sheet music.pdf"]) assert.ok(!nameless(n), n);
});

const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 30), doc = (id: string, path: string, more: Partial<Doc> = {}): Doc => ({ id, path, grp: "g", col: "a0", ord: "a0", rows: 4, fit: false, min: false, lt: 0, stamp: id, hash: "", size: 5000, rev: 0, by: "", at: NOW - 400 * DAY, gone: false, ...more });
test("insights", async () => {
  const docs = [doc("1", "Letter.docx"), doc("2", "Letter final.docx", { at: NOW - DAY }), doc("3", "x/Letter.docx"), doc("4", "Report.docx"), doc("5", "Report.pdf"), doc("6", "Scan 1.pdf", { size: 0 }), doc("7", "Old.md", { at: NOW - 2000 * DAY }), doc("8", "Film.mov", { size: 3e9 }), doc("9", "Chapter 1.md"), doc("10", "Chapter 2.md"), doc("11", "away.pdf", { size: 0, away: true })];
  const got = Object.fromEntries(insights(docs, [["1", "3"]], NOW).map((i) => [i.id, i]));
  assert.deepEqual(got.new!.ids, ["2"]); assert.deepEqual(got.same!.sets, [["1", "3"]]); assert.deepEqual(got.versions!.sets, [["2", "1"]]); assert.deepEqual(got.nameless!.ids, ["6"]); assert.deepEqual(got.old!.ids, ["7"]); assert.equal(got.large!.ids[0], "8"); assert.deepEqual(got.empty!.ids, ["6"]);
  assert.deepEqual(insights([], [], NOW), []);
  assert.ok(!insights(docs.map((d) => ({ ...d, at: NOW - DAY })), [], NOW).some((i) => i.id === "new"), "a wall that was just copied isn't news");
  let read = 0; const s = await sameFiles([doc("a", "a.md"), doc("b", "b.md"), doc("c", "c.md", { size: 1 }), doc("d", "d.txt")], (d) => { read++; return Promise.resolve(d.id === "c" ? "x" : "same"); });
  assert.deepEqual(s.sets, [["a", "b"]]); assert.equal(read, 2, "only files of one size are read");
  assert.equal((await sameFiles([doc("a", "a.md", { size: 300 }), doc("b", "b.md", { size: 300 })], () => Promise.resolve("s"), 400)).left, 1);
  const t = themes([{ term: "harbour", doc: 5, cnt: 40 }, { term: "harbours", doc: 3, cnt: 4 }, { term: "which", doc: 6, cnt: 90 }, { term: "everywhere", doc: 40, cnt: 90 }, { term: "ledger", doc: 4, cnt: 20 }, { term: "12345", doc: 4, cnt: 20 }], 40).map((w) => w.word);
  assert.deepEqual(t, ["harbour", "ledger"]);
});

test("a folder is the system's by where it stands, not by its name", () => {
  for (const mine of ["/Users/ann/Movies/Library", "/Volumes/Films/Library", "/Users/ann/Documents/Windows/Quote.docx", "D:\\Jobs\\Windows", "/Users/ann/Libraryish", "/home/ann/Library"]) assert.ok(!isSystem(mine), mine);
  for (const its of ["/Library", "/System/Library/Fonts", "/Users/ann/Library", "/Users/ann/Library/Mail/x.emlx", "/Volumes/Old Mac/Users/ann/Library", "C:\\Windows\\System32", "C:/Recovery"]) assert.ok(isSystem(its), its);
  for (const n of ["Library", "Windows", "Recovery"]) assert.equal(folderIs(n), "open");
  assert.equal(folderIs("node_modules"), "skip");
});
