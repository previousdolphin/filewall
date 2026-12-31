// Spreadsheets from LibreOffice. They carry every value the way it is shown, so only the looks have to be worked out.
import { kindOf } from "./blips.ts";
import { odfChart } from "./odf-chart.ts";
import { type Anchored, type Cell, COLS, hang, ROWS, SHEETS, type Table } from "./sheets.ts";
import { tree, type Twig, twigs, words } from "./tree.ts";
import type { Zip } from "./zip.ts";

const at = (s: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(s)?.[1], UNITS: Record<string, number> = { in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 4 / 3, pc: 16, px: 1 };
const len = (s: string | undefined): number => { const m = /^(-?[\d.]+)(in|cm|mm|pt|pc|px)$/.exec(s ?? ""); return m ? Number(m[1]) * UNITS[m[2]!]! : 0; };
const plain = (s: string) => words(tree(`<x>${s.replace(/<text:line-break\s*\/>/g, "&#10;").replace(/<text:tab\s*\/>/g, "&#9;").replace(/<text:s\b([^>]*)\/>/g, (_, a: string) => "&#160;".repeat(Math.max(0, Math.min(200, Number(at(a, "text:c") ?? 1)))))}</x>`));
const tint = (c: string | undefined): string | undefined => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? c : undefined);
interface Look extends Pick<Cell, "bold" | "italic" | "under" | "strike" | "font" | "fill" | "color" | "size" | "wrap" | "middle" | "edges"> { side?: string }

export async function readOds(content: string, shared: string, zip: Zip | null): Promise<Table[]> {
  if (/<manifest:encryption-data/.test((await zip?.text("META-INF/manifest.xml")) ?? "")) throw new Error("It is protected with a password.");
  if (!/<table:table[\s>]/.test(content)) throw new Error(content ? "It may be damaged." : "It isn't a complete file.");
  // ── Looks ──
  const styles = new Map<string, { from: string; inside: string }>(), looks = new Map<string, Look>(), faces = new Map<string, string>();
  for (const xml of [shared, content]) for (const [, f] of xml.matchAll(/<style:font-face\b([^>]*)>/g)) faces.set(at(f!, "style:name") ?? "", plain(at(f!, "svg:font-family") ?? "").replace(/^'|'$/g, ""));
  for (const xml of [shared, content]) for (const m of xml.matchAll(/<style:style\b([^>]*?)(?:\/>|>([\s\S]*?)<\/style:style>)/g)) styles.set(at(m[1]!, "style:name") ?? "", { from: at(m[1]!, "style:parent-style-name") ?? "", inside: m[2] ?? "" });
  const add = (l: Look, s: string): Look => {
    const out = { ...l }, get = (n: string) => at(s, n), fill = get("fo:background-color"), weight = get("fo:font-weight"), slant = get("fo:font-style"), size = get("fo:font-size"), side = get("fo:text-align"), stand = get("style:vertical-align"), wrap = get("fo:wrap-option"), line = (v: string | undefined) => { const m = /^([\d.]+(?:pt|cm|in|mm|px))\s+(solid|double|dashed|dotted|fine-dashed|dash-dot|dash-dot-dot|double-thin)\s+(#\w{6})$/.exec(v ?? ""); return m ? `${Math.max(1, Math.round(len(m[1])))}px ${/double/.test(m[2]!) ? "double" : /dash/.test(m[2]!) ? "dashed" : m[2]} ${m[3]}` : ""; };
    if (fill) out.fill = tint(fill); if (weight) out.bold = weight === "bold"; if (slant) out.italic = slant !== "normal"; if (size?.endsWith("pt")) out.size = parseFloat(size); if (get("fo:color")) out.color = tint(get("fo:color"));
    if (side) out.side = side; if (get("style:text-align-source") === "value-type") out.side = undefined; if (stand) out.middle = stand === "middle"; if (wrap) out.wrap = wrap === "wrap";
    const face = get("style:font-name") ?? get("fo:font-family"), line1 = get("style:text-underline-style"), line2 = get("style:text-line-through-style") ?? get("style:text-line-through-type");
    if (face) out.font = faces.get(face) ?? face.replace(/&apos;|'/g, ""); if (line1) out.under = line1 !== "none"; if (line2) out.strike = line2 !== "none";
    const all = get("fo:border");
    if (all) out.edges = Array(4).fill(line(all)) as string[];
    ["top", "right", "bottom", "left"].forEach((q, i) => { const v = get(`fo:border-${q}`); if (v) out.edges = (out.edges ?? ["", "", "", ""]).with(i, line(v)); });
    return out;
  };
  const usual = add({}, /<style:default-style\b[^>]*style:family="table-cell"[^>]*>([\s\S]*?)<\/style:default-style>/.exec(shared || content)?.[1] ?? "");
  const lookOf = (name: string, deep = 0): Look => { const have = looks.get(name); if (have) return have; const s = styles.get(name), l = s ? add(s.from && deep < 20 ? lookOf(s.from, deep + 1) : usual, s.inside) : usual; looks.set(name, l); return l; }, prop = (name: string | undefined, what: string) => at(styles.get(name ?? "")?.inside ?? "", what);

  // ── What lies on the sheets ──
  const drawn = content.includes("<draw:"), raws = new Map<string, Map<number, string>>(), later: (() => Promise<void>)[] = [], bare = new Set<string>();
  if (zip) for (const [, name, inner] of (await zip.text("settings.xml")).matchAll(/<config:config-item-map-entry config:name="([^"]*)">([\s\S]*?)<\/config:config-item-map-entry>/g)) if (/config:name="ShowGrid"[^>]*>false</.test(inner!)) bare.add(plain(name!));
  const artOf = async (t: Twig, col: number, row: number): Promise<Anchored[]> => {
    if (t.name === "g" || t.name === "a") return (await Promise.all(t.kids.map((k) => artOf(k, col, row)))).flat();
    if (!/^(frame|custom-shape|rect|ellipse)$/.test(t.name)) return [];
    const a = t.attrs, where = { from: [col, len(a.x), row, len(a.y)] as [number, number, number, number], size: [len(a.width), len(a.height)] as [number, number] }, name = (n: string) => (t.kids.find((k) => k.name === n)?.attrs.href ?? "").replace(/^\.\//, "").replace(/\/$/, ""), object = name("object");
    if (object && zip) { const xml = await zip.text(`${object}/content.xml`), chart = /<chart:chart\b/.test(xml) && odfChart(xml, (sheet, c, r) => raws.get(sheet)?.get(r * 1000 + c)); if (chart) return [{ ...where, chart }]; }
    for (const i of t.kids.filter((k) => k.name === "image")) { const file = (i.attrs.href ?? "").replace(/^\.\//, ""), bytes = zip && file ? await zip.bytes(file) : null, type = bytes ? kindOf(bytes, file) : ""; if (bytes && type && bytes.length < 20e6) return [{ ...where, picture: { type, bytes: bytes.slice() } }]; }
    const said = twigs(t, "p").map(words).join("\n").trim(), fill = prop(a["style-name"], "draw:fill") === "none" ? "transparent" : tint(prop(a["style-name"], "draw:fill-color"));
    return said ? [{ ...where, text: said, ...(fill ? { fill } : {}) }] : [];
  };

  // ── Sheet by sheet ──
  const out: Table[] = [];
  for (const [, head, body] of content.matchAll(/<table:table(?=[\s>])([^>]*)>([\s\S]*?)<\/table:table>/g)) {
    if (prop(at(head!, "table:style-name"), "table:display") === "false") continue;
    if (out.length >= SHEETS) { out[SHEETS - 1]!.rest = (out[SHEETS - 1]!.rest ?? 0) + 1; continue; }
    const t: Table = { name: plain(at(head!, "table:name") ?? ""), widths: [], rows: [], ...(lookOf("Default").font ? { font: lookOf("Default").font! } : {}) }, widths: number[] = [], defaults: string[] = [], values = new Map<number, string>(), rowAt = new Map<number, number>(), hangs: [Twig, number, number][] = [];
    if (drawn) raws.set(t.name, values); if (bare.has(t.name)) t.bare = true;
    for (const [, c] of body!.matchAll(/<table:table-column(?=[\s/>])([^>]*)>/g)) { const w = len(prop(at(c!, "table:style-name"), "style:column-width")) || 85; for (let i = Math.min(COLS, Number(at(c!, "table:number-columns-repeated") ?? 1)); i > 0 && widths.length < COLS; i--) { widths.push(/visibility="(collapse|filter)"/.test(c!) ? 0 : Math.round(w)); defaults.push(at(c!, "table:default-cell-style-name") ?? "Default"); } }
    if (drawn) { const lying = /<table:shapes>([\s\S]*?)<\/table:shapes>/.exec(body!)?.[1]; if (lying) for (const k of tree(lying).kids) hangs.push([k, 0, 0]); }
    let across = 0, last = 0, more = 0, line = 0;
    for (const [, r, inner] of body!.replace(/<table:shapes>[\s\S]*?<\/table:shapes>/, "").matchAll(/<table:table-row(?=[\s/>])([^>]*?)(?:\/>|>([\s\S]*?)<\/table:table-row>)/g)) {
      const cells: (Cell | undefined)[] = [], h = len(prop(at(r!, "table:style-name"), "style:row-height")) || 17, times = Number(at(r!, "table:number-rows-repeated") ?? 1), usually = at(r!, "table:default-cell-style-name");
      if (/visibility="(collapse|filter)"/.test(r!)) { for (let i = 0; i < Math.min(times, 5000); i++) rowAt.set(line + i, t.rows.length); line += times; continue; }
      let dressed = 0;
      for (const [, covered, c, value] of (inner ?? "").matchAll(/<table:(covered-)?table-cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/table:(?:covered-)?table-cell>)/g)) {
        const col = cells.length, many = Number(at(c!, "table:number-columns-repeated") ?? 1);
        let inside = value ?? "";
        if (inside.includes("<office:annotation")) inside = inside.replace(/<office:annotation\b[\s\S]*?<\/office:annotation>/g, "");
        if (inside.includes("<draw:")) { for (const k of tree(inside).kids) if (k.name !== "p") hangs.push([k, col, line]); inside = inside.replace(/<draw:(\w[\w-]*)\b[\s\S]*<\/draw:\1>/g, ""); }
        const lines = inside ? [...inside.matchAll(/<text:p\b[^>]*?(?:\/>|>([\s\S]*?)<\/text:p>)/g)].map((p) => (/[<&]/.test(p[1] ?? "") ? plain(p[1]!) : p[1] ?? "")) : [], text = lines.join("\n").trim(), look = lookOf(at(c!, "table:style-name") ?? usually ?? defaults[col] ?? "Default"), type = at(c!, "office:value-type"), span = Number(at(c!, "table:number-columns-spanned") ?? 1), down = Number(at(c!, "table:number-rows-spanned") ?? 1), lined = look.edges?.some(Boolean);
        const { side, ...rest } = look, cell: Cell | undefined = covered ? { text: "", hidden: true } : text || look.fill || lined || span > 1 || down > 1 ? { ...rest, text, right: side ? side === "end" || side === "right" : !!type && type !== "string", center: side === "center", wrap: !!look.wrap || lines.length > 1, ...(lined ? {} : { edges: undefined }), ...(span > 1 || down > 1 ? { span: [span, down] as [number, number] } : {}) } : undefined;
        if (drawn && text && line < 5000) values.set(line * 1000 + col, at(c!, "office:value") ?? text);
        for (let i = Math.min(COLS, many); i > 0 && cells.length < COLS; i--) cells.push(cell);
        if (cell && !text && !covered && many < 40) dressed = cells.length;
      }
      const full = Math.max(cells.findLastIndex((c) => c?.text) + 1, dressed), more1 = Math.min(times, full ? ROWS : 40);
      if (t.rows.length >= ROWS) { if (full) more += times; line += times; continue; }
      for (let i = 0; i < more1 && t.rows.length < ROWS; i++) { rowAt.set(line + i, t.rows.length); t.rows.push({ h: Math.min(400, h), cells }); }
      if (full && (times < 200 || cells.some((c) => c?.text))) { last = t.rows.length; across = Math.max(across, full); }
      line += times;
    }
    const broad = (i: number) => widths[i] ?? 85;
    t.rows = t.rows.slice(0, last).map((r) => ({ ...r, cells: r.cells.slice(0, across) }));
    for (const [k, i] of [...rowAt]) if (i >= last) rowAt.delete(k);
    t.widths = Array.from({ length: across }, (_, i) => broad(i));
    if (more) t.more = more;
    if (hangs.length) later.push(async () => hang(t, (await Promise.all(hangs.slice(0, 200).map((q) => artOf(...q)))).flat(), broad, rowAt));
    out.push(t);
  }
  // Charts may show the numbers of any sheet.
  for (const go of later) await go();
  const some = out.filter((t) => t.rows.length);
  if (!some.length && !/<\/table:table>/.test(content)) throw new Error("It may be damaged.");
  return some;
}
