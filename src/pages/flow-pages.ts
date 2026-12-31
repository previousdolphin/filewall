// Text that flows from page to page: turned from HTML into sheets of the right size, with what belongs at the
// top and the bottom of each, footnotes included.
import DOMPurify from "dompurify";
import { PAGE_H, PAGE_W } from "../../shared/lattice.ts";
import { number } from "../../shared/doc.ts";
import type { Sheet } from "../../shared/sketch.ts";
import type { Stretch } from "../../shared/word.ts";
import { type Page, textOf } from "./flatten.ts";

export const MARGIN = 96;
/** Nobody unfolds a thousand pages on a wall. The words of the rest can still be found. */
export const MOST = 400;
/** Kinds of text that flow from page to page, each set in its own way. */
export type Flow = "md" | "txt" | "doc" | "book" | "play";
const USUAL: Sheet = { w: PAGE_W, h: PAGE_H, top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN };
/** How sheets are dressed. `before` is how many pages come before these. */
export interface Dress extends Partial<Omit<Stretch, "html">> { notes?: Map<string, string>; before?: number }

const clean = (html: string) => DOMPurify.sanitize(html, { FORBID_TAGS: ["style", "form", "input", "iframe", "video", "audio", "link", "meta"], FORBID_ATTR: ["class", "id"], ADD_ATTR: ["data-turn", "data-keep"] });
/** For HTML that was made here out of another format. It keeps its inline styling. */
export const setHtml = (html: string, kind: Flow, dress?: Dress, more = false): Promise<Page[]> => flowPages(clean(html), kind, more, dress);
/** A document in several stretches, each with sheets of its own. */
export async function setParts(parts: Stretch[], notes?: Map<string, string>): Promise<Page[]> {
  const out: Page[] = [];
  let left = 0;
  for (const p of parts) if (out.length < MOST) out.push(...(await flowPages(clean(p.html), "doc", false, { ...p, notes, before: out.length }))); else left++;
  if (left) { const end = out.at(-1)!; end.html = end.html.replace(/^<div class="(flow [^"]*?)(?: goes-on)?"/, '<div class="$1 goes-on"'); }
  for (const p of out) if (p.html.includes('data-page="all"')) p.html = p.html.replace(/(<span data-page="all">)[^<]*/g, `$1${out.length}`);
  return out;
}

export async function flowPages(html: string, kind: Flow, more = false, dress: Dress = {}): Promise<Page[]> {
  const sheet = sane(dress.sheet ?? USUAL), columns = dress.columns ?? 1, gap = dress.gap ?? 0, across = sheet.w - sheet.left - sheet.right, wide = (across - gap * (columns - 1)) / columns, away: HTMLElement[] = [];
  /** Somewhere to measure, where nobody sees it. */
  const hidden = (html: string, w: number, wrap = ""): HTMLElement => {
    const box = document.createElement("div");
    box.className = `flow flow-${kind}`;
    box.style.cssText = `position:fixed;left:0;top:0;opacity:0;pointer-events:none;z-index:-1;width:${w}px;${wrap}`;
    box.innerHTML = html;
    for (const a of box.querySelectorAll("a")) a.removeAttribute("href");
    for (const m of box.querySelectorAll("img")) if (!/^data:image\//.test(m.getAttribute("src") ?? "")) m.replaceWith(Object.assign(document.createElement("em"), { textContent: m.alt || "picture" }));
    document.body.append(box); away.push(box);
    return box;
  };
  const box = hidden(html, wide), edge = (h: string | undefined) => (h ? hidden(clean(h), across, "display:flow-root") : null), heads = (dress.heads ?? []).map(edge), feet = (dress.feet ?? []).map(edge);
  await document.fonts.ready;
  await Promise.all(away.flatMap((b) => [...b.querySelectorAll("img")]).map((m) => m.decode().catch(() => {})));
  for (const b of away) stops(b);
  /** What stands above and below the text of a page can be so tall that the text has to make room. */
  const which = (n: number) => (n === 0 ? 0 : (n + (dress.before ?? 0)) % 2 ? 2 : 1), top = (n: number) => Math.max(sheet.top, heads[which(n)] ? (dress.headTop ?? 48) + heads[which(n)]!.offsetHeight + 6 : 0), bottom = (n: number) => Math.max(sheet.bottom, feet[which(n)] ? (dress.footEnd ?? 48) + feet[which(n)]!.offsetHeight + 6 : 0);

  // Whole blocks move to the next page, or are cut in two between lines or rows. Pictures and boxes are never cut.
  const pages: { nodes: Element[]; from: number; to: number; notes: string[]; high: number; sliced?: boolean }[] = [], room = (i: number) => { const n = Math.floor(i / columns); return Math.max(120, sheet.h - top(n) - bottom(n)); }, splits = kind === "doc" || kind === "book";
  const notes = new Map<string, HTMLElement>(), noted = (el: Element) => (dress.notes?.size ? [...el.querySelectorAll<HTMLElement>("[data-note]")].map((q) => q.dataset.note!).filter((k) => dress.notes!.has(k)) : []), tall = (key: string): number => { let n = notes.get(key); if (!n) { n = hidden(clean(dress.notes!.get(key)!), wide, "display:flow-root"); stops(n); notes.set(key, n); } return n.offsetHeight; };
  let now: (typeof pages)[number] | null = null, start = 0;
  const origin = box.getBoundingClientRect().top, list = [...box.children] as HTMLElement[], place = (el: Element) => { const r = el.getBoundingClientRect(); return [r.top - origin, r.bottom - origin] as const; }, fresh = (from: number) => { pages.push((now = { nodes: [], from, to: from, notes: [], high: 0 })); start = from; };
  for (let i = 0; i < list.length; i++) {
    const el = list[i]!;
    let [a, b] = place(el);
    const turn = !!now && el.hasAttribute("data-turn"), over = parseFloat(getComputedStyle(el).marginTop) || 0;
    if (!now || turn) { if (pages.length >= MOST) { more = true; break; } while (turn && columns > 1 && pages.length % columns) fresh(a); fresh(splits ? a - Math.max(0, over) : a); }
    const keys = noted(el), need = keys.reduce((s, k) => s + tall(k), 0) + (keys.length && !now!.notes.length ? 17 : 0), limit = start + room(pages.length - 1) - now!.high;
    if (b - (parseFloat(getComputedStyle(el).paddingBottom) || 0) > limit - need + 0.5) {
      const tail = splits ? (el.tagName === "TABLE" ? cutTable(el as HTMLTableElement, limit - need, place) : el.tagName === "P" ? cutText(el, limit - need, origin) : null) : null;
      if (tail) { el.after(tail); list.splice(i + 1, 0, tail); [a, b] = place(el); now!.nodes.push(el); now!.to = b; const mine = noted(el); for (const k of mine) now!.high += tall(k); now!.notes.push(...mine); if (pages.length >= MOST) { more = true; break; } fresh(place(tail)[0]); continue; }
      if (now!.nodes.length) {
        if (pages.length >= MOST) { more = true; break; }
        // A heading goes along to the page of what it stands above.
        const along: Element[] = [], was = now!;
        while (was.nodes.length > 1 && was.nodes.at(-1)!.hasAttribute("data-keep") && !noted(was.nodes.at(-1)!).length && along.length < 4) along.unshift(was.nodes.pop()!);
        if (along.length && b - place(along[0]!)[0] > room(pages.length)) was.nodes.push(...along.splice(0));
        if (along.length) was.to = place(was.nodes.at(-1)!)[1];
        fresh(along.length ? place(along[0]!)[0] : a); now!.nodes.push(...along);
      }
      if (b - a > room(pages.length - 1) && !now!.nodes.length) {
        const cut = cuts(el, origin, a, room(pages.length - 1));
        if (cut.length > 60) more = true;
        pages.pop();
        for (const [from, to] of cut.slice(0, 60)) { fresh(from); now!.nodes.push(el); now!.to = to; now!.sliced = true; }
        now!.notes.push(...keys); now!.high += need;
        continue;
      }
    }
    now!.nodes.push(el); now!.to = b; now!.notes.push(...keys); now!.high += need;
  }

  // A letterhead without a letter is still a page.
  if (!pages.length && dress.sheet) fresh(0);
  const out: Page[] = [], plain = !dress.sheet && !dress.notes?.size;
  for (let n = 0; n * columns < pages.length; n++) {
    const said = String(n + 1 + (dress.before ?? 0) + ((dress.first ?? (dress.before ?? 0) + 1) - 1 - (dress.before ?? 0))), last = (n + 1) * columns >= pages.length;
    const inner = pages.slice(n * columns, (n + 1) * columns).map((p, c) => {
      if (!p.nodes.length) return "";
      for (const f of p.nodes) for (const q of f.querySelectorAll<HTMLElement>("[data-fixed]")) q.style.setProperty("--at", `${Math.round(place(q.parentElement!)[0] - p.from)}px`);
      // The space above the first block belongs to the page before.
      const first = p.nodes[0]!, shift = place(first)[0] - p.from - (parseFloat(getComputedStyle(first).marginTop) || 0);
      const text = `<div class="cut" style="height:${Math.min(room(n * columns + c), p.to - p.from)}px${p.sliced ? "" : ";overflow:visible"}"><div style="margin-top:${shift}px">${p.nodes.map((q) => q.outerHTML).join("")}</div></div>`, under = p.notes.length ? `<div style="position:absolute;left:${sheet.left + c * (wide + gap)}px;width:${wide}px;bottom:${bottom(n)}px"><div style="border-top:1px solid #000;width:192px;margin-bottom:8px;height:8px;box-sizing:border-box"></div>${p.notes.map((k) => `<div class="docx-hf" style="display:flow-root">${notes.get(k)!.innerHTML}</div>`).join("")}</div>` : "";
      return (columns > 1 ? `<div style="position:absolute;left:${sheet.left + c * (wide + gap)}px;top:${top(n)}px;width:${wide}px">${text}</div>` : text) + under;
    }).join("");
    const head = heads[which(n)], foot = feet[which(n)], strip = (e: HTMLElement | null | undefined, css: string) => (e ? `<div class="docx-hf${n + (dress.before ?? 0) ? "" : " said"}" style="position:absolute;left:${sheet.left}px;width:${across}px;display:flow-root;${css}">${e.innerHTML.replace(/(<span data-page="">)[^<]*/g, `$1${dress.numbers ? number(Number(said), dress.numbers) : said}`)}</div>` : "");
    const html = `<div class="flow flow-${kind} leaf${more && last ? " goes-on" : ""}"${plain ? "" : ` style="width:${sheet.w}px;height:${sheet.h}px;padding:${top(n)}px ${sheet.right}px 0 ${sheet.left}px;--above:${top(n)}px"`}>${strip(head, `top:${dress.headTop ?? 48}px`)}${inner}${strip(foot, `bottom:${dress.footEnd ?? 48}px`)}</div>`;
    out.push({ w: sheet.w, h: sheet.h, text: textOf(new DOMParser().parseFromString(html, "text/html").body).text, html });
  }
  for (const b of away) b.remove();
  return out.length ? out : [{ w: sheet.w, h: sheet.h, text: "", html: "" }];
}

/** Damaged files ask for sheets that no one could print on. */
function sane(s: Sheet): Sheet {
  const w = s.w >= 150 && s.w <= 6000 ? s.w : USUAL.w, h = s.h >= 150 && s.h <= 6000 ? s.h : USUAL.h, fits = (a: number, b: number, all: number) => a >= 0 && b >= 0 && a + b <= all - 60, across = fits(s.left, s.right, w), down = fits(s.top, s.bottom, h);
  return { w, h, left: across ? s.left : w * 0.1, right: across ? s.right : w * 0.1, top: down ? s.top : h * 0.08, bottom: down ? s.bottom : h * 0.08 };
}

/** Slices one very tall block into page-high pieces without cutting through a line of text. */
function cuts(el: Element, origin: number, start: number, room: number): [number, number][] {
  const lines: [number, number][] = [], walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let n = walk.nextNode(); n; n = walk.nextNode()) { range.selectNodeContents(n); for (const r of range.getClientRects()) lines.push([r.top - origin, r.bottom - origin]); }
  const end = el.getBoundingClientRect().bottom - origin, out: [number, number][] = [];
  let from = Math.max(start, el.getBoundingClientRect().top - origin);
  while (end - from > room && out.length < MOST) {
    const limit = from + room, last = lines.filter(([a, b]) => a >= from && b <= limit).reduce((m, [, b]) => Math.max(m, b), 0);
    const to = last > from + 40 ? last : limit;
    out.push([from, to]); from = to;
  }
  out.push([from, end]);
  return out;
}

/** Cuts a paragraph in two where a line ends, and gives the second part. At least two lines stay together on both sides. */
function cutText(el: HTMLElement, limit: number, origin: number): HTMLElement | null {
  const range = document.createRange(), lines: [number, number][] = [];
  range.selectNodeContents(el);
  for (const r of [...range.getClientRects()].sort((a, b) => a.top - b.top)) { const a = r.top - origin, b = r.bottom - origin, l = lines.at(-1); if (r.height && l && a < l[1] - 3) l[1] = Math.max(l[1], b); else if (r.height) lines.push([a, b]); }
  const n = Math.min(lines.length - 2, lines.filter((l) => l[1] <= limit).length);
  if (n < 2) return null;
  const y = lines[n]![0] + origin + Math.min(4, (lines[n]![1] - lines[n]![0]) / 4), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
    range.selectNodeContents(t);
    if (![...range.getClientRects()].some((r) => r.width && r.bottom > y && r.top >= lines[n]![0] + origin - 4)) continue;
    let a = 0, b = t.length - 1;
    while (a < b) { const m = (a + b) >> 1; range.setStart(t, m); range.setEnd(t, m + 1); const r = range.getClientRects(); if ((r[r.length - 1]?.bottom ?? 0) > y) b = m; else a = m + 1; }
    range.setStart(t, a); range.setEnd(el, el.childNodes.length);
    const tail = el.cloneNode(false) as HTMLElement;
    tail.append(range.extractContents()); tail.removeAttribute("data-turn");
    tail.style.marginTop = "0"; tail.style.textIndent = "0"; tail.style.borderTop = "0"; tail.style.paddingTop = "0"; el.style.paddingBottom = "0"; el.style.marginBottom = "0"; el.style.borderBottom = "0";
    if (getComputedStyle(el).textAlign === "justify") el.style.textAlignLast = "justify";
    return tail;
  }
  return null;
}
/** Cuts a table in two between rows. Its first rows are said again if it asks for that. */
function cutTable(el: HTMLTableElement, limit: number, place: (el: Element) => readonly [number, number]): HTMLElement | null {
  const rows = [...el.rows], head = rows.findIndex((r) => !r.hasAttribute("data-head"));
  let n = rows.findIndex((r) => place(r)[1] > limit);
  const joined = (n: number) => rows.slice(Math.max(0, n - 60), n).some((r, i) => [...r.cells].some((c) => c.rowSpan > n - (Math.max(0, n - 60) + i)));
  while (n > 0 && joined(n)) n--;
  if (n < 1 || n <= head) return null;
  const tail = el.cloneNode(false) as HTMLTableElement, body = document.createElement("tbody");
  for (const c of el.querySelectorAll(":scope > colgroup")) tail.append(c.cloneNode(true));
  body.append(...rows.slice(0, Math.max(0, head)).map((r) => r.cloneNode(true)), ...rows.slice(n)); tail.append(body);
  return tail;
}

/** Tabs reach for the next stop, and right-hand stops pull the words after them back. */
function stops(box: HTMLElement): void {
  const work: { tab: HTMLElement; wide: number; lead: string }[] = [], range = document.createRange();
  for (const p of [...box.querySelectorAll<HTMLElement>("[data-tabs]")].slice(0, 4000)) {
    const tabs = [...p.querySelectorAll<HTMLElement>("[data-tab]")], css = getComputedStyle(p), left = p.getBoundingClientRect().left - (parseFloat(css.marginLeft) || 0), own = (p.dataset.tabs ?? "").split(" ").map((t) => /^(-?[\d.]+)([lcrd])(.?)$/.exec(t)).filter((m) => m !== null).map((m) => ({ at: Number(m[1]), kind: m[2]!, lead: m[3]! })), hang = parseFloat(css.marginLeft) || 0;
    if (!tabs.length) continue;
    const at = tabs.map((t) => t.getBoundingClientRect()), line = at[0]!.bottom;
    let x = at[0]!.left - left;
    tabs.forEach((tab, i) => {
      // Worked out for one line, which is what tabs are for.
      if (at[i]!.bottom > line + 4) { work.push({ tab, wide: 48, lead: "" }); return; }
      range.setStartAfter(tab); if (tabs[i + 1]) range.setEndBefore(tabs[i + 1]!); else range.setEnd(p, p.childNodes.length);
      const words = [...range.getClientRects()].filter((r) => r.bottom <= line + 12).reduce((s, r) => Math.max(s, r.right), at[i]!.left) - at[i]!.left, stop = own.find((s) => s.at > x + 1) ?? (hang > x + 1 && parseFloat(css.textIndent) < 0 ? { at: hang, kind: "l", lead: "" } : { at: (Math.floor((x + 1) / 48) + 1) * 48, kind: "l", lead: "" }), w = Math.max(stop.kind === "l" ? 1 : 4, stop.at - x - (stop.kind === "r" || stop.kind === "d" ? words : stop.kind === "c" ? words / 2 : 0));
      work.push({ tab, wide: w, lead: stop.lead }); x += w + words;
    });
  }
  for (const w of work) { w.tab.style.width = `${w.wide.toFixed(1)}px`; w.tab.style.overflow = "hidden"; w.tab.style.verticalAlign = "baseline"; w.tab.style.whiteSpace = "pre"; if (w.lead) w.tab.style.borderBottom = `1px ${w.lead === "." ? "dotted" : w.lead === "-" ? "dashed" : "solid"} currentColor`; }
}
