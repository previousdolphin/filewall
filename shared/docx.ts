// A quick look into a Word file, without laying it out: its words, and how its first page is set.
import { tags, unescape } from "./net.ts";
import type { Run, Sheet } from "./sketch.ts";
import type { Zip } from "./zip.ts";

type Look = Pick<Run, "size" | "bold" | "align" | "indent" | "hanging" | "before" | "after" | "lead">;
const attr = (s: string, name: string) => new RegExp(`\\bw:${name}="([^"]*)"`).exec(s)?.[1];
const twips = (s: string | undefined) => (s === undefined ? undefined : Number(s) / 15);
const ALIGN: Record<string, Run["align"]> = { center: "center", right: "right", end: "right", both: "both", distribute: "both", left: "left", start: "left" };
const off = (v: string | undefined) => v === "0" || v === "false" || v === "off";

/** What one formatting tag changes. */
function read(tag: string, more: string, into: Partial<Look>): void {
  if (tag === "sz") { const n = Number(attr(more, "val")); if (n) into.size = n * (2 / 3); }
  else if (tag === "b") into.bold = !off(attr(more, "val"));
  else if (tag === "jc") into.align = ALIGN[attr(more, "val") ?? ""] ?? "left";
  else if (tag === "ind") { const l = twips(attr(more, "left") ?? attr(more, "start")), first = twips(attr(more, "firstLine")), hang = twips(attr(more, "hanging")); if (l !== undefined) into.indent = l; if (first !== undefined) into.hanging = first; else if (hang !== undefined) into.hanging = -hang; }
  else if (tag === "spacing") { const b = twips(attr(more, "before")), a = twips(attr(more, "after")), line = Number(attr(more, "line")); if (b !== undefined) into.before = b; if (a !== undefined) into.after = a; if (line && (attr(more, "lineRule") ?? "auto") === "auto") into.lead = (line / 240) * 1.17; }
}

function styles(xml: string): { base: Partial<Look>; of(id: string): Partial<Look> } {
  const own = new Map<string, { look: Partial<Look>; from: string }>(), done = new Map<string, Partial<Look>>(), base: Partial<Look> = {}, tags = /<w:(sz|b|jc|ind|spacing)\b([^>]*)>/g;
  for (const m of (/<w:docDefaults>[\s\S]*?<\/w:docDefaults>/.exec(xml)?.[0] ?? "").matchAll(tags)) read(m[1]!, m[2]!, base);
  let normal = "";
  for (const m of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    if (attr(m[1]!, "type") !== "paragraph") continue;
    const id = attr(m[1]!, "styleId") ?? "", look: Partial<Look> = {};
    for (const t of m[2]!.matchAll(tags)) read(t[1]!, t[2]!, look);
    own.set(id, { look, from: attr(/<w:basedOn\b[^>]*>/.exec(m[2]!)?.[0] ?? "", "val") ?? "" });
    if (attr(m[1]!, "default") === "1") normal = id;
  }
  const of = (id: string, deep = 0): Partial<Look> => { const have = done.get(id); if (have) return have; const s = own.get(id); if (!s || deep > 12) return base; const r = { ...of(s.from, deep + 1), ...s.look }; done.set(id, r); return r; };
  return { base, of: (id) => of(id || normal) };
}

export async function readDocx(zip: Zip): Promise<{ text: string; runs: Run[]; sheet: Sheet; pages: number }> {
  const main = zip.names.find((n) => /^word\/document\d*\.xml$/.test(n)) ?? "word/document.xml", xml = await zip.text(main), style = styles(await zip.text("word/styles.xml"));
  if (!xml) throw new Error("There is no text in it.");
  const runs: Run[] = [], sheet: Sheet = { w: 816, h: 1056, top: 96, right: 96, bottom: 96, left: 96 }, stack: { row: Run | null; list: Run[] }[] = [], base: Look = { size: 13.33, before: 0, after: 0, lead: 1.17 };
  let list = runs, p: (Look & { text: string; turn?: boolean }) | null = null, look: Partial<Look> = {}, inP = false, inR = false, text = "", turn = false, breaks = 0, skip = "", sized = false, sheeted = false;
  const all: string[] = [];
  const flush = () => { if (!p) return; const { text: t, ...how } = p; if (p.turn || t || !inP) list.push({ ...base, ...how, text: t, size: how.size || 13.33 }); };
  for (const m of xml.matchAll(/<(\/?)([\w]+):(\w+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const [, end, ns, tag = "", more = "", solo, words] = m;
    if (skip) { if (end && tag === skip) skip = ""; continue; }
    if (words !== undefined) { if (inR && p) { p.text += words; } continue; }
    if (!end && !solo && (tag === "Fallback" || tag === "instrText" || tag === "delText")) { skip = tag; continue; }
    if (ns !== "w") { if (!end && tag === "extent" && ns === "wp" && p) { const w = Number(/cx="(\d+)"/.exec(more)?.[1]) / 9525, h = Number(/cy="(\d+)"/.exec(more)?.[1]) / 9525; if (w > 8 && h > 8) list.push({ text: "", size: 12, picture: { w, h }, align: p.align }); } continue; }
    if (tag === "p" && !more.startsWith("r")) {
      if (end) { if (p) { const t = p.text; flush(); all.push(t); text += ""; p = null; } }
      else { look = style.of(""); p = { ...base, ...look, text: "", ...(turn ? { turn: true } : {}) }; turn = false; sized = false; if (solo) { list.push({ ...p }); p = null; } }
    } else if (tag === "tbl") { if (end) { const s = stack.pop(); if (s) list = s.list; } else stack.push({ row: null, list }); }
    else if (tag === "tr" && !end) { const s = stack.at(-1); if (s) { s.row = { text: "", size: 12, cells: [] }; s.list.push(s.row); } }
    else if (tag === "tc") { const s = stack.at(-1); if (s?.row) { if (end) list = s.list; else { const c: Run[] = []; s.row.cells!.push(c); list = c; } } }
    else if (tag === "t") inR = !end && !solo;
    else if (tag === "tab" && p && !/w:val=/.test(more)) p.text += "    ";
    else if (tag === "br" && p) { if (attr(more, "type") === "page") { turn = true; if (p.text) { const q: typeof p = { ...p, text: "", turn: true }; flush(); all.push(p.text); p = q; turn = false; } } else { const q: typeof p = { ...p, text: "", before: 0, hanging: 0 }; p.after = 0; flush(); all.push(p.text); p = q; } }
    else if (tag === "lastRenderedPageBreak") breaks++;
    else if (tag === "pPr") inP = !end && !solo;
    else if (tag === "pStyle" && p) { look = style.of(attr(more, "val") ?? ""); Object.assign(p, look); }
    else if (tag === "pageBreakBefore" && p && !off(attr(more, "val"))) p.turn = true;
    else if (tag === "pgSz" && !sheeted) { sheet.w = twips(attr(more, "w")) || sheet.w; sheet.h = twips(attr(more, "h")) || sheet.h; }
    else if (tag === "pgMar" && !sheeted) { for (const side of ["top", "right", "bottom", "left"] as const) sheet[side] = Math.abs(twips(attr(more, side)) ?? sheet[side]); sheeted = true; }
    else if (p && !end && (tag === "jc" || tag === "ind" || tag === "spacing" ? inP : (tag === "sz" || tag === "b") && !inP && !sized && !p.text)) { read(tag, more, p); if (tag === "sz") sized = true; }
  }
  for (const r of runs) if (r.text) r.text = unescape(r.text);
  const said = Number(/<Pages>(\d+)<\/Pages>/.exec(await zip.text("docProps/app.xml"))?.[1]) || 0;
  // What stands at the top and the foot of the first page belongs to it. Notes and charts are in files of their own.
  const section = /<w:sectPr\b[^>]*>([\s\S]*?)<\/w:sectPr>/.exec(xml)?.[1] ?? "", which = /<w:titlePg(?!\s+w:val="(?:0|false|off)")/.test(section) ? "first" : "default", rels = section ? await zip.text(main.replace(/([^/]+)$/, "_rels/$1.rels")) : "";
  for (const m of section.matchAll(/<w:(?:header|footer)Reference\b[^>]*>/g)) { const to = m[0].includes(`w:type="${which}"`) && /r:id="([^"]+)"/.exec(m[0])?.[1], file = to && new RegExp(`<Relationship\\b[^>]*\\bId="${to.replace(/[^\w-]/g, "")}"[^>]*>`).exec(rels)?.[0], name = file && /Target="([^"]+)"/.exec(file)?.[1]; if (name) all.push(...tags(await zip.text(`word/${name.replace(/^\/?(word\/)?/, "")}`), "p").map((p) => tags(p, "t").join("")).filter((t) => t.trim())); }
  for (const n of zip.names) if (/^word\/(foot|end)notes\.xml$/.test(n)) all.push(...tags(await zip.text(n), "p").map((p) => tags(p, "t").join("")).filter((t) => t.trim())); else if (/^word\/charts\/chart\d+\.xml$/.test(n)) all.push(...tags(await zip.text(n), "t"));
  return { text: unescape(all.filter(Boolean).join("\n")), runs, sheet, pages: Math.max(said, breaks ? breaks + 1 : 0) };
}
