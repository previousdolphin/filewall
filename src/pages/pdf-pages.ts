import "../older.ts";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "./pdf-worker.ts?worker&url";
import { PAGE_H, PAGE_W } from "../../shared/lattice.ts";
import type { Page } from "./flatten.ts";

const open = new Map<string, Promise<PDFDocumentProxy>>();
const MAX = 3000;

function load(hash: string, bytes: () => Promise<Uint8Array>): Promise<PDFDocumentProxy> {
  let p = open.get(hash);
  if (!p) {
    p = (async () => {
      const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs"); // for older browsers too
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      return pdfjs.getDocument({ data: (await bytes()).slice(), enableXfa: false }).promise;
    })();
    open.set(hash, p);
    p.catch(() => open.delete(hash));
    if (open.size > 6) { const [old, doc] = open.entries().next().value!; open.delete(old); void doc.then((d) => d.loadingTask.destroy()).catch(() => {}); }
  }
  return p;
}

/**
 * Every page, with the words on it. How many there are and how large is known at once, so `early` gets blank ones
 * to put up; reading the words of a long book takes a while. The picture of a page is made when someone looks at it.
 */
export async function pdfPages(hash: string, bytes: Uint8Array, early: (pages: Page[]) => void): Promise<{ pages: Page[]; more: boolean }> {
  const doc = await load(hash, async () => bytes), n = Math.min(doc.numPages, MAX), pages: Page[] = [], pen = new OffscreenCanvas(1, 1).getContext("2d")!;
  for (let i = 1; i <= n; i += 40) pages.push(...(await Promise.all(Array.from({ length: Math.min(40, n - i + 1) }, async (_, k): Promise<Page> => { const v = (await doc.getPage(i + k)).getViewport({ scale: 1 }), fit = Math.min(PAGE_W / v.width, PAGE_H / v.height); return { w: v.width * fit, h: v.height * fit, html: "", text: "", later: true }; }))));
  if (n > 2) early([...pages]);
  for (let i = 1; i <= n; i++) {
    const page = await doc.getPage(i), v = page.getViewport({ scale: 1 }), fit = Math.min(PAGE_W / v.width, PAGE_H / v.height), view = page.getViewport({ scale: fit });
    let html = "", text = "";
    for (const it of (await page.getTextContent()).items) {
      if (!("str" in it)) continue;
      if (!it.str) { if (it.hasEOL) { text += "\n"; html += "\n"; } continue; }
      const m = [view.transform[0]! * it.transform[0] + view.transform[2]! * it.transform[1], 0, 0, 0, view.transform[0]! * it.transform[4] + view.transform[2]! * it.transform[5] + view.transform[4]!, view.transform[1]! * it.transform[4] + view.transform[3]! * it.transform[5] + view.transform[5]!];
      const size = Math.hypot(it.transform[2], it.transform[3]) * fit || 10;
      pen.font = `${size}px sans-serif`;
      const squeeze = (it.width * fit) / (pen.measureText(it.str).width || 1);
      html += `<span style="left:${m[4]!.toFixed(1)}px;top:${(m[5]! - size * 0.86).toFixed(1)}px;font-size:${size.toFixed(1)}px;transform:scaleX(${squeeze.toFixed(3)})">${it.str.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}</span>${it.hasEOL ? "\n" : ""}`;
      text += it.str + (it.hasEOL ? "\n" : "");
    }
    pages[i - 1] = { ...pages[i - 1]!, html: `<div class="pdf-words">${html}</div>`, text };
  }
  return { pages, more: doc.numPages > n };
}

/** `small` is for pages that are seen from far away, many at a time. */
export async function pdfPicture(hash: string, bytes: () => Promise<Uint8Array>, i: number, small: boolean): Promise<Blob> {
  const page = await (await load(hash, bytes)).getPage(i + 1), v = page.getViewport({ scale: 1 }), fit = Math.min(PAGE_W / v.width, PAGE_H / v.height), view = page.getViewport({ scale: fit * (small ? 0.34 : 1.75) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(view.width); canvas.height = Math.ceil(view.height);
  await page.render({ canvas, viewport: view }).promise;
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("couldn't draw the page"))), "image/webp", 0.86));
}
