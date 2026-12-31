// Excel files from before 2007: values with their formats, fonts, fills, lines, widths and merged cells, and
// the pictures and charts that lie on them.
import { allAtoms, atomsIn, type Atom, blipOf, props } from "./blips.ts";
import { Box } from "./ole.ts";
import { type Anchored, type Cell, COLS, hang, ROWS, SHEETS, show, type Table } from "./sheets.ts";

const wide = new TextDecoder("utf-16le"), ansi = new TextDecoder("windows-1252");
/** The first colours of the palette, when a file doesn't bring its own. */
const PALETTE = "000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333".split(" ");
const ERRORS: Record<number, string> = { 0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A" };
const BUILT_IN: Record<number, string> = { 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 5: '"$"#,##0;("$"#,##0)', 6: '"$"#,##0;("$"#,##0)', 7: '"$"#,##0.00;("$"#,##0.00)', 8: '"$"#,##0.00;("$"#,##0.00)', 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??", 14: "m/d/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "m/d/yyyy h:mm", 37: "#,##0;(#,##0)", 38: "#,##0;(#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;(#,##0.00)", 41: "#,##0;(#,##0)", 42: '"$"#,##0;("$"#,##0)', 43: "#,##0.00;(#,##0.00)", 44: '"$"#,##0.00;("$"#,##0.00)', 45: "mm:ss", 46: "h:mm:ss", 47: "mm:ss" };

interface Rec { type: number; at: number; len: number }
interface Xf { font: number; format: number; h: number; wrap: boolean; middle: boolean; fill: number; edges?: [number, number][] }

export function readXls(bytes: Uint8Array): Table[] {
  const box = new Box(bytes), b = box.stream("Workbook") ?? box.stream("Book");
  if (!b) throw new Error(box.stream("EncryptedPackage") ? "It is protected with a password." : "It isn't a spreadsheet.");
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u16 = (p: number) => v.getUint16(p, true), u32 = (p: number) => v.getUint32(p, true);
  const next = (p: number): Rec | null => (p + 4 <= b.length ? { type: u16(p), at: p + 4, len: Math.min(u16(p + 2), b.length - p - 4) } : null);
  const eight = u16(4) >= 0x600;
  /** Letters come one or two bytes each, and say so in front. */
  const letters = (p: number, n: number): [string, number] => { if (!eight) return [ansi.decode(b.subarray(p, p + n)), p + n]; const two = b[p]! & 1; return two ? [wide.decode(b.subarray(p + 1, p + 1 + n * 2)), p + 1 + n * 2] : [ansi.decode(b.subarray(p + 1, p + 1 + n)), p + 1 + n]; };

  const sheets: { name: string; at: number; chart: boolean }[] = [], tabs: number[] = [], art: Uint8Array[] = [], every: number[] = [], jobs: (() => string)[] = [], raw = new Map<number, Map<number, string>>(), fonts: { bold: boolean; italic: boolean; under: boolean; strike: boolean; font: string; size: number; color: number }[] = [], formats = new Map<number, string>(), xfs: Xf[] = [], palette = [...PALETTE];
  let strings: string[] = [], early = false;
  for (let r = next(0); r; r = next(r.at + r.len)) {
    const { type, at, len } = r;
    if (type === 0x0a) break;
    if (type === 0x2f) throw new Error("It is protected with a password.");
    if (type === 0x22) early = u16(at) === 1;
    else if (type === 0x17 && eight) { for (let i = 0; i < u16(at); i++) tabs.push(every[u16(at + 4 + i * 6)] ?? -1); } // which sheets formulas mean
    else if (type === 0x85) { every.push(u32(at)); if (!b[at + 4] && (!b[at + 5] || b[at + 5] === 2)) sheets.push({ at: u32(at), chart: b[at + 5] === 2, name: letters(at + 7, b[at + 6]!)[0] }); }
    else if (type === 0x31) fonts.push({ size: u16(at) / 20, italic: !!(u16(at + 2) & 2), strike: !!(u16(at + 2) & 8), color: u16(at + 4), bold: u16(at + 6) >= 600, under: !!b[at + 10], font: letters(at + 15, b[at + 14]!)[0] });
    else if (type === 0x41e) formats.set(u16(at), eight ? letters(at + 4, u16(at + 2))[0] : ansi.decode(b.subarray(at + 3, at + 3 + b[at + 2]!)));
    else if (type === 0xe0) { const a = b[at + 6]!; xfs.push({ font: u16(at), format: u16(at + 2), h: a & 7, wrap: !!(a & 8), middle: ((a >> 4) & 7) === 1, ...(eight ? { ...(u16(at + 10) ? { edges: [[(u16(at + 10) >> 8) & 15, u32(at + 14) & 127], [(u16(at + 10) >> 4) & 15, (u32(at + 10) >>> 23) & 127], [u16(at + 10) >> 12, (u32(at + 14) >>> 7) & 127], [u16(at + 10) & 15, (u32(at + 10) >>> 16) & 127]] as [number, number][] } : {}), fill: u32(at + 14) >>> 26 === 1 ? u16(at + 18) & 127 : 64 } : { fill: 64 }) }); }
    else if (type === 0x92) { for (let i = 0; i < u16(at); i++) palette[i + 8 - 8] = [0, 1, 2].map((k) => b[at + 2 + i * 4 + k]!.toString(16).padStart(2, "0")).join(""); }
    else if (type === 0xeb) { art.push(b.subarray(at, at + len)); for (let c = next(at + len); c?.type === 0x3c; c = next(c.at + c.len)) { art.push(b.subarray(c.at, c.at + c.len)); r = c; } }
    else if (type === 0xfc) { const parts: [number, number][] = [[at, at + len]]; for (let c = next(at + len); c?.type === 0x3c; c = next(c.at + c.len)) { parts.push([c.at, c.at + c.len]); r = c; } strings = shared(b, v, parts); }
  }
  // Font number 4 was skipped when the format was made, and still is.
  const fontOf = (n: number) => fonts[n > 4 ? n - 1 : n], colour = (n: number): string | undefined => (n >= 8 && n < 64 ? `#${palette[n - 8]!.toLowerCase()}` : undefined);

  /** Lines around a cell: thin, medium, dashed, dotted, thick, double, hair and their mixtures. */
  const edgesOf = (x: Xf): string[] | undefined => x.edges?.map(([kind, c]) => (kind ? `${kind === 5 || kind === 6 ? 3 : [2, 8, 10, 12, 13].includes(kind) ? 2 : 1}px ${kind === 6 ? "double" : kind === 4 || kind === 7 ? "dotted" : [3, 8, 9, 10, 11, 12, 13].includes(kind) ? "dashed" : "solid"} ${colour(c) ?? "#000000"}` : ""));
  // The pictures of all sheets are kept in one list.
  const store = new Uint8Array(art.reduce((n, a) => n + a.length, 0)), blips: Atom[] = [];
  art.reduce((n, a) => { store.set(a, n); return n + a.length; }, 0);
  for (const a of allAtoms(store, { at: 0, end: store.length })) if (a.type === 0xf007) blips.push(a);
  const out: Table[] = [];
  let whole = false;
  for (const s of sheets.slice(0, SHEETS)) {
    if (s.chart) { const r = next(s.at), made = r && chartIn(r); if (made?.[0]) out.push({ name: s.name, widths: Array<number>(12).fill(76), rows: Array.from({ length: 30 }, () => ({ h: 20, cells: [] })), bare: true, art: [{ x: 0, y: 0, w: 912, h: 600, chart: made[0] }] }); continue; }
    const t: Table = { name: s.name, widths: [], rows: [], ...(fonts[0]?.font ? { font: fonts[0].font } : {}) }, cells = new Map<number, (Cell | undefined)[]>(), heights = new Map<number, number>(), hidden = new Set<number>(), widths = new Map<number, number>(), merged: [number, number, number, number][] = [];
    const lying: Anchored[] = [], values = new Map<number, string>();
    raw.set(s.at, values);
    let usual = 8.43, across = 0, down = -1, more = 0, deep = 0, last: Cell | null = null, spot: Pick<Anchored, "from" | "to" | "share"> | null = null, pic = 0, comment = false;
    const start = next(s.at);
    if (!start || (start.type !== 0x809 && start.type !== 0x409) || (u16(start.at + 2) !== 0x10 && u16(start.at + 2) !== 0x40)) continue;
    const put = (row: number, col: number, xf: number, value: number | string | null): Cell | null => {
      if (value !== null && row < 5000 && col < 256) values.set(row * 256 + col, String(value));
      if (col >= COLS) return null;
      if (row >= ROWS) { if (value !== null && value !== "" && row > down) { more += row - Math.max(down, ROWS - 1); down = row; } return null; }
      const x = xfs[xf], f = x && fontOf(x.font), fill = x ? colour(x.fill) : undefined, text = value === null ? "" : typeof value === "string" ? value : show(value, formats.get(x?.format ?? 0) ?? BUILT_IN[x?.format ?? 0] ?? "", early);
      if (!text && !fill && !x?.edges) return null;
      const c: Cell = { text, right: x?.h ? x.h === 3 : typeof value === "number", center: x?.h === 2 || x?.h === 6, bold: f?.bold, italic: f?.italic, under: f?.under, strike: f?.strike, font: f?.font, size: f?.size, color: f && colour(f.color), fill, wrap: x?.wrap, middle: x?.middle, edges: x && edgesOf(x) };
      const list = cells.get(row) ?? cells.set(row, []).get(row)!;
      list[col] = c; if (text) { across = Math.max(across, col + 1); down = Math.max(down, row); }
      return c;
    };
    const rk = (n: number): number => { let x: number; if (n & 2) x = n >> 2; else { const d = new DataView(new ArrayBuffer(8)); d.setUint32(4, n & 0xfffffffc, true); x = d.getFloat64(0, true); } return n & 1 ? x / 100 : x; };
    for (let r = next(start.at + start.len); r; r = next(r.at + r.len)) {
      const { type, at, len } = r;
      if (type === 0x809) { const made = spot && !deep ? chartIn(r) : null; if (made) { if (made[0]) lying.push({ ...spot!, chart: made[0] }); r = made[1]; spot = null; } else deep++; continue; }
      if (type === 0x0a) { if (!deep--) { whole = true; break; } continue; }
      if (deep) continue;
      if (type === 0xec) { const d = b.subarray(at, at + len); const shapes = [...allAtoms(d, { at: 0, end: d.length })].filter((a) => a.type === 0xf004); if (shapes.length) spot = null; for (const a of shapes) { pic = props(d, a).get(260) ?? 0; const c = [...atomsIn(d, a)].find((q) => q.type === 0xf010); if (c && c.end - c.at >= 18) { const n = (i: number) => d[c.at + i * 2]! | (d[c.at + i * 2 + 1]! << 8); spot = { from: [n(1), n(2) / 1024, n(3), n(4) / 256], to: [n(5), n(6) / 1024, n(7), n(8) / 256], share: true }; } } continue; }
      if (type === 0x1b6) {
        // The words in a box follow it. The boxes of comments only show when someone points at them.
        const many = u16(at + 10), c = many && spot && !comment ? next(at + len) : null;
        if (c?.type === 0x3c) { const from = c.at + 1, text = (b[c.at]! & 1 ? wide.decode(b.subarray(from, Math.min(from + many * 2, c.at + c.len))) : ansi.decode(b.subarray(from, Math.min(from + many, c.at + c.len)))).replace(/\r\n?/g, "\n"); if (text.trim()) lying.push({ ...spot!, text }); r = c; }
        continue;
      }
      if (type === 0x5d) { comment = u16(at + 4) === 0x19; const blip = spot && pic ? blipOf(store, blips[pic - 1] ?? null) : null; if (blip) lying.push({ ...spot!, picture: { ...blip, bytes: blip.bytes.slice() } }); pic = 0; continue; }
      if (type === 0xfd) put(u16(at), u16(at + 2), u16(at + 4), strings[u32(at + 6)] ?? "");
      else if (type === 0x203) put(u16(at), u16(at + 2), u16(at + 4), v.getFloat64(at + 6, true));
      else if (type === 0x27e) put(u16(at), u16(at + 2), u16(at + 4), rk(v.getInt32(at + 6, true)));
      else if (type === 0xbd) { const c = u16(at + 2); for (let i = 0; i < (len - 6) / 6; i++) put(u16(at), c + i, u16(at + 4 + i * 6), rk(v.getInt32(at + 6 + i * 6, true))); }
      else if (type === 0x06) { const kind = u16(at + 12) === 0xffff ? b[at + 6]! : -1; last = put(u16(at), u16(at + 2), u16(at + 4), kind < 0 ? v.getFloat64(at + 6, true) : kind === 1 ? (b[at + 8] ? "TRUE" : "FALSE") : kind === 2 ? ERRORS[b[at + 8]!] ?? "#N/A" : kind === 0 ? " " : null); }
      else if (type === 0x207) { if (last) { last.text = letters(at + 2, u16(at))[0]; last.right = last.right && false; } last = null; }
      else if (type === 0x204) put(u16(at), u16(at + 2), u16(at + 4), letters(at + 8, u16(at + 6))[0]);
      else if (type === 0x205) put(u16(at), u16(at + 2), u16(at + 4), b[at + 7] ? ERRORS[b[at + 6]!] ?? "#N/A" : b[at + 6] ? "TRUE" : "FALSE");
      else if (type === 0x201) put(u16(at), u16(at + 2), u16(at + 4), null);
      else if (type === 0xbe) { const c = u16(at + 2); for (let i = 0; i < (len - 6) / 2; i++) put(u16(at), c + i, u16(at + 4 + i * 2), null); }
      else if (type === 0x208) { const h = u16(at + 6); if (!(h & 0x8000)) heights.set(u16(at), (h & 0x7fff) / 15); if (b[at + 12]! & 0x20) hidden.add(u16(at)); }
      else if (type === 0x7d) { for (let c = u16(at); c <= Math.min(COLS, u16(at + 2)); c++) widths.set(c, u16(at + 8) & 1 ? 0 : u16(at + 4) / 256); }
      else if (type === 0x55) usual = u16(at) + 0.71; else if (type === 0x99) usual = u16(at) / 256;
      else if (type === 0xe5) for (let i = 0; i < u16(at); i++) { const p = at + 2 + i * 8; merged.push([u16(p), u16(p + 2), u16(p + 4), u16(p + 6)]); }
    }
    const at = new Map<number, number>();
    // A long gap of empty rows is only hinted at.
    for (let row = 0, empty = 0; row <= Math.min(down, ROWS - 1); row++) { if (hidden.has(row)) continue; const list = cells.get(row); empty = list ? 0 : empty + 1; if (empty > 40) continue; at.set(row, t.rows.length); t.rows.push({ h: Math.min(400, heights.get(row) ?? 17), cells: (list ?? []).slice(0, across) }); }
    for (const [r1, r2, c1, c2] of merged) {
      const y = at.get(r1);
      if (y === undefined || c1 >= across) continue;
      t.rows[y]!.cells[c1] = { ...(t.rows[y]!.cells[c1] ?? { text: "" }), span: [Math.min(c2, across - 1) - c1 + 1, Math.min(r2 - r1 + 1, t.rows.length - y)] };
      for (let r = r1; r <= r2; r++) { const q = at.get(r); if (q !== undefined) for (let c = c1; c <= Math.min(c2, across - 1); c++) if (r > r1 || c > c1) t.rows[q]!.cells[c] = { text: "", hidden: true }; }
    }
    t.widths = Array.from({ length: across }, (_, c) => { const w = widths.get(c) ?? usual; return w ? Math.round(w * 7 + 5) : 0; });
    if (more) t.more = more;
    if (lying.length) { for (const r of hidden) if (!at.has(r)) at.set(r, t.rows.length); hang(t, lying, (c) => { const w = widths.get(c) ?? usual; return w ? Math.round(w * 7 + 5) : 0; }, at); }
    if (t.rows.length) out.push(t);
  }
  // Charts can show numbers from sheets that come after them.
  for (const t of out) if (t.art) t.art = t.art.map((a) => (a.chart ? { ...a, chart: jobs[Number(a.chart)]!() } : a)).filter((a) => a.chart !== "");
  const some = out.filter((t) => t.art?.length || t.rows.some((r) => r.cells.length));
  if (!some.length && !whole) throw new Error("It may be damaged.");
  if (some.length && sheets.length > SHEETS) some.at(-1)!.rest = sheets.length - SHEETS;
  return some;

  /** Reads a chart, and gives the number of the job that writes it the way newer files do. Also says where it ends. */
  function chartIn(start: Rec): [string, Rec] {
    interface Ser { refs: Map<number, number>; name: string; fill: string; line: string; group: number; ys: string[]; cats: string[]; points: Map<number, string> }
    const series: Ser[] = [], groups: { kind: string; more: string }[] = [], esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\0-\x08\x0b-\x1f]/g, ""), el = (n: string, v: string) => `<c:${n}>${v}</c:${n}>`, val = (n: string, v: string | number) => `<c:${n} val="${v}"/>`;
    const path: number[] = [], rgbAt = (p: number) => [0, 1, 2].map((i) => b![p + i]!.toString(16).padStart(2, "0")).join("");
    let last = 0, said = "", title = "", legend = "", mode = 0, now: { s: number; p: number } | null = null, axis = -1, scaling = "", format = "", r: Rec | null = start;
    for (r = next(start.at + start.len); r && r.type !== 0x0a; r = next(r.at + r.len)) {
      const { type, at, len } = r, home = path.at(-1);
      if (type === 0x1033) { path.push(last); continue; }
      if (type === 0x1034) { if (path.pop() === 0x1006) now = null; continue; }
      if (type === 0x1003) series.push({ refs: new Map(), name: "", fill: "", line: "", group: 0, ys: [], cats: [], points: new Map() });
      else if (type === 0x100d) { const t = letters(at + 3, b![at + 2]!)[0]; if (home === 0x1003 && series.length) series.at(-1)!.name = t; else said = t; }
      else if (type === 0x1051 && home === 0x1003 && series.length && b![at + 1] === 2) series.at(-1)!.refs.set(b![at]!, at + 8);
      else if (type === 0x1027) { if (u16(at) === 1) title = said; said = ""; }
      else if (type === 0x1006) now = { s: u16(at + 2), p: u16(at) };
      else if (type === 0x100a && now && !(u16(at + 10) & 1) && u16(at + 8)) { const q = series[now.s]; if (q) { if (now.p === 0xffff) q.fill = rgbAt(at); else q.points.set(now.p, rgbAt(at)); } }
      else if (type === 0x1007 && now && now.p === 0xffff && !(u16(at + 8) & 1)) { const q = series[now.s]; if (q) q.line = rgbAt(at); }
      else if (type === 0x1045 && series.length) series.at(-1)!.group = u16(at);
      else if (type === 0x1017) { const f = u16(at + 4), stack = f & 4 ? "percentStacked" : f & 2 ? "stacked" : "clustered"; groups.push({ kind: "bar", more: val("barDir", f & 1 ? "bar" : "col") + val("grouping", stack) + val("gapWidth", u16(at + 2)) + val("overlap", stack === "clustered" ? -v.getInt16(at, true) : 100) }); }
      else if (type === 0x1018 || type === 0x101a) { const f = u16(at); groups.push({ kind: type === 0x1018 ? "line" : "area", more: val("grouping", f & 2 ? "percentStacked" : f & 1 ? "stacked" : "standard") }); }
      else if (type === 0x1019) groups.push({ kind: u16(at + 2) ? "doughnut" : "pie", more: val("varyColors", 1) + val("firstSliceAng", u16(at)) + (u16(at + 2) ? val("holeSize", u16(at + 2)) : "") });
      else if (type === 0x101b) groups.push({ kind: "scatter", more: "" }); else if (type === 0x103e || type === 0x1040) groups.push({ kind: "radar", more: "" });
      else if (type === 0x101d) axis = u16(at);
      else if (type === 0x101f && axis === 1 && len >= 42) { const f = u16(at + 40); scaling = el("scaling", `${f & 2 ? "" : val("max", v.getFloat64(at + 8, true))}${f & 1 ? "" : val("min", v.getFloat64(at, true))}`) + (f & 4 ? "" : val("majorUnit", v.getFloat64(at + 16, true))); }
      else if (type === 0x104e && !format) format = formats.get(u16(at)) ?? BUILT_IN[u16(at)] ?? "";
      else if (type === 0x1015) legend = ["b", "tr", "t", "r", "l"][b![at + 16]!] ?? "r";
      else if (type === 0x1065) mode = u16(at);
      else if ((type === 0x203 || type === 0x204) && mode) { const s = series[u16(at + 2)], text = type === 0x203 ? String(v.getFloat64(at + 6, true)) : letters(at + 8, u16(at + 6))[0]; if (s && u16(at) < 4000) { if (mode === 1) s.ys[u16(at)] = text; else if (mode === 2) s.cats[u16(at)] = text; } }
      last = type;
    }
    /** The numbers are usually kept with the chart. When they aren't, they are in the cells it was made from. */
    const cellsOf = (p: number | undefined): string[] => { if (p === undefined) return []; const kind = b![p]! & 31, sheet = raw.get(tabs[u16(p + 1)] ?? -1); if (!sheet || (kind !== 0x1a && kind !== 0x1b)) return []; const r1 = u16(p + 3), r2 = kind === 0x1b ? u16(p + 5) : r1, c1 = u16(p + (kind === 0x1b ? 7 : 5)) & 255, c2 = kind === 0x1b ? u16(p + 9) & 255 : c1, l: string[] = []; for (let r = r1; r <= Math.min(r2, r1 + 2000); r++) for (let c = c1; c <= c2; c++) l.push(sheet.get(r * 256 + c) ?? ""); return l; };
    const write = (): string => {
    for (const q of series) { if (!q.ys.length) q.ys = cellsOf(q.refs.get(1)); if (!q.cats.length) q.cats = cellsOf(q.refs.get(2)); q.name ||= cellsOf(q.refs.get(0))[0] ?? ""; }
    const cache = (l: string[], f = "") => el("numCache", `${f ? `<c:formatCode>${esc(f)}</c:formatCode>` : ""}${val("ptCount", l.length)}${Array.from(l, (q, i) => (q === undefined ? "" : `<c:pt idx="${i}"><c:v>${esc(q)}</c:v></c:pt>`)).join("")}`), solid = (c: string) => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`, usual = (i: number, line: boolean) => palette[(line ? 24 : 16) + (i % 8)]!;
    const drawn = groups.map((g, i) => { const list = series.map((q, n) => ({ q, n })).filter(({ q }) => q.group === i && q.ys.length), lines = /line|scatter|radar/.test(g.kind); if (!list.length) return ""; return el(`${g.kind}Chart`, `${g.more}${list.map(({ q, n }) => { const c = (lines ? q.line || q.fill : q.fill) || usual(n, lines); return el("ser", `${val("idx", n)}${q.name ? el("tx", cache([q.name])) : ""}<c:spPr>${lines ? `<a:ln w="19050">${solid(c)}</a:ln>` : solid(c)}</c:spPr>${/pie|dough/.test(g.kind) ? Array.from(q.ys, (_, p) => el("dPt", `${val("idx", p)}<c:spPr>${solid(q.points.get(p) ?? usual(p, false))}</c:spPr>`)).join("") : [...q.points].map(([p, c]) => el("dPt", `${val("idx", p)}<c:spPr>${solid(c)}</c:spPr>`)).join("")}${q.cats.length ? el(g.kind === "scatter" ? "xVal" : "cat", cache(q.cats)) : ""}${el(g.kind === "scatter" ? "yVal" : "val", cache(q.ys, format))}`); }).join("")}`); }).join("");
    return !drawn ? "" : `<c:chartSpace xmlns:c="c" xmlns:a="a">${el("chart", `${title ? el("title", el("tx", `<a:t>${esc(title)}</a:t>`)) : ""}${el("plotArea", `${drawn}<c:catAx/><c:valAx>${scaling}<c:majorGridlines/></c:valAx>${groups.some((g) => g.kind === "scatter") ? "<c:valAx/>" : ""}`)}${legend ? el("legend", val("legendPos", legend)) : ""}`)}</c:chartSpace>`;
    };
    return [groups.length && series.length ? String(jobs.push(write) - 1) : "", r ?? start];
  }
}

/** The list of all texts in the book. It runs on over several records, and a text can be cut in half between two. */
function shared(b: Uint8Array, v: DataView, parts: [number, number][]): string[] {
  let k = 0, p = parts[0]![0] + 8;
  const n = v.getUint32(parts[0]![0] + 4, true), out: string[] = [];
  const turn = () => { if (p >= parts[k]![1] && k + 1 < parts.length) { p = parts[++k]![0]; return true; } return false; };
  while (out.length < n) {
    turn();
    if (p + 3 > parts[k]![1]) break;
    let left = v.getUint16(p, true), flags = b[p + 2]!, s = "";
    p += 3;
    const rich = flags & 8 ? v.getUint16(p, true) : 0; if (flags & 8) p += 2;
    const extra = flags & 4 ? v.getUint32(p, true) : 0; if (flags & 4) p += 4;
    while (left > 0) {
      if (turn()) flags = b[p++]!; // the second half says again how wide its letters are
      const size = flags & 1 ? 2 : 1, take = Math.min(left, Math.floor((parts[k]![1] - p) / size));
      if (take <= 0) { if (k + 1 >= parts.length) break; p = parts[k]![1]; continue; }
      s += (size === 2 ? wide : ansi).decode(b.subarray(p, p + take * size));
      p += take * size; left -= take;
    }
    for (let skip = rich * 4 + extra; skip > 0; ) { turn(); const step = Math.min(skip, parts[k]![1] - p); if (step <= 0) break; p += step; skip -= step; }
    out.push(s);
  }
  return out;
}
