// Behind the start screens: a small wall, so you see what this is before there is anything on it. Its pages
// click into the same lattice, one to a square.
import { useEffect, useRef } from "react";
import { looks } from "./look.ts";
import { type Mark, type Run, setPage, SKETCH_H, SKETCH_W } from "../../shared/sketch.ts";

/** The squares are those of the lattice behind them. The strip on top is where a window has its title. */
const X = 40, Y = 24, W = SKETCH_W, STRIP = 5, H = SKETCH_H + STRIP;
/** Groups as they might hang: across, down, how many across, how many in all, and what they are. */
const GROUPS: [number, number, number, number, Kind][] = [[0, 0, 3, 8, "chapter"], [4, 0, 3, 8, "photo"], [0, 4, 2, 5, "letter"], [3, 4, 3, 7, "notes"], [8, 0, 4, 11, "notes"], [7, 4, 3, 7, "sheet"], [13, 0, 3, 7, "letter"], [11, 4, 3, 8, "chapter"], [0, 8, 4, 8, "sheet"], [5, 8, 3, 6, "chapter"], [9, 8, 4, 8, "photo"]];
type Kind = "chapter" | "letter" | "notes" | "sheet" | "photo";
const PHOTOS = ["#c9b27c", "#8fa9b3", "#5e7f8c", "#b7a58a", "#7d9a86", "#d3c7ab"];

export function Pasteup() {
  const box = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = box.current!, room = c.parentElement!, draw = () => {
      const d = devicePixelRatio || 1, w = room.clientWidth, h = room.clientHeight, card = room.querySelector("section")!.getBoundingClientRect(), first = Math.ceil((card.right + 12 - X) / W);
      c.width = Math.round(w * d); c.height = Math.round(h * d); c.style.width = `${w}px`; c.style.height = `${h}px`;
      const g = c.getContext("2d")!;
      g.scale(d, d);
      let n = 0;
      for (const [gx, gy, across, all, kind] of GROUPS) for (let i = 0; i < all; i++) { const x = X + (first + gx + (i % across)) * W, y = Y + (gy + Math.floor(i / across)) * H; n++; if (x < w && y < h) page(g, kind, x, y, (n * 7919) % 104_729 + 1); }
    };
    const o = new ResizeObserver(draw);
    o.observe(room);
    const worn = looks.subscribe(draw);
    return () => { o.disconnect(); worn(); };
  }, []);
  return <canvas ref={box} className="pasteup" aria-hidden="true" />;
}

function page(g: CanvasRenderingContext2D, kind: Kind, x: number, y: number, seed: number): void {
  let s = seed;
  const r = () => (s = (s * 48271) % 2147483647) / 2147483647, words = (n: number) => "x".repeat(Math.round(n));
  const c = looks.colours;
  g.fillStyle = c.paper; g.fillRect(x, y, W, H);
  g.fillStyle = c.printSoft; g.fillRect(x + 3, y + 1.8, 14 + r() * 24, 1.7);
  if (kind === "photo") { const wide = r() < 0.6 ? 0.68 : 0.98; g.fillStyle = PHOTOS[Math.floor(r() * PHOTOS.length)]!; g.fillRect(x, y + STRIP, W, (H - STRIP) * wide); g.fillStyle = "#ffffff2e"; g.beginPath(); g.moveTo(x, y + H * wide * (0.45 + r() * 0.2)); g.lineTo(x + W * (0.3 + r() * 0.2), y + H * wide * (0.3 + r() * 0.2)); g.lineTo(x + W, y + H * wide * (0.5 + r() * 0.2)); g.lineTo(x + W, y + (H - STRIP) * wide + STRIP); g.lineTo(x, y + (H - STRIP) * wide + STRIP); g.fill(); }
  else if (kind === "sheet") { for (let i = 0; i < 17; i++) for (let j = 0; j < 5; j++) { g.fillStyle = i ? "#c3ced3" : "#4d656f"; if (i && r() < 0.15) continue; g.fillRect(x + 9 + j * 17.5, y + 14 + i * 5, i ? 5 + r() * 8 : 14, 1.7); } }
  else {
    const runs: Run[] = kind === "chapter" ? [{ text: words(12), size: 13, align: "center", before: 40, after: 10 }, { text: words(14 + r() * 14), size: 24, bold: true, align: "center", after: 40 }] : kind === "letter" ? [{ text: words(20), size: 14, align: "right", after: 50 }, { text: words(12), size: 15, after: 16 }] : [{ text: words(10 + r() * 14), size: 26, bold: true, after: 14 }];
    for (let i = 0, most = kind === "letter" ? 3 + r() * 3 : 9; i < most; i++) runs.push({ text: words(120 + r() * 420), size: 15, lead: 1.6, hanging: kind === "chapter" ? -30 : 0, after: kind === "chapter" ? 0 : 14, ...(kind === "notes" && r() < 0.3 ? { text: words(12 + r() * 10), bold: true, size: 18 } : {}) });
    const marks: Mark[] = setPage(runs).marks, lit = r() < 0.16 ? Math.floor(4 + r() * 14) : -1;
    marks.forEach((m, i) => { m = { ...m, y: m.y + STRIP }; if (m.y > H - 9) return; if (i === lit) { g.fillStyle = c.lit; g.fillRect(x + m.x + m.w * 0.3, y + m.y - 0.8, 16, m.h + 0.8); } const t = Math.max(120, m.tone); g.fillStyle = `rgb(${t} ${t + 9} ${t + 13})`; g.fillRect(x + m.x, y + m.y, m.w, Math.max(0.8, m.h * 0.6)); });
  }
  g.strokeStyle = c.hair; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, W, H);
}
