// The words of a PDF and the rough shape of its first page. Works the same in Node and in a browser.
import type * as Pdf from "pdfjs-dist";
import { PAGE_H, PAGE_W } from "./lattice.ts";
import type { Mark } from "./sketch.ts";
import type { PdfReader } from "./skim.ts";

const MOST_PAGES = 600;

export const pdfReader = (pdfjs: Pick<typeof Pdf, "getDocument">): PdfReader => async (bytes) => {
  const task = pdfjs.getDocument({ data: bytes, enableXfa: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }), doc = await task.promise, marks: Mark[] = [];
  let text = "";
  try {
    for (let i = 1; i <= Math.min(doc.numPages, MOST_PAGES); i++) {
      const page = await doc.getPage(i), v = page.getViewport({ scale: 1 }), k = Math.min(PAGE_W / v.width, PAGE_H / v.height) / 8, off = (PAGE_W / 8 - v.width * k) / 2;
      for (const it of (await page.getTextContent()).items) {
        if (!("str" in it)) continue;
        text += it.str + (it.hasEOL ? "\n" : "");
        if (i === 1 && it.str.trim()) { const [a, b, c, d, e, f] = it.transform as number[], [x, y] = v.convertToViewportPoint(e!, f!) as [number, number], size = Math.hypot(c!, d!) || 10; if (Math.abs(b!) < Math.abs(a!) * 0.2) marks.push({ x: off + x * k, y: (y - size * 0.8) * k, w: it.width * k, h: size * k, tone: size > 16 ? 96 : 158 }); }
      }
      text += "\n";
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return { text, pages: doc.numPages, marks };
};
