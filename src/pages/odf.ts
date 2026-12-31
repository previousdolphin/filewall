// What all OpenDocument files have in common: styles that build on each other, lists, and pictures.
import { number } from "../../shared/doc.ts";
import { odfChart } from "../../shared/odf-chart.ts";
import { escape, FLAT, type Look, PLAIN, signs, type Stand } from "../../shared/word.ts";
import { isZip, Zip } from "../../shared/zip.ts";
import { chartSvg } from "./chart.ts";
import { colourOf } from "./colours.ts";
import { all, attr, esc, kid, kids, parse } from "./xml.ts";

const UNITS: Record<string, number> = { in: 96, cm: 96 / 2.54, mm: 96 / 25.4, pt: 96 / 72, pc: 16, px: 1 };
export const len = (s: string | null | undefined, d = 0): number => { const m = /^(-?[\d.]+)(in|cm|mm|pt|pc|px)$/.exec(s ?? ""); return m ? Number(m[1]) * UNITS[m[2]!]! : d; };
export const line = (s: string | null): string => { const m = /^([\d.]+(?:in|cm|mm|pt|px))\s+(\w+)\s+(#\w{6})/.exec(s ?? ""); return m ? `${Math.max(m[2] === "double" ? 3 : 0.7, len(m[1]!)).toFixed(1)}px ${m[2]} ${m[3]}` : ""; };

/** Only what can be a colour. */
export const tint = (v: string | null | undefined): string => (v && /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(v) ? v : "");

/** A picture that is written into the file itself. It ends up inside of quotes, so nothing may be in it that ends them. */
export const inline = (src: string): string => (/^data:image\/[\w.+-]+[;,][\w.+\/=;,%-]*$/.test(src) ? src : "");

export interface Level { kind: "number" | "bullet"; format: string; before: string; after: string; many: number; start: number; char: string; look: string | null; own: Element | null; left: number; first: number; follow: "tab" | "space" | ""; aligned: boolean }
export type Picture = (zip: Zip, name: string) => Promise<string | null>;

const MATHS = new Set("math mrow mi mn mo ms mtext mspace msup msub msubsup mfrac msqrt mroot mover munder munderover mmultiscripts mprescripts none mtable mtr mtd mstyle mpadded mphantom merror".split(" "));
/** A formula, for the browser to set. Only what belongs in a formula comes along. */
function formula(n: Element): string {
  if (n.localName === "semantics") return n.firstElementChild ? formula(n.firstElementChild) : "";
  if (n.localName === "mfenced") return `<mrow><mo>${esc(attr(n, "open") ?? "(")}</mo>${kids(n).map(formula).join("<mo>,</mo>")}<mo>${esc(attr(n, "close") ?? ")")}</mo></mrow>`;
  const inner = n.children.length ? kids(n).map(formula).join("") : esc(n.textContent ?? "");
  return MATHS.has(n.localName) ? `<${n.localName}${["stretchy", "fence", "mathvariant", "displaystyle", "linethickness", "accent"].map((a) => { const v = attr(n, a); return v && /^[\w.-]+$/.test(v) ? ` ${a}="${v}"` : ""; }).join("")}>${inner}</${n.localName}>` : inner;
}

/** `black` keeps letters black that were made black, for places where black isn't the usual colour. */
export async function openFile(bytes: Uint8Array, picture: Picture, black = false) {
  // It can also come as one long XML file.
  const zip = isZip(bytes) ? new Zip(bytes) : null, whole = zip ? null : parse(new TextDecoder().decode(bytes));
  if (whole && !all(whole, "body")[0]) throw new Error("It isn't a complete file.");
  if (/<manifest:encryption-data/.test((await zip?.text("META-INF/manifest.xml")) ?? "")) throw new Error("It is protected with a password.");
  const doc = whole ?? parse(await zip!.text("content.xml")), shared = whole ?? parse(await zip!.text("styles.xml"));

  // ── Styles ──
  const fonts = new Map<string, string>(), styles = new Map<string, Element>(), usual = new Map<string, Element>(), lists = new Map<string, Map<number, Level>>();
  // Names repeat between the text and the headers, so those that belong to headers are kept apart.
  for (const file of new Set([shared, doc])) for (const f of all(file, "font-face")) fonts.set(attr(f, "name") ?? "", (attr(f, "font-family") ?? "").replace(/^'|'$/g, ""));
  for (const s of all(shared, "default-style")) usual.set(attr(s, "family") ?? "", s);
  for (const [file, head] of [[shared, "h "], [doc, ""]] as const) for (const group of [...all(file, "styles"), ...all(file, "automatic-styles")]) for (const s of kids(group, "style")) styles.set(`${group.localName === "styles" || whole ? "" : head}${attr(s, "family")} ${attr(s, "name")}`, s);
  const find = (family: string, name: string | null, head: boolean) => (name ? (head ? styles.get(`h ${family} ${name}`) : undefined) ?? styles.get(`${family} ${name}`) : undefined);
  /** A style and everything it builds on, the most general first. */
  const chain = (family: string, name: string | null, head: boolean): Element[] => { const out: Element[] = []; for (let s = find(family, name, head), n = 0; s && n < 20; s = find(family, attr(s, "parent-style-name"), head), n++) out.unshift(s); return out; };
  const dress = (l: Look, p: Element | null): Look => {
    if (!p) return l;
    const a = (n: string) => attr(p, n), out = { ...l }, face = a("font-name") ?? a("font-family"), size = a("font-size"), under = a("text-underline-style"), strike = a("text-line-through-style") ?? a("text-line-through-type"), up = a("text-position"), back = a("background-color");
    if (face) out.font = fonts.get(face) ?? face.replace(/^'|'$/g, "");
    if (size) out.size = size.endsWith("%") ? (l.size * parseFloat(size)) / 100 : len(size, l.size);
    if (a("font-weight")) out.bold = /^(bold|[6-9]00)$/.test(a("font-weight")!); if (a("font-style")) out.italic = a("font-style") !== "normal";
    if (under) out.under = under !== "none"; if (strike) out.strike = strike !== "none";
    if (a("color")) out.colour = a("color") === "#000000" && !black ? "" : tint(a("color")); if (a("use-window-font-color") === "true") out.colour = "";
    if (back) out.back = back === "transparent" ? "" : tint(back); if (up) out.up = /^(super|[1-9])/.test(up) ? 1 : /^(sub|-)/.test(up) ? -1 : 0;
    if (a("text-transform")) out.caps = a("text-transform") === "uppercase"; if (a("font-variant")) out.small = a("font-variant") === "small-caps";
    return out;
  };
  const lay = (s: Stand, p: Element | null): Stand => {
    if (!p) return s;
    const a = (n: string) => attr(p, n), out = { ...s }, side = a("text-align"), high = a("line-height"), least = a("line-height-at-least"), four = a("margin"), tabs = kid(p, "tab-stops"), frame = a("border"), back = a("background-color");
    if (side) out.align = side === "end" || side === "right" ? "right" : side === "center" || side === "justify" ? side : "";
    if (four) out.left = out.right = out.before = out.after = len(four);
    if (a("margin-left")) out.left = len(a("margin-left")); if (a("margin-right")) out.right = len(a("margin-right")); if (a("margin-top")) out.before = len(a("margin-top")); if (a("margin-bottom")) out.after = len(a("margin-bottom")); if (a("text-indent")) out.first = len(a("text-indent"));
    if (high) { out.line = high.endsWith("%") ? parseFloat(high) / 100 : 1; out.high = high.endsWith("%") || high === "normal" ? 0 : -len(high); } if (least) out.high = len(least);
    if (a("break-before")) out.turn = a("break-before") === "page"; if (a("keep-with-next")) out.keep = a("keep-with-next") === "always"; if (a("contextual-spacing")) out.tight = a("contextual-spacing") === "true"; if (back) out.back = back === "transparent" ? "" : tint(back);
    if (frame) out.lines = Array(4).fill(line(frame)) as string[]; ["top", "left", "bottom", "right"].forEach((q, i) => { const v = a(`border-${q}`); if (v) out.lines = out.lines.with(i, line(v)); });
    if (tabs) out.tabs = kids(tabs, "tab-stop").map((t) => { const kind = attr(t, "type") ?? "left", lead = attr(t, "leader-style") ?? "none"; return { at: out.left + len(attr(t, "position")), kind: kind === "char" ? "d" : kind[0]!, lead: lead === "none" ? "" : lead === "dotted" ? "." : /dash/.test(lead) ? "-" : "_" }; });
    return out;
  };
  const known = new Map<string, { look: Look; stand: Stand; own: Set<string> }>(), base = usual.get("paragraph"), ground = { look: dress({ ...PLAIN, size: 16 }, kid(base, "text-properties")), stand: lay(FLAT, kid(base, "paragraph-properties")) };
  const styleOf = (name: string | null, head: boolean) => {
    const key = `${head} ${name}`, have = known.get(key);
    if (have) return have;
    const own = new Set<string>();
    let { look, stand } = ground, n = 0;
    for (const s of chain("paragraph", name, head)) { const p = kid(s, "paragraph-properties"); look = dress(look, kid(s, "text-properties")); stand = lay(stand, p); n = known.size + 1; for (const q of p?.attributes ?? []) own.add(q.localName); }
    const made = { look, stand: { ...stand, style: n }, own };
    known.set(key, made);
    return made;
  };
  for (const file of new Set([shared, doc])) for (const l of [...all(file, "list-style"), ...all(file, "outline-style")]) {
    const levels = new Map<number, Level>();
    for (const q of kids(l)) { if (!(Number(attr(q, "level")) <= 20)) continue; const p = kid(q, "list-level-properties"), near = kid(p, "list-level-label-alignment"), before = len(attr(p, "space-before")), wide = len(attr(p, "min-label-width")), follow = attr(near, "label-followed-by"); levels.set(Number(attr(q, "level")), { kind: q.localName.endsWith("bullet") ? "bullet" : "number", format: attr(q, "num-format") ?? "", before: attr(q, "num-prefix") ?? "", after: attr(q, "num-suffix") ?? "", many: Math.max(1, Math.min(10, Number(attr(q, "display-levels") ?? 1) || 1)), start: Number(attr(q, "start-value") ?? 1), char: attr(q, "bullet-char") ?? "•", look: attr(q, "style-name"), own: kid(q, "text-properties"), left: near ? len(attr(near, "margin-left")) : before + wide, first: near ? len(attr(near, "text-indent")) : -wide, follow: near ? (follow === "space" ? "space" : follow === "nothing" ? "" : "tab") : wide > 0 ? "tab" : "space", aligned: !!near }); }
    lists.set(l.localName === "outline-style" ? "outline" : attr(l, "name") ?? "", levels);
  }
  const KINDS: Record<string, number> = { "1": 0, I: 1, i: 2, A: 3, a: 4 };
  const label = (levels: Map<number, Level> | undefined, deep: number, now: number[], from: number | null, look: Look, head: boolean): Stand["mark"] => {
    const l = levels?.get(deep);
    if (!l) return undefined;
    let own = look;
    for (const s of chain("text", l.look, head)) own = dress(own, kid(s, "text-properties")); own = dress(own, l.own);
    if (l.kind === "bullet") { const text = signs(own.font, l.char); return { html: escape(text), look: { ...own, font: text === l.char && !/^(symbol|.*dings|opensymbol|starsymbol)/i.test(own.font) ? own.font : look.font, under: false }, follow: l.follow }; }
    for (let i = 1; i < deep; i++) now[i] ??= levels!.get(i)?.start ?? 1;
    now[deep] = from ?? (now[deep] === undefined ? l.start : now[deep]! + 1); now.length = deep + 1;
    if (!l.format && !l.before && !l.after) return undefined;
    const text = Array.from({ length: l.many }, (_, i) => deep - l.many + 1 + i).filter((i) => i > 0).map((i) => (l.format ? number(now[i] ?? 1, KINDS[levels!.get(i)?.format || l.format] ?? 0) : "")).filter(Boolean).join(".");
    return text || l.before || l.after ? { html: escape(`${l.before}${text}${l.after}`), look: { ...own, under: false }, follow: l.follow } : undefined;
  };

  // ── Pictures ──
  const pictures = new Map<string, string | null>();
  for (const file of new Set([shared, doc])) for (const i of all(file, "image")) { const href = attr(i, "href")?.replace(/^\.\//, ""), inside = kid(i, "binary-data")?.textContent?.replace(/\s+/g, ""); if (zip && href && !pictures.has(href)) pictures.set(href, await picture(zip, href)); else if (inside) i.setAttribute("href", `data:image/${inside.startsWith("iVBOR") ? "png" : inside.startsWith("/9j/") ? "jpeg" : inside.startsWith("R0lG") ? "gif" : "svg+xml"};base64,${inside}`); }
  const srcOf = (n: Element): string => { for (const i of kids(n, "image")) { const href = attr(i, "href") ?? ""; if (href.startsWith("data:")) return inline(href); const p = pictures.get(href.replace(/^\.\//, "")); if (p) return p; } return ""; };
  // Charts and formulas are small documents of their own.
  const objects = new Map<string, Document | string>();
  if (zip) for (const file of new Set([shared, doc])) for (const o of all(file, "object")) { const name = (attr(o, "href") ?? "").replace(/^\.\//, "").replace(/\/$/, ""); if (!name || objects.has(name)) continue; const xml = await zip.text(`${name}/content.xml`); if (/<(?:\w+:)?math\b/.test(xml.slice(0, 600))) objects.set(name, formula(parse(xml).documentElement)); else if (/<chart:chart\b/.test(xml)) { const c = odfChart(xml); if (c) objects.set(name, parse(c)); } }
  /** What such a small document shows. */
  const objectOf = (frame: Element, w: number, h: number): string => {
    const o = objects.get((attr(kid(frame, "object"), "href") ?? "").replace(/^\.\//, "").replace(/\/$/, ""));
    if (!o) return "";
    if (typeof o === "string") return `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;white-space:nowrap">${o}</div>`;
    const ground = kid(o.documentElement, "spPr"), svg = chartSvg(o, w, h, (n) => colourOf(n, new Map(), null));
    return svg ? `<div style="position:absolute;inset:0;background:${kid(ground, "noFill") ? "transparent" : colourOf(kid(ground, "solidFill"), new Map(), null) ?? "#fff"}">${svg}</div>` : "";
  };
  return { zip, doc, shared, usual, chain, dress, lay, styleOf, lists, label, srcOf, objectOf };
}
