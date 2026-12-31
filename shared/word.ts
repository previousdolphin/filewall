// What old Word files and RTF files have in common: letters, paragraphs, tables and notes, and how those
// become HTML. All lengths are in page pixels.
import type { Blip } from "./blips.ts";
import { boldName, fontStack, slantName } from "./faces.ts";
import type { Sheet } from "./sketch.ts";

/** How letters look. No colour means whatever is usual there. */
export interface Look { font: string; size: number; bold: boolean; italic: boolean; under: boolean; strike: boolean; caps: boolean; small: boolean; colour: string; back: string; /** Above the line or below it. */ up: number }
export const PLAIN: Look = { font: "Times New Roman", size: 40 / 3, bold: false, italic: false, under: false, strike: false, caps: false, small: false, colour: "", back: "", up: 0 };
/** How a paragraph stands. */
export interface Stand {
  align: string; left: number; right: number; first: number; before: number; after: number;
  /** Times the usual height of a line. */ line: number; /** Or a height, that is at least this or, when negative, exactly this. */ high: number;
  tabs: { at: number; kind: string; lead: string }[]; back: string; /** Lines above, left, below and right of it. */ lines: string[];
  /** Starts a new page. */ turn: boolean; /** No space between paragraphs of this style. */ tight: boolean; /** Stays on the page of the next one, like a heading. */ keep?: boolean; style: number;
  /** The number or the dot in front of it. */ mark?: { html: string; look: Look; follow: "tab" | "space" | "" };
}
export const FLAT: Stand = { align: "", left: 0, right: 0, first: 0, before: 0, after: 0, line: 1, high: 0, tabs: [], back: "", lines: ["", "", "", ""], turn: false, tight: false, style: 0 };
export interface Bit { html: string; look: Look; n: number }
export interface CellDef { back?: string; lines?: string[]; /** Goes on from the cell above, or from the one before. */ up?: boolean; side?: boolean; stand?: string }
export interface RowDef { edges: number[]; cells: CellDef[]; height: number; exact?: boolean; align?: string; pad: number[]; head?: boolean; /** Lines around the table and, last, between its rows and columns, for cells that have none of their own. */ around?: string[] }
/** A whole document. Pictures stand in the HTML as `pic:` and their number. Notes stand where they are mentioned, by name. */
export interface OldWord { parts: Stretch[]; notes: Map<string, string>; pictures: Blip[] }
/** A stretch of pages with the same size and margins, and what stands at their top and bottom. */
export interface Stretch { html: string; sheet: Sheet; /** On the first page, on the others and, if it differs, on the even ones. */ heads: (string | undefined)[]; feet: (string | undefined)[]; headTop: number; footEnd: number; columns?: number; gap?: number; /** The number of its first page, and how pages are counted: 1, I, i, A, a. */ first?: number; numbers?: number }

export const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const px = (n: number) => `${Math.round(n * 10) / 10}px`;
const stacks = new Map<string, string>(), stack = (f: string) => stacks.get(f) ?? stacks.set(f, fontStack(f)).get(f)!;

/** What a piece can take over from its paragraph. */
const common = (l: Look): [string, string][] => [["font-family", l.font ? stack(l.font) : ""], ["font-size", px(l.up ? l.size * 0.66 : l.size)], ["font-weight", l.bold ? "700" : boldName(l.font) || "400"], ["font-style", l.italic || slantName(l.font) ? "italic" : "normal"], ["color", l.colour]];
/** What it can't. */
const own = (l: Look): string => `${l.under || l.strike ? `text-decoration:${[l.under && "underline", l.strike && "line-through"].filter(Boolean).join(" ")};` : ""}${l.back ? `background:${l.back};` : ""}${l.caps ? "text-transform:uppercase;" : l.small ? "font-variant:small-caps;" : ""}${l.up ? `vertical-align:${l.up > 0 ? "super" : "sub"};line-height:0;` : ""}`;

export const bit = (text: string, look: Look): Bit => ({ html: escape(text).replace(/\t/g, TAB), look, n: text.length });
/** Its width is worked out when the page is set. */
export const TAB = '<span data-tab="" style="display:inline-block;width:0">\t</span>';

function paraHtml(bits: Bit[], s: Stand, end: Look): string {
  // The look that most of it has goes on the paragraph. The pieces only say what is different.
  const most = bits.reduce<Bit | null>((m, b) => (b.n > (m?.n ?? 0) && !b.look.up ? b : m), null)?.look ?? end, lit = s.back && dark(s.back) ? "#ffffff" : "", shared = (l: Look) => common(lit && !l.colour ? { ...l, colour: lit } : l), base = shared(most);
  let html = "", last = "";
  for (const b of [...(s.mark ? [{ html: "", look: s.mark.look, n: 0 }] : []), ...bits]) {
    if (!b.html && s.mark?.look !== b.look) continue;
    const css = `${shared(b.look).filter(([, v], i) => v !== base[i]![1]).map(([k, v]) => `${k}:${v || (k === "color" ? "#000" : "inherit")};`).join("")}${own(b.look)}`;
    if (!b.html) { const m = s.mark!; html += `<span style="display:inline-block;text-indent:0;${m.follow === "tab" ? `min-width:${px(Math.max(s.first < 0 ? -s.first : 0, 4))};` : ""}${css}">${m.html}</span>${m.follow === "space" ? "\u00a0" : ""}${m.follow === "tab" && s.first >= 0 ? TAB : ""}`; last = ""; continue; }
    if (css && css === last && html.endsWith("</span>") && !html.endsWith(TAB)) html = `${html.slice(0, -7)}${b.html}</span>`; else html += css ? `<span style="${css}">${b.html}</span>` : b.html;
    last = css;
  }
  const boxed = !!s.back || s.lines.some(Boolean), usual = 1.149, line = s.high < 0 ? px(-s.high) : s.high > 0 && s.high > most.size * usual ? px(s.high) : s.line !== 1 ? String(Math.round(s.line * usual * 100) / 100) : "normal";
  const css = [...base, ["line-height", line], ["text-align", s.align], ["margin", s.before || s.right || s.left || (boxed && s.after) ? `${px(s.before)} ${px(s.right)} ${boxed ? px(s.after) : 0} ${px(s.left)}` : ""], ["padding-bottom", s.after && !boxed ? px(s.after) : ""], ["text-indent", s.first ? px(s.first) : ""], ["background", s.back], ...["top", "left", "bottom", "right"].map((q, i) => [`border-${q}`, s.lines[i]!]), ["padding-top", s.lines[0] ? "1px" : ""], ["padding-inline", s.lines[1] || s.lines[3] ? "5px" : ""]].filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).join(";");
  return `<p${s.turn ? ' data-turn=""' : ""}${s.keep ? ' data-keep=""' : ""}${html.includes("data-tab") ? ` data-tabs="${s.tabs.map((t) => `${Math.round(t.at * 10) / 10}${t.kind}${t.lead}`).join(" ")}"` : ""} style="${css.replace(/"/g, "'")}">${html.replace(/<br>((?:<\/span>)*)$/, "<br>\u200b$1") || "<br>"}</p>`;
}

/** Paragraphs below each other. */
class Story {
  html = "";
  private held: { bits: Bit[]; stand: Stand; end: Look; beside: string } | null = null;
  para(bits: Bit[], stand: Stand, end: Look, beside = ""): void {
    const was = this.held?.stand;
    if (was) {
      // Neighbours with the same frame stand in one frame, and some styles keep close together.
      if (was.lines.some(Boolean) && was.lines.join() === stand.lines.join() && was.left === stand.left && was.right === stand.right) { this.held!.stand = { ...was, lines: [was.lines[0]!, was.lines[1]!, "", was.lines[3]!] }; stand = { ...stand, lines: ["", stand.lines[1]!, stand.lines[2]!, stand.lines[3]!] }; }
      if (was.tight && stand.tight && was.style === stand.style) { this.held!.stand = { ...this.held!.stand, after: 0 }; stand = { ...stand, before: 0 }; }
    }
    this.flush();
    this.held = { bits, stand, end, beside };
  }
  raw(html: string): void { this.flush(); this.html += html; }
  flush(): void { const h = this.held; this.held = null; if (!h) return; const html = paraHtml(h.bits, h.stand, h.end); this.html += h.beside ? `<div style="position:relative"${h.stand.turn ? ' data-turn=""' : ""}>${h.beside}${html}</div>` : html; }
}

/** Puts paragraphs, cells and rows together in the order they come, tables inside tables as well. */
export class Composer {
  private levels: { story: Story; cells: string[]; rows: { def: RowDef | null; cells: string[] }[] }[] = [{ story: new Story(), cells: [], rows: [] }];
  private at(level: number) {
    const deep = Math.max(0, Math.min(16, Math.trunc(level) || 0)); // damaged files claim tables in tables in tables, without end
    while (this.levels.length > deep + 1) { const l = this.levels.pop()!; l.story.flush(); if (l.story.html) l.cells.push(l.story.html); if (l.cells.length) l.rows.push({ def: null, cells: l.cells }); this.levels.at(-1)!.story.raw(tableHtml(l.rows)); }
    while (this.levels.length < deep + 1) this.levels.push({ story: new Story(), cells: [], rows: [] });
    return this.levels[deep]!;
  }
  /** `beside` are pictures and boxes that hang from the paragraph. */
  para(bits: Bit[], stand: Stand, end: Look, deep = 0, beside = ""): void { this.at(deep).story.para(bits, stand, end, beside); }
  raw(html: string, deep = 0): void { this.at(deep).story.raw(html); }
  cell(deep = 1): void { const l = this.at(deep); l.story.flush(); l.cells.push(l.story.html); l.story = new Story(); }
  row(def: RowDef | null, deep = 1): void { const l = this.at(deep); l.story = new Story(); l.rows.push({ def, cells: l.cells }); l.cells = []; }
  /** Everything so far. A new page or a new section can't start inside a table. */
  take(): string { const l = this.at(0); l.story.flush(); const html = l.story.html; l.story = new Story(); return html; }
}

/** No table for people has more cells than this. A few letters can ask for billions. */
const MOST_CELLS = 400_000;
/** The text of a file can be there many times over, in the header of every section for one. */
export function bounded(d: OldWord): OldWord { let size = 0; for (const p of d.parts) for (const h of [p.html, ...p.heads, ...p.feet]) size += h?.length ?? 0; if (size > 300e6) throw new Error("It is too big to show."); return d; }

function tableHtml(rows: { def: RowDef | null; cells: string[] }[]): string {
  if (!rows.length) return "";
  for (const r of rows) if (!r.def || r.def.edges.length < 2) r.def = { edges: Array.from({ length: r.cells.length + 1 }, (_, i) => (624 * i) / Math.max(1, r.cells.length)), cells: [], height: 0, pad: [0, 7, 0, 7] };
  if (rows.reduce((n, r) => n + r.def!.edges.length, 0) > MOST_CELLS) throw new Error("It is too big to show.");
  // Rows don't have to agree on where their cells end. Every place where one does becomes a column.
  const all: number[] = [];
  for (const e of rows.flatMap((r) => r.def!.edges).sort((a, b) => a - b)) if (!all.length || e - all.at(-1)! > 1.5) all.push(e);
  const col = (x: number) => { let a = 0, b = all.length - 1; while (a < b) { const m = (a + b) >> 1; if (Math.abs(all[m + 1]! - x) <= Math.abs(all[m]! - x)) a = m + 1; else b = m; } return a; };
  const grid = rows.map((r) => {
    const d = r.def!, out: { from: number; to: number; html: string; c: CellDef; down: number }[] = [];
    for (let i = 0; i + 1 < d.edges.length; i++) { const c = d.cells[i] ?? {}, from = col(d.edges[i]!), to = col(d.edges[i + 1]!), html = r.cells[i] ?? ""; if (c.side && out.length) out.at(-1)!.to = to; else if (to > from) out.push({ from, to, html, c, down: 1 }); }
    return out;
  });
  grid.forEach((r, y) => { for (const c of r) if (!c.c.up) for (let n = y + 1; n < grid.length && grid[n]!.some((q) => q.c.up && q.from === c.from); n++) c.down++; });
  const first = rows[0]!.def!, wide = all.at(-1)! - all[0]!;
  const begun = new Set<number>(); // where a cell above has started
  const body = grid.map((r, y) => {
    const d = rows[y]!.def!, above = new Set(begun);
    for (const c of r) if (!c.c.up) begun.add(c.from);
    let at = 0, out = "";
    for (const c of r) {
      if (c.from > at) out += `<td colspan="${c.from - at}" style="border:0;padding:0"></td>`;
      at = c.to;
      if (c.c.up && above.has(c.from)) continue;
      const a = d.around, usual = a ? [y ? a[4] : a[0], c === r[0] ? a[1] : a[5], y + c.down >= grid.length ? a[2] : a[4], c === r.at(-1) ? a[3] : a[5]] : [], lines = [0, 1, 2, 3].map((i) => { const l = c.c.lines?.[i] || usual[i] || ""; return l === "none" ? "" : l; }), css = `padding:${d.pad.map(px).join(" ")};border-style:none;${["top", "left", "bottom", "right"].map((q, i) => (lines[i] ? `border-${q}:${lines[i]};` : "")).join("")}${c.c.back ? `background:${c.c.back};${dark(c.c.back) ? "color:#fff;" : ""}` : ""}${c.c.stand ? `vertical-align:${c.c.stand};` : ""}`;
      out += `<td${c.to - c.from > 1 ? ` colspan="${c.to - c.from}"` : ""}${c.down > 1 ? ` rowspan="${c.down}"` : ""} style="${css}">${c.html}</td>`;
    }
    return `<tr${d.height ? ` style="height:${px(d.height)}"` : ""}${d.head ? ' data-head=""' : ""}>${out}</tr>`;
  }).join("");
  return `<table style="table-layout:fixed;width:${px(wide)};margin:${first.align === "center" ? "0 auto" : first.align === "right" ? "0 0 0 auto" : `0 0 0 ${px(all[0]!)}`}"><colgroup>${all.slice(1).map((x, i) => `<col style="width:${px(x - all[i]!)}">`).join("")}</colgroup><tbody>${body}</tbody></table>`;
}

const rgb = (c: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) || 0) as [number, number, number];
export const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("")}`;
/** Words without a colour of their own turn white on it. */
const dark = (c: string) => { const [r, g, b] = rgb(c); return r * 0.3 + g * 0.59 + b * 0.11 < 64; };
/** A pattern of dots in one colour on another looks like a mix of the two. */
export const mix = (dots: string, ground: string, share: number): string => { const a = rgb(dots || "#000000"), b = rgb(ground || "#ffffff"); return hex(a[0] * share + b[0] * (1 - share), a[1] * share + b[1] * (1 - share), a[2] * share + b[2] * (1 - share)); };
/** A line of so many pixels. `kind` is Word's own number for it. */
export const lineCss = (wide: number, kind: number, colour: string): string => { const style = kind === 3 || (kind >= 10 && kind <= 19) || kind === 21 ? "double" : kind === 6 ? "dotted" : [7, 8, 9, 22, 23].includes(kind) ? "dashed" : "solid"; return kind && kind !== 255 ? `${px(Math.max(style === "double" ? 3 : 0.7, wide))} ${style} ${colour || "#000"}` : ""; };

/** Where a picture or a box hangs: `x` and `y` from the margin (0), the page (1) or the paragraph (2). `wrap` is 1 when words only stand above and below it, 3 when they run on behind it. */
export interface Hang { x: number; y: number; w: number; h: number; across: number; down: number; wrap: number; behind?: boolean }
/** The beginning of its CSS, and whether it stands still on the page while the text moves. */
export function hung({ x, y, w, h, across, down, wrap, behind }: Hang, room: number, margin: number): { css: string; fixed: boolean } {
  const left = across === 1 ? x - margin : x, near = left + w / 2 < room / 2;
  if (wrap === 1 && down === 2) return { css: `margin:${px(Math.max(0, y))} 0 6px ${px(left)};position:relative;`, fixed: false };
  if (wrap !== 1 && wrap !== 3 && down === 2 && w < room * 0.85 && h > 0) return { css: `position:relative;float:${near ? "left" : "right"};margin:${px(Math.max(0, y))} ${near ? "9px" : px(Math.max(0, room - left - w))} 6px ${near ? px(Math.max(0, left)) : "9px"};`, fixed: false };
  return { css: `position:absolute;${behind ? "z-index:-1;" : ""}left:${px(left)};top:${down === 2 ? px(y) : `calc(${down === 1 ? "0px - var(--above)" : "0px"} + ${px(y)} - var(--at, 0px))`};`, fixed: down !== 2 };
}

// ── Alphabets ───────────────────────────────────────────────────────────────

/** The alphabet of a font, by the number that Windows gave it. */
export const ALPHABETS: Record<number, string> = { 77: "macintosh", 128: "shift_jis", 129: "euc-kr", 134: "gbk", 136: "big5", 161: "windows-1253", 162: "windows-1254", 163: "windows-1258", 177: "windows-1255", 178: "windows-1256", 186: "windows-1257", 204: "windows-1251", 222: "windows-874", 238: "windows-1250" };
const decoders = new Map<string, TextDecoder>();
export const decoder = (name: string): TextDecoder => { let d = decoders.get(name); if (!d) { try { d = new TextDecoder(name); } catch { d = new TextDecoder("windows-1252"); } decoders.set(name, d); } return d; };

// ── Letters that are really pictures ────────────────────────────────────────

const GREEK = "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ", greek = "αβχδεφγηιϕκλμνοπθρστυϖωξψζ";
const SYMBOL: Record<number, string> = { 0x22: "∀", 0x24: "∃", 0x27: "∋", 0x2a: "∗", 0x2d: "−", 0x40: "≅", 0x5c: "∴", 0x5e: "⊥", 0x7e: "∼", 0xa2: "′", 0xa3: "≤", 0xa4: "⁄", 0xa5: "∞", 0xa6: "ƒ", 0xa7: "♣", 0xa8: "♦", 0xa9: "♥", 0xaa: "♠", 0xab: "↔", 0xac: "←", 0xad: "↑", 0xae: "→", 0xaf: "↓", 0xb0: "°", 0xb1: "±", 0xb2: "″", 0xb3: "≥", 0xb4: "×", 0xb5: "∝", 0xb6: "∂", 0xb7: "•", 0xb8: "÷", 0xb9: "≠", 0xba: "≡", 0xbb: "≈", 0xbc: "…", 0xc0: "ℵ", 0xc4: "⊗", 0xc5: "⊕", 0xc6: "∅", 0xc7: "∩", 0xc8: "∪", 0xc9: "⊃", 0xca: "⊇", 0xcb: "⊄", 0xcc: "⊂", 0xcd: "⊆", 0xce: "∈", 0xcf: "∉", 0xd0: "∠", 0xd1: "∇", 0xd2: "®", 0xd3: "©", 0xd4: "™", 0xd5: "∏", 0xd6: "√", 0xd7: "⋅", 0xd8: "¬", 0xd9: "∧", 0xda: "∨", 0xdb: "⇔", 0xdc: "⇐", 0xdd: "⇑", 0xde: "⇒", 0xdf: "⇓", 0xe0: "◊", 0xe5: "∑", 0xf2: "∫" };
const DINGS: Record<number, string> = { 0x22: "✂", 0x28: "☎", 0x2a: "✉", 0x36: "⌛", 0x3f: "✍", 0x45: "☜", 0x46: "☞", 0x4a: "☺", 0x4c: "☹", 0x4e: "☠", 0x51: "✈", 0x52: "☼", 0x54: "❄", 0x58: "✠", 0x59: "✡", 0x6c: "●", 0x6d: "❍", 0x6e: "■", 0x6f: "□", 0x71: "❑", 0x72: "❒", 0x73: "⬧", 0x74: "⧫", 0x75: "◆", 0x76: "❖", 0x77: "⬥", 0x9e: "·", 0x9f: "•", 0xa1: "○", 0xa4: "◉", 0xa7: "▪", 0xa8: "◻", 0xaa: "✦", 0xab: "★", 0xb2: "✧", 0xd8: "➢", 0xdf: "←", 0xe0: "→", 0xe1: "↑", 0xe2: "↓", 0xe8: "➔", 0xf0: "⇨", 0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑" };
/** What a sign from one of the picture fonts looks like in ordinary letters. */
export function signs(font: string, text: string): string {
  const which = /^symbol/i.test(font) ? "symbol" : /dings/i.test(font) ? "dings" : "";
  if (!which && !/[\uf020-\uf0ff]/.test(text)) return text;
  return text.replace(which ? /[\u0021-\u00ff\uf020-\uf0ff]/g : /[\uf020-\uf0ff]/g, (c) => { const n = c.charCodeAt(0) & 0xff; if (which === "symbol") return n > 0x40 && n < 0x5b ? GREEK[n - 0x41]! : n > 0x60 && n < 0x7b ? greek[n - 0x61]! : SYMBOL[n] ?? String.fromCharCode(n); return DINGS[n] ?? (which || SYMBOL[n] === undefined ? "▪" : SYMBOL[n]!); });
}
