// Slides from PowerPoint, today's files and those from before 2007.
import { number } from "../../shared/doc.ts";
import { fontStack } from "../../shared/faces.ts";
import { PAGE_H, PAGE_W } from "../../shared/lattice.ts";
import { type OldDeck, pptText } from "../../shared/ppt.ts";
import { signs } from "../../shared/word.ts";
import type { Zip } from "../../shared/zip.ts";
import { chartSvg } from "./chart.ts";
import { colourOf, hexOf } from "./colours.ts";
import type { Page } from "./flatten.ts";
import { beside, blip, picture } from "./pictures.ts";
import { type Adjust, customPath, drawn, heaped, type Paint, preset, room, type Tip } from "./shapes.ts";
import { all, attr, esc, first, kid, kids, parse } from "./xml.ts";

type Box = { x: number; y: number; w: number; h: number; turn: number; flip: string };
interface Part { name: string; doc: Document; links: Map<string, { to: string; type: string }> }
const PX = 9525;

export async function slidePages(zip: Zip): Promise<Page[]> {
  const parts = new Map<string, Promise<Part>>(), load = (name: string): Promise<Part> => parts.get(name) ?? parts.set(name, (async () => {
    const rels = parse(await zip.text(name.replace(/([^/]+)$/, "_rels/$1.rels")));
    return { name, doc: parse(await zip.text(name)), links: new Map(all(rels, "Relationship").map((r) => [attr(r, "Id") ?? "", { to: beside(name, attr(r, "Target") ?? ""), type: attr(r, "Type")?.split("/").pop() ?? "" }])) };
  })()).get(name)!;
  const deck = await load("ppt/presentation.xml");
  if (!first(deck.doc, "sldId")) throw new Error(first(deck.doc, "parsererror") ? "It may be damaged." : "There are no slides in it.");
  const size = first(deck.doc, "sldSz"), W = (Number(attr(size, "cx")) || 12_192_000) / PX, H = (Number(attr(size, "cy")) || 6_858_000) / PX, sheets: { html: string; text: string }[] = [];
  for (const ref of all(deck.doc, "sldId").slice(0, 300)) {
    let link: { to: string } | undefined;
    for (const a of ref.attributes) if (a.localName === "id" && a.prefix) link = deck.links.get(a.value);
    if (!link) continue;
    const slide = await load(link.to), up = async (p: Part, type: string) => { const l = [...p.links.values()].find((q) => q.type === type); return l ? load(l.to) : null; }, layout = await up(slide, "slideLayout"), master = layout && (await up(layout, "slideMaster")), theme = master && (await up(master, "theme"));
    if (attr(slide.doc.documentElement, "show") === "0") continue;
    sheets.push(await drawSlide(zip, load, slide, layout, master, theme, first(deck.doc, "defaultTextStyle")));
  }
  return handout(W, H, sheets);
}
/** Two to a page, like the ones that are handed out. */
export function handout(W: number, H: number, sheets: { html: string; text: string }[]): Page[] {
  const gap = 24, k = Math.min(PAGE_W / W, (PAGE_H - gap * 3) / 2 / H), left = (PAGE_W - W * k) / 2, out: Page[] = [];
  for (let i = 0; i < sheets.length; i += 2) {
    const two = sheets.slice(i, i + 2);
    out.push({ w: PAGE_W, h: PAGE_H, text: two.map((s) => s.text).join("\n"), html: `<div class="deck leaf">${two.map((s, n) => `<div class="slide" style="left:${left.toFixed(1)}px;top:${((H * k + gap) * n).toFixed(1)}px;width:${W}px;height:${H}px;transform:scale(${k.toFixed(4)})">${s.html}</div>`).join("")}</div>` });
  }
  return out.length ? out : [{ w: PAGE_W, h: PAGE_H, text: "", html: "" }];
}

/** From before 2007. What neither the slide nor its design says gets the look those files usually had. */
export async function oldSlidePages(deck: OldDeck): Promise<Page[]> {
  const said = pptText(deck), W = deck.w / 6, H = deck.h / 6, pictures = new Map<number, string>();
  for (const [i, p] of deck.pictures) { const src = await blip(p); if (src) pictures.set(i, src); }
  const px = (n: number) => `${Math.round((n / 6) * 10) / 10}px`;
  return handout(W, H, deck.slides.map((s, n) => ({ text: said[n]!, html: `<div style="inset:0;background:${s.backPicture !== undefined && pictures.has(s.backPicture) ? `center / 100% 100% url(${pictures.get(s.backPicture)})` : s.back ?? "#fff"}"></div>${s.shapes.map((x) => {
    const src = x.picture !== undefined && pictures.get(x.picture), at = `left:${px(x.x)};top:${px(x.y)};width:${px(Math.max(6, x.w))};height:${px(Math.max(6, x.h))};${x.turn ? `transform:rotate(${x.turn.toFixed(1)}deg);` : ""}`, thick = Math.max(1, (x.line?.wide ?? 0) / 6);
    const words = x.paras.map((p) => {
      const usual = x.kind === "title" ? 44 : x.kind === "body" ? [32, 28, 24, 20, 20][p.level] ?? 20 : 18, mark = (p.bullet ?? x.kind === "body") && p.runs.some((r) => r.text.trim()), big = Math.max(...p.runs.map((r) => r.size ?? usual), 1), left = (p.left ?? (x.kind === "body" || p.bullet ? 216 * (p.level + (mark ? 1 : 0)) : 0)) / 6, first = (p.first ?? (mark ? p.left ? 0 : left * 6 - 168 : left * 6)) / 6, gap = (q: number | undefined, d: number) => (q === undefined ? d : q < 0 ? -q / 6 : ((big * 4) / 3) * (q / 100));
      const letters = (r: (typeof p.runs)[number]) => `font-size:${(((r.size ?? usual) * 4) / 3).toFixed(1)}px;${r.font ? `font-family:${fontStack(r.font).replace(/"/g, "'")};` : ""}${r.bold ? "font-weight:bold;" : ""}${r.italic ? "font-style:italic;" : ""}${r.under ? "text-decoration:underline;" : ""}${r.color ? `color:${r.color};` : ""}${r.up ? `vertical-align:${r.up > 0 ? "super" : "sub"};` : ""}`;
      return `<p style="margin:${gap(p.before, x.kind === "body" ? big * 0.27 : 0).toFixed(1)}px 0 ${gap(p.after, 0).toFixed(1)}px ${left.toFixed(1)}px;text-indent:${mark ? (first - left).toFixed(1) : first > left ? (first - left).toFixed(1) : 0}px;line-height:${(1.2 * (p.lead ?? 1)).toFixed(2)};text-align:${p.align ?? (x.kind === "title" ? "center" : "left")}">${mark ? `<span style="display:inline-block;text-indent:0;min-width:${Math.max(4, left - first).toFixed(1)}px;font-size:${((big * 4) / 3).toFixed(1)}px;color:${p.tint ?? p.runs[0]?.color ?? "inherit"}">${esc(p.mark ?? "•")}</span>` : ""}${p.runs.map((r) => `<span style="${letters(r)}">${esc(r.text).replace(/\u2028/g, "<br>") || "\u200b"}</span>`).join("")}</p>`;
    }).join(""), form = x.form ?? "rect", w = x.w / 6, h = x.h / 6, stay = room(form, w, h), shape = src || !(x.fill || x.line) ? "" : drawn(preset(form, w, h), w, h, { fill: x.fill ?? "", ink: x.line?.color ?? "", thick, heaped: heaped(form) }), frame = src && x.line ? drawn(preset("rect", w, h), w, h, { fill: "", ink: x.line.color, thick }) : "";
    return `<div style="${at}">${shape}${src ? `<img src="${src}" style="width:100%;height:100%">${frame}` : ""}${words ? `<div class="say" style="padding:${[5, 10, 5, 10].map((q, i) => `${(q + stay[i]!).toFixed(1)}px`).join(" ")};justify-content:${{ top: "flex-start", middle: "center", bottom: "flex-end" }[x.stand ?? (x.kind === "title" || (x.kind === "other" && x.fill) ? "middle" : "top")]}">${words}</div>` : ""}</div>`;
  }).join("")}` })));
}

const DASHES: Record<string, number[]> = { dot: [1, 3], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], sysDashDotDot: [3, 1, 1, 1, 1, 1], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3] };
const NUMBERS: Record<string, number> = { arabic: 0, romanUc: 1, romanLc: 2, alphaUc: 3, alphaLc: 4 };

/** Shapes from other programs of Office, like the arrows and diagrams on a spreadsheet, made to fit a box. */
export async function shapesHtml(xml: string, w: number, h: number, theme: Record<string, string>): Promise<string> {
  const doc = parse(xml), usual = parse(`<t xmlns="x"><clrScheme>${Object.entries(theme).map(([k, v]) => `<${k}><srgbClr val="${v}"/></${k}>`).join("")}</clrScheme><usual>${[1, 2, 3].map((n) => `<lvl${n}pPr><defRPr sz="1100"/></lvl${n}pPr>`).join("")}</usual></t>`), part = (d: Document): Part => ({ name: "", doc: d, links: new Map() }), all1 = first(doc, "spTree"), nodes = kids(all1 ?? doc.documentElement).filter((n) => /^(sp|cxnSp|grpSp|AlternateContent)$/.test(n.localName));
  if (!nodes.length) return "";
  const { draw } = painter(null, async () => part(doc), part(doc), null, null, part(usual), first(usual, "usual")), html = (await Promise.all(nodes.map((n) => draw(n, part(doc), true)))).join(""), x = all1 ? null : first(nodes[0], "xfrm"), off = kid(x, "off"), ext = kid(x, "ext"), k = (a: string, size: number) => size / (Number(attr(ext, a)) / PX || size || 1);
  return `<div class="slide" style="left:0;top:0;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;outline:0;overflow:visible"><div style="left:0;top:0;transform-origin:0 0;transform:scale(${ext ? k("cx", w).toFixed(4) : 1},${ext ? k("cy", h).toFixed(4) : 1}) translate(${-(Number(attr(off, "x") ?? 0) / PX)}px,${-(Number(attr(off, "y") ?? 0) / PX)}px)">${html}</div></div>`;
}

/** Everything that draws a slide. What the slide doesn't say, its layout, its master and its theme do. */
function painter(zip: Zip | null, load: (name: string) => Promise<Part>, slide: Part, layout: Part | null, master: Part | null, theme: Part | null, usual: Element | null) {
  const scheme = new Map(kids(first(theme?.doc, "clrScheme")).map((c) => [c.localName, attr(kid(c, "srgbClr"), "val") ?? attr(kid(c, "sysClr"), "lastClr") ?? "000000"])), map = first(master?.doc, "clrMap"), fonts = { "+mj": attr(first(first(theme?.doc, "majorFont"), "latin"), "typeface"), "+mn": attr(first(first(theme?.doc, "minorFont"), "latin"), "typeface") };
  const colour = (n: Element | null | undefined, own = scheme): string | null => colourOf(n, own, map), partOf = (n: Element): Part => [layout, master].find((p) => p?.doc === n.ownerDocument) ?? slide;

  // ── Fills and lines ──
  const fillOf = async (f: Element, from: Part, own = scheme): Promise<string> => {
    if (f.localName === "noFill") return "none";
    if (f.localName === "solidFill") return colour(f, own) ?? "";
    if (f.localName === "gradFill") {
      const stops = all(f, "gs").map((g) => [Number(attr(g, "pos") ?? 0) / 1000, colour(g, own) ?? "transparent"] as const).sort((a, b) => a[0] - b[0]), way = kid(f, "path"), to = kid(way, "fillToRect"), at = (a: string, b: string) => (Number(attr(to, a) ?? 50_000) + 100_000 - Number(attr(to, b) ?? 50_000)) / 2000, list = stops.map(([p, c]) => `${c} ${p}%`).join(",");
      return stops.length < 2 ? stops[0]?.[1] ?? "" : way ? `radial-gradient(farthest-corner at ${at("l", "r")}% ${at("t", "b")}%,${list})` : `linear-gradient(${Number(attr(kid(f, "lin"), "ang") ?? 5_400_000) / 60_000 + 90}deg,${list})`;
    }
    if (f.localName === "blipFill") { const src = await image(f, from); return src ? (kid(f, "tile") ? `0 0 / auto url(${src})` : `center / 100% 100% url(${src})`) : ""; }
    if (f.localName === "pattFill") { const ink = colour(kid(f, "fgClr"), own) ?? "#000", ground = colour(kid(f, "bgClr"), own) ?? "#fff", name = attr(f, "prst") ?? "", share = Number(/^pct(\d+)$/.exec(name)?.[1] ?? 0); return share ? `linear-gradient(color-mix(in srgb,${ink} ${share}%,${ground}) 0 0)` : `repeating-linear-gradient(${/horz/i.test(name) ? 0 : /vert/i.test(name) ? 90 : /up/i.test(name) ? 135 : 45}deg,${ink} 0 1.5px,${ground} 1.5px 6px)`; }
    return "";
  };
  const paint = async (n: Element | null | undefined, from: Part): Promise<string> => { const f = kids(n).find((q) => /Fill$/.test(q.localName)); return f ? fillOf(f, from) : ""; };
  /** A fill of the theme, in the colour that goes with it. */
  const themed = async (ref: Element | null, list: string, from: number): Promise<string> => { const n = Number(attr(ref, "idx") ?? 0), c = n >= from ? colour(ref) : null, way = c && theme ? kids(first(theme.doc, list))[n - from] : null; return c ? (way && way.localName !== "solidFill" && (await fillOf(way, theme!, new Map(scheme).set("phClr", hexOf(c))))) || c : ""; };
  const lineOf = (n: Element, ups: Element[]): Omit<Paint, "fill"> => {
    const own = [n, ...ups].map((q) => kid(kid(q, "spPr"), "ln")).filter((q) => q !== null), ref = first(kid(n, "style"), "lnRef"), idx = Number(attr(ref, "idx") ?? 0), fill = own.flatMap((l) => kids(l)).find((q) => /Fill$/.test(q.localName)), say = (name: string, what = "val") => own.map((l) => attr(kid(l, name), what)).find((v) => v !== null) ?? null;
    const thick = Math.max(0.75, Number(own.map((l) => attr(l, "w")).find((v) => v !== null) ?? attr(kids(first(theme?.doc, "lnStyleLst"))[idx - 1], "w") ?? PX) / PX), dash = DASHES[say("prstDash") ?? ""], tip = (end: string): Tip | null => { const kind = say(end, "type"), big = (q: string) => ({ sm: 2, lg: 5 })[say(end, q) ?? ""] ?? 3; return kind && kind !== "none" ? { kind, size: (big("w") + big("len")) / 2 } : null; };
    return { ink: fill ? (fill.localName === "noFill" ? "" : colour(fill) ?? colour(first(fill, "gs")) ?? "") : idx > 0 ? colour(ref) ?? "" : "", thick, ...(dash ? { dash: dash.map((q) => (q * thick).toFixed(1)).join(" ") } : {}), start: tip("headEnd"), end: tip("tailEnd") };
  };
  const shadowOf = (n: Element): string => { const own = kid(kid(n, "spPr"), "effectLst"), idx = Number(attr(first(kid(n, "style"), "effectRef"), "idx") ?? 0), s = kid(own ?? kid(kids(first(theme?.doc, "effectStyleLst"))[idx - 1], "effectLst"), "outerShdw"), far = Number(attr(s, "dist") ?? 0) / PX, way = (Number(attr(s, "dir") ?? 0) / 60_000) * (Math.PI / 180); return s ? `filter:drop-shadow(${(Math.cos(way) * far).toFixed(1)}px ${(Math.sin(way) * far).toFixed(1)}px ${(Number(attr(s, "blurRad") ?? 0) / PX / 2).toFixed(1)}px ${colour(s) ?? "#0006"});` : ""; };
  const image = async (n: Element, from: Part): Promise<string | null> => { const id = attr(first(n, "blip"), "embed"), to = id && from.links.get(id)?.to; return to && zip ? picture(zip, to) : null; };
  const boxOf = (x: Element | null): Box | null => { const o = kid(x, "off"), e = kid(x, "ext"); return o && e ? { x: Number(attr(o, "x")) / PX, y: Number(attr(o, "y")) / PX, w: Number(attr(e, "cx")) / PX, h: Number(attr(e, "cy")) / PX, turn: Number(attr(x, "rot") ?? 0) / 60_000, flip: `${attr(x, "flipH") === "1" ? " scaleX(-1)" : ""}${attr(x, "flipV") === "1" ? " scaleY(-1)" : ""}` } : null; };
  const xfrm = (s: Element) => first(kid(s, "spPr") ?? kid(s, "grpSpPr") ?? s, "xfrm") ?? kid(s, "xfrm");
  /** The same placeholder on the layout and on the master, which say what the slide leaves out. */
  const above = (s: Element): Element[] => {
    const ph = first(s, "ph"), out: Element[] = [];
    if (!ph) return out;
    const type = attr(ph, "type") ?? "body", idx = attr(ph, "idx");
    for (const p of [layout, master]) { const hit = p && all(p.doc, "sp").filter((q) => { const h = first(q, "ph"); if (!h) return false; const t = attr(h, "type") ?? "body"; return (idx !== null && attr(h, "idx") === idx) || t === type || (/itle/.test(t) && /itle/.test(type)); }).sort((a, b) => Number(attr(first(b, "ph"), "idx") === idx) - Number(attr(first(a, "ph"), "idx") === idx))[0]; if (hit) out.push(hit); }
    return out;
  };
  const text: string[] = [], place = (b: Box, css: string, inner: string) => `<div style="left:${b.x.toFixed(1)}px;top:${b.y.toFixed(1)}px;width:${b.w.toFixed(1)}px;height:${b.h.toFixed(1)}px;${b.turn ? `transform:rotate(${b.turn}deg);` : ""}${css}">${inner}</div>`;

  // ── Words ──
  const words = (body: Element | null, s: Element, ups: Element[], quiet: boolean, stay: number[] = [0, 0, 0, 0], cell?: { colour: string | null; bold: boolean; pad: number[] }): string => {
    if (!body || !all(body, "t").length) return "";
    const type = attr(first(s, "ph"), "type"), styles = first(master?.doc, "txStyles"), base = kid(styles, !first(s, "ph") || /^(dt|ftr|sldNum|hdr)$/.test(type ?? "") ? "otherStyle" : /itle/.test(type ?? "") ? "titleStyle" : "bodyStyle"), lists = [kid(body, "lstStyle"), ...ups.map((u) => kid(kid(u, "txBody"), "lstStyle")), base, usual];
    const props = [kid(body, "bodyPr"), ...ups.map((u) => kid(kid(u, "txBody"), "bodyPr"))], body1 = (name: string) => { for (const p of props) { const v = attr(p, name); if (v !== null) return v; } return null; }, fit = first(props[0], "normAutofit"), shrink = Number(attr(fit, "fontScale") ?? 100_000) / 100_000, tighter = 1 - Number(attr(fit, "lnSpcReduction") ?? 0) / 100_000, inset = (n: string, d: number) => Number(body1(n) ?? d) / PX;
    const counts: number[] = [], styled = cell ? cell.colour : attr(first(kid(s, "style"), "fontRef"), "idx") !== null ? colour(first(kid(s, "style"), "fontRef")) : null, shine = (g: Element | null) => colour(first(g, "gs"));
    let free = "stretch";
    const paras = kids(body, "p").map((p, nth) => {
      const own = kid(p, "pPr"), level = Number(attr(own, "lvl") ?? 0), from = [own, ...lists.map((l) => kid(l, `lvl${level + 1}pPr`))].filter((q) => q !== null), say = (name: string) => { for (const q of from) { const v = attr(q, name); if (v !== null) return v; } return null; }, tell = (name: string) => { for (const q of from) { const v = kid(q, name); if (v) return v; } return null; };
      const run = (r: Element | null, name: string) => { const v = attr(r, name); if (v !== null) return v; for (const q of from.slice(own ? 1 : 0)) { const w = attr(kid(q, "defRPr"), name); if (w !== null) return w; } return null; }, deep = (r: Element | null, name: string) => { const v = kid(r, name); if (v) return v; for (const q of from.slice(own ? 1 : 0)) { const w = kid(kid(q, "defRPr"), name); if (w) return w; } return null; };
      let biggest = 0, tint = "";
      const inner = kids(p).map((r) => {
        if (r.localName === "br") return "<br>";
        if (r.localName !== "r" && r.localName !== "fld") return "";
        const pr = kid(r, "rPr"), t = kid(r, "t")?.textContent ?? "", up = Number(run(pr, "baseline") ?? 0), full = (Number(run(pr, "sz") ?? 1800) / 100) * (4 / 3) * shrink, px = up ? full * 0.66 : full, face = attr(deep(pr, "latin"), "typeface") ?? "+mn-lt", family = face.startsWith("+") ? fonts[face.slice(0, 3) as "+mj"] : face, link = kid(pr, "hlinkClick"), c = colour(kid(pr, "solidFill")) ?? shine(kid(pr, "gradFill")) ?? (link ? colourOf(HLINK, scheme, map) : null) ?? colour(kid(kid(kid(lists[0] ?? null, `lvl${level + 1}pPr`), "defRPr"), "solidFill")) ?? styled ?? colour(deep(pr, "solidFill")) ?? shine(deep(pr, "gradFill")), lit = colour(kid(pr, "highlight")), apart = Number(run(pr, "spc") ?? 0) / 75, line = [((run(pr, "u") ?? "none") !== "none" || link) && "underline", /^(sng|dbl)Strike$/.test(run(pr, "strike") ?? "") && "line-through"].filter(Boolean).join(" ");
        biggest = Math.max(biggest, full); tint ||= c ?? "";
        return `<span style="font-size:${px.toFixed(1)}px;${run(pr, "b") === "1" || (cell?.bold && attr(pr, "b") !== "0") ? "font-weight:bold;" : ""}${run(pr, "i") === "1" ? "font-style:italic;" : ""}${line ? `text-decoration:${line};` : ""}${c ? `color:${c};` : ""}${family ? `font-family:${fontStack(family).replace(/"/g, "'")};` : ""}${run(pr, "cap") === "all" ? "text-transform:uppercase;" : run(pr, "cap") === "small" ? "font-variant:small-caps;" : ""}${up ? `vertical-align:${up > 0 ? "super" : "sub"};line-height:0;` : ""}${apart ? `letter-spacing:${apart.toFixed(2)}px;` : ""}${lit ? `background:${lit};` : ""}">${esc(t)}</span>`;
      }).join(""), plain = kids(p).map((r) => kid(r, "t")?.textContent ?? "").join("");
      if (plain.trim() && !quiet) text.push(plain);
      const px = biggest || (Number(run(kid(p, "endParaRPr"), "sz") ?? 1800) / 100) * (4 / 3) * shrink, order = (q: string) => { const i = from.findIndex((f) => kid(f, q)); return i < 0 ? 99 : i; }, dot = order("buChar"), auto = order("buAutoNum"), none = order("buNone");
      let mark = "";
      if (plain.trim() && none > Math.min(dot, auto)) { if (auto < dot) { const a = tell("buAutoNum"), kind = attr(a, "type") ?? "", n = (counts[level] = counts[level] === undefined ? Number(attr(a, "startAt") ?? 1) : counts[level]! + 1), named = number(n, NUMBERS[/^(arabic|roman[UL]c|alpha[UL]c)/.exec(kind)?.[1] ?? ""] ?? 0); mark = /Both$/.test(kind) ? `(${named})` : /R$/.test(kind) ? `${named})` : /Plain$/.test(kind) ? named : `${named}.`; } else mark = signs(attr(tell("buFont"), "typeface") ?? "", attr(tell("buChar"), "char") ?? "•"); }
      if (auto >= dot || none <= auto) counts.length = Math.min(counts.length, level); else counts.length = level + 1;
      const left = Number(say("marL") ?? 0) / PX, hang = Number(say("indent") ?? 0) / PX, lead = tell("lnSpc"), exact = Number(attr(kid(lead, "spcPts"), "val") ?? 0) / 75, pct = (Number(attr(kid(lead, "spcPct"), "val") ?? 100_000) / 100_000) * tighter, gap = (name: string) => { const g = tell(name); return Number(attr(kid(g, "spcPts"), "val") ?? 0) / 75 + (Number(attr(kid(g, "spcPct"), "val") ?? 0) / 100_000) * px * 1.2; }, align = say("algn"), dotSize = (Number(attr(tell("buSzPct"), "val") ?? 100_000) / 100_000) * px;
      if (align === "ctr") free = "center"; else if (align === "r" && free === "stretch") free = "flex-end";
      return `<p style="margin:${(nth ? gap("spcBef") : 0).toFixed(1)}px 0 ${gap("spcAft").toFixed(1)}px ${left.toFixed(1)}px;text-indent:${plain.trim() ? hang.toFixed(1) : 0}px;line-height:${exact ? `${exact.toFixed(1)}px` : (1.2 * pct).toFixed(2)};${align === "ctr" ? "text-align:center;" : align === "r" ? "text-align:right;" : align === "just" ? "text-align:justify;" : ""}">${mark ? `<span style="display:inline-block;text-indent:0;min-width:${Math.max(0, -hang).toFixed(1)}px;font-size:${dotSize.toFixed(1)}px;${colour(tell("buClr")) ?? tint ? `color:${colour(tell("buClr")) ?? tint};` : ""}">${esc(mark)}</span>` : ""}${inner}${!inner || inner.endsWith("<br>") ? `<span style="font-size:${px.toFixed(1)}px">\u200b</span>` : ""}</p>`;
    }).join(""), anchor = body1("anchor"), vert = body1("vert") ?? "horz", loose = body1("wrap") === "none" && !cell;
    if (cell) return `<div class="in" style="padding:${cell.pad.map((q) => q.toFixed(1)).join("px ")}px">${paras}</div>`;
    return `<div class="say" style="padding:${[["tIns", 45_720], ["rIns", 91_440], ["bIns", 45_720], ["lIns", 91_440]].map(([n, d], i) => `${(inset(n as string, d as number) + stay[i]!).toFixed(1)}px`).join(" ")};justify-content:${anchor === "ctr" ? "center" : anchor === "b" ? "flex-end" : "flex-start"}${loose ? `;white-space:pre;align-items:${free === "stretch" ? "flex-start" : free}` : ""}${vert === "vert270" ? ";writing-mode:vertical-rl;transform:rotate(180deg)" : /^(vert|eaVert|wordArtVert)/.test(vert) ? ";writing-mode:vertical-rl" : ""}">${paras}</div>`;
  };

  // ── Tables ──
  const table = async (n: Element, t: Element, from: Part, b: Box, quiet: boolean): Promise<string> => {
    const pr = kid(t, "tblPr"), on = (q: string) => attr(pr, q) === "1", id = kid(pr, "tableStyleId")?.textContent ?? "", look = id ? all((await load("ppt/tableStyles.xml")).doc, "tblStyle").find((s) => attr(s, "styleId") === id) ?? null : null, usual = !look && id === "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}", tint = `rgb(${scheme.get("accent1")?.match(/../g)?.map((q) => parseInt(q, 16)).join(" ") ?? "77 101 111"})`, rows = kids(t, "tr"), cols = kids(kid(t, "tblGrid"), "gridCol").map((c) => Number(attr(c, "w")) / PX);
    const body = await Promise.all(rows.map(async (r, y) => `<tr style="height:${(Number(attr(r, "h")) / PX).toFixed(1)}px">${(await Promise.all(kids(r, "tc").map(async (c, x) => {
      if (attr(c, "hMerge") === "1" || attr(c, "vMerge") === "1") return "";
      // From the general to the special: the whole table, its stripes, its edges.
      const line = y - (on("firstRow") ? 1 : 0), column = x - (on("firstCol") ? 1 : 0), parts = ["wholeTbl", on("bandRow") && line >= 0 && (line % 2 ? "band2H" : "band1H"), on("bandCol") && column >= 0 && (column % 2 ? "band2V" : "band1V"), on("lastCol") && x === cols.length - 1 && "lastCol", on("firstCol") && !x && "firstCol", on("lastRow") && y === rows.length - 1 && "lastRow", on("firstRow") && !y && "firstRow"].map((q) => (q ? kid(look, q) : null)).filter((q) => q !== null).reverse();
      const own = kid(c, "tcPr"), wide = Number(attr(c, "gridSpan") ?? 1), high = Number(attr(c, "rowSpan") ?? 1), head = usual && on("firstRow") && !y;
      let fill = await paint(own, from);
      for (const p of parts) { if (fill) break; const st = kid(p, "tcStyle"); fill = (await paint(kid(st, "fill"), from)) || (await themed(kid(st, "fillRef"), "fillStyleLst", 1)); }
      if (!fill && usual) fill = head ? tint : `color-mix(in srgb,${tint} ${on("bandRow") && line % 2 === 0 ? 40 : 20}%,white)`;
      const said = parts.map((p) => kid(p, "tcTxStyle")).filter((q) => q !== null), ink = said.map((q) => colour(q)).find(Boolean) ?? (head ? "#fff" : null), bold = head || (said.map((q) => attr(q, "b")).find((q) => q !== null) ?? "") === "on";
      const edge = (side: string, code: string, inner: string, within: boolean): string => { let l = kid(own, code); for (const p of parts) { if (l) break; const q = kid(kid(p, "tcStyle"), "tcBdr"), e = kid(q, within ? inner : side) ?? (within ? kid(q, side) : null); l = kid(e, "ln"); if (!l && kid(e, "lnRef")) { const c1 = colour(kid(e, "lnRef")); if (c1 && Number(attr(kid(e, "lnRef"), "idx") ?? 0)) return `border-${side}:1px solid ${c1};`; } } const c2 = l && !kid(l, "noFill") ? colour(kid(l, "solidFill")) : null; return c2 ? `border-${side}:${Math.max(0.75, Number(attr(l, "w") ?? 12_700) / PX).toFixed(1)}px solid ${c2};` : l || look ? "" : usual ? `border-${side}:1px solid #fff;` : id ? "" : ""; };
      const lines = [edge("left", "lnL", "insideV", x > 0), edge("right", "lnR", "insideV", x + wide < cols.length), edge("top", "lnT", "insideH", y > 0), edge("bottom", "lnB", "insideH", y + high < rows.length)].join(""), pad = [["marT", 45_720], ["marR", 91_440], ["marB", 45_720], ["marL", 91_440]].map(([q, d]) => Number(attr(own, q as string) ?? d) / PX), stand = attr(own, "anchor");
      return `<td${wide > 1 ? ` colspan="${wide}"` : ""}${high > 1 ? ` rowspan="${high}"` : ""} style="${fill && fill !== "none" ? `background:${fill};` : ""}${lines}${stand === "ctr" ? "vertical-align:middle;" : stand === "b" ? "vertical-align:bottom;" : ""}">${words(kid(c, "txBody"), n, [], quiet, undefined, { colour: ink, bold, pad })}</td>`;
    }))).join("")}</tr>`));
    return place(b, "", `<table style="width:${b.w}px"><colgroup>${cols.map((c) => `<col style="width:${c.toFixed(1)}px">`).join("")}</colgroup><tbody>${body.join("")}</tbody></table>`);
  };

  /** Charts, diagrams and things from other programs, which come with a picture of themselves. */
  const framed = async (n: Element, from: Part, b: Box, quiet: boolean): Promise<string> => {
    if (!zip) return "";
    const link = (id: string | null) => (id ? from.links.get(id) : undefined), chart = first(n, "chart"), smart = first(n, "relIds"), inner = first(n, "pic");
    if (chart) { const to = link(attr(chart, "id")); if (to) { const doc = parse(await zip.text(to.to)); if (!quiet) text.push(...all(doc, "t").map((t) => t.textContent ?? "").filter(Boolean)); return chartSvg(doc, b.w, b.h, (q) => colour(q)); } }
    if (smart) {
      const data = link(attr(smart, "dm")), own = data && attr(first(parse(await zip.text(data.to)), "dataModelExt"), "relId"), to = link(own ?? null) ?? [...from.links.values()].find((l) => l.type === "diagramDrawing");
      if (to) { const part = await load(to.to), shapes = kids(first(part.doc, "spTree")); return (await Promise.all(shapes.map((c) => draw(c, part, quiet)))).join(""); }
    }
    if (inner) { const src = await image(inner, from); if (src) return `<img src="${src}" style="width:100%;height:100%">`; }
    // Older files keep that picture in a drawing beside the slide.
    const id = attr(first(n, "oleObj"), "spid"), old = [...from.links.values()].find((l) => l.type === "vmlDrawing");
    if (id && old) { const vml = await zip.text(old.to), at = vml.indexOf(`id="${id}"`), rel = at < 0 ? null : /<v:imagedata\b[^>]*?o:relid="([^"]+)"/.exec(vml.slice(at))?.[1], to = rel && new Map(all(parse(await zip.text(old.to.replace(/([^/]+)$/, "_rels/$1.rels"))), "Relationship").map((r) => [attr(r, "Id"), attr(r, "Target")])).get(rel), src = to && (await picture(zip, beside(old.to, to))); if (src) return `<img src="${src}" style="width:100%;height:100%">`; }
    return `<div style="position:absolute;inset:0;border:1px solid #c6d3d9"></div>`;
  };
  const draw = async (n: Element, from: Part, quiet: boolean): Promise<string> => {
    if (attr(first(n, "cNvPr"), "hidden") === "1") return "";
    if (n.localName === "grpSp") {
      const x = first(kid(n, "grpSpPr"), "xfrm"), b = boxOf(x), co = kid(x, "chOff"), ce = kid(x, "chExt"), inner = (await Promise.all(kids(n).map((c) => draw(c, from, quiet)))).join("");
      if (!b || !co || !ce) return inner;
      const kx = b.w / (Number(attr(ce, "cx")) / PX || b.w || 1), ky = b.h / (Number(attr(ce, "cy")) / PX || b.h || 1);
      return `<div style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;transform:rotate(${b.turn}deg)${b.flip}"><div style="left:0;top:0;transform-origin:0 0;transform:scale(${kx},${ky}) translate(${-Number(attr(co, "x")) / PX}px,${-Number(attr(co, "y")) / PX}px)">${inner}</div></div>`;
    }
    if (n.localName === "AlternateContent") return (await Promise.all(kids(kid(n, "Fallback") ?? kid(n, "Choice")).map((c) => draw(c, from, quiet)))).join("");
    if (!/^(sp|pic|cxnSp|graphicFrame)$/.test(n.localName)) return "";
    const ups = above(n), b = [n, ...ups].map((q) => boxOf(xfrm(q))).find(Boolean);
    if (!b) return "";
    if (n.localName === "graphicFrame") { const t = first(n, "tbl"); return t ? table(n, t, from, b, quiet) : place(b, "", await framed(n, from, b, quiet)); }
    const pr = kid(n, "spPr"), geom = [n, ...ups].map((q) => kid(kid(q, "spPr"), "prstGeom")).find((q) => q !== null) ?? null, own = kid(pr, "custGeom"), name = own ? "" : attr(geom, "prst") ?? "rect", adj: Adjust = (q, d) => { const g = all(geom, "gd").find((e) => attr(e, "name") === q), v = /^val (-?\d+)/.exec(attr(g, "fmla") ?? "")?.[1]; return v ? Number(v) : d; };
    const custom = own ? customPath(own, b.w, b.h) : [], ways = custom.length ? custom : preset(name || "rect", b.w, b.h, adj), line = lineOf(n, ups), plain = !custom.length && /^(rect|)$/.test(name);
    if (n.localName === "pic") {
      const src = await image(n, from), crop = first(kid(n, "blipFill"), "srcRect"), c = (q: string) => Number(attr(crop, q) ?? 0) / 100_000, w = 1 - c("l") - c("r"), h = 1 - c("t") - c("b"), thin = Number(attr(first(kid(n, "blipFill"), "alphaModFix"), "amt") ?? 100_000) / 100_000, ground = await paint(pr, from);
      return src && w > 0.001 && h > 0.001 ? place(b, shadowOf(n), `<div style="inset:0;overflow:hidden;${plain ? "" : `clip-path:path(evenodd,'${ways.filter((q) => !q.bare).map((q) => q.d).join("")}');`}${b.flip ? `transform:${b.flip};` : ""}${thin < 1 ? `opacity:${thin};` : ""}${ground && ground !== "none" ? `background:${ground};` : ""}"><img src="${src}" style="max-width:none;width:${100 / w}%;height:${100 / h}%;margin:${(-c("t") / h) * (b.h / b.w) * 100}% 0 0 ${(-c("l") / w) * 100}%"></div>${line.ink ? drawn(ways, b.w, b.h, { ...line, fill: "" }) : ""}`) : "";
    }
    let fill = await paint(pr, from);
    for (const u of ups) fill ||= await paint(kid(u, "spPr"), partOf(u));
    if (attr(n, "useBgFill") === "1") fill = back; if (!fill && n.localName === "sp") fill = await themed(first(kid(n, "style"), "fillRef"), "fillStyleLst", 1); if (fill === "none") fill = "";
    const said = words(kid(n, "txBody"), n, ups, quiet, own ? undefined : room(name, b.w, b.h, adj));
    if (!fill && !line.ink && !said) return "";
    return place(b, `${shadowOf(n)}${plain && !line.ink && fill ? `background:${fill};` : ""}`, `${plain && !line.ink ? "" : drawn(ways, b.w, b.h, { ...line, fill, flip: b.flip, heaped: heaped(name) })}${said}`);
  };

  let back = "";
  return { draw, paint, themed, colour, text, ground: (c: string) => { back = c; } };
}

async function drawSlide(zip: Zip, load: (name: string) => Promise<Part>, slide: Part, layout: Part | null, master: Part | null, theme: Part | null, usual: Element | null): Promise<{ html: string; text: string }> {
  const { draw, paint, themed, colour, text, ground } = painter(zip, load, slide, layout, master, theme, usual);
  let back = "";
  for (const p of [slide, layout, master]) { if (!p || back) continue; const bg = first(p.doc, "bg"); back = bg ? (await paint(kid(bg, "bgPr"), p)) || (await themed(kid(bg, "bgRef"), "bgFillStyleLst", 1001)) || colour(kid(bg, "bgRef")) || "" : ""; }
  if (!back || back === "none") back = "#fff";
  ground(back);
  let html = `<div style="inset:0;background:${back}"></div>`;
  // What the master and the layout draw themselves, without their empty placeholders.
  const showUp = attr(slide.doc.documentElement, "showMasterSp") !== "0";
  for (const p of [showUp && attr(layout?.doc.documentElement, "showMasterSp") !== "0" ? master : null, showUp ? layout : null]) if (p) for (const n of kids(first(p.doc, "spTree"))) if (!first(n, "ph")) html += await draw(n, p, true);
  for (const n of kids(first(slide.doc, "spTree"))) html += await draw(n, slide, false);
  return { html, text: text.join("\n") };
}
const HLINK = (() => { const d = new DOMParser().parseFromString('<f xmlns="x"><schemeClr val="hlink"/></f>', "application/xml"); return d.documentElement; })();
