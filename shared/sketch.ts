// The rough picture of a page that a quick read leaves behind. Five bytes for each mark, as text.
import { PAGE_H, PAGE_W } from "./lattice.ts";

/** One step is eight pixels on the page. */
export const STEP = 8, SKETCH_W = PAGE_W / STEP, SKETCH_H = PAGE_H / STEP;
export interface Mark { x: number; y: number; w: number; h: number; /** From 0, black, to 255, white. */ tone: number }

const byte = (n: number, most: number) => Math.max(0, Math.min(most, Math.round(n)));
export function writeMarks(marks: Mark[]): string {
  const b = new Uint8Array(marks.length * 5);
  marks.forEach((m, i) => { const x = byte(m.x, SKETCH_W - 1), y = byte(m.y, SKETCH_H - 1); b.set([x, y, byte(m.w, SKETCH_W - x) || 1, byte(m.h, SKETCH_H - y) || 1, byte(m.tone, 255)], i * 5); });
  let s = "";
  for (let i = 0; i < b.length; i += 4000) s += String.fromCharCode(...b.subarray(i, i + 4000));
  return btoa(s);
}
export function readMarks(look: string): Mark[] {
  if (!look) return [];
  const s = atob(look), out: Mark[] = [];
  for (let i = 0; i + 4 < s.length; i += 5) out.push({ x: s.charCodeAt(i), y: s.charCodeAt(i + 1), w: s.charCodeAt(i + 2), h: s.charCodeAt(i + 3), tone: s.charCodeAt(i + 4) });
  return out;
}

/** A run of text as it will be set: how big, how it is aligned, and how much air there is around it. All in page pixels. */
export interface Run {
  text: string; size: number; bold?: boolean; align?: "left" | "center" | "right" | "both"; indent?: number; hanging?: number; before?: number; after?: number;
  /** Line height, and the width of a letter, as a share of the size. */
  lead?: number; letter?: number;
  tone?: number;
  /** Starts a new page. */
  turn?: boolean;
  /** A picture instead of words. */
  picture?: { w: number; h: number };
  /** A table row: what is in each cell. */
  cells?: Run[][];
}
export interface Sheet { w: number; h: number; top: number; right: number; bottom: number; left: number }
export const LETTER: Sheet = { w: PAGE_W, h: PAGE_H, top: 96, right: 96, bottom: 96, left: 96 };

/** Sets text the way a page would, roughly. Gives the marks of the first page and a guess at how many there are. */
export function setPage(runs: Run[], sheet: Sheet = LETTER): { marks: Mark[]; pages: number } {
  const k = Math.min(PAGE_W / sheet.w, PAGE_H / sheet.h) / STEP, off = (SKETCH_W - sheet.w * k) / 2, marks: Mark[] = [], foot = sheet.h - sheet.bottom;
  let pages = 1;
  const mark = (x: number, y: number, w: number, h: number, tone: number) => { if (pages === 1 && marks.length < 400) marks.push({ x: off + x * k, y: y * k, w: w * k, h: h * k, tone }); };
  const set = (list: Run[], left: number, room: number, y: number, inside: boolean): number => {
    for (const r of list) {
      if (r.turn && !inside && (y > sheet.top || pages > 1)) { pages++; y = sheet.top; }
      if (r.cells) {
        const wide = room / Math.max(1, r.cells.length), was = pages;
        let low = y;
        r.cells.forEach((c, i) => { low = Math.max(low, set(c, left + i * wide + 7, wide - 14, y, true)); });
        if (low > foot && pages === was && !inside) { pages++; y = sheet.top; } else y = low + 3;
        continue;
      }
      if (r.picture) {
        const f = Math.min(1, room / r.picture.w), h = r.picture.h * f;
        if (y + h > foot && !inside && y > sheet.top) { pages++; y = sheet.top; }
        mark(left + (r.align === "center" ? (room - r.picture.w * f) / 2 : 0), y, r.picture.w * f, h / 0.62, 186);
        y += h; continue;
      }
      const high = r.size * (r.lead ?? 1.2), indent = r.indent ?? 0, wide = Math.max(24, room - indent), letter = r.size * (r.letter ?? (r.bold ? 0.53 : 0.475)), all = r.text.length * letter + (r.hanging ?? 0), lines = Math.min(100_000, Math.max(1, Math.ceil(all / wide))); // damaged files have letters as large as a house
      y += r.before ?? 0;
      for (let i = 0; i < lines; i++) {
        if (y + high > foot && !inside) { pages++; y = sheet.top; }
        if (pages === 1 && y < foot && r.text.trim()) {
          // Lines rarely fill the measure to the last letter unless they are justified.
          const w = i === lines - 1 ? Math.max(letter, all - wide * i) : r.align === "both" ? wide : wide * (0.93 + 0.07 * Math.abs(Math.sin(i * 7.3 + r.text.length))), first = i === 0 && r.align !== "center" && r.align !== "right" ? (r.hanging ?? 0) : 0;
          mark(left + indent + (r.align === "center" ? (wide - w) / 2 : r.align === "right" ? wide - w : first), y + high * 0.2, w - first, r.size * 0.9, r.tone ?? (r.bold || r.size > 20 ? 96 : 158));
        } else if (pages > 400) return y;
        y += high;
      }
      y += r.after ?? 0;
    }
    return y;
  };
  set(runs, sheet.left, sheet.w - sheet.left - sheet.right, sheet.top, false);
  return { marks, pages };
}
