// Everything the wall has drawn so far. A still is filed under the document and the exact contents it came
// from, so an unchanged document is never drawn twice, not even after a restart.
import DOMPurify from "dompurify";
import { PAGE_H, PAGE_W } from "../../shared/lattice.ts";
import { canEdit, kindOf, titleOf } from "../../shared/paths.ts";
import { isPlay, playHtml, readPlay } from "../../shared/play.ts";
import { really } from "../../shared/really.ts";
import { readText, startOf } from "../../shared/text.ts";
import type { Doc, Kind } from "../../shared/types.ts";
import { isZip, wordsIn, Zip } from "../../shared/zip.ts";
import { learn, type Page } from "./flatten.ts";
import { has, type KeptFace, use } from "./fonts.ts";
import { bitmap, pictureType } from "./thumbs.ts";

export interface Still { key: string; kind: Kind; pages: Page[]; looks: [string, string][]; fonts: string[]; error?: string; /** Only the page that was waited for is there; the others are on their way. */ part?: boolean; /** The file goes on after the last page. */ more?: boolean }

const VERSION = 8;
/** How many documents' pages are kept on this computer. */
const KEPT = 4000;
interface Job { id: string; key: string; path: string; read: () => Promise<Uint8Array>; /** What the computer itself makes of it, for pictures that a browser can't read, like the ones from an iPhone. */ picture?: () => Promise<string>; /** The page someone is waiting to see. */ page?: number }

/** Names one exact set of pages. */
export const keyOf = (d: Pick<Doc, "id" | "stamp">) => `${d.id}.${d.stamp}`;
const MB = 1024 * 1024, MOST: Partial<Record<Kind, number>> = { docx: 80 * MB, pdf: 400 * MB, image: 120 * MB, md: 3 * MB, txt: 25 * MB, html: 4 * MB, sheet: 25 * MB, slides: 150 * MB, rtf: 20 * MB, odt: 60 * MB, epub: 80 * MB, doc: 40 * MB, iwork: 80 * MB, play: 12 * MB, mail: 30 * MB, view: 8 * MB };
/** Whether a file can be shown as pages. What is still in someone's cloud is only fetched when it is opened. */
export const drawable = (d: Doc, fetch = false): boolean => !d.shut && d.size <= (MOST[kindOf(d.path)] ?? 0) && (fetch || !d.away);

/** Long logs and data can be looked at, but not written in. */
export const editable = (d: Doc): boolean => canEdit(d.path) && drawable(d, true) && (kindOf(d.path) === "docx" || d.size <= 3 * MB);

let db: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  return (db ??= new Promise((ok) => {
    let r: IDBOpenDBRequest;
    try { r = indexedDB.open("wall-pages", VERSION); } catch { ok(null); return; } // a frame that may not keep anything
    r.onupgradeneeded = () => { for (const n of [...r.result.objectStoreNames]) r.result.deleteObjectStore(n); for (const n of ["stills", "fonts", "pictures", "seen"]) r.result.createObjectStore(n); };
    r.onsuccess = () => ok(r.result);
    r.onerror = r.onblocked = () => ok(null); // private window: draw everything afresh each time
  }));
}
async function get<T>(store: string, key: string): Promise<T | undefined> {
  const d = await open();
  return d ? new Promise((ok) => { const r = d.transaction(store).objectStore(store).get(key); r.onsuccess = () => ok(r.result as T); r.onerror = () => ok(undefined); }) : undefined;
}
async function put(store: string, key: string, value: unknown): Promise<void> {
  const d = await open();
  if (d) try { d.transaction(store, "readwrite").objectStore(store).put(value, key); } catch { /* full: keep going from memory */ }
}

const stills = new Map<string, Still>();
const waiting: Job[] = [];
const wanted = new Set<string>();
let working = 0, hurry = 0, first = "";
/** How many documents are drawn at once. */
const HANDS = 3;
let changed: (key: string) => void = () => {};
/** Which windows to draw first. The wall sets this to whatever is on screen. */
let urgency: (id: string) => number = () => 0;
/** Drawing a document takes a moment of the window's time, so it waits while someone is moving or typing. */
let busy: () => boolean = () => false;

export const onStill = (fn: (key: string) => void) => { changed = fn; };
export const setUrgency = (fn: (id: string) => number, isBusy: () => boolean) => { urgency = fn; busy = isBusy; };
export const stillOf = (key: string): Still | undefined => stills.get(key);
export const stillKeys = (): string[] => [...stills.keys()];
export const drawing = () => waiting.length + working;
/** Forgets about drawing whatever is no longer in sight. */
export function only(ids: ReadonlySet<string>): void { for (let i = waiting.length; i--; ) if (!ids.has(waiting[i]!.id) && waiting[i]!.key !== first) wanted.delete(waiting.splice(i, 1)[0]!.key); }
/** Lets go of the pages that are farthest away. They stay on this computer, so they come back quickly. */
export function evict(most: number): string[] { const far = [...stills.keys()].map((key) => [urgency(key.slice(0, key.indexOf("."))), key] as const).sort((a, b) => a[0] - b[0]).slice(0, Math.max(0, stills.size - most)).map((q) => q[1]); for (const k of far) stills.delete(k); return far; }

export function want(job: Job): void {
  if (stills.has(job.key) || wanted.has(job.key)) return;
  wanted.add(job.key);
  void (async () => {
    const saved = await get<Still>("stills", job.key);
    if (saved && (await ready(saved))) { settle(saved); return; }
    waiting.push(job);
    void work();
  })();
}

/** Draws this one now, ahead of the rest. Used when an edit has just been saved. */
export async function drawNow(job: Job): Promise<Still> {
  const have = stills.get(job.key);
  if (have) return have;
  wanted.add(job.key);
  waiting.unshift(job);
  first = job.key; hurry++;
  void work();
  return new Promise((ok) => { const t = setInterval(() => { const s = stills.get(job.key); if (s) { clearInterval(t); hurry--; if (first === job.key) first = ""; ok(s); } }, 16); });
}

async function ready(s: Still): Promise<boolean> {
  for (const f of s.fonts) {
    if (has(f)) continue;
    const faces = await get<KeptFace[]>("fonts", f);
    if (!faces) return false;
    use(faces);
  }
  learn(s.looks);
  return true;
}

/** The document has moved on, so these pages won't be shown again. */
export function dropStill(key: string): void { stills.delete(key); void open().then((d) => { if (d) try { const t = d.transaction(["stills", "seen"], "readwrite"); t.objectStore("stills").delete(key); t.objectStore("seen").delete(key); } catch { /* try again next time */ } }); }

/** Clears out pages nobody has looked at for a month, and the oldest ones when there are very many. */
export async function sweep(): Promise<void> {
  const d = await open();
  if (!d) return;
  const all: [string, number][] = [];
  await new Promise<void>((ok) => {
    const r = d.transaction("seen").objectStore("seen").openCursor();
    r.onsuccess = () => { const c = r.result; if (!c) { ok(); return; } all.push([String(c.key), Number(c.value)]); c.continue(); };
    r.onerror = () => ok();
  });
  const old = all.sort((a, b) => b[1] - a[1]).filter(([key, at], i) => !stills.has(key) && (i >= KEPT || at < Date.now() - 30 * 86_400_000)).map((q) => q[0]);
  if (!old.length) return;
  const t = d.transaction(["stills", "pictures", "seen"], "readwrite");
  for (const h of old) { t.objectStore("stills").delete(h); t.objectStore("seen").delete(h); t.objectStore("pictures").delete(IDBKeyRange.bound(`${h}:`, `${h}:~`)); }
}

function settle(s: Still): void {
  stills.set(s.key, s);
  if (!s.error) void put("seen", s.key, Date.now());
  wanted.delete(s.key);
  changed(s.key);
}

async function work(): Promise<void> {
  if (working >= HANDS) return;
  working++;
  while (waiting.length) {
    while (busy() && !hurry) await new Promise((r) => setTimeout(r, 80));
    if (!waiting.length) break;
    let best = 0;
    for (let i = 1; i < waiting.length; i++) if (waiting[best]!.key !== first && (waiting[i]!.key === first || urgency(waiting[i]!.id) > urgency(waiting[best]!.id))) best = i;
    const job = waiting.splice(best, 1)[0]!;
    if (stills.has(job.key)) continue;
    let kind = kindOf(job.path);
    let bytesLeft = -1;
    let s: Still = { key: job.key, kind, pages: [], looks: [], fonts: [] };
    try {
      const bytes = await job.read();
      bytesLeft = bytes.length;
      if (!bytesLeft && kind !== "txt" && kind !== "md") throw new Error("It is empty.");
      s.kind = kind = really(kind, bytes);
      if (kind === "docx") {
        const { docxPages } = await import("./docx-pages.tsx");
        const r = await docxPages(bytes, job.page ?? 0, (d) => { use(d.faces); learn(d.looks); stills.set(job.key, { ...s, pages: d.pages, looks: d.looks, part: true }); changed(job.key); });
        use(r.faces); learn(r.looks);
        const names = [...new Set(r.faces.map((f) => f.family))];
        for (const n of names) void put("fonts", n, r.faces.filter((f) => f.family === n));
        s = { ...s, pages: r.pages, looks: r.looks, fonts: names };
      } else if (isPlay(job.path)) {
        s.pages = await (await import("./flow-pages.ts")).setHtml(playHtml(readPlay(job.path, readText(bytes).text)), "play");
      } else if (kind === "view") {
        s.pages = (await import("./view-pages.ts")).viewPages(bytes, titleOf(job.path));
      } else if (kind === "mail") {
        s.pages = await webPages(await (await import("./away.ts")).readAway("mail", job.path, bytes));
      } else if (kind === "md" || kind === "txt") {
        const own = kind === "md" && isZip(bytes) ? await wordsIn(bytes) : bytes, start = startOf(own, 4 * MB);
        s.pages = await (await import("./text-pages.ts")).textPages(readText(start).text, kind, start.length < own.length);
      } else if (kind === "pdf" || (kind === "iwork" && (await pdfIn(bytes)))) {
        s.kind = "pdf";
        const { pages, more } = await (await import("./pdf-pages.ts")).pdfPages(job.key, (await pdfIn(bytes)) ?? bytes, (blank) => { stills.set(job.key, { ...s, pages: blank, part: true }); changed(job.key); });
        s.pages = pages; if (more) s.more = true;
      } else if (kind === "image") {
        let blob = new Blob([bytes as BlobPart], { type: pictureType(job.path) });
        let bmp = await bitmap(blob).catch(() => null);
        if (!bmp) { const url = (await job.picture?.()) ?? ""; if (url) bmp = await bitmap((blob = await (await fetch(url)).blob())); }
        if (!bmp) throw new Error("This kind of picture can't be shown here.");
        const fit = Math.min(PAGE_W / bmp.width, PAGE_H / bmp.height), { width: w, height: h } = bmp;
        // A page is never shown much larger than this, and a poster at full size takes a gigabyte to hold.
        if (w * h > 16e6) { const k = Math.min(1, (PAGE_W * 3) / w, (PAGE_H * 3) / h), c = new OffscreenCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height); blob = await c.convertToBlob({ type: "image/webp", quality: 0.9 }); }
        bmp.close();
        s.pages = [{ w: w * fit, h: h * fit, html: "", text: "", image: blob }];
      } else if (kind === "html") s.pages = await webPages(readText(bytes).text);
      else s.pages = await (await import("./office-pages.ts")).officePages(job.path, kind, bytes);
      if (/^<div class="(?:flow [^"]*goes-on"|cells leaf(?: bare)?" data-more)/.test(s.pages.at(-1)?.html ?? "")) s.more = true;
      void put("stills", job.key, s);
    } catch (e) {
      const { name = "", message = String(e) } = e as Error;
      s.error = name === "PasswordException" ? "It is protected with a password." : name === "InvalidPDFException" || /PDF/.test(message) || /^(Range|Type|Syntax|Reference)Error$/.test(name) ? "It may be damaged." : bytesLeft === 0 ? "It is empty." : message;
    }
    settle(s);
    await new Promise((r) => setTimeout(r));
  }
  working--;
}

/** Web pages are shown as they look 816 pixels wide, cut into sheets. Scripts and outside links are taken out. */
async function webPages(source: string): Promise<Page[]> {
  if (nested(source) > 600) throw new Error("It is too deeply nested to show.");
  const doc = DOMPurify.sanitize(source, { WHOLE_DOCUMENT: true, ADD_TAGS: ["style"], FORBID_TAGS: ["script", "iframe", "object", "embed", "base", "meta", "link", "form"] });
  const f = document.createElement("iframe");
  f.setAttribute("sandbox", "allow-same-origin"); // only to measure it; without allow-scripts nothing in it can run
  f.scrolling = "no";
  f.style.cssText = `position:fixed;left:0;top:0;width:${PAGE_W}px;height:${PAGE_H}px;opacity:0;pointer-events:none;border:0;z-index:-1`;
  await new Promise<void>((ok) => { f.onload = () => ok(); setTimeout(ok, 4000); f.srcdoc = doc; document.body.append(f); });
  const root = f.contentDocument?.documentElement, n = Math.min(40, Math.max(1, Math.ceil(((root?.scrollHeight ?? 0) - 24) / PAGE_H))), text = f.contentDocument?.body?.innerText ?? "";
  f.remove();
  return Array.from({ length: n }, (_, i) => ({ w: PAGE_W, h: PAGE_H, html: "", text: i ? "" : text, frame: { doc, top: i * PAGE_H } }));
}

/** How many boxes are open inside each other at most. Some files have tens of thousands, which would stop everything. */
function nested(source: string): number { let deep = 0, most = 0; for (const m of source.matchAll(/<(\/?)(?:div|span|table|ul|font|b|i)\b/gi)) { deep += m[1] ? -1 : 1; if (deep < 0) deep = 0; if (deep > most) most = deep; } return most; }

/** Older Pages documents carry every page along as a PDF. */
const pdfIn = async (b: Uint8Array): Promise<Uint8Array | null> => { if (!isZip(b)) return null; const z = new Zip(b); return z.bytes(z.find(/(^|\/)QuickLook\/Preview\.pdf$/i)); };

/** Pages waiting for their picture. A book can ask for hundreds at once, and a few at a time is all that fits in memory. */
const line: { at: number; i: number; wanted: () => boolean; run: () => Promise<void> }[] = [];
let painting = 0;
async function paint(): Promise<void> {
  if (painting >= 2) return;
  painting++;
  while (line.length) {
    // What was asked for last is what is being looked at now. Within that, from the first page on.
    let best = 0;
    for (let k = 1; k < line.length; k++) { const a = line[k]!, b = line[best]!; if (a.at > b.at + 60 || (a.at > b.at - 60 && a.i < b.i)) best = k; }
    const job = line.splice(best, 1)[0]!;
    if (job.wanted()) await job.run();
  }
  painting--;
}
/** A PDF page's picture, drawn the first time someone sees it. Null when nobody wants it any more. */
export async function pictureOf(key: string, i: number, small: boolean, read: () => Promise<Uint8Array>, wanted: () => boolean): Promise<Blob | null> {
  const name = `${key}:${i}${small ? ":s" : ""}`, saved = await get<Blob>("pictures", name);
  if (saved) return saved;
  return new Promise((ok, no) => {
    line.push({ at: performance.now(), i, wanted: () => { const w = wanted(); if (!w) ok(null); return w; }, run: async () => {
      try { const b = await (await import("./pdf-pages.ts")).pdfPicture(key, async () => { const all = await read(); return (await pdfIn(all)) ?? all; }, i, small); void put("pictures", name, b); ok(b); } catch (e) { no(e); }
    } });
    void paint();
  });
}
