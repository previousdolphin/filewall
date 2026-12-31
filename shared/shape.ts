// The shape a document has on the wall. It is one short text on the document's record, next to where it hangs, so it
// goes wherever the record goes. Only the frame changes. The file doesn't know about it.
//
//   ""                         whatever the look says, and a plain window if it says nothing
//   "plain"                    a plain window, whatever the look says
//   "oval", "torn 12"          one of the names below, with numbers after it
//   "path M0 0 L100 0 … Z"     any outline. 0 0 is the top left corner of the window and 100 100 the bottom right

import { CLOSED, FINISHES, isThing, SETS, THINGS } from "./things.ts";

export const MOST_SHAPE = 4000;
type Op = ["M" | "L", number, number] | ["Q", number, number, number, number] | ["C", number, number, number, number, number, number] | ["Z"];
interface Box { w: number; h: number; /** So that no two torn pages are torn alike. */ seed: number }
interface Named { name: string; about: string; draw(n: number[], b: Box, words: string[]): Op[] }

/** How far a tab reaches out of the window, and how far anything may. In lattice units, where a page is 816 wide. */
export const TAB = 150;
export const REACH = 0.3;

const poly = (pts: [number, number][]): Op[] => [...pts.map(([x, y], i): Op => [i ? "L" : "M", x, y]), ["Z"]];
const part = (n: number | undefined, was: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n ?? was));
/** The same numbers for the same seed, everywhere. */
const dice = (seed: number) => { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; for (let i = 0; i < 4; i++) s = (s * 16807) % 2147483647; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const K = 0.5523;
const oval = (cx: number, cy: number, rx: number, ry: number): Op[] => [["M", cx, cy - ry], ["C", cx + rx * K, cy - ry, cx + rx, cy - ry * K, cx + rx, cy], ["C", cx + rx, cy + ry * K, cx + rx * K, cy + ry, cx, cy + ry], ["C", cx - rx * K, cy + ry, cx - rx, cy + ry * K, cx - rx, cy], ["C", cx - rx, cy - ry * K, cx - rx * K, cy - ry, cx, cy - ry], ["Z"]];
/** A smooth closed line through some points. */
const smooth = (p: [number, number][]): Op[] => { const n = p.length, at = (i: number) => p[(i + n) % n]!, out: Op[] = [["M", ...at(0)]]; for (let i = 0; i < n; i++) { const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; out.push(["C", b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6, c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6, c[0], c[1]]); } out.push(["Z"]); return out; };

/** A side of a puzzle piece, from left to right. Tabs stand at `at` (0 to 1), out of the piece or into it. */
function side(len: number, tabs: { at: number; out: boolean }[]): Op[] {
  const out: Op[] = [];
  for (const t of tabs) {
    const x = t.at * len, r = Math.min(TAB, len * 0.2), d = t.out ? -1 : 1, p = (u: number, v: number): [number, number] => [x + u * r, v * r * d];
    out.push(["L", ...p(-0.42, 0)], ["C", ...p(-0.1, 0), ...p(-0.22, 0.22), ...p(-0.3, 0.38)], ["C", ...p(-0.62, 0.98), ...p(0.62, 0.98), ...p(0.3, 0.38)], ["C", ...p(0.22, 0.22), ...p(0.1, 0), ...p(0.42, 0)]);
  }
  out.push(["L", len, 0]);
  return out;
}
const turn = (ops: Op[], f: (x: number, y: number) => [number, number]): Op[] => ops.map((o) => { const out: number[] = []; for (let i = 1; i < o.length; i += 2) out.push(...f(o[i] as number, o[i + 1] as number)); return [o[0], ...out] as Op; });
const tabsIn = (s: string | undefined) => (s ?? "0").split(",").flatMap((t) => { const n = Number(t); return n && Math.abs(n) < 100 ? [{ at: Math.abs(n) / 100, out: n > 0 }] : []; }).slice(0, 40).sort((a, b) => a.at - b.at);

/** Paper torn by hand: a slow bend with a fine edge on it. */
function torn(deep: number, sides: number, { w, h, seed }: Box): Op[] {
  const r = dice(seed), pts: [number, number][] = [], edge = (len: number, on: boolean, put: (along: number, inward: number) => [number, number]) => {
    if (!on) { pts.push(put(0, 0)); return; }
    const n = Math.max(8, Math.min(120, Math.round(len / 26))), a = r() * 6, b = r() * 6;
    for (let i = 0; i < n; i++) pts.push(put(((i + r() * 0.7) / n) * len, deep * (0.45 + 0.22 * Math.sin(i / 3.1 + a) + 0.16 * Math.sin(i / 1.3 + b) + (r() - 0.5) * 0.42)));
  };
  edge(w, !!(sides & 1), (a, i) => [a, i]); edge(h, !!(sides & 2), (a, i) => [w - i, a]); edge(w, !!(sides & 4), (a, i) => [w - a, h - i]); edge(h, !!(sides & 8), (a, i) => [i, h - a]);
  return poly(pts);
}

export const SHAPES: Record<string, Named> = {
  oval: { name: "Oval", about: "", draw: (_, { w, h }) => oval(w / 2, h / 2, w / 2, h / 2) },
  circle: { name: "Circle", about: "", draw: (_, { w, h }) => oval(w / 2, h / 2, Math.min(w, h) / 2, Math.min(w, h) / 2) },
  round: { name: "Rounded", about: "how round, 1 to 50", draw: (n, { w, h }) => { const r = (part(n[0], 12, 0, 50) / 100) * Math.min(w, h), k = r * (1 - K); return [["M", r, 0], ["L", w - r, 0], ["C", w - k, 0, w, k, w, r], ["L", w, h - r], ["C", w, h - k, w - k, h, w - r, h], ["L", r, h], ["C", k, h, 0, h - k, 0, h - r], ["L", 0, r], ["C", 0, k, k, 0, r, 0], ["Z"]]; } },
  arch: { name: "Arch", about: "", draw: (_, { w, h }) => { const r = Math.min(w / 2, h); return [["M", 0, h], ["L", 0, r], ["C", 0, r - r * K, w / 2 - (w / 2) * K, 0, w / 2, 0], ["C", w / 2 + (w / 2) * K, 0, w, r - r * K, w, r], ["L", w, h], ["Z"]]; } },
  torn: { name: "Torn", about: "how deep, 1 to 20, and which sides: 1 top, 2 right, 4 bottom, 8 left, added up", draw: (n, b) => torn((part(n[0], 5, 1, 20) / 100) * 816, part(n[1], 15, 0, 15), b) },
  jigsaw: { name: "Puzzle", about: "four sides, top right bottom left. Each is a list of places along the side in percent, counted from the left or the top: 50 is a tab in the middle, -50 a hole, 0 is straight. Example: jigsaw 0 50 50,-80 -50", draw: (_, { w, h }, t) => { const [a, b, c, d] = t.length ? t : ["-50", "50", "50", "-50"]; return [["M", 0, 0], ...side(w, tabsIn(a)), ...turn(side(h, tabsIn(b)), (x, y) => [w - y, x]), ...turn(side(w, tabsIn(c).map((q) => ({ ...q, at: 1 - q.at })).reverse()), (x, y) => [w - x, h - y]), ...turn(side(h, tabsIn(d).map((q) => ({ ...q, at: 1 - q.at })).reverse()), (x, y) => [y, h - x]), ["Z"]]; } },
  stamp: { name: "Stamp", about: "how large the holes are, 1 to 10", draw: (n, { w, h }) => {
    const r0 = (part(n[0], 3, 1, 10) / 100) * 816, run = (len: number): Op[] => { const c = Math.max(2, Math.round(len / (r0 * 3))), step = len / c, r = step / 3, k = r * K, out: Op[] = []; for (let i = 0; i < c; i++) { const m = (i + 0.5) * step; out.push(["L", m - r, 0], ["C", m - r, k, m - k, r, m, r], ["C", m + k, r, m + r, k, m + r, 0]); } out.push(["L", len, 0]); return out; };
    return [["M", 0, 0], ...run(w), ...turn(run(h), (x, y) => [w - y, x]), ...turn(run(w), (x, y) => [w - x, h - y]), ...turn(run(h), (x, y) => [y, h - x]), ["Z"]];
  } },
  pinned: { name: "Pinned", about: "a sheet hung a little crooked. How much of the wall shows around it, 1 to 12", draw: (n, { w, h, seed }) => {
    const m = (part(n[0], 5, 1, 12) / 100) * 816, r = dice(seed), t = (r() - 0.5) * m * 0.7, u = (t * (h - 2 * m)) / (w - 2 * m), dy = (r() - 0.5) * m * 0.3, k = Math.min(Math.abs(u), m * 0.45) * Math.sign(u);
    return poly([[m + k / 2, m + dy - t / 2], [w - m + k / 2, m + dy + t / 2], [w - m - k / 2, h - m + dy + t / 2], [m - k / 2, h - m + dy - t / 2]]);
  } },
  ticket: { name: "Ticket", about: "how large the bites are, 2 to 30", draw: (n, { w, h }) => { const r = (part(n[0], 9, 2, 30) / 100) * Math.min(w, h), m = h / 2, k = r * K; return [["M", 0, 0], ["L", w, 0], ["L", w, m - r], ["C", w - k, m - r, w - r, m - k, w - r, m], ["C", w - r, m + k, w - k, m + r, w, m + r], ["L", w, h], ["L", 0, h], ["L", 0, m + r], ["C", k, m + r, r, m + k, r, m], ["C", r, m - k, k, m - r, 0, m - r], ["Z"]]; } },
  cut: { name: "Cut corners", about: "how much, 1 to 50", draw: (n, { w, h }) => { const r = (part(n[0], 14, 1, 50) / 100) * Math.min(w, h); return poly([[r, 0], [w - r, 0], [w, r], [w, h - r], [w - r, h], [r, h], [0, h - r], [0, r]]); } },
  hexagon: { name: "Hexagon", about: "", draw: (_, { w, h }) => poly([[w / 2, 0], [w, h / 4], [w, (h * 3) / 4], [w / 2, h], [0, (h * 3) / 4], [0, h / 4]]) },
  diamond: { name: "Diamond", about: "", draw: (_, { w, h }) => poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]) },
  blob: { name: "Pebble", about: "how uneven, 1 to 40", draw: (n, { w, h, seed }) => { const r = dice(seed), u = part(n[0], 18, 1, 40) / 100, c = 9; return smooth(Array.from({ length: c }, (_, i): [number, number] => { const a = (i / c) * Math.PI * 2, q = 1 - r() * u, s = 0.94; return [w / 2 + (Math.cos(a) * w * q * s) / 2, h / 2 + (Math.sin(a) * h * q * s) / 2]; })); } },
  star: { name: "Star", about: "how many points, 4 to 24", draw: (n, { w, h }) => { const c = Math.round(part(n[0], 12, 4, 24)); return poly(Array.from({ length: c * 2 }, (_, i): [number, number] => { const a = (i / (c * 2)) * Math.PI * 2 - Math.PI / 2, q = i % 2 ? 0.8 : 1; return [w / 2 + (Math.cos(a) * w * q) / 2, h / 2 + (Math.sin(a) * h * q) / 2]; })); } },
};

const COUNT: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6, S: 4, Z: 0 };
/** An outline as people and programs write it for SVG, in percent of the window. Null when it isn't one. */
function drawn(d: string): Op[] | null {
  const t = d.match(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  if (!t.length || d.replace(/[a-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|[\s,]/gi, "") || !/^m$/i.test(t[0]!)) return null;
  const out: Op[] = [];
  let x = 0, y = 0, x0 = 0, y0 = 0, i = 0, c = "", px = 0, py = 0, was = "";
  while (i < t.length) {
    if (/[a-z]/i.test(t[i]!)) c = t[i++]!; else if (c === "M") c = "L"; else if (c === "m") c = "l"; else if (!c || /z/i.test(c)) return null;
    const up = c.toUpperCase(), n = COUNT[up], rel = c !== up;
    if (n === undefined || out.length > 1500) return null;
    const v = t.slice(i, i + n).map(Number);
    if (v.length < n || v.some((q) => !Number.isFinite(q))) return null;
    i += n;
    const at = (k: number): [number, number] => [v[k]! + (rel ? x : 0), v[k + 1]! + (rel ? y : 0)];
    if (up === "Z") { out.push(["Z"]); x = x0; y = y0; }
    else if (up === "M") { [x, y] = at(0); x0 = x; y0 = y; out.push(["M", x, y]); }
    else if (up === "L") { [x, y] = at(0); out.push(["L", x, y]); }
    else if (up === "H") { x = v[0]! + (rel ? x : 0); out.push(["L", x, y]); }
    else if (up === "V") { y = v[0]! + (rel ? y : 0); out.push(["L", x, y]); }
    else if (up === "Q" || up === "T") { const [a, b] = up === "Q" ? at(0) : was === "Q" ? [2 * x - px, 2 * y - py] : [x, y], e = at(up === "Q" ? 2 : 0); out.push(["Q", a, b, ...e]); px = a; py = b; [x, y] = e; }
    else { const s = up === "S", [a, b] = !s ? at(0) : was === "C" ? [2 * x - px, 2 * y - py] : [x, y], [p, q] = at(s ? 0 : 2), e = at(s ? 2 : 4); out.push(["C", a, b, p, q, ...e]); px = p; py = q; [x, y] = e; }
    was = up === "T" ? "Q" : up === "S" ? "C" : up;
  }
  if (out.length < 3) return null;
  if (out.at(-1)![0] !== "Z") out.push(["Z"]);
  return out;
}

/** What is wrong with a shape, in words that help. Empty when nothing is. */
export function wrongShape(s: unknown): string {
  if (typeof s !== "string") return "A shape is a text.";
  const t = s.trim();
  if (!t || t === "plain") return "";
  if (t.length > MOST_SHAPE) return `A shape has at most ${MOST_SHAPE} letters.`;
  if (isThing(t)) return "";
  if (/^path\s/.test(t)) return drawn(t.slice(5)) ? "" : "That path can't be read. Use M, L, H, V, Q, T, C, S and Z with numbers in percent of the window. Arcs (A) don't work, use C.";
  const [name, ...rest] = t.split(/\s+/);
  if (!Object.hasOwn(SHAPES, name!)) return `There is no shape called ${name!.slice(0, 30)}. There are ${Object.keys(SHAPES).join(", ")}, plain, path, and the things ${Object.keys(THINGS).join(", ")}.`;
  if (rest.length > 8 || rest.some((r) => !/^[-+\d.,]{1,200}$/.test(r))) return `After ${name} there can only be numbers.`;
  return "";
}
/** For records that come from somewhere else: a shape that can be drawn, or none. */
export const toShape = (s: unknown): string => (typeof s === "string" && !wrongShape(s) ? s.trim() : "");

/** The outline for a window of this size, for `clip-path: path()` and for `Path2D`. Empty for a plain window. */
export function outline(shape: string, w: number, h: number, id: string): string {
  const t = shape.trim();
  if (!t || t === "plain" || isThing(t) || wrongShape(t)) return "";
  let seed = 7; for (let i = 0; i < id.length; i++) seed = (seed * 31 + id.charCodeAt(i)) >>> 0;
  let ops: Op[];
  if (t.startsWith("path")) ops = turn(drawn(t.slice(5))!, (x, y) => [(x / 100) * w, (y / 100) * h]);
  else { const [name, ...rest] = t.split(/\s+/); ops = SHAPES[name!]!.draw(rest.map(Number).filter(Number.isFinite), { w, h, seed }, rest); }
  // Nothing reaches further out than this, so a shape can't cover the wall.
  const most = REACH * 816, fit = (v: number, max: number) => Math.round(Math.min(max + most, Math.max(-most, v)) * 10) / 10;
  return turn(ops, (x, y) => [fit(x, w), fit(y, h)]).map((o) => `${o[0]}${o.slice(1).join(" ")}`).join("");
}

export interface Piece { id: string; x: number; y: number; w: number; h: number }
/** Shapes that make windows fit into each other like a puzzle, wherever two of them touch. */
export function puzzle(all: Piece[], roll: (a: string, b: string) => boolean = (a, b) => { let n = 0; for (const c of a + b) n = (n * 31 + c.charCodeAt(0)) >>> 0; return ((n >>> 7) ^ (n >>> 13)) % 2 === 0; }): Map<string, string> {
  const sides = new Map(all.map((p) => [p.id, [[], [], [], []] as string[][]])), near = (a: number, b: number) => Math.abs(a - b) < 2, pct = (v: number) => String(Math.round(v * 1000) / 10);
  const put = (a: Piece, sa: number, b: Piece, sb: number, from: number, to: number, a0: number, la: number, b0: number, lb: number) => { if (to - from < 200) return; const m = (from + to) / 2, out = roll(a.id, b.id); sides.get(a.id)![sa]!.push(`${out ? "" : "-"}${pct((m - a0) / la)}`); sides.get(b.id)![sb]!.push(`${out ? "-" : ""}${pct((m - b0) / lb)}`); };
  const left = new Map<number, Piece[]>(), top = new Map<number, Piece[]>(), key = (v: number) => Math.round(v / 4), add = (m: Map<number, Piece[]>, k: number, p: Piece) => { const l = m.get(k); if (l) l.push(p); else m.set(k, [p]); };
  for (const p of all) { add(left, key(p.x), p); add(top, key(p.y), p); }
  const by = (m: Map<number, Piece[]>, v: number) => [key(v) - 1, key(v), key(v) + 1].flatMap((k) => m.get(k) ?? []);
  for (const a of all) {
    for (const b of by(left, a.x + a.w)) if (b !== a && near(b.x, a.x + a.w)) put(a, 1, b, 3, Math.max(a.y, b.y), Math.min(a.y + a.h, b.y + b.h), a.y, a.h, b.y, b.h);
    for (const b of by(top, a.y + a.h)) if (b !== a && near(b.y, a.y + a.h)) put(a, 2, b, 0, Math.max(a.x, b.x), Math.min(a.x + a.w, b.x + b.w), a.x, a.w, b.x, b.w);
  }
  return new Map([...sides].map(([id, s]) => [id, `jigsaw ${s.map((t) => t.join(",") || "0").join(" ")}`]));
}

/** For agents. */
export const shapeGuide = (): string => `A shape is one text:\n${Object.entries(SHAPES).map(([k, s]) => `- ${k}${s.about ? ` (${s.about})` : ""}`).join("\n")}\n- plain (an ordinary window), or empty (whatever the look says)\n- path, and then an outline like in SVG, with M L H V Q T C S Z. 0 0 is the top left corner of the window and 100 100 the bottom right. It may reach out of the window, from -20 to 120, and what reaches out lies over its neighbours. A hole in one window and the same bulge in the next fit into each other.
- a thing, which stands on the wall as a solid object with the document's own cover: ${Object.entries(THINGS).map(([k, t]) => `${k} (${t.about})`).join(", ")}. Add ${FINISHES.join(", ")} for its surface: case matte
- like <id>, for a drawing of your own: an .svg document on this wall that has {{title}}, {{cover}}, {{year}}, {{note}} or {{tint}} where the document's own belongs. It is only ever used as a picture, 816 by 1096.
Areas have a backdrop, see dress_area: ${Object.entries(SETS).map(([k, s]) => `${k}${s.shelf ? " (shelf)" : ""}`).join(", ")}.
Closed, an area is one of: ${Object.entries(CLOSED).map(([k, c]) => `${k} (${c.about})`).join(", ")}, or any thing.`;
