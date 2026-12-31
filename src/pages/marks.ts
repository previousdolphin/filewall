// A rough picture of a page: a few hundred bytes that say where its lines of text are and how dark they look.
import { type Mark, readMarks, setPage, SKETCH_H, SKETCH_W, writeMarks } from "../../shared/sketch.ts";
import type { Page } from "./flatten.ts";

export const isPicture = (look: string) => look.startsWith("data:");
/** A picture that is written out in its address. Not every page may fetch those, so it is read by hand. */
export async function blobOf(look: string): Promise<Blob> {
  const m = /^data:([^;,]*);base64,/.exec(look);
  return m ? new Blob([Uint8Array.from(atob(look.slice(m[0].length)), (c) => c.charCodeAt(0))], { type: m[1]! }) : (await fetch(look)).blob();
}
const shade = (tone: number) => `rgb(${tone} ${Math.min(255, tone + 6)} ${Math.min(255, tone + 9)})`;

/** Draws one onto a canvas, filling the given box. */
export function sketch(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, look: string, x: number, y: number, w: number, h: number): void {
  const sx = w / SKETCH_W, sy = h / SKETCH_H;
  let tone = -1;
  for (const m of readMarks(look)) {
    if (m.tone !== tone) g.fillStyle = shade((tone = m.tone));
    g.fillRect(x + m.x * sx, y + m.y * sy, m.w * sx, Math.max(0.5, m.h * sy * 0.62));
  }
}

const pages = new WeakMap<Page, string>();
/** One made from the words of a page that has been drawn. */
export function sketchOf(page: Page): string {
  let look = pages.get(page);
  if (look === undefined) pages.set(page, (look = page.text ? writeMarks(setPage(page.text.split("\n").map((text) => ({ text, size: 15, after: 5 }))).marks) : ""));
  return look;
}

const made = new Map<string, string>();
/** The same as a drawing that can stand in for the page until the real one is there. */
export function sketchSvg(look: string): string {
  const have = made.get(look);
  if (have !== undefined) return have;
  const tones = new Map<number, string>();
  for (const m of readMarks(look) as Mark[]) tones.set(m.tone, `${tones.get(m.tone) ?? ""}M${m.x} ${m.y}h${m.w}v${(m.h * 0.6).toFixed(1)}h-${m.w}z`);
  const svg = `<svg viewBox="0 0 ${SKETCH_W} ${SKETCH_H}" preserveAspectRatio="none">${[...tones].map(([t, d]) => `<path fill="${shade(t)}" d="${d}"/>`).join("")}</svg>`;
  if (made.size > 800) made.clear();
  made.set(look, svg);
  return svg;
}
