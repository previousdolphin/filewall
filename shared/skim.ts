// A quick read of a file: its words, how long it is, and roughly what its first page looks like. It takes a
// few milliseconds, so everything in a storage can be searched and seen long before it is drawn properly.
import { readDoc } from "./doc.ts";
import { readDocx } from "./docx.ts";
import { tags, unescape } from "./net.ts";
import { readIwork } from "./iwork.ts";
import { mailHtml, mailText, readMail } from "./mail.ts";
import { isOle } from "./ole.ts";
import { extOf, kindOf } from "./paths.ts";
import { isPlay, playRuns, playText, readPlay } from "./play.ts";
import { pptText, readPpt } from "./ppt.ts";
import { really } from "./really.ts";
import { readView, wordsOf } from "./views.ts";
import { readRtf } from "./rtf.ts";
import { readCsv, readTables, type Table } from "./sheets.ts";
import { type Mark, type Run, setPage, SKETCH_H, SKETCH_W, STEP, writeMarks } from "./sketch.ts";
import { readText, startOf } from "./text.ts";
import { isZip, wordsIn, Zip } from "./zip.ts";

export interface Skim { text: string; pages: number; look: string }

/** Goes up when reading gets better, so that everything is read again. */
export const HOW = 7;
const MB = 1024 * 1024, MOST_TEXT = 1.5 * MB;
/** The largest file of each kind that is worth reading ahead of time. */
const READS: Record<string, number> = { docx: 60 * MB, md: 3 * MB, txt: 25 * MB, html: 4 * MB, pdf: 120 * MB, sheet: 12 * MB, slides: 120 * MB, rtf: 12 * MB, odt: 40 * MB, epub: 60 * MB, doc: 30 * MB, iwork: 80 * MB, play: 12 * MB, mail: 30 * MB, view: 8 * MB };
export const skims = (path: string, size: number): boolean => size > 0 && size <= (READS[kindOf(path)] ?? 0);

/** PDFs need a large library, so whoever reads them brings their own reader. */
export type PdfReader = (bytes: Uint8Array) => Promise<{ text: string; pages: number; marks: Mark[] }>;

export async function skim(path: string, bytes: Uint8Array, pdf?: PdfReader): Promise<Skim> {
  const kind = really(kindOf(path), bytes);
  if ((kind === "md" || kind === "rtf") && isZip(bytes)) bytes = await wordsIn(bytes);
  // One way to write é, whoever stores it.
  const done = (all: string, pages: number, marks: Mark[], text = all.normalize("NFC")): Skim => ({ text: text.length > MOST_TEXT ? text.slice(0, MOST_TEXT) : text, pages: Math.max(1, pages), look: writeMarks(marks.slice(0, 400)) });
  if (kind === "docx") { const d = await readDocx(new Zip(bytes)), s = setPage(d.runs, d.sheet); return done(d.text, d.pages || s.pages, s.marks); }
  if (kind === "pdf") { if (!pdf) throw new Error("No reader."); const p = await pdf(bytes); return done(p.text, p.pages, p.marks); }
  if (kind === "md") { const { text } = readText(bytes), s = setPage(markdown(text)); return done(text, s.pages, s.marks); }
  if (isPlay(path)) { const l = readPlay(path, readText(bytes).text), s = setPage(playRuns(l)); return done(playText(l), s.pages, s.marks); }
  if (kind === "view") { const v = readView(bytes); return done(v ? wordsOf(v) : "", 1, []); }
  if (kind === "mail") { const m = readMail(bytes), r = htmlRuns(mailHtml(m)), s = setPage(r, { w: 816, h: 1056, top: 64, right: 72, bottom: 0, left: 72 }); return done(mailText(m, (h) => htmlRuns(h).map((q) => q.text).join("\n")), s.pages, s.marks); }
  if (kind === "txt") { const { text } = readText(startOf(bytes, 2 * MOST_TEXT)), s = setPage(text.split("\n").slice(0, 4000).map((l) => ({ text: l.replace(/\t/g, "    "), size: 14, lead: 1.5, letter: 0.602, tone: 150, hanging: 0 }))); return done(text, s.pages, indents(text, s.marks)); }
  if (kind === "html") { const r = htmlRuns(readText(bytes).text), s = setPage(r, { w: 816, h: 1056, top: 24, right: 24, bottom: 0, left: 24 }); return done(r.map((q) => q.text).filter(Boolean).join("\n"), s.pages, s.marks); }
  const plainly = (text: string) => { const s = setPage(text.slice(0, 40_000).split(/\n|\f/).map((l): Run => ({ text: l, size: 16, lead: 1.2 }))); return done(text, Math.max(s.pages, Math.round(text.length / 3000)), s.marks); };
  if (kind === "doc" || kind === "rtf") { const d = kind === "doc" ? readDoc(bytes) : readRtf(bytes), edge = [d.parts[0]?.heads[0], d.parts[0]?.feet[0]].flatMap((h) => (h ? htmlRuns(h) : [])), set = d.parts.map((p) => ({ r: htmlRuns(p.html), sheet: p.sheet })), all = set.map((q) => setPage(q.r, q.sheet)); return done([...set.flatMap((q) => q.r), ...[...d.notes.values()].flatMap(htmlRuns), ...edge].map((q) => q.text).filter(Boolean).join("\n"), all.reduce((n, q) => n + q.pages, 0), all[0]?.marks ?? []); }
  if (kind === "iwork") {
    const w = await readIwork(bytes), s = w.html ? setPage(htmlRuns(w.html)) : null;
    // It brings its own small picture, which beats anything drawn here.
    return { ...done(w.text, s ? s.pages + (w.picture && s.pages > 1 ? 1 : 0) : 1, s?.marks ?? []), ...(w.small && w.small.length < 90_000 ? { look: `data:image/jpeg;base64,${base64(w.small)}` } : {}) };
  }
  if (kind === "epub") return book(new Zip(bytes), done);
  if (kind === "odt" || (kind === "slides" && /^(f?od|ot)[pg]$/.test(extOf(path)))) {
    const zip = isZip(bytes) ? new Zip(bytes) : null, x = zip ? await zip.text("content.xml") : readText(bytes).text;
    if (kind === "odt") {
      // What stands at the top and the foot of the first page belongs to it.
      const styles = zip ? await zip.text("styles.xml") : x, look = /<text:[ph]\b[^>]*?text:style-name="([^"]*)"/.exec(x.slice(x.indexOf("<office:body")))?.[1] ?? "", named = [...x.matchAll(/<style:style\b[^>]*>/g)].find((m) => m[0].includes(`style:name="${look}"`))?.[0], name = /style:master-page-name="([^"]+)"/.exec(named ?? "")?.[1] ?? "Standard", all = [...styles.matchAll(/<style:master-page\b([^>]*)>([\s\S]*?)<\/style:master-page>/g)], master = (all.find((m) => m[1]!.includes(`style:name="${name}"`)) ?? all[0])?.[2] ?? "", edge = ["header", "footer"].flatMap((n) => openText(new RegExp(`<style:${n}(-first)?(?=[\\s>])[^>]*>([\\s\\S]*?)</style:${n}(-first)?>`).exec(master)?.[2] ?? ""));
      return plainly([...openText(x), ...edge].join("\n"));
    }
    return openSlides(x, zip ? await zip.text("styles.xml") : x, done);
  }
  if (kind === "slides") {
    if (!isOle(bytes)) return slides(new Zip(bytes), done);
    const d = readPpt(bytes), k = Math.min(SKETCH_W / d.w, (SKETCH_H - 9) / 2 / d.h), left = (SKETCH_W - d.w * k) / 2, marks: Mark[] = [];
    d.slides.slice(0, 2).forEach((s, n) => { const top = n * (d.h * k + 3); marks.push({ x: left, y: top + d.h * k, w: d.w * k, h: 1, tone: 214 }); for (const x of s.shapes) { if (x.picture !== undefined) marks.push({ x: left + x.x * k, y: top + x.y * k, w: x.w * k, h: (x.h * k) / 0.62, tone: 186 }); x.paras.slice(0, 12).forEach((p, i) => { const high = x.kind === "title" ? 3.4 : 2.2, t = p.runs.reduce((q, r) => q + r.text.length, 0); if (t) marks.push({ x: left + x.x * k + 1, y: top + x.y * k + 1 + i * high * 1.5, w: Math.min(x.w * k - 2, t * high * 0.42), h: high, tone: x.kind === "title" ? 96 : 150 }); }); } });
    return done(pptText(d).join("\n"), Math.ceil(d.slides.length / 2), marks);
  }
  if (kind === "sheet") {
    const csv = /^(csv|tsv)$/.test(extOf(path)) ? readText(startOf(bytes, 4 * MB)).text : null, zip = csv === null && isZip(bytes) ? new Zip(bytes) : null, t = csv !== null ? readCsv(csv) : await readTables(path, bytes), rows = () => t.map((q) => [q.name, ...q.rows.map((r) => r.cells.map((c) => c?.text ?? "").filter(Boolean).join("\t")), ...(q.art ?? []).flatMap((a) => [a.text ?? "", ...(a.chart ? tags(a.chart, "t").map(unescape) : [])]).filter(Boolean)].join("\n")).join("\n");
    // Rows that don't fit on the wall can still be found.
    const text = csv !== null && t[0]?.more ? csv : rows() + (zip && t.some((q) => q.more) ? `\n${tags(await zip.text("xl/sharedStrings.xml"), "t").map(unescape).join("\n")}` : "");
    return done(text, Math.min(60, t.reduce((n, q) => { const k = Math.min(1.1, Math.max(0.42, 736 / (q.widths.reduce((s, w) => s + w, 0) || 100))); return n + Math.max(1, Math.ceil((q.rows.reduce((s, r) => s + r.h, 0) * k) / 940)); }, 0)), grid(t[0]));
  }
  throw new Error(`Nobody here reads .${extOf(path)} files.`);
}

function base64(b: Uint8Array): string { let s = ""; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return s; }

type Done = (text: string, pages: number, marks: Mark[]) => Skim;

async function book(zip: Zip, done: Done): Promise<Skim> {
  const opf = zip.names.find((n) => n.endsWith(".opf")) ?? "", xml = await zip.text(opf), dir = opf.includes("/") ? opf.slice(0, opf.lastIndexOf("/") + 1) : "", items = new Map([...xml.matchAll(/<(?:\w+:)?item\b([^>]*)>/g)].map((m) => [/\bid="([^"]*)"/.exec(m[1]!)?.[1], /\bhref="([^"]*)"/.exec(m[1]!)?.[1]])), runs: Run[] = [];
  let size = 0;
  for (const m of xml.matchAll(/<(?:\w+:)?itemref\b[^>]*\bidref="([^"]*)"/g)) { const h = items.get(m[1]); if (!h || size > MOST_TEXT) continue; const r = htmlRuns(await zip.text(decodeURIComponent(dir + h))); if (r[0]) r[0].turn = true; runs.push(...r); for (const q of r) size += q.text.length; }
  return done(runs.map((r) => r.text).join("\n"), Math.round(size / 2200), setPage(runs.slice(0, 60)).marks);
}

/** Two slides to a page, each with bars where its text is. */
async function slides(zip: Zip, done: Done): Promise<Skim> {
  const names = zip.names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(/\d+/.exec(a.slice(10))![0]) - Number(/\d+/.exec(b.slice(10))![0])), size = /<p:sldSz\b[^>]*?cx="(\d+)"[^>]*?cy="(\d+)"/.exec(await zip.text("ppt/presentation.xml")), W = Number(size?.[1] ?? 12_192_000), H = Number(size?.[2] ?? 6_858_000), k = Math.min(SKETCH_W / W, (SKETCH_H - 9) / 2 / H), left = (SKETCH_W - W * k) / 2, marks: Mark[] = [], all: string[] = [];
  for (const [i, name] of names.entries()) {
    const xml = await zip.text(name), top = i * (H * k + 3);
    let body = 0;
    if (i < 2) marks.push({ x: left, y: top + H * k, w: W * k, h: 1, tone: 214 });
    for (const m of xml.matchAll(/<p:(sp|pic|graphicFrame)(?:\s[^>]*)?>([\s\S]*?)<\/p:\1>/g)) {
      const at = /<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"/.exec(m[2]!), title = /type="(ctrTitle|title)"/.test(m[2]!), lines = [...m[2]!.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map((p) => [...p[1]!.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => unescape(t[1]!)).join("")).filter(Boolean);
      for (const l of lines) all.push(l);
      if (i > 1) continue;
      const [x, y, w, h] = at ? at.slice(1).map(Number) as [number, number, number, number] : title ? [W * 0.08, H * 0.08, W * 0.84, H * 0.16] : [W * 0.08, H * (0.28 + body++ * 0.2), W * 0.84, H * 0.6];
      if (m[1] === "graphicFrame" && lines.length) {
        // A table: a bar for what is in each cell.
        const rows = [...m[2]!.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)].map((r) => [...r[1]!.matchAll(/<a:tc\b[^>]*?(?:\/>|>([\s\S]*?)<\/a:tc>)/g)].map((c) => tags(c[1] ?? "", "t").join("").length));
        rows.slice(0, 14).forEach((r, n) => r.forEach((t, q) => { if (t) marks.push({ x: left + (x + (w * q) / r.length) * k + 1, y: top + (y + (h * (n + 0.25)) / rows.length) * k, w: Math.min((w * k) / r.length - 2, t * 0.92), h: 2, tone: n ? 150 : 96 }); }));
        continue;
      }
      if (m[1] !== "sp") { marks.push({ x: left + x * k, y: top + y * k, w: w * k, h: (h * k) / 0.62, tone: 186 }); continue; }
      lines.slice(0, 12).forEach((t, n) => { const high = title ? 3.4 : 2.2; if ((n + 1) * high * 1.5 < Math.max(h * k, 4)) marks.push({ x: left + x * k + 1, y: top + y * k + 1 + n * high * 1.5, w: Math.min(w * k - 2, t.length * high * 0.42), h: high, tone: title ? 96 : 150 }); });
    }
  }
  // Diagrams and charts keep their words in files of their own.
  for (const n of zip.names) if (/^ppt\/(diagrams\/data|charts\/chart)\d+\.xml$/.test(n)) all.push(...tags(await zip.text(n), "t").map(unescape).filter(Boolean));
  return done(all.join("\n"), Math.ceil(names.length / 2), marks);
}

/** The paragraphs of an OpenDocument file. One can stand inside another, in a box or a note. */
function openText(x: string): string[] {
  const out: string[] = [], open: number[] = [];
  for (const [, end, tag, more, words] of x.replace(/<(office:annotation|text:tracked-changes)(?=[\s>])[\s\S]*?<\/\1>/g, "").matchAll(/<(\/)?text:(p|h|s|tab|line-break)(?=[\s\/>])([^>]*)>|<[^>]*>|([^<]+)/g)) {
    if (words !== undefined) { if (open.length) out[open.at(-1)!] += unescape(words.replace(/\s+/g, " ")); }
    else if (tag === "p" || tag === "h") { if (end) open.pop(); else { out.push(""); if (!more!.endsWith("/")) open.push(out.length - 1); } }
    else if (tag && open.length) out[open.at(-1)!] += " ";
  }
  return out;
}
/** The same for slides and drawings from LibreOffice. A drawing has its page to itself. */
function openSlides(xml: string, shared: string, done: Done): Skim {
  const at = (s: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(s)?.[1], px = (s: string | undefined) => { const m = /^(-?[\d.]+)(cm|mm|in|pt)$/.exec(s ?? ""); return m ? Number(m[1]) * ({ cm: 37.8, mm: 3.78, in: 96, pt: 1.333 } as Record<string, number>)[m[2]!]! : 0; }, named = (tag: string, name: string | undefined) => { for (const m of shared.matchAll(new RegExp(`<style:${tag}(?=\\s)[^>]*>`, "g"))) if (at(m[0], "style:name") === name) return m; return null; };
  const pages = [...xml.matchAll(/<draw:page(?=\s)([^>]*)>([\s\S]*?)<\/draw:page>/g)], layout = named("page-layout", at(named("master-page", at(pages[0]?.[1] ?? "", "draw:master-page-name"))?.[0] ?? "", "style:page-layout-name")), size = /<style:page-layout-properties[^>]*>/.exec(shared.slice(layout?.index ?? 0))?.[0] ?? "", W = px(at(size, "fo:page-width")) || 1058, H = px(at(size, "fo:page-height")) || 794, alone = !/<office:presentation\b/.test(xml), k = Math.min(SKETCH_W / W, (alone ? SKETCH_H : (SKETCH_H - 9) / 2) / H), left = (SKETCH_W - W * k) / 2, marks: Mark[] = [], all: string[] = [];
  for (const [i, page] of pages.entries()) {
    const body = page[2]!.replace(/<presentation:notes\b[\s\S]*?<\/presentation:notes>/, ""), top = i * (H * k + 3);
    all.push(...openText(body).filter(Boolean));
    if (i > (alone ? 0 : 1)) continue;
    if (!alone) marks.push({ x: left, y: top + H * k, w: W * k, h: 1, tone: 214 });
    for (const [, tag, a, inner] of body.matchAll(/<draw:(frame|custom-shape|rect|ellipse)(?=\s)([^>]*)>([\s\S]*?)<\/draw:\1>/g)) {
      const x = left + px(at(a!, "svg:x")) * k, y = top + px(at(a!, "svg:y")) * k, w = px(at(a!, "svg:width")) * k, h = px(at(a!, "svg:height")) * k, title = /presentation:class="title"/.test(a!), lines = openText(inner!).filter(Boolean);
      if (tag === "frame" && !lines.length && /<draw:(image|object)\b/.test(inner!)) { marks.push({ x, y, w, h: h / 0.62, tone: 186 }); continue; }
      lines.slice(0, 12).forEach((t, n) => { const high = title ? 3.4 : 2.2; if ((n + 1) * high * 1.5 < Math.max(h, 4)) marks.push({ x: x + 1, y: y + 1 + n * high * 1.5, w: Math.min(w - 2, t.length * high * 0.42), h: high, tone: title ? 96 : 150 }); });
    }
  }
  return done(all.join("\n"), alone ? pages.length : Math.ceil(pages.length / 2), marks);
}

function grid(t: Table | undefined): Mark[] {
  const out: Mark[] = [];
  if (!t) return out;
  const wide = t.widths.reduce((s, w) => s + w, 0) || 100, k = Math.min(1.1, Math.max(0.42, 736 / wide)) / STEP;
  let y = (t.name ? 70 : 40) / STEP;
  for (const r of t.rows) {
    const h = r.h * k;
    let x = 5;
    if (y + h > SKETCH_H - 5 || out.length > 380) break;
    t.widths.forEach((w, i) => { const c = r.cells[i]; if (c?.fill && c.fill !== "#ffffff") out.push({ x, y, w: w * k * (c.span?.[0] ?? 1), h: h / 0.62, tone: Math.min(236, Math.round(parseInt(c.fill.slice(1, 3), 16) * 0.3 + parseInt(c.fill.slice(3, 5), 16) * 0.59 + parseInt(c.fill.slice(5, 7), 16) * 0.11)) }); else if (c?.text) out.push({ x: x + 0.3, y: y + h * 0.3, w: Math.max(0.6, Math.min(w * k - 0.6, c.text.length * 7 * k)), h: h * 0.7, tone: c.bold ? 96 : 158 }); x += w * k; });
    y += h;
  }
  // Pictures and charts lie on top.
  for (const a of (t.art ?? []).slice(0, 12)) out.push({ x: 5 + a.x * k, y: (t.name ? 70 : 40) / STEP + a.y * k, w: a.w * k, h: (a.h * k) / 0.62, tone: a.text && !a.shapes ? 214 : 186 });
  return out;
}

/** Code is recognised by its shape, so lines keep the space in front of them. */
function indents(text: string, marks: Mark[]): Mark[] {
  if (!/^[ \t]+\S/m.test(text.slice(0, 4000))) return marks;
  const out: Mark[] = [];
  let y = 96 / 8;
  for (const line of text.split("\n").slice(0, 60)) {
    const l = line.replace(/\t/g, "    "), lead = l.length - l.trimStart().length, n = Math.max(1, Math.ceil((l.length * 8.43) / 624));
    if (l.trim()) for (let i = 0; i < n && y < 118; i++) out.push({ x: 12 + (i ? 0 : (lead * 8.43) / 8), y: y + i * 2.625 + 0.5, w: Math.min(78, ((i === n - 1 ? l.length * 8.43 - 624 * i : 624) - (i ? 0 : lead * 8.43)) / 8), h: 1.6, tone: 150 });
    y += n * 2.625;
    if (y > 118) break;
  }
  return out;
}

function markdown(source: string): Run[] {
  const out: Run[] = [];
  let para = "", code = false;
  const flush = () => { if (para) out.push({ text: plain(para), size: 15, lead: 1.53, after: 12 }); para = ""; };
  for (const line of source.replace(/^---\n[\s\S]*?\n---\n/, "").split("\n").slice(0, 6000)) {
    if (/^\s*```/.test(line)) { flush(); code = !code; continue; }
    if (code) { out.push({ text: line, size: 13, lead: 1.6, letter: 0.602, indent: 12 }); continue; }
    const h = /^(#{1,6})\s+(.*)/.exec(line), li = /^(\s*)([-*+]|\d+[.)])\s+(.*)/.exec(line);
    if (h) { flush(); const size = [30, 21, 17, 15][h[1]!.length - 1] ?? 15; out.push({ text: plain(h[2]!), size, bold: true, lead: 1.2, before: out.length ? size * 1.1 : 0, after: size * 0.45 }); }
    else if (li) { flush(); out.push({ text: plain(li[3]!), size: 15, lead: 1.53, indent: 24 + li[1]!.length * 6 }); }
    else if (!line.trim()) flush();
    else para += (para ? " " : "") + line.trim();
  }
  flush();
  return out;
}
const plain = (s: string) => s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/(\*\*|__|[*_`~])/g, "");

const BLOCKS = new Set("address article aside blockquote body br center dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol option p pre section summary table tbody td tfoot th thead title tr ul".split(" "));
/** The text of a web page, block by block. */
export function htmlRuns(source: string): Run[] {
  const out: Run[] = [], clean = source.replace(/<!--[\s\S]*?-->|<(script|style|svg|noscript|template|head)\b[\s\S]*?<\/\1\s*>/gi, " ");
  let text = "", size = 16, bold = false, indent = 0;
  const flush = () => { const t = unescape(text).replace(/\s+/g, " ").trim(); if (t) out.push({ text: t, size, bold, indent, lead: 1.3, after: size * 0.7 }); text = ""; };
  for (const m of clean.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*>|([^<]+)/gi)) {
    if (m[3] !== undefined) { text += m[3]; continue; }
    const tag = m[2]!.toLowerCase();
    if (!BLOCKS.has(tag)) continue;
    flush();
    const h = /^h([1-6])$/.exec(tag);
    if (h) { size = m[1] ? 16 : [32, 24, 19, 16, 14, 13][Number(h[1]) - 1]!; bold = !m[1]; }
    if (tag === "ul" || tag === "ol" || tag === "blockquote") indent = Math.max(0, indent + (m[1] ? -32 : 32));
  }
  flush();
  return out;
}
