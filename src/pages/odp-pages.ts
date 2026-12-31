// Slides and drawings from LibreOffice and others.
import { type Bit, bit, Composer, escape, FLAT, type Look, PLAIN, signs, type Stand, TAB } from "../../shared/word.ts";
import type { Page } from "./flatten.ts";
import { inline, len, line, openFile, type Picture, tint } from "./odf.ts";
import { mean } from "./pictures.ts";
import { drawn, openShape, type Paint, scaled, type Stroke, type Tip } from "./shapes.ts";
import { handout } from "./slide-pages.ts";
import { all, attr, kid, kids } from "./xml.ts";

type Say = (name: string) => string | null;
const angle = (v: string | null): number => { const n = parseFloat(v ?? "0") || 0; return !v || /^-?[\d.]+$/.test(v) ? n / 10 : /grad$/.test(v) ? n * 0.9 : /rad$/.test(v) ? (n * 180) / Math.PI : n; };
const share = (v: string | null, d: number): number => (v && v.endsWith("%") ? parseFloat(v) / 100 : d), part = (v: string | null, of: number): number => (v?.endsWith("%") ? (of * parseFloat(v)) / 100 : len(v));
const veiled = (c: string, much: number): string => (much < 1 ? `color-mix(in srgb,${c} ${(much * 100).toFixed(0)}%,transparent)` : c);

export async function odpPages(bytes: Uint8Array, picture: Picture): Promise<Page[]> {
  const { zip, doc, shared, usual, chain, dress, lay, lists, label, srcOf, objectOf } = await openFile(bytes, picture, true), body = all(doc, "body")[0], paper = kid(body, "drawing"), show = kid(body, "presentation"), pages = kids(show ?? paper, "page").slice(0, 300);
  if (!pages.length) throw new Error(all(doc, "parsererror").length ? "It may be damaged." : "There are no pages in it.");
  const masters = new Map(all(shared, "master-page").map((m) => [attr(m, "name") ?? "", m])), layouts = new Map(all(shared, "page-layout").map((l) => [attr(l, "name") ?? "", kid(l, "page-layout-properties")])), hidden = new Set(all(kid(all(shared, "master-styles")[0], "layer-set"), "layer").filter((l) => /^(none|printer)$/.test(attr(l, "display") ?? "")).map((l) => attr(l, "name")));
  const named = new Map<string, Element>(), images = new Map<string, string>();
  for (const what of ["gradient", "opacity", "fill-image", "hatch", "stroke-dash", "marker", "footer-decl", "header-decl", "date-time-decl"]) for (const file of new Set([shared, doc])) for (const g of all(file, what)) named.set(`${what} ${attr(g, "name")}`, g);
  for (const g of all(shared, "fill-image")) { const href = attr(g, "href")?.replace(/^\.\//, ""), inside = kid(g, "binary-data")?.textContent?.replace(/\s+/g, ""), src = zip && href ? await picture(zip, href) : inside ? inline(`data:image/${inside.startsWith("iVBOR") ? "png" : "jpeg"};base64,${inside}`) : null; if (src) images.set(attr(g, "name") ?? "", src); }

  // ── Fills and lines ──
  const gradient = (g: Element, w: number, h: number, colour: (end: "start" | "end") => string): string => {
    const kind = attr(g, "style") ?? "linear", turn = 180 - angle(attr(g, "angle")), edge = share(attr(g, "border"), 0) * 100, own = kids(g, "gradient-stop").map((s): [number, string] => [Number(attr(s, "offset") ?? 0) * 100, tint(attr(s, "color-value")) || "#000"]), stops: [number, string][] = own.length > 1 ? own : [[0, colour("start")], [100, colour("end")]];
    const list = (l: [number, string][]) => l.map(([p, c]) => `${c} ${p.toFixed(1)}%`).join(","), pushed = stops.map(([p, c]): [number, string] => [edge + (p * (100 - edge)) / 100, c]);
    if (kind === "linear") return `linear-gradient(${turn}deg,${list(pushed)})`;
    if (kind === "axial") return `linear-gradient(${turn}deg,${list([...pushed.map(([p, c]): [number, string] => [p / 2, c]), ...pushed.map(([p, c]): [number, string] => [100 - p / 2, c]).reverse()])})`;
    // These go from the outside in.
    const [x, y] = kind === "ellipsoid" ? [w * Math.SQRT1_2, h * Math.SQRT1_2] : kind === "rectangular" || kind === "square" ? [w * 0.6, h * 0.6] : [Math.hypot(w, h) / 2, Math.hypot(w, h) / 2];
    return `radial-gradient(${x.toFixed(1)}px ${y.toFixed(1)}px at ${share(attr(g, "cx"), 0.5) * 100}% ${share(attr(g, "cy"), 0.5) * 100}%,${list(pushed.map(([p, c]): [number, string] => [100 - p, c]).reverse())})`;
  };
  const fillOf = (a: Say, w: number, h: number, usually: string): { fill: string; veil?: string } => {
    const kind = a("fill") ?? usually, thin = share(a("opacity"), 1), over = named.get(`opacity ${a("opacity-name")}`), veil = over ? { veil: `mask-image:${gradient(over, w, h, (e) => `rgb(0 0 0 / ${share(attr(over, e), 1)})`)};` } : {}, dim = (c: string, much: number) => (much < 1 ? `color-mix(in srgb,${c} ${(much * 100).toFixed(0)}%,#000)` : c);
    if (kind === "solid") return { fill: veiled(tint(a("fill-color")) || "#729fcf", thin), ...veil };
    if (kind === "gradient") { const g = named.get(`gradient ${a("fill-gradient-name")}`); return g ? { fill: gradient(g, w, h, (e) => veiled(dim(tint(attr(g, `${e}-color`)) || "#000", share(attr(g, `${e}-intensity`), 1)), thin)), ...veil } : { fill: "" }; }
    if (kind === "bitmap") {
      const src = images.get(a("fill-image-name") ?? ""), how = a("repeat") ?? "repeat", wide = part(a("fill-image-width"), w), high = part(a("fill-image-height"), h), point = /^(top|bottom|left|right|center)(-(left|right))?$/.test(a("fill-image-ref-point") ?? "") ? a("fill-image-ref-point")!.replace("-", " ") : "center";
      return src ? { fill: `${how === "stretch" ? "center" : point} / ${how === "stretch" ? "100% 100%" : wide && high ? `${wide.toFixed(1)}px ${high.toFixed(1)}px` : "auto"} ${how === "no-repeat" ? "no-repeat " : ""}url(${src})`, veil: `${veil.veil ?? ""}${thin < 1 ? `opacity:${thin};` : ""}` } : { fill: "" };
    }
    if (kind === "hatch") { const g = named.get(`hatch ${a("fill-hatch-name")}`), far = Math.max(2, len(attr(g, "distance"))), ink = tint(attr(g, "color")) || "#000", turn = angle(attr(g, "rotation")), ground = a("fill-hatch-solid") === "true" ? tint(a("fill-color")) || "#fff" : "transparent", way = (d: number, under: string) => `repeating-linear-gradient(${d}deg,${ink} 0 0.75px,${under} 0.75px ${far.toFixed(1)}px)`; return g ? { fill: attr(g, "style") === "single" ? way(-turn, ground) : `${way(-turn, "transparent")},${way(90 - turn, ground)}` } : { fill: "" }; }
    return { fill: "" };
  };
  /** Letters without a colour of their own turn white on it. */
  const dark = async (a: Say): Promise<boolean | null> => {
    const kind = a("fill"), rgb = (c: string | null) => (/^#\w{6}$/.test(c ?? "") ? [1, 3, 5].map((i) => parseInt(c!.slice(i, i + 2), 16)) : null), g = kind === "gradient" ? named.get(`gradient ${a("fill-gradient-name")}`) : null, two = g ? [rgb(attr(g, "start-color")), rgb(attr(g, "end-color"))] : [], src = kind === "bitmap" ? images.get(a("fill-image-name") ?? "") : null, c = kind === "solid" ? rgb(a("fill-color")) : src ? await mean(src) : two[0] && two[1] ? two[0].map((q, i) => (q + two[1]![i]!) / 2) : null;
    return c ? c[0]! * 0.3 + c[1]! * 0.59 + c[2]! * 0.11 <= 62 : null;
  };
  const lineOf = (a: Say, usually: string): Omit<Paint, "fill"> => {
    const kind = a("stroke") ?? usually, thick = Math.max(0.75, len(a("stroke-width"))), dash = kind === "dash" ? named.get(`stroke-dash ${a("stroke-dash")}`) : undefined, gap = part(attr(dash, "distance"), thick) || thick, dots = (n: string) => Array.from({ length: Math.min(8, Number(attr(dash, `dots${n}`) ?? 0)) }, () => `${(part(attr(dash, `dots${n}-length`), thick) || thick).toFixed(1)} ${gap.toFixed(1)}`);
    const tip = (end: string): Tip | null => { const name = a(`marker-${end}`), wide = len(a(`marker-${end}-width`)) || 11; return name && named.has(`marker ${name}`) ? { kind: /circle|oval/i.test(name) ? "oval" : /diamond|square_20_45/i.test(name) ? "diamond" : /concave|stealth/i.test(name) ? "stealth" : /line|open/i.test(name) ? "arrow" : "triangle", size: wide / Math.max(thick, 2.67) } : null; };
    return { ink: kind === "none" ? "" : veiled(tint(a("stroke-color")) || "#000", share(a("stroke-opacity"), 1)), thick, ...(dash ? { dash: [...dots("1"), ...dots("2")].join(" ") } : {}), start: tip("start"), end: tip("end") };
  };
  const shadowOf = (a: Say): string => (a("shadow") === "visible" ? `filter:drop-shadow(${len(a("shadow-offset-x")).toFixed(1)}px ${len(a("shadow-offset-y")).toFixed(1)}px ${(len(a("shadow-blur")) / 2).toFixed(1)}px ${veiled(tint(a("shadow-color")) || "#808080", share(a("shadow-opacity"), 1))});` : "");

  // ── Words ──
  interface Way { head: boolean; page: number; own: Element[]; outline: string; /** The style that all its paragraphs start from. */ usual: string | null; /** How an empty line looks. */ blank?: Look; decl: (what: string) => string }
  const words = (n: Element, look: Look, to: Bit[], way: Way): void => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { const t = (c.nodeValue ?? "").replace(/[\t\n\r ]+/g, " "); if (t) to.push(bit(signs(look.font, t), look)); continue; }
      if (c.nodeType !== 1) continue;
      const e = c as Element, put = (html: string, m = 1) => to.push({ html, look, n: m });
      switch (e.localName) {
        case "span": case "a": { let l = look; for (const s of chain("text", attr(e, "style-name"), way.head)) l = dress(l, kid(s, "text-properties")); if (e.localName === "a") l = { ...l, under: true }; way.blank = l; words(e, l, to, way); break; }
        case "s": { const m = Math.max(1, Math.min(400, Number(attr(e, "c") ?? 1) || 1)); put(m > 1 ? "\u00a0".repeat(m - 1) + " " : " ", m); break; }
        case "tab": put("\u2003"); break; case "line-break": put("<br>", 0); break; case "page-number": put(String(way.page)); break; case "page-count": put(String(pages.length)); break;
        case "footer": case "header": case "date-time": put(escape(way.decl(e.localName))); break; case "annotation": break;
        default: words(e, look, to, way);
      }
    }
  };
  /** Everything a shape says. Its paragraphs build on its own style, and in an outline on the style of their level. */
  const said = (box: Element, way: Way): string => {
    let begun = false;
    const out = new Composer(), start = (level: number): { look: Look; stand: Stand } => {
      const deeper = way.outline && level > 1 ? chain("presentation", way.outline.replace(/\d$/, String(Math.min(9, level))), way.head) : [], from = [usual.get("graphic") ?? null, ...way.own.filter((s) => !deeper.length || attr(s, "name") !== way.outline), ...deeper, ...chain("paragraph", way.usual, way.head)];
      return from.reduce((l, s) => ({ look: dress(l.look, kid(s, "text-properties")), stand: lay(l.stand, kid(s, "paragraph-properties")) }), { look: { ...PLAIN, size: 24 } as Look, stand: FLAT as Stand });
    };
    const para = (e: Element, level: number, name: string, now: number[], first: boolean, from: number | null): void => {
      let { look, stand } = start(level);
      const styles = chain("paragraph", attr(e, "style-name"), way.head), levels = lists.get(name), l = level ? levels?.get(level) : undefined, bits: Bit[] = [];
      for (const s of styles) { look = dress(look, kid(s, "text-properties")); stand = lay(stand, kid(s, "paragraph-properties")); }
      way.blank = look; words(e, look, bits, way); if (!bits.length) look = way.blank;
      if (l) { const own = styles.some((s) => attr(kid(s, "paragraph-properties"), "margin-left") !== null), mark = first && bits.some((b) => b.n) ? label(levels, level, now, from, { ...look, size: (bits.find((b) => b.n)?.look ?? look).size }, way.head) : undefined; stand = { ...stand, left: own && stand.left ? stand.left : l.left, first: own && stand.first ? stand.first : l.first, ...(mark ? { mark: { ...mark, follow: mark.follow || "tab" } } : {}) }; if (!mark && !first) stand.first = 0; }
      out.para(bits, { ...stand, turn: false, keep: false, lines: FLAT.lines, ...(begun ? {} : { before: 0 }) }, look); begun = true;
    };
    const listing = (e: Element, level: number, name: string, now: number[]): void => {
      const own = attr(e, "style-name") ?? name;
      for (const item of kids(e)) { let first = item.localName === "list-item", from = attr(item, "start-value") ? Number(attr(item, "start-value")) : null; for (const c of kids(item)) if (c.localName === "list") listing(c, level + 1, own, now); else if (c.localName === "p" || c.localName === "h") { para(c, level, own, now, first, from); first = false; from = null; } }
    };
    // A level keeps counting when a list is only interrupted by a paragraph of the same shape.
    for (const c of kids(box)) if (c.localName === "p" || c.localName === "h") para(c, 0, "", [], false, null); else if (c.localName === "list") listing(c, 1, way.outline, []);
    return out.take().replaceAll(TAB, "\u2003");
  };
  /** Makes the letters smaller when there are too many of them for the box. */
  const fitted = async (html: string, w: number, h: number): Promise<number> => {
    const box = document.createElement("div");
    box.className = "slide"; box.style.cssText = `position:fixed;left:-9999px;top:0;width:${w}px;visibility:hidden;overflow:visible`; box.innerHTML = `<div class="say" style="position:static">${html}</div>`;
    document.body.append(box);
    let k = 1;
    try { const say = box.firstElementChild as HTMLElement; for (let n = 0; n < 5; n++) { const high = say.scrollHeight * k; if (high <= h + 1) break; k *= Math.max(0.6, Math.min(0.97, Math.sqrt(h / high))); say.style.width = `${w / k}px`; } } finally { box.remove(); }
    return Math.max(0.25, k);
  };

  // ── Shapes ──
  interface Spot { head: boolean; page: number; decl: (what: string) => string; quiet: boolean; /** On a dark page. */ dark: boolean }
  const text: string[] = [];
  let shapes = 0;
  /** Where it is: at a place, or turned and pushed there, the last push last. */
  const where = (e: Element): string => {
    const t = attr(e, "transform");
    if (!t) return `left:${len(attr(e, "x")).toFixed(1)}px;top:${len(attr(e, "y")).toFixed(1)}px;`;
    const steps = [...t.slice(0, 4000).matchAll(/(rotate|translate|scale|skewX|skewY|matrix)\s*\(([^)]*)\)/g)].map(([, op, v]) => { const n = v!.trim().split(/[\s,]+/); return op === "rotate" ? `rotate(${(-Number(n[0])).toFixed(5)}rad)` : op === "translate" ? `translate(${len(n[0]).toFixed(1)}px,${len(n[1] ?? "0cm").toFixed(1)}px)` : op === "scale" ? `scale(${Number(n[0])},${Number(n[1] ?? n[0])})` : op === "matrix" ? `matrix(${n.slice(0, 4).map(Number).join(",")},${len(n[4])},${len(n[5])})` : `${op}(${(-Number(n[0])).toFixed(5)}rad)`; });
    return `left:0;top:0;transform-origin:0 0;transform:${steps.reverse().join(" ")};`;
  };
  const shape = async (e: Element, way: Spot): Promise<string> => {
    // What is on a master is drawn again for every page.
    if (++shapes > 300_000) throw new Error("It is too big to show.");
    if (hidden.has(attr(e, "layer")) || (attr(e, "placeholder") === "true" && (way.quiet || !e.textContent?.trim()))) return "";
    if (e.localName === "g" || e.localName === "a") return (await Promise.all(kids(e).map((c) => shape(c, way)))).join("");
    if (!/^(frame|custom-shape|rect|ellipse|circle|line|connector|path|polygon|polyline|regular-polygon|caption|measure)$/.test(e.localName)) return "";
    const shown = e.getAttribute("presentation:style-name"), mine = chain(shown ? "presentation" : "graphic", shown ?? e.getAttribute("draw:style-name") ?? attr(e, "style-name"), way.head), own = [...(shown || mine.some((s) => attr(s, "name") === "standard") ? [] : chain("graphic", "standard", false)), ...mine], props = [usual.get("graphic") ?? null, ...own].map((s) => kid(s, "graphic-properties")).filter((p) => p !== null).reverse(), a: Say = (n) => { for (const p of props) { const v = attr(p, n); if (v !== null) return v; } return null; };
    const frame = e.localName === "frame", box = kid(e, "text-box"), two = /^(line|connector|measure)$/.test(e.localName), [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((n) => len(attr(e, n))) as [number, number, number, number];
    let w = two ? Math.abs(x2 - x1) : len(attr(e, "width")) || len(attr(box, "min-width")), h = two ? Math.abs(y2 - y1) : len(attr(e, "height")) || len(attr(box, "min-height")), ways: Stroke[] = [], stay = [0, 0, 0, 0], at = two && !attr(e, "transform") ? `left:${Math.min(x1, x2).toFixed(1)}px;top:${Math.min(y1, y2).toFixed(1)}px;` : where(e), flip = "";
    const view = (attr(e, "viewBox") ?? "").split(/\s+/).map(Number), geom = kid(e, "enhanced-geometry"), d = attr(e, "d");
    if (e.localName === "circle" && !w) w = h = len(attr(e, "r")) * 2;
    if (geom) { const o = openShape(geom, w, h); ways = o.ways; stay = o.stay; flip = `${attr(geom, "mirror-horizontal") === "true" ? " scaleX(-1)" : ""}${attr(geom, "mirror-vertical") === "true" ? " scaleY(-1)" : ""}`; }
    else if (e.localName === "connector" && d) { at = "left:0;top:0;"; w = h = 1; ways = [{ d: scaled(d, 96 / 2540, 96 / 2540), bare: true }]; }
    else if (two) ways = [{ d: `M${(x1 < x2 ? 0 : w).toFixed(1)} ${(y1 < y2 ? 0 : h).toFixed(1)}L${(x1 < x2 ? w : 0).toFixed(1)} ${(y1 < y2 ? h : 0).toFixed(1)}`, bare: true }];
    else if (d && view[2]) ways = [{ d: scaled(d, w / view[2], h / (view[3] || 1)) }];
    else if (attr(e, "points") && view[2]) ways = [{ d: scaled(`M${attr(e, "points")!.trim().split(/\s+/).join("L")}${e.localName === "polygon" ? "Z" : ""}`, w / view[2], h / (view[3] || 1)), ...(e.localName === "polyline" ? { bare: true } : {}) }];
    else if (e.localName === "ellipse" || e.localName === "circle") { ways = [{ d: `M0 ${h / 2}A${w / 2} ${h / 2} 0 1 1 ${w} ${h / 2}A${w / 2} ${h / 2} 0 1 1 0 ${h / 2}Z` }]; stay = [h * 0.146, w * 0.146, h * 0.146, w * 0.146]; }
    const full = frame && !box, q = Math.min(len(attr(e, "corner-radius")), w / 2, h / 2), { fill, veil } = full ? { fill: "", veil: undefined } : fillOf(a, w, h, frame ? "none" : "solid"), edge = full && (kid(e, "table") || attr(kid(own.at(-1), "graphic-properties"), "stroke") === null) ? { ink: "", thick: 1 } : lineOf(a, frame ? "none" : "solid");
    if (!ways.length) ways = [{ d: q ? `M${q} 0H${w - q}A${q} ${q} 0 0 1 ${w} ${q}V${h - q}A${q} ${q} 0 0 1 ${w - q} ${h}H${q}A${q} ${q} 0 0 1 0 ${h - q}V${q}A${q} ${q} 0 0 1 ${q} 0Z` : `M0 0H${w}V${h}H0Z` }];
    const inside = await within(e, w, h, a, way), base = fill || edge.ink ? drawn(ways, w, h, { ...edge, fill: two ? "" : fill, ...(veil ? { veil } : {}), flip }) : "", html = said(box ?? (frame ? document.createElement("i") : e), { head: way.head, page: way.page, decl: way.decl, own, usual: attr(e, "text-style-name"), outline: attr(own.findLast((s) => /-outline1$/.test(attr(s, "name") ?? "")), "name") ?? "" });
    const plain = [...(box ?? (frame ? null : e))?.getElementsByTagNameNS("*", "p") ?? []].map((p) => p.textContent ?? "").filter((t) => t.trim());
    if (!way.quiet) text.push(...plain);
    if (!base && !inside && !plain.length && !(html && way.quiet)) return "";
    let words = "";
    if (html) {
      const pad = ["top", "right", "bottom", "left"].map((k, i) => Math.max(0, len(a(`padding-${k}`) ?? a("padding"), i % 2 ? 9.45 : 4.72) + stay[i]!)), across = a("textarea-horizontal-align"), down = a("textarea-vertical-align"), loose = a("wrap-option") === "no-wrap" && (!frame || a("auto-grow-width") === "true"), lit = (await dark(a)) ?? way.dark, room = [w - pad[1]! - pad[3]!, h - pad[0]! - pad[2]!] as const, k = (/shrink/.test(a("fit-to-size") ?? "") || a("shrink-to-fit") === "true") && room[0] > 20 && room[1] > 8 ? await fitted(html, room[0], room[1]) : 1;
      words = `<div class="say odf" style="padding:${pad.map((p) => `${p.toFixed(1)}px`).join(" ")};justify-content:${down === "middle" ? "center" : down === "bottom" ? "flex-end" : "flex-start"}${loose ? `;white-space:pre;align-items:${across === "left" ? "flex-start" : across === "right" ? "flex-end" : "center"}` : ""}${/^tb/.test(a("writing-mode") ?? "") ? ";writing-mode:vertical-rl" : ""}${lit ? ";color:#fff" : ""}">${k < 1 ? `<div style="position:static;zoom:${k.toFixed(3)}">${html}</div>` : loose ? `<div style="position:static">${html}</div>` : html}</div>`;
    }
    return `<div style="${at}width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;${shadowOf(a)}">${base}${inside}${words}</div>`;
  };
  /** Pictures, tables and what comes from other programs. */
  const within = async (e: Element, w: number, h: number, a: Say, way: Spot): Promise<string> => {
    if (e.localName !== "frame") return "";
    const grid = kid(e, "table"), made = objectOf(e, w, h), src = made ? "" : srcOf(e);
    if (grid) return table(grid, w, way);
    if (made) return made;
    const flip = a("mirror") ?? "none", dim = share(a("image-opacity"), 1);
    return src ? `<img src="${src}" style="width:100%;height:100%;${/horizontal/.test(flip) || /vertical/.test(flip) ? `transform:${/horizontal/.test(flip) ? "scaleX(-1)" : ""}${/vertical/.test(flip) ? "scaleY(-1)" : ""};` : ""}${dim < 1 ? `opacity:${dim};` : ""}">` : "";
  };
  const table = (t: Element, w: number, way: Spot): string => {
    const cols = all(t, "table-column").slice(0, 2000).flatMap((c) => Array.from({ length: Math.min(100, Number(attr(c, "number-columns-repeated") ?? 1)) }, () => len(chain("table-column", attr(c, "style-name"), way.head).map((s) => attr(kid(s, "table-column-properties"), "column-width")).findLast((v) => v !== null)))), rows = all(t, "table-row"), pattern = all(shared, "table-template").find((q) => attr(q, "name") === attr(t, "template-name") || attr(q, "style-name") === attr(t, "template-name")), on = (n: string) => attr(t, `use-${n}`) === "true", total = cols.reduce((s, c) => s + c, 0) || w;
    const body = rows.map((r, y) => {
      const high = len(chain("table-row", attr(r, "style-name"), way.head).map((s) => attr(kid(s, "table-row-properties"), "row-height") ?? attr(kid(s, "table-row-properties"), "min-row-height")).findLast((v) => v !== null));
      let x = 0;
      return `<tr style="height:${high.toFixed(1)}px">${kids(r).map((c) => {
        const covered = c.localName === "covered-table-cell", many = Math.max(1, Math.min(100, Number(attr(c, "number-columns-repeated") ?? 1) || 1)), at = x;
        x += many;
        if (covered || c.localName !== "table-cell") return "";
        const from = [kid(pattern, "body"), on("banding-rows-styles") && (y - (on("first-row-styles") ? 1 : 0)) % 2 === 0 && kid(pattern, "odd-rows"), on("first-column-styles") && !at && kid(pattern, "first-column"), on("last-row-styles") && y === rows.length - 1 && kid(pattern, "last-row"), on("first-row-styles") && !y && kid(pattern, "first-row")].flatMap((q) => (q ? chain("table-cell", attr(q, "style-name"), false) : [])), own = [...from, ...chain("table-cell", attr(c, "style-name") ?? attr(r, "default-cell-style-name"), way.head)];
        const v: Say = (n) => { for (const s of own.toReversed()) for (const p of kids(s)) { const q = attr(p, n); if (q !== null) return q; } return null; }, fill = tint(v("fill") === "none" ? "" : v("fill") === "solid" || v("fill-color") ? v("fill-color") : v("background-color")), lines = ["top", "right", "bottom", "left"].map((k) => { const l = line(v(`border-${k}`) ?? v("border")); return l ? `border-${k}:${l};` : ""; }).join(""), pad = ["top", "right", "bottom", "left"].map((k, i) => `${len(v(`padding-${k}`) ?? v("padding"), i % 2 ? 9.45 : 4.72).toFixed(1)}px`).join(" "), stand = v("textarea-vertical-align") ?? v("vertical-align"), wide = Number(attr(c, "number-columns-spanned") ?? 1), deep = Number(attr(c, "number-rows-spanned") ?? 1);
        if (!way.quiet) text.push(...kids(c, "p").map((p) => p.textContent ?? "").filter(Boolean));
        return `<td${wide > 1 ? ` colspan="${wide}"` : ""}${deep > 1 ? ` rowspan="${deep}"` : ""} style="${fill && fill !== "transparent" ? `background:${fill};` : ""}${lines}${stand === "middle" || stand === "bottom" ? `vertical-align:${stand};` : ""}"><div class="in odf" style="padding:${pad}">${said(c, { head: way.head, page: way.page, decl: way.decl, own, usual: null, outline: "" })}</div></td>`.repeat(many);
      }).join("")}</tr>`;
    }).join("");
    return `<table style="width:${total.toFixed(1)}px"><colgroup>${cols.map((c) => `<col style="width:${(c || total / cols.length).toFixed(1)}px">`).join("")}</colgroup><tbody>${body}</tbody></table>`;
  };

  // ── Page by page ──
  const out: { html: string; text: string; w: number; h: number }[] = [];
  for (const [i, page] of pages.entries()) {
    const master = masters.get(attr(page, "master-page-name") ?? "") ?? masters.values().next().value ?? null, size = layouts.get(attr(master, "page-layout-name") ?? ""), w = len(attr(size, "page-width")) || 1058, h = len(attr(size, "page-height")) || 794, look = (n: Element | null, head: boolean): Say => { const l = chain("drawing-page", attr(n, "style-name"), head).map((s) => kid(s, "drawing-page-properties")).reverse(); return (q) => { for (const p of l) { const v = attr(p, q); if (v !== null) return v; } return null; }; }, own = look(page, false), under = look(master, true);
    if (own("visibility") === "hidden") continue;
    const decl = (what: string) => { const d = named.get(`${what}-decl ${attr(page, `use-${what}-name`)}`); return attr(d, "source") === "current-date" ? new Date().toLocaleDateString() : d?.textContent ?? ""; }, quiet = { head: true, page: i + 1, decl, quiet: true, dark: false }, first = text.length;
    // The ground of a master is in a style of its own.
    const back = chain("presentation", `${attr(master, "name")}-background`, true).map((s) => kid(s, "graphic-properties")).reverse(), last: Say = (q) => { for (const p of back) { const v = attr(p, q); if (v !== null) return v; } return null; };
    let ground: { fill: string; veil?: string } | undefined;
    for (const s of [own, under, last]) { const f = fillOf(s, w, h, "none"); if (!f.fill) continue; ground = f; quiet.dark = (await dark(s)) ?? false; break; }
    let html = `<div style="inset:0;background:#fff"></div>${ground && own("background-visible") !== "false" ? `<div style="inset:0;background:${ground.fill};${ground.veil ?? ""}"></div>` : ""}`;
    if (own("background-objects-visible") !== "false") for (const e of kids(master)) { const what = attr(e, "class"); if (what && (!/^(footer|header|date-time|page-number)$/.test(what) || own(`display-${what}`) !== "true")) continue; html += await shape(e, quiet); }
    for (const e of kids(page)) if (e.localName !== "notes") html += await shape(e, { ...quiet, head: false, quiet: false });
    out.push({ html, text: text.slice(first).join("\n"), w, h });
  }
  if (!paper) return handout(out[0]?.w ?? 1058, out[0]?.h ?? 794, out);
  // A drawing keeps the size of its paper.
  return out.map((p) => { const k = Math.min(1, 1056 / Math.min(p.w, p.h), 1632 / Math.max(p.w, p.h)); return { w: p.w * k, h: p.h * k, text: p.text, html: `<div class="deck leaf" style="width:${(p.w * k).toFixed(1)}px;height:${(p.h * k).toFixed(1)}px"><div class="slide" style="left:0;top:0;width:${p.w.toFixed(1)}px;height:${p.h.toFixed(1)}px;outline:0;transform:scale(${k.toFixed(4)})">${p.html}</div></div>` }; });
}
