// Turns a page the editor has drawn into light, still HTML: no editing hooks, and each repeated run of
// styling written once. Text stays text, so the wall is sharp at any zoom and can be searched in place.

export interface Page {
  w: number;
  h: number;
  /** Ready-made markup, or empty when `image` or `frame` carries the page. */
  html: string;
  text: string;
  image?: Blob;
  /** A web page, shown in a frame that can't run scripts. `top` is how far down this sheet starts. */
  frame?: { doc: string; top: number };
  /** Drawn only when someone looks at it. */
  later?: boolean;
}

/** Styling that differs from piece to piece. Everything else repeats, and is worth sharing. */
const OWN = /^(left|top|right|bottom|width|transform|clip-path)$/;
const DROP = ["data-paragraph-id", "data-line-id", "data-start", "data-end", "data-fragment-index", "data-revision", "contenteditable", "spellcheck", "tabindex", "draggable", "role", "id", "data-testid", "data-materialized", "aria-hidden", "aria-label", "aria-readonly", "aria-multiline"];

const looks = new Map<string, string>();
const sheet = typeof CSSStyleSheet === "function" ? new CSSStyleSheet() : null;
if (sheet) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];

function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `k${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** Makes sure the shared styling a stored page refers to exists in this window. */
export function learn(list: Iterable<[string, string]>): void {
  for (const [name, css] of list) {
    if (looks.has(name)) continue;
    looks.set(name, css);
    // Three ids make the rule as strong as the inline style it replaces. A "+" marks a whole rule.
    try { sheet?.insertRule(css.startsWith("+") ? css.slice(1) : `.${name}:not(#_#_#_){${css}}`, sheet.cssRules.length); } catch { /* a value this browser doesn't know */ }
  }
}

/** The editor adds a few rules of its own while it is open (list numbers, dot leaders). A still needs them later. */
export function borrow(used: Map<string, string>): void {
  for (const s of document.adoptedStyleSheets) {
    if (s === sheet) continue;
    for (const r of s.cssRules) if (r.cssText.includes(".docx-page")) used.set(hash(r.cssText), `+${r.cssText}`);
  }
}

/** `mend` can fill in what the editor doesn't show. */
export async function flatten(page: HTMLElement, first: boolean, rename: (family: string) => string, used: Map<string, string>, mend?: (copy: HTMLElement) => Promise<void>): Promise<Page> {
  const w = parseFloat(page.style.width), h = parseFloat(page.style.height);
  const live = [...page.querySelectorAll("img")], copy = page.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll(".docx-hf--placeholder, .docx-hf-edit-hint, .docx-content-control-chrome, .docx-content-control-boundary, .docx-content-control-label, .docx-table-furniture, input, button, script, style")) el.remove();
  const pictures = await Promise.all(live.map(shrink));
  copy.querySelectorAll("img").forEach((img, i) => { img.removeAttribute("srcset"); img.src = pictures[i] ?? ""; img.alt = ""; });
  await mend?.(copy);
  if (first) for (const el of copy.querySelectorAll(".docx-hf")) el.classList.add("said");
  const text = textOf(copy).text;
  copy.style.left = copy.style.top = "0px";
  // Drawings look up their gradients and outlines by name. All pages of the wall share one set of names.
  const own = new Map<string, string>(), suffix = hash(`${w}${text}${Math.random()}`);
  for (const el of copy.querySelectorAll("svg [id]")) { own.set(el.id, `${el.id}-${suffix}`); el.setAttribute("data-id", `${el.id}-${suffix}`); }
  const named = (s: string) => s.replace(/url\((["']?|&quot;)#([^"')&]+)\1\)/g, (t, _, id: string) => (own.has(id) ? `url(#${own.get(id)})` : t));
  if (own.size) for (const el of copy.querySelectorAll("*")) for (const a of [...el.attributes]) { if (a.value.includes("url(")) el.setAttribute(a.name, named(a.value)); else if (a.localName === "href" && own.has(a.value.slice(1)) && a.value.startsWith("#")) el.setAttribute(a.name, `#${own.get(a.value.slice(1))}`); }
  for (const el of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) {
    for (const a of DROP) el.removeAttribute(a);
    if (el.tagName === "A") { el.removeAttribute("href"); el.removeAttribute("title"); }
    const css = el.getAttribute("style");
    if (!css) continue;
    if (css.includes("url(")) continue;
    let look = "", place = "";
    for (const part of css.split(";")) {
      const at = part.indexOf(":");
      if (at < 0) continue;
      const name = part.slice(0, at).trim();
      let value = part.slice(at + 1).trim();
      if (name === "font-family") value = value.replace(/docx-[a-z0-9-]+/g, rename);
      if (OWN.test(name)) place += `${name}:${value};`; else look += `${name}:${value};`;
    }
    if (look) { const k = hash(look); used.set(k, look); el.classList.add(k); }
    if (place) el.setAttribute("style", place); else el.removeAttribute("style");
  }
  // The editor draws each word on its own. A still needs one piece per run of the same styling, which is
  // about a tenth as many. The text is set without kerning, so joining words doesn't move them.
  for (const el of copy.querySelectorAll<HTMLElement>(".layout-run-text")) {
    const before = el.previousSibling as HTMLElement | null;
    if (!before || before.nodeType !== 1 || before.className !== el.className || before.attributes.length !== el.attributes.length || el.attributes.length > 1) continue;
    if (el.childNodes.length !== 1 || before.childNodes.length !== 1 || el.firstChild!.nodeType !== 3 || before.firstChild!.nodeType !== 3) continue;
    (before.firstChild as Text).data += (el.firstChild as Text).data;
    el.remove();
  }
  for (const el of copy.querySelectorAll(".docx-paragraph-boundary")) el.remove();
  for (const el of copy.querySelectorAll("[data-id]")) { el.id = el.getAttribute("data-id")!; el.removeAttribute("data-id"); }
  return { w, h, html: copy.outerHTML, text };
}

/** Pictures are stored at twice the size they are shown, which is all a wall needs. */
async function shrink(img: HTMLImageElement): Promise<string> {
  try {
    if (!img.complete) await img.decode();
    const w = Math.max(1, Math.round(Math.min(img.naturalWidth, (img.offsetWidth || img.naturalWidth) * 2))), h = Math.max(1, Math.round((img.naturalHeight * w) / img.naturalWidth));
    if (!img.naturalWidth) return "";
    const c = new OffscreenCanvas(w, h);
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    const b = await c.convertToBlob({ type: "image/webp", quality: 0.86 });
    return await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsDataURL(b); });
  } catch { return ""; }
}

const BLOCK = ".docx-paragraph-fragment, p, h1, h2, h3, h4, h5, h6, li, td, th, pre, blockquote, div.para";

/** The page's words in reading order, and which piece of text each letter came from. Headers and footers only count
 *  on the first page, or a title would be found as often as there are pages. */
export function textOf(root: Element): { text: string; at: { node: Text; from: number }[] } {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (n) => (n.parentElement?.closest(".docx-hf:not(.said), script, style") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
  const at: { node: Text; from: number }[] = [];
  let text = "", block: Element | null = null;
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    if (!n.data) continue;
    const b = n.parentElement!.closest(BLOCK);
    if (text && b !== block) text += "\n";
    block = b;
    at.push({ node: n, from: text.length });
    text += n.data;
  }
  return { text, at };
}
