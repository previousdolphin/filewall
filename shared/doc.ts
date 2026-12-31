// Word files from before 2007, back to Word 6, with their own fonts, sizes, colours, lists, tables, notes and pictures.
import { allAtoms, atomAt, atomsIn, type Blip, blipOf, props } from "./blips.ts";
import { Box, isOle } from "./ole.ts";
import { ALPHABETS, type Bit, bit, bounded, type CellDef, Composer, decoder, escape, FLAT, hex, hung, lineCss, type Look, mix, type OldWord, PLAIN, type RowDef, signs, type Stand, type Stretch } from "./word.ts";

const wide = new TextDecoder("utf-16le"), old = new TextDecoder("windows-1252");
/** Bytes as letters, one for one, until it is known which alphabet they are in. */
const latin = (b: Uint8Array): string => { let s = ""; for (let i = 0; i < b.length; i += 8000) s += String.fromCharCode(...b.subarray(i, i + 8000)); return s; };
const COLOURS = ["", "#000000", "#0000ff", "#00ffff", "#00ff00", "#ff00ff", "#ff0000", "#ffff00", "#ffffff", "#000080", "#008080", "#008000", "#800080", "#800000", "#808000", "#808080", "#c0c0c0"];

interface Ink extends Look { hide: boolean; gone: boolean; pic: number; form: boolean; object: boolean; sign: [number, number] | null; /** Which alphabet its letters are in. */ set: number }
interface Para extends Stand { cell: boolean; row: boolean; deep: number; inCell: boolean; inRow: boolean; list: number; level: number; /** A number or a dot from the days when each paragraph had its own. */ auto: Span | null; autoKind: number }
interface Level { start: number; kind: number; text: string; follow: number; papx: Span; chpx: Span; legal: boolean }
type Span = [Uint8Array, number, number];
const INK: Ink = { ...PLAIN, hide: false, gone: false, pic: -1, form: false, object: false, sign: null, set: 0 }, PARA: Para = { ...FLAT, cell: false, row: false, deep: 0, inCell: false, inRow: false, list: 0, level: 0, auto: null, autoKind: 0 };

const u16 = (b: Uint8Array, p: number) => (b[p] ?? 0) | ((b[p + 1] ?? 0) << 8), i16 = (b: Uint8Array, p: number) => (u16(b, p) << 16) >> 16, i32 = (b: Uint8Array, p: number) => u16(b, p) | (u16(b, p + 2) << 16), u32 = (b: Uint8Array, p: number) => i32(b, p) >>> 0;
/** The settings that a style, a paragraph or a few letters change, one after the other. */
function* lateChanges([b, at, end]: Span): Generator<[code: number, at: number, size: number]> {
  while (at + 2 < end) {
    const code = u16(b, at);
    at += 2;
    let size = [1, 1, 2, 4, 2, 2, 0, 3][code >> 13]!;
    if (code >> 13 === 6) { if (code === 0xd608) { size = u16(b, at) - 1; at += 2; } else if (code === 0xc615 && b[at] === 255) { const n = b[at + 1]!; size = 2 + n * 4 + b[at + 2 + n * 4]! * 3; at++; } else size = b[at++]!; }
    if (at + size > end) return;
    yield [code, at, size];
    at += size;
  }
}
/** Word 6 and Word 95 had other numbers for the same settings: theirs, ours, and how many bytes follow. -1 says that the length comes first. */
const EARLY = new Map<number, [number, number]>(([[2, 0, 2], [3, 0, -1], [4, 0, 1], [5, 0x2403, 1], [6, 0, 1], [7, 0, 1], [8, 0x2406, 1], [9, 0x2407, 1], [10, 0, 1], [11, 0, 1], [12, 0xe00c, -1], [13, 0xe00d, 1], [14, 0, 1], [15, 0xc60d, -1], [16, 0x840e, 2], [17, 0x840f, 2], [18, 0x4610, 2], [19, 0x8411, 2], [20, 0x6412, 4], [21, 0xa413, 2], [22, 0xa414, 2], [23, 0xc615, -1], [24, 0x2416, 1], [25, 0x2417, 1], [26, 0, 2], [27, 0, 2], [28, 0, 2], [29, 0, 1], [30, 0, 2], [31, 0, 2], [32, 0, 2], [33, 0, 2], [34, 0, 2], [35, 0, 2], [36, 0, 2], [37, 0, 1], [38, 0x6424, 2], [39, 0x6425, 2], [40, 0x6426, 2], [41, 0x6427, 2], [42, 0, 2], [43, 0, 2], [44, 0, 1], [45, 0, 2], [46, 0, 2], [47, 0x442d, 2], [48, 0, 2], [49, 0, 2], [50, 0, 1], [51, 0, 1], [52, 0, -1],
  [65, 0x0800, 1], [66, 0, 1], [67, 0, 1], [68, 0x6a03, -1], [69, 0, 2], [70, 0, 4], [71, 0x0806, 1], [72, 0, 2], [73, 0, 3], [74, 0x6a09, -1], [75, 0x080a, 1], [80, 0x4a30, 2], [81, 0, -1], [82, 0, -1], [83, 0x2a33, 0], [85, 0x0835, 1], [86, 0x0836, 1], [87, 0x0837, 1], [88, 0, 1], [89, 0, 1], [90, 0x083a, 1], [91, 0x083b, 1], [92, 0x083c, 1], [93, 0x4a4f, 2], [94, 0x2a3e, 1], [95, 0, 3], [96, 0, 2], [97, 0, 2], [98, 0x2a42, 1], [99, 0x4a43, 2], [100, 0, 1], [101, 0, 2], [102, 0, 1], [103, 0, -1], [104, 0x2a48, 1], [105, 0, -1], [106, 0, -1], [107, 0, 2], [108, 0, -1], [109, 0, 2], [110, 0, 2], [117, 0, 1], [118, 0, 1], [119, 0, 1], [120, 0, -1], [121, 0, 2], [122, 0, 2], [123, 0, 2], [124, 0, 2],
  [131, 0, 1], [132, 0, 1], [133, 0, -1], [136, 0, 3], [137, 0, 3], [138, 0, 1], [139, 0, 1], [140, 0, 2], [141, 0, 2], [142, 0x3009, 1], [143, 0x300a, 1], [144, 0x500b, 2], [145, 0x900c, 2], [146, 0, 1], [147, 0x300e, 1], [148, 0, 2], [149, 0, 2], [150, 0x3011, 1], [151, 0, 1], [152, 0, 1], [153, 0, 1], [154, 0, 2], [155, 0, 2], [156, 0xb017, 2], [157, 0xb018, 2], [158, 0, 1], [159, 0, 1], [160, 0, 2], [161, 0x501c, 2], [162, 0, 1], [164, 0xb01f, 2], [165, 0xb020, 2], [166, 0xb021, 2], [167, 0xb022, 2], [168, 0x9023, 2], [169, 0x9024, 2], [170, 0, 2], [171, 0, 2],
  [182, 0x5400, 2], [183, 0, 2], [184, 0x9602, 2], [185, 0, 1], [186, 0x3404, 1], [187, 0xd605, 12], [188, 0, -2], [189, 0x9407, 2], [190, 0xd608, -2], [191, 0xd609, -1], [192, 0, 4], [193, 0, 5], [194, 0, 4], [195, 0, 2], [196, 0, 4], [197, 0, 2], [198, 0, 2], [199, 0, 5], [200, 0, 4]] as [number, number, number][]).map(([a, b, n]) => [a, [b, n]]));
function* earlyChanges([b, at, end]: Span): Generator<[code: number, at: number, size: number]> {
  while (at < end) {
    const [code, bytes] = EARLY.get(b[at++]!) ?? [0, NaN];
    let size = bytes;
    if (size === -2) { size = u16(b, at) - 1; at += 2; } else if (size === -1) size = b[at++]!;
    if (!(at + size <= end) || size < 0) return;
    if (code) yield [code, at, size];
    at += size;
  }
}
/** A line, the short way it was written then. */
const lineEarly = (b: Uint8Array, p: number): string => { const n = u16(b, p), wide = n & 7, kind = (n >> 3) & 3; return kind ? lineCss(wide > 5 ? 1 : Math.max(0.7, wide), wide === 6 ? 6 : wide === 7 ? 7 : kind === 3 ? 3 : 1, COLOURS[(n >> 6) & 31] ?? "") : ""; };
const colour = (b: Uint8Array, p: number) => (b[p + 3] ? "" : hex(b[p]!, b[p + 1]!, b[p + 2]!));
const PATTERNS: Record<number, number> = { 1: 1, 2: 0.05, 3: 0.1, 4: 0.2, 5: 0.25, 6: 0.3, 7: 0.4, 8: 0.5, 9: 0.6, 10: 0.7, 11: 0.75, 12: 0.8, 13: 0.9, 35: 0.025, 36: 0.075, 37: 0.125, 38: 0.15, 39: 0.175, 40: 0.225, 41: 0.275, 42: 0.325, 43: 0.35, 44: 0.375, 45: 0.425, 46: 0.45, 47: 0.475, 48: 0.525, 49: 0.55, 50: 0.575, 51: 0.625, 52: 0.65, 53: 0.675, 54: 0.725, 55: 0.775, 56: 0.825, 57: 0.85, 58: 0.875, 59: 0.925, 60: 0.95, 61: 0.975, 62: 0.97 };
const shadeOf = (dots: string, ground: string, kind: number) => (kind ? mix(dots, ground, PATTERNS[kind] ?? 0.4) : ground), shade = (b: Uint8Array, p: number) => shadeOf(colour(b, p), colour(b, p + 4), u16(b, p + 8)), shade80 = (n: number) => (n === 0xffff ? "" : shadeOf(COLOURS[n & 31] ?? "", COLOURS[(n >> 5) & 31] ?? "", n >> 10));
/** An empty line takes the one of the table, "none" is really none. */
const line97 = (b: Uint8Array, p: number) => (u32(b, p) === 0xffffffff ? "none" : lineCss(b[p]! / 6, b[p + 1]!, COLOURS[b[p + 2]!] ?? "")), line = (b: Uint8Array, p: number) => (b[p + 5] === 255 ? "none" : lineCss(b[p + 4]! / 6, b[p + 5]!, colour(b, p)));

export function readDoc(bytes: Uint8Array): OldWord {
  if (!isOle(bytes)) throw new Error("It isn't a Word file.");
  const box = new Box(bytes), main = box.stream("WordDocument");
  if (!main) throw new Error(box.stream("EncryptedPackage") ? "It is protected with a password." : "There is no text in it.");
  const flags = u16(main, 10), early = u16(main, 0) === 0xa5dc, at = (n: number): [number, number] => {
    const p = !early ? 0x9a + n * 8 : n < 38 ? 0x58 + n * 8 : n === 46 || n === 47 ? 0x1b2 + (n - 46) * 8 : -1, from = p < 0 ? 0 : i32(main, p), size = p < 0 ? 0 : i32(main, p + 4);
    return from >= 0 && size > 0 && from + size <= table.length ? [from, size] : [0, 0];
  };
  if (flags & 0x100) throw new Error("It is protected with a password.");
  if (u16(main, 0) !== 0xa5ec && !early) throw new Error("It is from a version of Word that is too old to read.");
  // Word 6 and Word 95 kept everything in one place.
  const table = early ? main : box.stream(flags & 0x200 ? "1Table" : "0Table")!, data = early ? main : box.stream("Data") ?? new Uint8Array(), changes = early ? earlyChanges : lateChanges, line80 = early ? lineEarly : line97;
  if (!table) throw new Error("It may be damaged.");
  // The parts of the text come one after the other: the pages, footnotes, headers, comments, endnotes, text boxes.
  const [pages, foot, heads, , remarks, ends, boxes] = [0x4c, 0x50, 0x54, 0x58, 0x5c, 0x60, 0x64].map((p) => i32(main, early ? p - 0x18 : p)) as [number, number, number, number, number, number, number];

  // ── Where everything is ──
  const pieces: { cp: number; to: number; fc: number; step: number; more: Span | null }[] = [], extra: Span[] = [];
  let [p, size] = at(33);
  const stop = p + size;
  while (p < stop && table[p] === 1) { const n = u16(table, p + 1); extra.push([table, p + 3, p + 3 + n]); p += 3 + n; }
  // Without that list the text simply stands there from beginning to end.
  if (early && (!size || table[p] !== 2)) pieces.push({ cp: 0, to: pages + foot + heads + i32(main, 0x40) + remarks + ends + boxes + i32(main, 0x50), fc: i32(main, 0x18), step: 1, more: null });
  else if (table[p] !== 2) throw new Error("It may be damaged.");
  else for (let i = 0, n = Math.floor((i32(table, p + 1) - 4) / 12), cps = p + 5; i < n; i++) { const q = cps + (n + 1) * 4 + i * 8, fc = u32(table, q + 2), prm = u16(table, q + 6), thin = !early && !!(fc & 0x40000000); pieces.push({ cp: i32(table, cps + i * 4), to: i32(table, cps + i * 4 + 4), fc: thin ? (fc & 0x3fffffff) >>> 1 : fc & 0x3fffffff, step: thin || early ? 1 : 2, more: prm & 1 ? extra[prm >> 1] ?? null : null }); }
  interface Run { from: number; to: number; has: Span }
  const runs = (n: number, para: boolean): Run[] => {
    const out: Run[] = [], [from, size] = at(n), listed = Math.max(0, Math.floor((size - 4) / (early ? 6 : 8))), first = u16(main, para ? 0x1ac : 0x1aa), all = early ? u16(main, para ? 0x1b0 : 0x1ae) : 0, many = Math.max(listed, Math.min(all, 20_000));
    for (let i = 0; i < many; i++) {
      // The list can be shorter than what there is. Then the rest follows page by page.
      const page = (!early ? u32(table, from + (many + 1 + i) * 4) & 0x3fffff : listed < all ? first + i : u16(table, from + (many + 1) * 4 + i * 2)) * 512, count = Math.min(main[page + 511] ?? 0, 101);
      for (let k = 0; k < count; k++) {
        const q = page + main[page + (count + 1) * 4 + k * (para ? (early ? 7 : 13) : 1)]! * 2, a = main[q]!, has: Span = q === page ? [main, 0, 0] : para ? (a || early ? [main, q + 1, q + a * 2 + (early ? 1 : 0)] : [main, q + 2, q + 2 + main[q + 1]! * 2]) : [main, q + 1, q + 1 + a];
        out.push({ from: u32(main, page + k * 4), to: u32(main, page + k * 4 + 4), has });
      }
    }
    return out.sort((a, b) => a.from - b.from);
  };
  const letters = runs(12, false), paras = runs(13, true);
  const find = (list: Run[], fc: number): Run | undefined => { let a = 0, b = list.length - 1; while (a <= b) { const m = (a + b) >> 1, r = list[m]!; if (fc < r.from) b = m - 1; else if (fc >= r.to) a = m + 1; else return r; } return undefined; };
  const pieceOf = (cp: number) => pieces.find((q) => cp >= q.cp && cp < q.to), placeOf = (cp: number) => { const q = pieceOf(cp); return q ? q.fc + (cp - q.cp) * q.step : -1; };
  const list = (n: number, each: number) => { const [from, size] = at(n), many = size > 4 ? Math.floor((size - 4) / (4 + each)) : 0; return Array.from({ length: many }, (_, i) => ({ cp: i32(table, from + i * 4), to: i32(table, from + i * 4 + 4), at: from + (many + 1) * 4 + i * each })); };

  // ── Fonts, styles and lists ──
  const fonts: string[] = [], sets: number[] = [], native = early && u16(main, 0x14) === 256 ? 77 : ({ 0x19: 204, 0x05: 238, 0x15: 238, 0x0e: 238, 0x08: 161, 0x1f: 162, 0x0d: 177, 0x11: 128, 0x12: 129 } as Record<number, number>)[u16(main, 6) & 0x3ff] ?? 0;
  { const [from, size] = at(15); if (early) for (let q = from + 2; q < from + size; q += 1 + table[q]!) { let e = q + 6; while (table[e]) e++; fonts.push(old.decode(table.subarray(q + 6, e))); sets.push(table[q + 4]! > 1 ? table[q + 4]! : native); } else for (let q = from + 4, n = u16(table, from); n > 0 && q < from + size; n--) { const end = q + 1 + table[q]!; let e = q + 40; while (e + 1 < end && u16(table, e)) e += 2; fonts.push(wide.decode(table.subarray(q + 40, e))); q = end; } }
  const styles: ({ kind: number; up: number; papx?: Span; chpx?: Span } | null)[] = [], sheet = at(1)[0], usual = fonts[u16(table, sheet + 14)] ?? PLAIN.font, usualSet = sets[u16(table, sheet + 14)] ?? native;
  for (let q = sheet + 2 + u16(table, sheet), n = u16(table, sheet + 2), base = u16(table, sheet + 4); n > 0; n--) {
    const size = u16(table, q), from = q + 2, kind = u16(table, from + 2) & 15, own: Span[] = [];
    q = from + size + (early ? 0 : size & 1);
    if (!size) { styles.push(null); continue; }
    let r = from + base; r += early ? 2 + table[r]! : 4 + u16(table, r) * 2;
    for (let i = u16(table, from + 4) & 15; i > 0 && r < q; i--) { r += (early ? r : r - from) & 1; const len = u16(table, r); own.push([table, r + 2, r + 2 + len]); r += 2 + len; }
    if (kind === 3) own.shift();
    const papx = kind === 2 ? undefined : own.shift();
    styles.push({ kind, up: u16(table, from + 2) >> 4, chpx: own.shift(), ...(papx && papx[2] - papx[1] > 2 ? { papx: [papx[0], papx[1] + 2, papx[2]] } : {}) });
  }
  const lists = new Map<number, Level[]>(), orders: { list: number; over: Map<number, { start?: number; level?: Level }> }[] = [];
  const level = (q: number): [Level, number] => { const chp = table[q + 24]!, pap = table[q + 25]!, a = q + 28 + pap, b = a + chp, n = u16(table, b); return [{ start: i32(table, q), kind: table[q + 4]!, legal: !!(table[q + 5]! & 4), follow: table[q + 15]!, papx: [table, q + 28, a], chpx: [table, a, b], text: wide.decode(table.subarray(b + 2, b + 2 + n * 2)) }, b + 2 + n * 2]; };
  { const [from, size] = at(73), many = size ? u16(table, from) : 0; let q = from + size; for (let i = 0; i < many; i++) { const a = from + 2 + i * 28, own: Level[] = []; for (let n = table[a + 26]! & 1 ? 1 : 9; n > 0; n--) { const [l, next] = level(q); own.push(l); q = next; } lists.set(i32(table, a), own); } }
  { const [from, size] = at(74), many = size ? i32(table, from) : 0; let q = from + 4 + many * 16; for (let i = 0; i < many && i < 5000; i++) { const a = from + 4 + i * 16, over = new Map<number, { start?: number; level?: Level }>(); q += 4; for (let n = table[a + 12]!; n > 0; n--) { const f = u32(table, q + 4), own: { start?: number; level?: Level } = f & 16 ? { start: i32(table, q) } : {}; q += 8; if (f & 32) [own.level, q] = level(q); over.set(f & 15, own); } orders.push({ list: i32(table, a), over }); } }

  /** `was` is how the style has it, for settings that say "the other way round". */
  const ink = (l: Ink, has: Span, was: Look): Ink => {
    const [b] = has;
    for (const [code, q] of changes(has)) {
      const n = b[q]!, on = (now: boolean) => (n === 128 ? now : n === 129 ? !now : n === 1);
      switch (code) {
        case 0x0835: l.bold = on(was.bold); break; case 0x0836: l.italic = on(was.italic); break; case 0x0837: case 0x2a53: l.strike = on(was.strike); break;
        case 0x083a: l.small = on(was.small); break; case 0x083b: l.caps = on(was.caps); break; case 0x083c: l.hide = on(false); break; case 0x0800: l.gone = !!n; break;
        case 0x2a3e: l.under = n > 0; break; case 0x4a43: l.size = u16(b, q) / 1.5 || l.size; break; case 0x4a4f: l.font = fonts[u16(b, q)] ?? l.font; l.set = sets[u16(b, q)] ?? l.set; break;
        case 0x2a42: l.colour = COLOURS[n] ?? ""; break; case 0x6870: l.colour = colour(b, q); break; case 0x2a0c: l.back = COLOURS[n] ?? ""; break; case 0x4866: l.back = shade80(u16(b, q)); break; case 0xca71: l.back = shade(b, q); break;
        case 0x2a48: l.up = n === 1 ? 1 : n === 2 ? -1 : 0; break; case 0x6a03: l.pic = i32(b, q); break; case 0x0806: l.form = !!n; break; case 0x080a: l.object = !!n; break; case 0x6a09: l.sign = [u16(b, q), u16(b, q + 2)]; break;
        case 0x4a30: { const s = u16(b, q); if (styles[s]?.kind === 2) worn(l, s); break; }
        case 0x2a33: Object.assign(l, was); break;
      }
    }
    return l;
  };
  /** Puts a style for letters on top. */
  const worn = (l: Ink, n: number, deep = 0): void => { const s = styles[n]; if (!s || deep > 12) return; if (s.up !== n && s.up !== 0xfff) worn(l, s.up, deep + 1); if (s.chpx) ink(l, s.chpx, { ...l }); };
  const stand = (s: Para, has: Span): Para => {
    const [b] = has;
    for (const [code, q, size] of changes(has)) {
      const n = b[q]!, w = i16(b, q) / 15;
      switch (code) {
        case 0x2403: case 0x2461: s.align = ["", "center", "right", "justify"][n] ?? (n > 3 ? "justify" : ""); break; case 0x2407: s.turn = !!n; break; case 0x246d: s.tight = !!n; break; case 0x2406: s.keep = !!n; break;
        case 0x840e: case 0x845d: s.right = w; break; case 0x840f: case 0x845e: s.left = w; break; case 0x8411: case 0x8460: s.first = w; break; case 0x4610: case 0x465f: s.left = Math.max(0, s.left + w); break;
        case 0xa413: s.before = w; break; case 0xa414: s.after = w; break; case 0x245b: if (n) s.before = 18; break; case 0x245c: if (n) s.after = 18; break;
        case 0x6412: { const v = i16(b, q); if (i16(b, q + 2)) { s.line = v / 240; s.high = 0; } else { s.line = 1; s.high = v / 15; } break; }
        case 0x2416: s.cell = !!n; break; case 0x2417: s.row = !!n; break; case 0x6649: s.deep = i32(b, q); break; case 0x244b: s.inCell = !!n; break; case 0x244c: s.inRow = !!n; break;
        case 0xe00c: s.auto = [b, q, q + size]; break; case 0xe00d: s.autoKind = n; break;
        case 0x260a: s.level = n; break; case 0x460b: s.list = u16(b, q); break;
        case 0x442d: s.back = shade80(u16(b, q)); break; case 0xc64d: s.back = shade(b, q); break;
        case 0x6424: case 0x6425: case 0x6426: case 0x6427: s.lines = s.lines.with(code - 0x6424, line80(b, q).replace("none", "")); break; case 0xc64e: case 0xc64f: case 0xc650: case 0xc651: s.lines = s.lines.with(code - 0xc64e, line(b, q).replace("none", "")); break;
        case 0xc60d: case 0xc615: {
          let r = q; const gone = b[r++]!, del = Array.from({ length: gone }, (_, i) => i16(b, r + i * 2) / 15); r += gone * (code === 0xc615 ? 4 : 2);
          const more = b[r++] ?? 0; if (r + more * 3 > q + size) break;
          s.tabs = [...s.tabs.filter((t) => !del.some((d) => Math.abs(d - t.at) < 1.7)), ...Array.from({ length: more }, (_, i) => { const k = b[r + more * 2 + i]!; return { at: i16(b, r + i * 2) / 15, kind: ["l", "c", "r", "d"][k & 7] ?? "l", lead: ["", ".", "-", "_", "_", "."][(k >> 3) & 7] ?? "" }; })].sort((x, y) => x.at - y.at); break;
        }
      }
    }
    return s;
  };
  const levelOf = (s: { list: number; level: number }, n = s.level): Level | undefined => { const o = orders[s.list - 1]; return o?.over.get(n)?.level ?? lists.get(o?.list ?? -1)?.[n]; };
  /** The list has a say in where a paragraph stands, unless the paragraph says something else. */
  const placed = (from: Para, has: Span): Para => { const tried = stand({ ...from }, has), l = tried.list && tried.list < 2047 && (tried.list !== from.list || tried.level !== from.level) ? levelOf(tried) : undefined; return l ? stand(stand({ ...from }, l.papx), has) : tried; };
  const known = new Map<number, { look: Ink; stand: Para }>(), styleOf = (n: number, deep = 0): { look: Ink; stand: Para } => {
    const have = known.get(n);
    if (have) return have;
    const s = styles[n], up = s && s.up !== 0xfff && s.up !== n && deep < 12 ? styleOf(s.up, deep + 1) : { look: { ...INK, font: usual, set: usualSet }, stand: PARA }, made = { look: s?.chpx && s.kind !== 2 ? ink({ ...up.look }, s.chpx, up.look) : up.look, stand: { ...(s?.papx ? placed(up.stand, s.papx) : up.stand), style: n } };
    known.set(n, made);
    return made;
  };
  const counts = new Map<number, number[]>(), begun = new Set<string>();
  let counted = 0;
  const label = (s: Para, end: Ink): Stand["mark"] => {
    if (s.auto && (s.autoKind === 10 || s.autoKind === 11)) {
      const [b, p] = s.auto, a = b[p + 1]!, z = b[p + 2]!, font = fonts[u16(b, p + 6)] ?? end.font, words = (i: number, n: number) => old.decode(b.subarray(p + 20 + i, p + 20 + i + Math.min(n, 32)));
      counted = counted ? counted + 1 : u16(b, p + 10) || 1;
      return { html: escape(s.autoKind === 11 ? signs(font, words(0, 1)) : `${words(0, a)}${number(counted, b[p]!)}${words(a, z)}`), look: { ...end, under: false }, follow: "tab" };
    }
    counted = 0;
    const o = orders[s.list - 1], l = levelOf(s);
    if (!o || !l || s.list > 2046) return undefined;
    const now = counts.get(o.list) ?? counts.set(o.list, []).get(o.list)!, over = o.over.get(s.level)?.start, key = `${s.list} ${s.level}`;
    for (let i = 0; i < s.level; i++) now[i] ??= levelOf(s, i)?.start ?? 1;
    now[s.level] = over !== undefined && !begun.has(key) ? over : now[s.level] === undefined ? l.start : now[s.level]! + 1; begun.add(key); now.length = s.level + 1;
    const look = ink({ ...end, under: false }, l.chpx, end), text = l.kind === 23 ? signs(look.font, l.text) : l.kind === 255 ? "" : l.text.replace(/[\0-\x08]/g, (c) => number(now[c.charCodeAt(0)] ?? 1, l.legal ? 0 : levelOf(s, c.charCodeAt(0))?.kind ?? 0));
    return text ? { html: escape(text), look: text === l.text ? look : { ...look, font: l.kind === 23 ? end.font : look.font }, follow: (["tab", "space", ""] as const)[l.follow] ?? "" } : undefined;
  };

  // ── Pictures and shapes ──
  const pictures: Blip[] = [], kept = new Map<string, number>(), keep = (key: string, make: () => Blip | null): number => { if (!kept.has(key)) { const b = make(); kept.set(key, b ? pictures.push(b) - 1 : -1); } return kept.get(key)!; };
  const picture = (from: number, object: boolean): string => {
    if (object) {
      // Equations and charts bring a drawing of themselves along.
      const own = box.inside(`_${from >>> 0}`, "\x03META"), pic = box.inside(`_${from >>> 0}`, "\x03PIC");
      if (!own || own.length < 30) return "";
      const n = keep(`o${from}`, () => ({ type: "wmf", bytes: own.subarray(8) })), w = pic && pic.length > 51 ? (i32(pic, 20) / 15) * (i32(pic, 44) / 1000 || 1) : (i16(own, 2) / 2540) * 96, h = pic && pic.length > 51 ? (i32(pic, 24) / 15) * (i32(pic, 48) / 1000 || 1) : (i16(own, 4) / 2540) * 96;
      return `<img src="pic:${n}" alt="" style="width:${Math.max(1, w).toFixed(1)}px;height:${Math.max(1, h).toFixed(1)}px;vertical-align:middle">`;
    }
    if (from < 0 || from + 68 > data.length) return "";
    const end = Math.min(data.length, from + i32(data, from)), name = i16(data, from + 6) === 0x66 ? 1 + data[from + u16(data, from + 4)]! : 0, w = (i16(data, from + 28) / 15) * (u16(data, from + 32) / 1000 || 1), h = (i16(data, from + 30) / 15) * (u16(data, from + 34) / 1000 || 1);
    const n = keep(`d${from}`, () => { for (const a of atomsIn(data, { at: from + u16(data, from + 4) + name, end })) { const b = blipOf(data, a); if (b) return b; } return null; });
    return n < 0 ? (w > 4 && h > 4 ? `<span style="display:inline-block;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;border:1px solid #c6d3d9"></span>` : "") : `<img src="pic:${n}" alt="" style="width:${Math.max(1, w).toFixed(1)}px;height:${Math.max(1, h).toFixed(1)}px">`;
  };
  const [art, artSize] = at(50), blips: ReturnType<typeof atomAt>[] = [], shapes = new Map<number, { kind: number; set: Map<number, number>; group?: number[]; inside: { id: number; box: number[] }[] }>();
  if (artSize > 8) try {
    const all = atomAt(table, art, art + artSize);
    if (all) for (const a of atomsIn(table, all)) if (a.type === 0xf001) for (const e of atomsIn(table, a)) if (e.type === 0xf007) blips.push(e);
    for (let q = all?.end ?? stop; q + 9 < art + artSize; ) {
      const d = atomAt(table, q + 1, art + artSize);
      if (!d || d.type !== 0xf002) break;
      const read = (a: { at: number; end: number }): number => { let id = -1, set = new Map<number, number>(), kind = 0, group: number[] | undefined, box: number[] = []; for (const c of atomsIn(table, a)) { if (c.type === 0xf00a) { id = i32(table, c.at); kind = c.inst; } else if (c.type === 0xf009) group = [0, 4, 8, 12].map((i) => i32(table, c.at + i)); else if (c.type === 0xf00f) box = [0, 4, 8, 12].map((i) => i32(table, c.at + i)); } set = props(table, a); shapes.set(id, { kind, set, group, inside: [] }); boxOf.set(id, box); return id; };
      const boxOf = new Map<number, number[]>(), walk = (a: { at: number; end: number }): number => { let first = -1; for (const c of atomsIn(table, a)) { const id = c.type === 0xf004 ? read(c) : c.type === 0xf003 ? walk(c) : -1; if (id < 0) continue; if (first < 0) first = id; else shapes.get(first)?.inside.push({ id, box: boxOf.get(id) ?? [] }); } return first; };
      for (const a of atomsIn(table, d)) if (a.type === 0xf003) { for (const c of atomsIn(table, a)) if (c.type === 0xf004) read(c); else if (c.type === 0xf003) walk(c); }
      q = d.end;
    }
  } catch { /* a drawing written in another way: the words are what matters */ }
  const words = new Map<number, [number, number]>(), after = pages + foot + heads + remarks + ends;
  for (const t of list(56, 22)) words.set(i32(table, t.at + 14), [after + t.cp, after + t.to]);
  for (const t of list(58, 22)) words.set(i32(table, t.at + 14), [after + boxes + t.cp, after + boxes + t.to]);
  const anchors = new Map([...list(40, 26).map((a) => [a.cp, a.at] as const), ...list(41, 26).map((a) => [pages + foot + a.cp, a.at] as const)]);
  const shapeHtml = (id: number, css: string, w: number, h: number, deep = 0): string => {
    const s = shapes.get(id), on = (n: number, bit: number, usual: boolean) => { const v = s?.set.get(n); return v !== undefined && v & (bit << 16) ? !!(v & bit) : usual; }, tint = (n: number, usual: string) => { const v = s?.set.get(n); return v === undefined ? usual : v >>> 24 ? (v >>> 24 === 8 ? usual : "") : hex(v & 255, (v >> 8) & 255, (v >> 16) & 255); };
    if (!s || deep > 4 || w <= 0 && h <= 0) return "";
    const text = words.get(id), pic = s.set.get(260), n = pic ? keep(`b${pic}`, () => blipOf(table, blips[pic - 1] ?? null, main)) : -1, shape = s.kind === 75 || s.kind === 0, filled = !shape && on(447, 16, true), lined = on(511, 8, !shape && !s.inside.length), thick = Math.max(1, (s.set.get(459) ?? 9525) / 9525);
    let inner = n >= 0 ? `<img src="pic:${n}" alt="" style="width:100%;height:100%;max-width:none">` : "";
    if (s.group) { const [x0, y0, x1, y1] = s.group as [number, number, number, number], kx = w / (x1 - x0 || 1), ky = h / (y1 - y0 || 1); for (const c of s.inside) if (c.box.length) inner += shapeHtml(c.id, `position:absolute;left:${((c.box[0]! - x0) * kx).toFixed(1)}px;top:${((c.box[1]! - y0) * ky).toFixed(1)}px;`, (c.box[2]! - c.box[0]!) * kx, (c.box[3]! - c.box[1]!) * ky, deep + 1); }
    if (text && deep < 3) inner += story(text[0], text[1], w - 14);
    if (s.kind === 20 || s.kind === 32) return `<div style="${css}width:${Math.max(1, w)}px;height:${Math.max(1, h)}px;${h > w ? "border-left" : "border-top"}:${thick.toFixed(1)}px solid ${tint(448, "#000000") || "#000000"}"></div>`;
    return `<div style="${css}box-sizing:border-box;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;${text ? "padding:4.8px 9.6px;overflow:hidden;" : ""}${filled && !s.group && tint(385, "#ffffff") ? `background:${tint(385, "#ffffff")};` : ""}${lined && !s.group ? `border:${thick.toFixed(1)}px solid ${tint(448, "#000000") || "#000000"};` : ""}${s.kind === 3 ? "border-radius:50%;" : s.kind === 2 ? "border-radius:9px;" : ""}">${inner}</div>`;
  };
  const drawn = (cp: number, room: number, margin: number): string => {
    const a = anchors.get(cp);
    if (a === undefined) return "";
    const [x, y, x1, y1] = [4, 8, 12, 16].map((i) => i32(table, a + i) / 15) as [number, number, number, number], f = u16(table, a + 20), w = x1 - x, h = y1 - y, { css, fixed } = hung({ x, y, w, h, across: (f >> 1) & 3, down: (f >> 3) & 3, wrap: (f >> 5) & 15, behind: !!(f & 0x4000) }, room, margin);
    return shapeHtml(i32(table, a), css, w, h).replace("<div ", fixed ? '<div data-fixed="" ' : "<div ");
  };

  // ── The text ──
  const marks = new Map<number, { n: number; end: boolean; own: boolean }>();
  list(2, 2).forEach((r, i) => marks.set(r.cp, { n: i, end: false, own: !u16(table, r.at) })); list(46, 2).forEach((r, i) => marks.set(r.cp, { n: i, end: true, own: !u16(table, r.at) }));
  const numbers = new Map<string, number>(), called = (m: { n: number; end: boolean }) => { const key = `${m.end ? "e" : "f"}${m.n}`; if (!numbers.has(key)) numbers.set(key, [...numbers.keys()].filter((k) => k[0] === key[0]).length + 1); return [key, m.end ? roman(numbers.get(key)!) : String(numbers.get(key))] as const; };
  const sections = list(6, 12), sectionEnds = new Set(sections.map((s) => s.to));
  let margin = 0;

  const story = (from: number, to: number, room = 0, self = "", into?: Composer): string => {
    const out = into ?? new Composer(), fields: { code: string; shown: boolean; live: boolean }[] = [];
    let held: { cp: number; text: string; run: Run | undefined; more: Span | null }[] = [], turn = false, rest = false;
    const end = (cp: number, mark: string): void => {
      const has = find(paras, placeOf(cp))?.has ?? [main, 0, 0], style = styleOf(has[2] > has[1] ? u16(main, has[1]) : 0), own: Span = [main, has[1] + 2, has[2]], big = [...changes(own)].find(([c]) => c === 0x6646 || c === 0x6645), more = pieceOf(cp)?.more;
      let s = placed(style.stand, own), at = big ? i32(main, big[1]) : -1;
      const far: Span | null = at >= 0 && at + 2 < data.length ? [data, at + 2, at + 2 + u16(data, at)] : null;
      if (far) s = placed(s, far); if (more) s = stand(s, more);
      const bits: Bit[] = [], deep = s.deep || (s.cell ? 1 : 0), dress = (h: { run: Run | undefined; more: Span | null }): Ink => { let l: Ink = { ...style.look }; if (h.run) l = ink(l, h.run.has, style.look); return h.more ? ink(l, h.more, style.look) : l; };
      let shapesHere = "";
      const put = (html: string, look: Look, n = 1) => bits.push({ html, look, n });
      for (const h of held) {
        const look = dress(h);
        // Entries in a table of contents are links, but don't look like them.
        if (fields.some((f) => /^\s*TOC\b/i.test(f.code))) { look.colour = style.look.colour; look.under = style.look.under; }
        if (look.hide || look.gone) { if (!/[\x13-\x15]/.test(h.text)) continue; }
        let plain = "";
        const flush = () => { if (early && /[\x80-\xff]/.test(plain)) plain = decoder(ALPHABETS[look.set] ?? "windows-1252").decode(Uint8Array.from(plain, (c) => c.charCodeAt(0))); if (plain) bits.push(bit(signs(look.font, plain), /^(symbol|.*dings)/i.test(look.font) ? { ...look, font: style.look.font } : look)); plain = ""; };
        for (let i = 0; i < h.text.length; i++) {
          const c = h.text[i]!, n = c.charCodeAt(0), f = fields.at(-1);
          if (n === 0x13) { flush(); fields.push({ code: "", shown: false, live: false }); continue; }
          if (n === 0x14 || n === 0x15) {
            flush();
            if (f && !f.shown) { const page = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/i.exec(f.code)?.[1]?.toUpperCase(), sign = /^\s*SYMBOL\s+(\d+)\s+.*?\\f\s+"?([^"\\]+)/i.exec(f.code); if (page) { f.live = true; put(`<span data-page="${page === "PAGE" ? "" : "all"}">1</span>`, look); } else if (sign) put(escape(signs(sign[2]!.trim(), String.fromCharCode(Number(sign[1])))), { ...look, font: style.look.font }); else if (/^\s*FORMCHECKBOX/i.test(f.code)) put("☐", look); }
            if (n === 0x14 && f) f.shown = true; else fields.pop();
            continue;
          }
          if (f && !fields.every((q) => q.shown && !q.live)) { if (!f.shown) f.code += c; continue; }
          if (n >= 32 && !(look.sign && c === "(")) { plain += c; continue; }
          if (c === "\t") { plain += c; continue; }
          flush();
          if (look.sign && c === "(") put(escape(signs(fonts[look.sign[0]] ?? "", String.fromCharCode(look.sign[1]))), { ...look, font: style.look.font });
          else if (n === 0x0b || n === 0x0e) put("<br>", look, 0); else if (n === 0x1e) put("\u2011", look); else if (n === 0x1f) put("\u00ad", look, 0);
          else if (n === 1 && !look.form) { const html = picture(look.pic, look.object); if (html) put(html, look, 0); }
          else if (n === 8) shapesHere += drawn(h.cp + i, room, margin);
          else if (n === 2) { const m = marks.get(h.cp + i); if (m) { const [key, name] = called(m); put(`<span data-note="${key}">${m.own ? "" : name}</span>`, look); } else if (self) put(self, look); }
        }
        flush();
      }
      const last = dress({ run: find(letters, placeOf(cp)), more: null });
      held = [];
      if ((s.list || s.auto || early) && !rest && !(s.row && mark === "\x07")) s = { ...s, mark: label(s, last) };
      if (turn) { s = { ...s, turn: true }; }
      const empty = !bits.length && !shapesHere;
      if (mark === "\x07" && (s.row || !s.cell && deep < 2)) { out.row(rowOf([own, ...(far ? [far] : [])]), 1); return; }
      if (s.inRow && deep > 1) { out.row(rowOf([own, ...(far ? [far] : [])]), deep); return; }
      // A page break in the middle of a paragraph: what comes after it stands on the next page.
      if (mark === "\x0c") { if (!empty) out.para(bits, s, last, 0, shapesHere); turn = !sectionEnds.has(cp + 1); rest = turn; return; }
      if (empty && rest && !s.cell) { rest = false; return; }
      turn = rest = false;
      out.para(bits, s, last, deep, shapesHere);
      if (mark === "\x07") out.cell(Math.max(1, deep)); else if (s.inCell && deep > 1) out.cell(deep);
    };
    for (const q of pieces) {
      if (q.to <= from || q.cp >= to) continue;
      for (let cp = Math.max(from, q.cp), stop = Math.min(to, q.to, q.cp + Math.ceil((main.length - q.fc) / q.step)); cp < stop; ) { // no further than the file goes
        const fc = q.fc + (cp - q.cp) * q.step, run = find(letters, fc), next = Math.min(stop, run ? cp + Math.max(1, Math.floor((run.to - fc) / q.step)) : cp + 1), raw = main.subarray(fc, fc + (next - cp) * q.step), text = early ? latin(raw) : (q.step === 1 ? old : wide).decode(raw);
        let a = 0;
        for (let i = 0; i < text.length; i++) if (text[i] === "\r" || text[i] === "\x07" || text[i] === "\x0c") { if (i > a) held.push({ cp: cp + a, text: text.slice(a, i), run, more: q.more }); end(cp + i, text[i]!); a = i + 1; }
        if (a < text.length) held.push({ cp: cp + a, text: text.slice(a), run, more: q.more });
        cp = next;
      }
    }
    if (held.length) end(to - 1, "\r");
    return into ? "" : out.take();
  };
  const rowOf = (from: Span[]): RowDef => {
    const row: RowDef = { edges: [], cells: [], height: 0, pad: [0, 7.2, 0, 7.2] }, backs: string[] = [], cell = (a: number, b: number, set: (c: CellDef) => void) => { for (let i = a; i < b && i < 64; i++) set((row.cells[i] ??= {})); };
    for (const has of from) for (const [code, q, size] of changes(has)) {
      const [b] = has, shades = (at: number) => { for (let i = 0; (i + 1) * 10 <= size; i++) backs[at + i] = shade(b, q + i * 10); };
      switch (code) {
        case 0xd608: { const n = b[q]!, t = q + 1 + (n + 1) * 2; row.edges = Array.from({ length: n + 1 }, (_, i) => i16(b, q + 1 + i * 2) / 15); row.cells = Array.from({ length: n }, (_, i): CellDef => { const each = early ? 10 : 20, r = t + i * each; if (r + each > q + size) return {}; const f = u16(b, r); return { side: (f & 3) === 2, up: ((f >> 5) & 3) === 1, stand: ["", "middle", "bottom"][(f >> 7) & 3], lines: (early ? [2, 4, 6, 8] : [4, 8, 12, 16]).map((o) => line80(b, r + o)) }; }); break; }
        case 0xd605: row.around = [0, 1, 2, 3, 4, 5].map((o) => line80(b, q + o * (early ? 2 : 4))); break; case 0xd613: row.around = [0, 8, 16, 24, 32, 40].map((o) => line(b, q + o)); break;
        case 0xd609: for (let i = 0; i * 2 < size; i++) backs[i] ??= shade80(u16(b, q + i * 2)); break; case 0xd612: shades(0); break; case 0xd616: shades(22); break; case 0xd60c: shades(44); break;
        case 0xd62d: for (let i = b[q]!; i < b[q + 1]!; i++) backs[i] = shade(b, q + 2); break;
        case 0xd62f: case 0xd620: cell(b[q]!, b[q + 1]!, (c) => { const l = code === 0xd62f ? line(b, q + 3) : line80(b, q + 3); c.lines = (c.lines ?? ["", "", "", ""]).map((was, k) => (b[q + 2]! & (1 << k) ? l || "none" : was)); }); break;
        case 0xd62b: cell(b[q]!, b[q]! + 1, (c) => { c.up = b[q + 1] === 1; }); break; case 0xd62c: cell(b[q]!, b[q + 1]!, (c) => { c.stand = ["", "middle", "bottom"][b[q + 2]!]; }); break;
        case 0x9407: { const h = i16(b, q) / 15; row.height = Math.abs(h); row.exact = h < 0; break; } case 0x3404: row.head = !!b[q]; break; case 0x5400: case 0x548a: row.align = ["", "center", "right"][u16(b, q)]; break;
        case 0x9602: row.pad = [row.pad[0]!, i16(b, q) / 15, row.pad[2]!, i16(b, q) / 15]; break; case 0xd634: if (b[q + 3] === 3) row.pad = row.pad.map((was, k) => (b[q + 2]! & [1, 8, 4, 2][k]! ? u16(b, q + 4) / 15 : was)); break;
      }
    }
    backs.forEach((c, i) => { if (c && row.cells[i]) row.cells[i]!.back = c; });
    return row;
  };

  // ── Section by section ──
  const parts: Stretch[] = [], tops = list(11, 0).map((h) => [pages + foot + h.cp, pages + foot + h.to] as const), facing = !!((table[at(31)[0]] ?? 0) & 1);
  const above: (string | undefined)[] = [], below: (string | undefined)[] = [];
  for (const [i, sec] of (sections.length ? sections : [{ cp: 0, to: pages, at: -1 }]).entries()) {
    const from = sec.at < 0 ? -1 : i32(table, sec.at + 2), s = { w: 816, h: 1056, top: 96, right: 120, bottom: 96, left: 120, head: 48, foot: 48, kind: 2, title: false, columns: 1, gap: 48, again: false, first: 1, numbers: 0 };
    if (from >= 0 && from + 2 < main.length) for (const [code, q] of changes([main, from + 2, from + 2 + u16(main, from)])) { const v = u16(main, q) / 15; switch (code) { case 0xb01f: s.w = v; break; case 0xb020: s.h = v; break; case 0xb021: s.left = v; break; case 0xb022: s.right = v; break; case 0x9023: s.top = Math.abs(i16(main, q)) / 15; break; case 0x9024: s.bottom = Math.abs(i16(main, q)) / 15; break; case 0xb017: s.head = v; break; case 0xb018: s.foot = v; break; case 0x3009: s.kind = main[q]!; break; case 0x300a: s.title = !!main[q]; break; case 0x500b: s.columns = u16(main, q) + 1; break; case 0x900c: s.gap = v; break; case 0x3011: s.again = !!main[q]; break; case 0x501c: s.first = u16(main, q); break; case 0x300e: s.numbers = main[q]!; break; } }
    margin = s.left;
    const room = s.w - s.left - s.right, c = new Composer(), columns = s.columns > 1 && s.columns < 7;
    story(sec.cp, Math.min(pages, sec.to), columns ? (room - s.gap * (s.columns - 1)) / s.columns : room, "", c);
    const html = c.take(), set = columns && s.kind === 0 && i ? `<div style="column-count:${s.columns};column-gap:${s.gap}px">${html}</div>` : html;
    // A header that says nothing is the one of the section before.
    const text = (n: number) => { const h = tops[6 + i * 6 + n]; return h && h[1] > h[0] ? story(h[0], h[1] - 1, room) || undefined : undefined; };
    [0, 1, 4].forEach((n) => { above[n] = text(n) ?? above[n]; }); [2, 3, 5].forEach((n) => { below[n] = text(n) ?? below[n]; });
    if (i && s.kind === 0 && parts.length) { parts.at(-1)!.html += set; continue; }
    parts.push({ html, sheet: { w: s.w, h: s.h, top: s.top, right: s.right, bottom: s.bottom, left: s.left }, heads: [s.title ? above[4] ?? "" : above[1], above[1], facing ? above[0] : above[1]], feet: [s.title ? below[5] ?? "" : below[3], below[3], facing ? below[2] : below[3]], headTop: s.head, footEnd: s.foot, numbers: s.numbers, ...(s.again ? { first: s.first } : {}), ...(columns ? { columns: s.columns, gap: s.gap } : {}) });
  }
  const notes = new Map<string, string>(), texts = list(3, 0), last = list(47, 0);
  let closing = "";
  for (const [key, n] of numbers) { const t = (key[0] === "f" ? texts : last)[Number(key.slice(1))], from = pages + (key[0] === "f" ? 0 : foot + heads + remarks); if (!t) continue; const html = story(from + t.cp, from + t.to, 0, key[0] === "f" ? String(n) : roman(n)); if (key[0] === "f") notes.set(key, html); else closing += html; }
  if (closing) parts.at(-1)!.html += `<p style="border-top:1px solid #000;width:192px;margin-top:24px;line-height:8px"><br></p>${closing}`;
  return bounded({ parts, notes, pictures });
}

export function roman(n: number): string { if (!(n > 0 && n < 40_000)) return String(n); let s = ""; for (const [v, t] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const) while (n >= v) { s += t; n -= v; } return s; }
/** Numbers the way lists count: 1, I, i, A, a. */
export function number(n: number, kind: number): string { const letter = () => !(n > 0 && n < 2000) ? String(n) : String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1); return kind === 1 ? roman(n).toUpperCase() : kind === 2 ? roman(n) : kind === 3 ? letter().toUpperCase() : kind === 4 ? letter() : kind === 22 && n < 10 ? `0${n}` : kind === 5 ? `${n}${[, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}` : kind === 255 ? "" : String(n); }
