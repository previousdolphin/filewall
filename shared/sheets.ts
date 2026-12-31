// Spreadsheets, as they look on the screen: values with their formats, widths, colours and merged cells.
import { tag, tags, unescape } from "./net.ts";
import { isOle } from "./ole.ts";
import { readText } from "./text.ts";
import { isZip, Zip } from "./zip.ts";

export interface Cell { text: string; right?: boolean; center?: boolean; bold?: boolean; italic?: boolean; under?: boolean; strike?: boolean; font?: string; fill?: string; color?: string; size?: number; wrap?: boolean; middle?: boolean; line?: boolean; /** Lines above, right, below and left of it, when they are known one by one. */ edges?: string[]; /** Columns and rows it covers. */ span?: [number, number]; hidden?: boolean }
/** A picture, a chart or a box that lies on the sheet, in pixels from its corner. Charts come the way Excel writes them. */
export interface Art { x: number; y: number; w: number; h: number; picture?: { type: string; bytes: Uint8Array; packed?: boolean }; chart?: string; /** Shapes, the way Excel writes them. */ shapes?: string; text?: string; fill?: string }
export interface Table { name: string; /** In pixels. */ widths: number[]; rows: { h: number; cells: (Cell | undefined)[] }[]; more?: number; /** On the last one: how many sheets of the file come after it. */ rest?: number; art?: Art[]; /** The colours of the document, for its charts. */ theme?: Record<string, string>; /** Without the thin lines between cells. */ bare?: boolean; /** The font that most of it is in. */ font?: string }
export const ROWS = 1500, COLS = 200, SHEETS = 20;

/** Reads any spreadsheet. The name says little: half of all ".xls" files on the web are really web pages. */
export async function readTables(path: string, bytes: Uint8Array): Promise<Table[]> {
  if (/\.(csv|tsv)$/i.test(path)) return readCsv(readText(bytes).text);
  if (isOle(bytes)) return (await import("./xls.ts")).readXls(bytes);
  if (/\.(f?ods|ots)$/i.test(path)) { const zip = isZip(bytes) ? new Zip(bytes) : null; return (await import("./ods.ts")).readOds(zip ? await zip.text("content.xml") : readText(bytes).text, zip ? await zip.text("styles.xml") : "", zip); }
  if (bytes[0] === 9 && [0, 2, 4].includes(bytes[1]!) && bytes[3] === 0) throw new Error("It is from a version of Excel that is too old to read.");
  if (isZip(bytes) || !/\.xl[st]$/i.test(path)) return readXlsx(new Zip(bytes));
  const { text } = readText(bytes);
  return /<(?:\w+:)?(table|worksheet)\b/i.test(text.slice(0, 200_000)) ? readMarkup(text) : readCsv(text);
}
/** Tables written as a web page, or in the XML that Excel used for a while. */
function readMarkup(source: string): Table[] {
  const plain = (s: string) => unescape(s.replace(/<br\b[^>]*>/gi, " ").replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim(), numeric = (t: string) => /^[-+(]?[$€£]?\s?[\d.,]+%?\)?$/.test(t);
  const found = [...source.matchAll(/<(?:\w+:)?(table|worksheet)\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?\1>/gi)], list = found.slice(0, SHEETS), out: Table[] = [];
  for (const [, , head, body] of list) {
    const rows = [...body!.matchAll(/<(?:\w+:)?(tr|row)\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?\1>)/gi)].map((r) => [...(r[2] ?? "").matchAll(/<(?:\w+:)?(td|th|cell)\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?\1>)/gi)].map((c): Cell | undefined => { const text = plain(c[2] ?? ""); return text ? { text, right: numeric(text), bold: c[1]!.toLowerCase() === "th" } : undefined; })), n = Math.min(COLS, Math.max(0, ...rows.map((r) => r.length)));
    if (!n) continue;
    out.push({ name: unescape(/\bss:Name="([^"]*)"/i.exec(head!)?.[1] ?? ""), widths: Array.from({ length: n }, (_, c) => Math.min(320, 14 + 7.2 * Math.max(4, ...rows.slice(0, 200).map((r) => Math.min(44, r[c]?.text.length ?? 0))))), rows: rows.slice(0, ROWS).map((cells) => ({ h: 21, cells: cells.slice(0, COLS) })), ...(rows.length > ROWS ? { more: rows.length - ROWS } : {}) });
  }
  if (out.length && found.length > SHEETS) out.at(-1)!.rest = found.length - SHEETS;
  return out;
}

export function readCsv(source: string, name = ""): Table[] {
  const head = source.slice(0, 5000), sep = ["\t", ";", ",", "|"].map((c) => [c, head.split("\n").slice(0, 8).reduce((n, l) => n + l.split(c).length - 1, 0)] as const).sort((a, b) => b[1] - a[1])[0]![0], rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, more = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (quoted) { if (c === '"') { if (source[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && source[i + 1] === "\n") i++; row.push(cell); cell = ""; if (rows.length < ROWS) rows.push(row); else more++; row = []; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const numeric = (t: string) => /^[-+(]?[$€£]?\s?[\d.,\s]+%?\)?$/.test(t) && /\d/.test(t), first = rows[0] ?? [], heads = first.length > 1 && first.every((t) => t && !numeric(t));
  const n = Math.min(COLS, Math.max(0, ...rows.map((r) => r.length))), widths = Array.from({ length: n }, (_, c) => Math.min(320, 14 + 7.2 * Math.max(4, ...rows.slice(0, 200).map((r) => Math.min(44, (r[c] ?? "").length)))));
  return [{ name, widths, rows: rows.map((r, i) => ({ h: 21, cells: r.slice(0, COLS).map((t) => (t ? { text: t, right: numeric(t), bold: !i && heads } : undefined)) })), ...(more ? { more } : {}) }];
}

const at = (s: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(s)?.[1];
/** Elements with their attributes and what is in them. */
function* each(xml: string, name: string): Generator<[string, string]> { for (const m of xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, "g"))) yield [m[1] ?? "", m[2] ?? ""]; }
const place = (ref: string): [number, number] => { const m = /^([A-Z]+)(\d+)$/.exec(ref); if (!m) return [0, 0]; let c = 0; for (const l of m[1]!) c = c * 26 + l.charCodeAt(0) - 64; return [c - 1, Number(m[2]) - 1]; };

export async function readXlsx(zip: Zip): Promise<Table[]> {
  const book = await zip.text("xl/workbook.xml"), links = new Map([...each(await zip.text("xl/_rels/workbook.xml.rels"), "Relationship")].map(([a]) => [at(a, "Id")!, at(a, "Target")!]));
  const strings = tags(await zip.text("xl/sharedStrings.xml"), "si").map((s) => tags(s.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ""), "t").map(unescape).join("")), theme = [...(await zip.text("xl/theme/theme1.xml")).matchAll(/<a:(dk1|lt1|dk2|lt2|accent\d|hlink|folHlink)>[\s\S]*?(?:lastClr|srgbClr val)="([0-9A-Fa-f]{6})"/g)].map((m) => m[2]!);
  // The first four are listed dark, light, dark, light, but counted light, dark, light, dark.
  const colours = [theme[1], theme[0], theme[3], theme[2], ...theme.slice(4)], css = await zip.text("xl/styles.xml");
  const colour = (a: string): string | undefined => { const rgb = at(a, "rgb"), t = at(a, "theme"), tint = Number(at(a, "tint") ?? 0), hex = rgb ? rgb.slice(-6) : t !== undefined ? colours[Number(t)] : INDEXED[Number(at(a, "indexed") ?? -1)]; if (!hex) return undefined; return `#${[0, 2, 4].map((i) => { const n = parseInt(hex.slice(i, i + 2), 16), v = tint < 0 ? n * (1 + tint) : n + (255 - n) * tint; return Math.round(v).toString(16).padStart(2, "0"); }).join("")}`; };
  const formats = new Map([...each(css, "numFmt")].map(([a]) => [Number(at(a, "numFmtId")), unescape(at(a, "formatCode") ?? "")]));
  const fonts = [...each(tag2(css, "fonts"), "font")].map(([, f]) => ({ bold: /<b(?:\s+val="(?:1|true)")?\s*\/?>/.test(f), italic: /<i(?:\s+val="(?:1|true)")?\s*\/?>/.test(f), under: /<u(?!\w)(?![^>]*val="none")/.test(f), strike: /<strike(?:\s+val="(?:1|true)")?\s*\/?>/.test(f), font: unescape(/<(?:name|rFont) val="([^"]*)"/.exec(f)?.[1] ?? ""), size: Number(/<sz val="([\d.]+)"/.exec(f)?.[1] ?? 11), color: colour(/<color\b([^>]*)\/>/.exec(f)?.[1] ?? "") }));
  const fills = [...each(tag2(css, "fills"), "fill")].map(([, f]) => (/patternType="solid"/.test(f) ? colour(/<fgColor\b([^>]*)\/>/.exec(f)?.[1] ?? "") : undefined));
  const lines = [...each(tag2(css, "borders"), "border")].map(([, f]) => (/style="(?!none)/.test(f) ? ["top", "right", "bottom", "left"].map((side) => { const m = new RegExp(`<(?:\\w+:)?${side}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</)`).exec(f), kind = at(m?.[1] ?? "", "style") ?? "none"; return kind === "none" ? "" : `${/thick|double/.test(kind) ? 3 : /medium/.test(kind) ? 2 : 1}px ${/dash/i.test(kind) ? "dashed" : /dot|hair/.test(kind) ? "dotted" : kind === "double" ? "double" : "solid"} ${colour(/<(?:\w+:)?color\b([^>]*)\/>/.exec(m?.[2] ?? "")?.[1] ?? "") ?? "#000000"}`; }) : undefined));
  const looks = [...each(tag2(css, "cellXfs"), "xf")].map(([a, inner]) => { const f = fonts[Number(at(a, "fontId") ?? 0)], id = Number(at(a, "numFmtId") ?? 0), h = /horizontal="(\w+)"/.exec(inner)?.[1], middle = /vertical="center"/.test(inner); return { format: formats.get(id) ?? BUILT_IN[id] ?? "", h, middle, wrap: /wrapText="1"/.test(inner), bold: f?.bold, italic: f?.italic, under: f?.under, strike: f?.strike, font: f?.font, size: f?.size, color: f?.color, fill: fills[Number(at(a, "fillId") ?? 0)], edges: lines[Number(at(a, "borderId") ?? 0)] }; }), early = /date1904="(1|true)"/.test(book);
  let whole = false;
  const out: Table[] = [], raws = zip.names.some((n) => /charts\/chart/.test(n)) ? new Map<string, Map<number, string>>() : null;
  for (const [a] of each(tag2(book, "sheets"), "sheet")) {
    if (at(a, "state")?.includes("idden")) continue;
    if (out.length >= SHEETS) { out[SHEETS - 1]!.rest = (out[SHEETS - 1]!.rest ?? 0) + 1; continue; }
    const target = links.get(at(a, "r:id") ?? "") ?? "", xml = await zip.text(target.startsWith("/") ? target.slice(1) : `xl/${target}`), t: Table = { name: unescape(at(a, "name") ?? ""), widths: [], rows: [], ...(fonts[0]?.font ? { font: fonts[0].font } : {}) };
    const usual = Number(/defaultColWidth="([\d.]+)"/.exec(xml)?.[1] ?? 8.43), width = new Map<number, number>();
    for (const [c] of each(xml, "col")) for (let i = Math.max(1, Number(at(c, "min"))); i <= Math.min(COLS, Number(at(c, "max"))); i++) width.set(i - 1, at(c, "hidden") === "1" ? 0 : Number(at(c, "width") ?? usual));
    let wide = 0, last = -1;
    const rowAt = new Map<number, number>(), values = new Map<number, string>();
    raws?.set(t.name, values);
    if (/showGridLines="(0|false)"/.test(xml)) t.bare = true;
    whole ||= /<\/(?:\w+:)?sheetData>|<(?:\w+:)?sheetData\s*\/>|<(?:\w+:)?chartsheet\b/.test(xml);
    for (const [ra, inner] of each(tag2(xml, "sheetData"), "row")) {
      const r = Number(at(ra, "r") ?? last + 2) - 1;
      if (at(ra, "hidden") === "1") { rowAt.set(r, t.rows.length); continue; }
      if (t.rows.length >= ROWS) { t.more = (t.more ?? 0) + 1; continue; }
      const cells: (Cell | undefined)[] = [];
      let c = -1;
      for (const [ca, body] of each(inner, "c")) {
        c = at(ca, "r") ? place(at(ca, "r")!)[0] : c + 1;
        if (c >= COLS) break;
        const kind = at(ca, "t"), look = looks[Number(at(ca, "s") ?? 0)], raw = kind === "inlineStr" ? tags(body, "t").map(unescape).join("") : tag(body, "v") ?? "";
        const text = kind === "s" ? strings[Number(raw)] ?? "" : kind === "b" ? (raw === "1" ? "TRUE" : "FALSE") : kind === "str" || kind === "inlineStr" || kind === "e" || !raw ? raw : show(Number(raw), look?.format ?? "", early);
        if (raws && text && r < 5000) values.set(r * 1000 + c, !kind || kind === "n" ? raw : text);
        if (!text && !look?.fill && !look?.edges) continue;
        const number = !kind || kind === "n";
        cells[c] = { text, right: look?.h ? look.h === "right" : number, center: look?.h === "center" || look?.h === "centerContinuous", bold: look?.bold, italic: look?.italic, under: look?.under, strike: look?.strike, font: look?.font, fill: look?.fill, color: look?.color, size: look?.size, wrap: look?.wrap, middle: look?.middle, edges: look?.edges };
        wide = Math.max(wide, c + 1);
      }
      // Empty rows in between keep their height, but a long gap is only hinted at.
      for (let i = last + 1; i < r && i < last + 40; i++) { rowAt.set(i, t.rows.length); t.rows.push({ h: 20, cells: [] }); }
      last = r;
      rowAt.set(r, t.rows.length);
      t.rows.push({ h: Math.min(400, (Number(at(ra, "ht") ?? 15) * 4) / 3), cells });
    }
    const first = Number(/<(?:\w+:)?row\b[^>]*?\br="(\d+)"/.exec(xml)?.[1] ?? 1) - 1, start = Math.max(0, first - 40);
    for (const [m] of each(xml, "mergeCell")) {
      const [from, to] = (at(m, "ref") ?? "").split(":"), [c, r] = place(from ?? ""), [c2, r2] = place(to ?? from ?? ""), row = t.rows[r - start];
      if (!row || c >= COLS || last > t.rows.length + 40) continue;
      row.cells[c] = { ...(row.cells[c] ?? { text: "" }), span: [Math.min(c2, COLS - 1) - c + 1, Math.min(r2 - r + 1, t.rows.length - (r - start))] };
      wide = Math.max(wide, Math.min(COLS, c2 + 1));
      for (let y = r; y <= Math.min(r2, start + t.rows.length); y++) for (let x = c; x <= Math.min(c2, COLS - 1); x++) if ((x > c || y > r) && t.rows[y - start]) t.rows[y - start]!.cells[x] = { text: "", hidden: true };
    }
    const broad = (i: number) => { const w = width.get(i) ?? usual; return w ? Math.round(w * 7 + 5) : 0; }, drawing = /<(?:\w+:)?drawing\b[^>]*?r:id="([^"]+)"/.exec(xml)?.[1];
    t.widths = Array.from({ length: wide }, (_, i) => broad(i));
    if (drawing || /<(?:\w+:)?(oleObject|legacyDrawing)\b/.test(xml)) { const links = await linksOf(zip, target.startsWith("/") ? target.slice(1) : `xl/${target}`), to = links.get(drawing ?? ""); hang(t, [...(to ? await artOf(zip, to, colour) : []), ...(await objectsOf(zip, xml, links))], broad, rowAt); if (t.art?.some((q) => q.chart || q.shapes)) t.theme = Object.fromEntries([...(await zip.text("xl/theme/theme1.xml")).matchAll(/<a:(dk1|lt1|dk2|lt2|accent\d|hlink|folHlink)>[\s\S]*?(?:lastClr|srgbClr val)="([0-9A-Fa-f]{6})"/g)].map((m) => [m[1]!, m[2]!])); }
    if (t.rows.length) out.push(t);
  }
  if (!out.length && !whole) throw new Error("It may be damaged.");
  // Some programs only say which cells a chart shows, not what is in them.
  if (raws) for (const a of out.flatMap((t) => t.art ?? [])) a.chart = a.chart?.replace(/<((?:(\w+):)?(?:num|str)Ref)>\s*(<(?:\w+:)?f>([^<]*)<\/(?:\w+:)?f>)\s*<\/\1>/g, (all, ref: string, p: string | undefined, f: string, name: string) => {
    const m = /^'?((?:[^'!]|'')+)'?!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/.exec(unescape(name).trim()), cells = m && raws.get(m[1]!.replace(/''/g, "'"));
    if (!m || !cells) return all;
    const [c1, r1] = place(`${m[2]}${m[3]}`), [c2, r2] = m[4] ? place(`${m[4]}${m[5]}`) : [c1, r1], q = p ? `${p}:` : "", l: string[] = [];
    for (let r = r1; r <= Math.min(r2, r1 + 2000); r++) for (let c = c1; c <= Math.min(c2, c1 + 300); c++) l.push(cells.get(r * 1000 + c) ?? "");
    return `<${ref}>${f}<${q}numCache><${q}ptCount val="${l.length}"/>${l.map((v, i) => (v ? `<${q}pt idx="${i}"><${q}v>${v.replace(/[&<>]/g, (z) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[z]!)}</${q}v></${q}pt>` : "")).join("")}</${q}numCache></${ref}>`;
  });
  return out;
}
const linksOf = async (zip: Zip, name: string) => new Map([...each(await zip.text(name.replace(/([^/]+)$/, "_rels/$1.rels")), "Relationship")].map(([a]) => { const to = at(a, "Target") ?? "", parts = to.startsWith("/") ? [] : name.split("/").slice(0, -1); for (const p of to.replace(/^\//, "").split("/")) if (p === "..") parts.pop(); else if (p !== ".") parts.push(p); return [at(a, "Id") ?? "", parts.join("/")] as const; }));

/** Something that lies on a sheet: from which cell to which, how far into them, or simply how large. */
export interface Anchored extends Omit<Art, "x" | "y" | "w" | "h"> { from: [col: number, x: number, row: number, y: number]; to?: [col: number, x: number, row: number, y: number]; size?: [number, number]; /** The numbers are shares of the cell. */ share?: boolean }
/** Finds its place, and makes the sheet large enough for it. */
export function hang(t: Table, list: Anchored[], broad: (col: number) => number, rowAt: Map<number, number>): void {
  const xs = (c: number) => { let x = 0; for (let i = 0; i < Math.min(c, COLS); i++) x += t.widths[i] ?? broad(i); return x; }, ys = [0];
  let low = -1;
  for (const r of rowAt.keys()) if (r > low) low = r;
  for (const r of t.rows) ys.push(ys.at(-1)! + r.h);
  const top = (r: number) => { const i = rowAt.get(r); if (i !== undefined) return ys[i]!; if (r > low) return ys.at(-1)! + (r - low - 1) * 20; for (let q = r; q >= 0; q--) { const n = rowAt.get(q); if (n !== undefined) return ys[n + 1] ?? ys.at(-1)!; } return 0; };
  for (const { from, to, size, share, ...what } of list) {
    const spot = (p: [number, number, number, number]): [number, number] => [xs(p[0]) + (share ? p[1] * broad(p[0]) : p[1]), top(p[2]) + (share ? p[3] * (top(p[2] + 1) - top(p[2])) : p[3])], [x, y] = spot(from), [x1, y1] = to ? spot(to) : [x + size![0], y + size![1]];
    if (x1 - x < 2 || y1 - y < 2 || y > 40_000) continue;
    (t.art ??= []).push({ x, y, w: x1 - x, h: y1 - y, ...what });
  }
  const right = Math.max(0, ...(t.art ?? []).map((a) => a.x + a.w)), foot = Math.max(0, ...(t.art ?? []).map((a) => a.y + a.h));
  for (let x = xs(t.widths.length); x < right && t.widths.length < COLS; ) { const w = broad(t.widths.length) || 64; t.widths.push(w); x += w; }
  for (let y = ys.at(-1)!; y < foot && t.rows.length < ROWS; y += 20) t.rows.push({ h: 20, cells: [] });
}
const typeOf = (file: string) => (/\.(\w+)$/.exec(file)?.[1] ?? "").toLowerCase().replace("jpg", "jpeg");
/** Things from other programs that lie on a sheet, by the pictures they bring along. */
async function objectsOf(zip: Zip, xml: string, links: Map<string, string>): Promise<Anchored[]> {
  const out: Anchored[] = [], n = (s: string, what: string) => Number(new RegExp(`<(?:\\w+:)?${what}>(-?\\d+)<`).exec(s)?.[1] ?? 0), spot = (s: string): [number, number, number, number] => [n(s, "col"), n(s, "colOff") / 9525, n(s, "row"), n(s, "rowOff") / 9525];
  for (const [a, body] of each(xml, "objectPr")) { const file = links.get(at(a, "r:id") ?? ""), bytes = file && (await zip.bytes(file)); if (bytes) out.push({ from: spot(tag2(body, "from")), to: spot(tag2(body, "to")), picture: { type: typeOf(file), bytes: bytes.slice() } }); }
  const old = links.get(/<(?:\w+:)?legacyDrawing\b[^>]*?r:id="([^"]+)"/.exec(xml)?.[1] ?? "");
  if (out.length || !old) return out;
  const own = await linksOf(zip, old);
  for (const [, body] of (await zip.text(old)).matchAll(/<v:shape\b[^>]*>([\s\S]*?)<\/v:shape>/g)) { const rel = /<v:imagedata\b[^>]*?o:relid="([^"]+)"/.exec(body!)?.[1], p = /<x:Anchor>([^<]*)</.exec(body!)?.[1]?.split(",").map(Number), file = own.get(rel ?? ""), bytes = file && p?.length === 8 ? await zip.bytes(file) : null; if (file && bytes) out.push({ from: p!.slice(0, 4) as [number, number, number, number], to: p!.slice(4) as [number, number, number, number], picture: { type: typeOf(file), bytes: bytes.slice() } }); }
  return out;
}
async function artOf(zip: Zip, name: string, colour: (a: string) => string | undefined): Promise<Anchored[]> {
  const xml = await zip.text(name), links = await linksOf(zip, name), out: Anchored[] = [], n = (s: string, what: string) => Number(new RegExp(`<(?:\\w+:)?${what}>(-?\\d+)<`).exec(s)?.[1] ?? 0), PX = 9525;
  for (const [, body] of each(xml, "(?:twoCell|oneCell|absolute)Anchor")) {
    const spot = (s: string): [number, number, number, number] => [n(s, "col"), n(s, "colOff") / PX, n(s, "row"), n(s, "rowOff") / PX], from = tag2(body, "from"), to = tag2(body, "to"), ext = /<(?:\w+:)?ext\b[^>]*?\bcx="(\d+)"[^>]*?\bcy="(\d+)"/.exec(body), pos = /<(?:\w+:)?pos\b[^>]*?\bx="(-?\d+)"[^>]*?\by="(-?\d+)"/.exec(body);
    const where = { from: from ? spot(from) : ([0, Number(pos?.[1] ?? 0) / PX, 0, Number(pos?.[2] ?? 0) / PX] as [number, number, number, number]), ...(to ? { to: spot(to) } : { size: [Number(ext?.[1] ?? 0) / PX, Number(ext?.[2] ?? 0) / PX] as [number, number] }) };
    const chart = /<c:chart\b[^>]*?r:id="([^"]+)"/.exec(body)?.[1], blip = /<a:blip\b[^>]*?r:embed="([^"]+)"/.exec(body)?.[1], file = links.get(chart ?? blip ?? "");
    if (chart && file) out.push({ ...where, chart: await zip.text(file) });
    else if (blip && file) { const bytes = await zip.bytes(file); if (bytes && bytes.length < 20e6) out.push({ ...where, picture: { type: typeOf(file), bytes: bytes.slice() } }); }
    else if (/<(?:\w+:)?(relIds|sp|cxnSp|grpSp)\b/.test(body)) {
      // Diagrams keep a drawing of themselves in a file of its own. Everything else is drawn right here.
      const own = /<(?:\w+:)?relIds\b[^>]*?r:dm="([^"]+)"/.exec(body)?.[1], data = own && links.get(own), id = data ? /<(?:\w+:)?dataModelExt\b[^>]*?relId="([^"]+)"/.exec(await zip.text(data))?.[1] : undefined, prefixes = new Set([...body.matchAll(/[<\s/](\w+):\w+/g)].map((m) => m[1]!)), text = [...each(body, "p")].map(([, p]) => tags(p, "t").map(unescape).join("")).join("\n").trim();
      prefixes.delete("xmlns"); prefixes.delete("xml");
      out.push({ ...where, shapes: id && links.get(id) ? await zip.text(links.get(id)!) : `<x ${[...prefixes].map((p) => `xmlns:${p}="${p}"`).join(" ")}>${body}</x>`, ...(text ? { text } : {}) });
    } else { const text = [...each(body, "p")].map(([, p]) => tags(p, "t").map(unescape).join("")).join("\n").trim(); if (text) out.push({ ...where, text, fill: colour(`rgb="${/<(?:\w+:)?spPr\b[\s\S]*?<a:solidFill>\s*<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(body)?.[1] ?? "FFFFFF"}"`) }); }
  }
  return out;
}
/** The first element with this name, with everything in it. */
const tag2 = (xml: string, name: string) => new RegExp(`<(?:\\w+:)?${name}[\\s>][\\s\\S]*?</(?:\\w+:)?${name}>`).exec(xml)?.[0] ?? "";

const BUILT_IN: Record<number, string> = { 1: "0", 2: "0.00", 3: "#,##0", 4: "#,##0.00", 9: "0%", 10: "0.00%", 11: "0.00E+00", 12: "# ?/?", 13: "# ??/??", 14: "m/d/yyyy", 15: "d-mmm-yy", 16: "d-mmm", 17: "mmm-yy", 18: "h:mm AM/PM", 19: "h:mm:ss AM/PM", 20: "h:mm", 21: "h:mm:ss", 22: "m/d/yyyy h:mm", 37: "#,##0;(#,##0)", 38: "#,##0;(#,##0)", 39: "#,##0.00;(#,##0.00)", 40: "#,##0.00;(#,##0.00)", 44: '"$"#,##0.00;("$"#,##0.00)', 45: "mm:ss", 46: "h:mm:ss", 47: "mm:ss" };
const INDEXED = "000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333".split(" ");
const MONTHS = "January February March April May June July August September October November December".split(" "), DAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");

/** A number the way its format asks for. */
export function show(n: number, format: string, early = false): string {
  if (!Number.isFinite(n)) return "";
  const parts = format.split(";"), f = (n < 0 && parts[1] !== undefined ? parts[1] : n === 0 && parts[2] !== undefined ? parts[2] : parts[0] ?? "").replace(/\[(?!\$|h+\]|m+\]|s+\])[^\]]*\]/gi, ""), minus = n < 0 && parts[1] === undefined ? "-" : "";
  const bare = f.replace(/"[^"]*"|\\./g, "").replace(/\[\$[^\]]*\]/g, "");
  if (!f || /^general$/i.test(bare.trim())) return String(Math.abs(n) >= 1e11 || (n && Math.abs(n) < 1e-9) ? n.toExponential(5).toUpperCase() : Number(n.toPrecision(11)));
  if (/[ymdhs]/i.test(bare) && !/[0#]/.test(bare.replace(/s\.0+/gi, ""))) return date(n, f, early);
  if (/@/.test(bare) && !/[0#]/.test(bare)) return String(n);
  let v = Math.abs(n);
  const part = /([#0?]*)\s*([#0?]+)\/([#0?]+|\d+)/.exec(bare);
  if (part) {
    // 2.5 as 2 1/2: the closest fraction whose lower number is short enough.
    const whole = part[1] ? Math.floor(v) : 0, rest = v - whole, fixed = /^[1-9]\d*$/.test(part[3]!) ? Number(part[3]) : 0, most = fixed || Math.min(999, 10 ** part[3]!.length - 1);
    let up = 0, low = 1;
    for (let d = fixed || 1; d <= most; d++) { const u = Math.round(rest * d); if (d === (fixed || 1) || Math.abs(u / d - rest) < Math.abs(up / low - rest) - 1e-12) { up = u; low = d; } }
    return `${minus}${up === low ? whole + 1 : up ? `${whole ? `${whole} ` : ""}${up}/${low}` : whole}`;
  }
  if (bare.includes("%")) v *= 100;
  const digits = /[0#?](?:[0#?,. ]*[0#?])?[,.]*/.exec(bare)?.[0] ?? "0", less = /,+\s*$/.exec(digits)?.[0].trim().length ?? 0, dot = digits.indexOf("."), decimals = dot < 0 ? 0 : (digits.slice(dot + 1).match(/[0#?]/g) ?? []).length, fixed = dot < 0 ? 0 : (digits.slice(dot + 1).match(/0/g) ?? []).length;
  v /= 1000 ** less;
  let text = /E[+-]/i.test(bare) ? v.toExponential(decimals).toUpperCase().replace(/E\+(\d)$/, "E+0$1") : v.toLocaleString("en-US", { minimumFractionDigits: fixed, maximumFractionDigits: decimals, useGrouping: /[#0],[#0]/.test(digits) });
  const least = ((dot < 0 ? digits : digits.slice(0, dot)).match(/0/g) ?? []).length;
  if (!text.includes(",") && least > 1) { const [a, b] = text.split("."); text = a!.padStart(least, "0") + (b ? `.${b}` : ""); }
  // Whatever stands around the digits stays: currency signs, brackets, units.
  const around = f.replace(/\[\$([^\]-]*)[^\]]*\]/g, '"$1"').replace(/_./g, "").replace(/\*./g, ""), i = around.search(/[0#?]/), rest = around.slice(i).replace(/^[0#?](?:[0#?,. ]*[0#?])?[,.]*(E[+-]0+)?/i, ""), clean = (s: string) => s.replace(/"([^"]*)"/g, "$1").replace(/\\(.)/g, "$1");
  return `${minus}${clean(around.slice(0, i))}${text}${clean(rest)}`.trim();
}
function date(n: number, f: string, early: boolean): string {
  const day = new Date(Date.UTC(early ? 1904 : 1899, early ? 0 : 11, early ? 1 : 30) + Math.round(n * 86_400) * 1000), noon = /AM\/PM|A\/P/i.test(f), h = day.getUTCHours();
  let hour = false;
  return f.replace(/\[\$[^\]]*\]/g, "").replace(/"([^"]*)"|\\(.)|\[(h+|m+|s+)\]|AM\/PM|A\/P|y+|m+|d+|h+|s+(\.0+)?|[^"\\]/gi, (t, quoted, sign, whole) => {
    if (quoted !== undefined) return quoted; if (sign !== undefined) return sign;
    if (whole) { hour = true; const by = String(whole)[0]!.toLowerCase(); return String(Math.floor(by === "h" ? n * 24 : by === "m" ? n * 1440 : n * 86_400)); }
    const two = (v: number) => (t.length > 1 ? String(v).padStart(2, "0") : String(v)), l = t[0]!.toLowerCase();
    if (/^a/i.test(t) && noon) return h < 12 ? "AM" : "PM";
    if (l === "y") return t.length > 2 ? String(day.getUTCFullYear()) : String(day.getUTCFullYear()).slice(-2);
    if (l === "h") { hour = true; return two(noon ? h % 12 || 12 : h); }
    if (l === "s") return two(day.getUTCSeconds());
    if (l === "d") return t.length > 3 ? DAYS[day.getUTCDay()]! : t.length === 3 ? DAYS[day.getUTCDay()]!.slice(0, 3) : two(day.getUTCDate());
    if (l === "m") { if (hour && t.length < 3) { hour = false; return two(day.getUTCMinutes()); } const m = day.getUTCMonth(); return t.length > 3 ? MONTHS[m]! : t.length === 3 ? MONTHS[m]!.slice(0, 3) : two(m + 1); }
    return t;
  });
}
