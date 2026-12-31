// Everything that only gets shown: spreadsheets, slides, OpenDocument, RTF, old Word files, Apple's documents and
// e-books, each as close to its own look as the format allows without the program that made it.
import { PAGE_H, PAGE_W } from "../../shared/lattice.ts";
import { isOle } from "../../shared/ole.ts";
import { baseOf, extOf } from "../../shared/paths.ts";
import type { Kind } from "../../shared/types.ts";
import type { OldWord } from "../../shared/word.ts";
import { isZip, Zip } from "../../shared/zip.ts";
import { type Kinds, readAway } from "./away.ts";
import { chartSvg } from "./chart.ts";
import { colourOf } from "./colours.ts";
import type { Page } from "./flatten.ts";
import { setHtml, setParts } from "./flow-pages.ts";
import { odpPages } from "./odp-pages.ts";
import { odtPages } from "./odt-pages.ts";
import { beside, blip, picture } from "./pictures.ts";
import { tablePages } from "./sheet-pages.ts";
import { oldSlidePages, slidePages } from "./slide-pages.ts";
import { all, attr, esc, first, kid, kids, parse } from "./xml.ts";

export async function officePages(path: string, kind: Kind, bytes: Uint8Array): Promise<Page[]> {
  if (kind === "rtf") {
    if (!isZip(bytes)) return oldWord(await readAway("rtf", path, bytes));
    const z = new Zip(bytes), beside = new Map<string, string>();
    for (const n of z.names) { const src = await picture(z, n); if (src) beside.set(baseOf(n).normalize("NFC"), src); }
    return oldWord(await readAway("rtf", path, (await z.bytes(z.find(/\.rtf$/i))) ?? new Uint8Array(), beside));
  }
  if (kind === "iwork") return iworkPages(await readAway("iwork", path, bytes));
  if (kind === "doc") return oldWord(await readAway("doc", path, bytes));
  if (kind === "odt") return odtPages(bytes, picture);
  if (kind === "epub") { const { html, more } = await epubHtml(new Zip(bytes)); return setHtml(html, "book", undefined, more); }
  if (kind === "slides") return isOle(bytes) ? oldSlidePages(await readAway("ppt", path, bytes)) : /^(f?od|ot)[pg]$/.test(extOf(path)) ? odpPages(bytes, picture) : slidePages(new Zip(bytes));
  if (kind === "sheet") return tablePages(await readAway("sheet", path, bytes));
  throw new Error("Nobody here draws that.");
}

async function oldWord(d: OldWord): Promise<Page[]> {
  let size = 0; // the same picture can be in a file a million times
  const shown = await Promise.all(d.pictures.map(blip)), fill = (h: string) => h.replace(/src="pic:(\d+)"/g, (_, n: string) => { const src = shown[Number(n)] ?? ""; if ((size += src.length) > 500e6) throw new Error("It is too big to show."); return `src="${src}"`; });
  return setParts(d.parts.map((p) => ({ ...p, html: fill(p.html), heads: p.heads.map((h) => h && fill(h)), feet: p.feet.map((h) => h && fill(h)) })), new Map([...d.notes].map(([k, h]) => [k, fill(h)])));
}
/** The first page as Apple's program saw it, then the text of the whole document in its own fonts. */
async function iworkPages(w: Kinds["iwork"]): Promise<Page[]> {
  const out: Page[] = [], set = w.html ? await setHtml(w.html, "doc") : [];
  if (w.picture) {
    const image = new Blob([w.picture as BlobPart], { type: "image/jpeg" }), b = await createImageBitmap(image), fit = Math.min(PAGE_W / b.width, PAGE_H / b.height);
    out.push({ w: b.width * fit, h: b.height * fit, html: "", text: "", image });
    b.close();
    // Short enough to be on that page already.
    if (set.length < 2) { out[0]!.text = w.text; return out; }
    set[0]!.html = set[0]!.html.replace('leaf"', 'leaf text-only"');
  }
  return set.length ? [...out, ...set] : out.length ? out : setHtml(paragraphs(w.text), "doc");
}

const paragraphs = (text: string) => text.split("\f").map((part, i) => part.split("\n").map((l, n) => `<p${i && !n ? ' data-turn=""' : ""}>${l.includes("\t") ? `<span style="white-space:pre-wrap">${esc(l)}</span>` : esc(l) || "<br>"}</p>`).join("")).join("");

// ── What the Word editor can't draw ──────────────────────────────────────────

/** Charts, and drawings in Windows' own formats. A drawing is named by its part of the file and the way down to it. */
export function wordArt(bytes: Uint8Array): (id: string, w: number, h: number) => Promise<{ html?: string; src?: string } | null> {
  const zip = new Zip(bytes), parts = new Map<string, Promise<{ doc: Document; links: Map<string, string> }>>(), load = (name: string) => parts.get(name) ?? parts.set(name, (async () => ({ doc: parse(await zip.text(name)), links: new Map(all(parse(await zip.text(name.replace(/([^/]+)$/, "_rels/$1.rels"))), "Relationship").map((r) => [attr(r, "Id") ?? "", beside(name, attr(r, "Target") ?? "")])) }))()).get(name)!;
  let colours: Promise<Map<string, string>> | null = null;
  const theme = () => (colours ??= zip.text(zip.find(/^word\/theme\/theme\d*\.xml$/)).then((x) => new Map(kids(first(parse(x), "clrScheme")).map((c) => [c.localName, attr(kid(c, "srgbClr"), "val") ?? attr(kid(c, "sysClr"), "lastClr") ?? "000000"]))));
  return async (id, w, h) => {
    const [name, way] = id.replace(/^\//, "").split("#"), { doc, links } = await load(name!);
    let n: Element | undefined = doc.documentElement;
    for (const i of (way ?? "").split(".").slice(1)) n = n?.children[Number(i)];
    if (!n) return null;
    const chart = first(n, "chart"), to = links.get(attr(chart, "id") ?? "");
    if (chart && to) { const scheme = await theme(), svg = chartSvg(parse(await zip.text(to)), w, h, (q) => colourOf(q, scheme, null)); return svg ? { html: `<div style="width:100%;height:100%;background:#fff">${svg}</div>` } : null; }
    const pic = links.get(attr(first(n, "blip"), "embed") ?? attr(first(n, "imagedata"), "id") ?? ""), src = pic && /\.(emf|wmf)$/i.test(pic) ? await picture(zip, pic) : null;
    return src ? { src } : null;
  };
}

// ── E-books ─────────────────────────────────────────────────────────────────

async function epubHtml(zip: Zip): Promise<{ html: string; more: boolean }> {
  const opf = attr(first(parse(await zip.text("META-INF/container.xml")), "rootfile"), "full-path") ?? zip.names.find((n) => n.endsWith(".opf"));
  if (!opf) throw new Error("It isn't a complete book.");
  if (zip.has("META-INF/rights.xml") || /EncryptedData[\s\S]*(?:xhtml|html)/i.test(await zip.text("META-INF/encryption.xml"))) throw new Error("It is locked by the shop it came from.");
  const book = parse(await zip.text(opf)), items = new Map(all(book, "item").map((i) => [attr(i, "id") ?? "", { href: beside(opf, decodeURIComponent(attr(i, "href") ?? "")), props: attr(i, "properties") ?? "" }]));
  let html = "", size = 0, more = false;
  const cover = [...items.values()].find((i) => i.props.includes("cover-image"))?.href ?? items.get(attr(all(book, "meta").find((m) => attr(m, "name") === "cover"), "content") ?? "")?.href, front = cover && (await picture(zip, cover));
  if (front) html += `<p style="text-align:center"><img src="${front}" style="max-height:850px"></p>`;
  for (const ref of all(book, "itemref")) {
    const href = items.get(attr(ref, "idref") ?? "")?.href;
    if (!href) continue;
    if (size > 900_000) { more = true; break; }
    const page = new DOMParser().parseFromString(await zip.text(href), "text/html");
    for (const s of page.querySelectorAll("script, style, link")) s.remove();
    for (const i of page.querySelectorAll("img, image")) { const src = i.getAttribute("src") ?? i.getAttribute("xlink:href") ?? "", name = beside(href, decodeURIComponent(src)), data = name === cover ? null : await picture(zip, name); if (data) { const im = page.createElement("img"); im.src = data; (i.closest("svg") ?? i).replaceWith(im); } else (i.closest("svg") ?? i).remove(); }
    // Chapters come wrapped in boxes. The pages are made from what is in them.
    let body: Element = page.body;
    while (body.children.length === 1 && /^(div|section|article|main)$/i.test(body.children[0]!.tagName)) body = body.children[0]!;
    if (!body.textContent?.trim() && !body.querySelector("img")) continue;
    for (const c of body.querySelectorAll(":scope > div, :scope > section, :scope > article")) if (c.children.length > 3) c.replaceWith(...c.childNodes);
    const start = body.firstElementChild;
    if (html && start) start.setAttribute("data-turn", "");
    html += body.innerHTML; size += body.innerHTML.length;
  }
  return { html, more };
}
