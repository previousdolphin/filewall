// The outlines of shapes: the ones Office knows by name, the ones people draw themselves, and OpenDocument's
// own way of writing them. Every function gives the way around the shape, in pixels from its corner.

import { all, attr, kids } from "./xml.ts";

type Point = [number, number];
/** A way to draw: without a fill, or without a line. */
export interface Stroke { d: string; bare?: boolean; still?: boolean }
const r = (n: number) => String(Math.round(n * 100) / 100), line = (p: Point[], close = true) => `M${p.map((q) => q.map(r).join(" ")).join("L")}${close ? "Z" : ""}`;
const round = (x: number, y: number, w: number, h: number) => `M${r(x)} ${r(y + h / 2)}A${r(w / 2)} ${r(h / 2)} 0 1 1 ${r(x + w)} ${r(y + h / 2)}A${r(w / 2)} ${r(h / 2)} 0 1 1 ${r(x)} ${r(y + h / 2)}Z`;
/** Corners, each cut or rounded by so much: top left, top right, bottom right, bottom left. */
const box = (w: number, h: number, c: number[], cut = false) => { const [a, b, d, e] = c as [number, number, number, number], arc = (q: number, x: number, y: number) => (!q ? "" : cut ? `L${r(x)} ${r(y)}` : `A${r(q)} ${r(q)} 0 0 1 ${r(x)} ${r(y)}`); return `M${r(a)} 0H${r(w - b)}${arc(b, w, b)}V${r(h - d)}${arc(d, w - d, h)}H${r(e)}${arc(e, 0, h - e)}V${r(a)}${arc(a, a, 0)}Z`; };
const ring = (n: number, w: number, h: number, inner = 0, turn = 0, dx = 0): string => line(Array.from({ length: inner ? n * 2 : n }, (_, i): Point => { const a = (i / (inner ? n * 2 : n)) * Math.PI * 2 - Math.PI / 2 + turn, k = inner && i % 2 ? inner : 1; return [dx + w / 2 + (Math.cos(a) * w * k) / 2, h / 2 + (Math.sin(a) * h * k) / 2]; }));
/** Part of an ellipse. Angles in degrees, clockwise from the right. */
const bend = (w: number, h: number, from: number, to: number, how: "arc" | "pie" | "chord") => { const at = (d: number): Point => [w / 2 + (Math.cos((d * Math.PI) / 180) * w) / 2, h / 2 + (Math.sin((d * Math.PI) / 180) * h) / 2], sweep = (((to - from) % 360) + 360) % 360 || 360, [a, b] = [at(from), at(from + Math.min(sweep, 359.9))]; return `${how === "pie" ? `M${r(w / 2)} ${r(h / 2)}L` : "M"}${a.map(r).join(" ")}A${r(w / 2)} ${r(h / 2)} 0 ${sweep > 180 ? 1 : 0} 1 ${b.map(r).join(" ")}${how === "arc" ? "" : "Z"}`; };

/** Shapes that are only a line, with nothing to fill. */
const OPEN = /^(line|straightConnector1|(bent|curved)Connector\d|arc|(left|right)(Brace|Bracket)|br(ace|acket)Pair)$/;
/** What can be changed about a shape. The usual value comes along. */
export type Adjust = (name: string, usual: number) => number;
/** A shape that has a name. What stands behind a bar are lines inside of it. */
export function preset(name: string, w: number, h: number, adj: Adjust = (_, d) => d): Stroke[] {
  const [d, ...inner] = (presetPath(name, w, h, adj) ?? box(w, h, [0, 0, 0, 0])).split("|") as [string, ...string[]];
  return OPEN.test(name) ? [{ d, bare: true }] : [{ d }, ...inner.map((q) => ({ d: q, bare: true }))];
}
export const heaped = (name: string): boolean => /Callout$|^cloud/.test(name);
function presetPath(name: string, w: number, h: number, adj: Adjust): string | null {
  const s = Math.min(w, h), a = (d: number, n = "adj") => adj(n, d) / 100_000, a1 = (d: number) => a(d, "adj1"), a2 = (d: number) => a(d, "adj2");
  const star = /^star(\d+)$/.exec(name);
  if (star) { const n = Math.max(3, Math.min(32, Number(star[1]))); return n === 5 ? ring(5, w * 1.0515, h * 1.1056, a(19_098) / 0.5, 0, w * -0.0257) : ring(n, w, h, a(({ 4: 12_500, 6: 28_868, 7: 34_601, 8: 37_500, 10: 42_533 } as Record<number, number>)[n] ?? 37_500) / 0.5); }
  switch (name) {
    case "ellipse": case "flowChartConnector": return round(0, 0, w, h); case "flowChartOr": return `${round(0, 0, w, h)}|M${r(w / 2)} 0V${r(h)}M0 ${r(h / 2)}H${r(w)}`; case "flowChartSummingJunction": return `${round(0, 0, w, h)}|M${r(w * 0.146)} ${r(h * 0.146)}L${r(w * 0.854)} ${r(h * 0.854)}M${r(w * 0.854)} ${r(h * 0.146)}L${r(w * 0.146)} ${r(h * 0.854)}`;
    case "flowChartPredefinedProcess": return `${box(w, h, [0, 0, 0, 0])}|M${r(w / 8)} 0V${r(h)}M${r((w * 7) / 8)} 0V${r(h)}`; case "flowChartInternalStorage": return `${box(w, h, [0, 0, 0, 0])}|M${r(w / 8)} 0V${r(h)}M0 ${r(h / 8)}H${r(w)}`; case "flowChartManualInput": return line([[0, h / 5], [w, 0], [w, h], [0, h]]); case "flowChartPunchedCard": return line([[0, h / 5], [w / 5, 0], [w, 0], [w, h], [0, h]]); case "flowChartCollate": return line([[0, 0], [w, 0], [0, h], [w, h]]); case "flowChartSort": return `${line([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]])}|M0 ${r(h / 2)}H${r(w)}`;
    case "flowChartDelay": return `M0 0H${r(w / 2)}A${r(w / 2)} ${r(h / 2)} 0 0 1 ${r(w / 2)} ${r(h)}H0Z`; case "flowChartDisplay": return `M0 ${r(h / 2)}L${r(w / 6)} 0H${r((w * 5) / 6)}A${r(w / 6)} ${r(h / 2)} 0 0 1 ${r((w * 5) / 6)} ${r(h)}H${r(w / 6)}Z`; case "flowChartOnlineStorage": return `M${r(w / 6)} 0H${r(w)}A${r(w / 6)} ${r(h / 2)} 0 0 0 ${r(w)} ${r(h)}H${r(w / 6)}A${r(w / 6)} ${r(h / 2)} 0 0 1 ${r(w / 6)} 0Z`;
    case "roundRect": return box(w, h, Array(4).fill(s * Math.min(0.5, a(16_667)))); case "flowChartAlternateProcess": return box(w, h, Array(4).fill(s / 6)); case "flowChartTerminator": return box(w, h, Array(4).fill(s / 2));
    case "round1Rect": return box(w, h, [0, s * a(16_667), 0, 0]); case "round2SameRect": return box(w, h, [s * a1(16_667), s * a1(16_667), s * a2(0), s * a2(0)]); case "round2DiagRect": return box(w, h, [s * a1(16_667), s * a2(0), s * a1(16_667), s * a2(0)]);
    case "snip1Rect": return box(w, h, [0, s * a(16_667), 0, 0], true); case "snip2SameRect": return box(w, h, [s * a1(16_667), s * a1(16_667), s * a2(0), s * a2(0)], true); case "snip2DiagRect": return box(w, h, [s * a1(0), s * a2(16_667), s * a1(0), s * a2(16_667)], true); case "octagon": return box(w, h, Array(4).fill(s * a(29_289)), true); case "plaque": return box(w, h, Array(4).fill(s * a(16_667)), true);
    case "triangle": case "flowChartExtract": return line([[w * (name === "triangle" ? a(50_000) : 0.5), 0], [w, h], [0, h]]); case "flowChartMerge": return line([[0, 0], [w, 0], [w / 2, h]]); case "rtTriangle": return line([[0, 0], [w, h], [0, h]]); case "diamond": case "flowChartDecision": return line([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]);
    case "parallelogram": case "flowChartInputOutput": { const x = name === "parallelogram" ? s * a(25_000) : w / 5; return line([[x, 0], [w, 0], [w - x, h], [0, h]]); } case "trapezoid": { const x = s * a(25_000); return line([[x, 0], [w - x, 0], [w, h], [0, h]]); } case "flowChartManualOperation": return line([[0, 0], [w, 0], [w * 0.8, h], [w * 0.2, h]]);
    case "hexagon": case "flowChartPreparation": { const x = name === "hexagon" ? s * a(25_000) : w / 5; return line([[x, 0], [w - x, 0], [w, h / 2], [w - x, h], [x, h], [0, h / 2]]); } case "pentagon": return ring(5, w * 1.0515, h * 1.1056, 0, 0, w * -0.0257); case "heptagon": return ring(7, w, h); case "decagon": return ring(10, w, h, 0, Math.PI / 10); case "dodecagon": return ring(12, w, h, 0, Math.PI / 12);
    case "chevron": { const x = s * a(50_000); return line([[0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h], [x, h / 2]]); } case "homePlate": { const x = s * a(50_000); return line([[0, 0], [w - x, 0], [w, h / 2], [w - x, h], [0, h]]); } case "flowChartOffpageConnector": return line([[0, 0], [w, 0], [w, h * 0.8], [w / 2, h], [0, h * 0.8]]);
    case "rightArrow": case "notchedRightArrow": case "stripedRightArrow": case "leftArrow": case "leftRightArrow": { const t = (h * a1(50_000)) / 2, x = Math.min(w, s * a2(50_000)), m = h / 2; if (name === "leftArrow") return line([[0, m], [x, 0], [x, m - t], [w, m - t], [w, m + t], [x, m + t], [x, h]]); if (name === "leftRightArrow") return line([[0, m], [x, 0], [x, m - t], [w - x, m - t], [w - x, 0], [w, m], [w - x, h], [w - x, m + t], [x, m + t], [x, h]]); return line([[0, m - t], [w - x, m - t], [w - x, 0], [w, m], [w - x, h], [w - x, m + t], [0, m + t], ...(name === "notchedRightArrow" ? [[(t * x) / m, m] as Point] : [])]); }
    case "upArrow": case "downArrow": case "upDownArrow": { const t = (w * a1(50_000)) / 2, y = Math.min(h, s * a2(50_000)), m = w / 2; if (name === "upArrow") return line([[m, 0], [w, y], [m + t, y], [m + t, h], [m - t, h], [m - t, y], [0, y]]); if (name === "downArrow") return line([[m - t, 0], [m + t, 0], [m + t, h - y], [w, h - y], [m, h], [0, h - y], [m - t, h - y]]); return line([[m, 0], [w, y], [m + t, y], [m + t, h - y], [w, h - y], [m, h], [0, h - y], [m - t, h - y], [m - t, y], [0, y]]); }
    case "plus": case "mathPlus": { const x = name === "plus" ? s * a(25_000) : w * 0.38, y = name === "plus" ? x : h * 0.38; return line([[x, 0], [w - x, 0], [w - x, y], [w, y], [w, h - y], [w - x, h - y], [w - x, h], [x, h], [x, h - y], [0, h - y], [0, y], [x, y]]); } case "mathMinus": return line([[w * 0.13, h * 0.38], [w * 0.87, h * 0.38], [w * 0.87, h * 0.62], [w * 0.13, h * 0.62]]);
    case "donut": { const x = s * a(25_000); return round(0, 0, w, h) + round(x, x, w - x * 2, h - x * 2); } case "frame": { const x = s * a1(12_500); return `${box(w, h, [0, 0, 0, 0])}${line([[x, x], [w - x, x], [w - x, h - x], [x, h - x]])}`; }
    case "can": case "flowChartMagneticDisk": { const y = Math.min(h / 2, (s * a(25_000)) / 2); return `M0 ${r(y)}A${r(w / 2)} ${r(y)} 0 0 1 ${r(w)} ${r(y)}V${r(h - y)}A${r(w / 2)} ${r(y)} 0 0 1 0 ${r(h - y)}Z|M0 ${r(y)}A${r(w / 2)} ${r(y)} 0 0 0 ${r(w)} ${r(y)}`; } case "cube": { const x = s * a(25_000); return `${line([[0, x], [x, 0], [w, 0], [w, h - x], [w - x, h], [0, h]])}|M0 ${r(x)}H${r(w - x)}L${r(w)} 0M${r(w - x)} ${r(x)}V${r(h)}`; }
    case "foldedCorner": { const q = s * a(16_667); return `M0 0H${r(w)}V${r(h - q)}L${r(w - q)} ${r(h)}H0Z|M${r(w - q)} ${r(h)}L${r(w - q * 0.8)} ${r(h - q * 0.8)}L${r(w)} ${r(h - q)}`; } case "bevel": { const q = s * a(12_500); return `${box(w, h, [0, 0, 0, 0])}|${line([[q, q], [w - q, q], [w - q, h - q], [q, h - q]])}M0 0L${r(q)} ${r(q)}M${r(w)} 0L${r(w - q)} ${r(q)}M${r(w)} ${r(h)}L${r(w - q)} ${r(h - q)}M0 ${r(h)}L${r(q)} ${r(h - q)}`; }
    case "corner": { const x = s * a2(50_000), y = s * a1(50_000); return line([[0, 0], [x, 0], [x, h - y], [w, h - y], [w, h], [0, h]]); } case "diagStripe": return line([[0, h * a(50_000)], [w * a(50_000), 0], [w, 0], [0, h]]); case "halfFrame": { const y = s * a1(33_333), x = s * a2(33_333); return line([[0, 0], [w, 0], [w - (y * w) / h, y], [x, y], [x, h - (x * h) / w], [0, h]]); }
    case "wave": case "doubleWave": case "flowChartPunchedTape": { const y = h * (name === "flowChartPunchedTape" ? 0.1 : a1(name === "wave" ? 12_500 : 6250)), q = (y * 10) / 3; return `M0 ${r(y)}C${r(w / 3)} ${r(y - q)} ${r((w * 2) / 3)} ${r(y + q)} ${r(w)} ${r(y)}V${r(h - y)}C${r((w * 2) / 3)} ${r(h - y + q)} ${r(w / 3)} ${r(h - y - q)} 0 ${r(h - y)}Z`; }
    case "moon": return `M${r(w)} 0A${r(w)} ${r(h / 2)} 0 0 0 ${r(w)} ${r(h)}C${r(w * 0.33)} ${r(h * 0.8)} ${r(w * 0.33)} ${r(h * 0.2)} ${r(w)} 0Z`; case "sun": return round(w / 4, h / 4, w / 2, h / 2) + Array.from({ length: 8 }, (_, i) => { const at = (d: number, k: number): Point => [w / 2 + (Math.cos(d) * w * k) / 2, h / 2 + (Math.sin(d) * h * k) / 2], g = (i * Math.PI) / 4; return line([at(g, 1), at(g + 0.22, 0.62), at(g - 0.22, 0.62)]); }).join("");
    case "smileyFace": return `${round(0, 0, w, h)}|${round(w * 0.3, h * 0.3, w * 0.09, h * 0.09)}${round(w * 0.61, h * 0.3, w * 0.09, h * 0.09)}M${r(w * 0.23)} ${r(h * 0.7)}Q${r(w / 2)} ${r(h * (0.7 + 4 * a(4653)))} ${r(w * 0.77)} ${r(h * 0.7)}`; case "noSmoking": { const t = s * a(18_750), q = Math.SQRT1_2, x = w / 2 - t, y = h / 2 - t, b = t / 2; return `${round(0, 0, w, h)}${round(t, t, x * 2, y * 2)}${line([[w / 2 - x * q + b * q, h / 2 - y * q - b * q], [w / 2 + x * q + b * q, h / 2 + y * q - b * q], [w / 2 + x * q - b * q, h / 2 + y * q + b * q], [w / 2 - x * q - b * q, h / 2 - y * q + b * q]])}`; }
    case "lightningBolt": return line(([[8472, 0], [12_860, 6080], [11_050, 6797], [16_577, 12_007], [14_767, 12_877], [21_600, 21_600], [10_012, 14_915], [12_222, 13_987], [5022, 9705], [7602, 8382], [0, 3890]] as Point[]).map(([x, y]): Point => [(x * w) / 21_600, (y * h) / 21_600]));
    case "mathEqual": { const y = h * a1(23_520), q = (h * a2(11_760)) / 2; return [h / 2 - q - y, h / 2 + q].map((t) => line([[w * 0.1325, t], [w * 0.8675, t], [w * 0.8675, t + y], [w * 0.1325, t + y]])).join(""); } case "mathMultiply": { const t = 0.12, c: Point[] = [[0.5, 0.5 - t], [0.76 - t / 2, 0.24 - t / 2], [0.76 + t / 2, 0.24 + t / 2], [0.5 + t, 0.5], [0.76 + t / 2, 0.76 - t / 2], [0.76 - t / 2, 0.76 + t / 2], [0.5, 0.5 + t], [0.24 + t / 2, 0.76 + t / 2], [0.24 - t / 2, 0.76 - t / 2], [0.5 - t, 0.5], [0.24 - t / 2, 0.24 + t / 2], [0.24 + t / 2, 0.24 - t / 2]]; return line(c.map(([x, y]): Point => [x * w, y * h])); } case "mathDivide": return line([[w * 0.1325, h * 0.38], [w * 0.8675, h * 0.38], [w * 0.8675, h * 0.62], [w * 0.1325, h * 0.62]]) + round(w / 2 - s * 0.12, h * 0.07, s * 0.24, s * 0.24) + round(w / 2 - s * 0.12, h * 0.93 - s * 0.24, s * 0.24, s * 0.24);
    case "quadArrow": { const t = (s * a1(22_500)) / 2, q = s * a2(22_500), l = s * a(22_500, "adj3"), x = w / 2, y = h / 2; return line([[0, y], [l, y - q], [l, y - t], [x - t, y - t], [x - t, l], [x - q, l], [x, 0], [x + q, l], [x + t, l], [x + t, y - t], [w - l, y - t], [w - l, y - q], [w, y], [w - l, y + q], [w - l, y + t], [x + t, y + t], [x + t, h - l], [x + q, h - l], [x, h], [x - q, h - l], [x - t, h - l], [x - t, y + t], [l, y + t], [l, y + q]]); }
    case "bentArrow": { const t = s * a1(25_000), half = s * a2(25_000), top = half - t / 2, x = w - s * a(25_000, "adj3"), out = Math.max(t, s * a(43_750, "adj4")), q = out - t; return `M0 ${r(h)}V${r(top + out)}A${r(out)} ${r(out)} 0 0 1 ${r(out)} ${r(top)}H${r(x)}V0L${r(w)} ${r(half)}L${r(x)} ${r(half * 2)}V${r(top + t)}H${r(t + q)}A${r(q)} ${r(q)} 0 0 0 ${r(t)} ${r(top + t + q)}V${r(h)}Z`; }
    case "circularArrow": { const t = s * a1(12_500), wide = s * a(12_500, "adj5"), g = (n: string, d: number) => (adj(n, d) / 60_000) * (Math.PI / 180), from = g("adj4", 10_800_000), to = g("adj3", 20_457_681), tipAt = to + g("adj2", 1_142_319), at = (d: number, off: number): string => `${r(w / 2 + Math.cos(d) * (w / 2 - wide + off))} ${r(h / 2 + Math.sin(d) * (h / 2 - wide + off))}`, big = (((to - from) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) > Math.PI ? 1 : 0, o = t / 2; return `M${at(from, o)}A${r(w / 2 - wide + o)} ${r(h / 2 - wide + o)} 0 ${big} 1 ${at(to, o)}L${at(to, wide)}L${at(tipAt, 0)}L${at(to, -wide)}L${at(to, -o)}A${r(w / 2 - wide - o)} ${r(h / 2 - wide - o)} 0 ${big} 0 ${at(from, -o)}Z`; }
    case "gear6": case "gear9": { const n = name === "gear6" ? 6 : 9; return line(Array.from({ length: n * 4 }, (_, i): Point => { const g = ((Math.floor(i / 4) + [-0.24, -0.14, 0.14, 0.24][i % 4]!) / n) * Math.PI * 2 - Math.PI / 2, k = i % 4 === 1 || i % 4 === 2 ? 1 : 0.76; return [w / 2 + (Math.cos(g) * w * k) / 2, h / 2 + (Math.sin(g) * h * k) / 2]; })); }
    case "flowChartMultidocument": case "flowChartDocument": return `M0 0H${r(w)}V${r(h * 0.83)}C${r(w * 0.6)} ${r(h * 0.75)} ${r(w * 0.45)} ${r(h * 1.12)} 0 ${r(h * 0.94)}Z`;
    case "wedgeRectCallout": case "wedgeRoundRectCallout": case "wedgeEllipseCallout": { const x = w * (0.5 + a1(-20_833)), y = h * (0.5 + a2(62_500)), side = Math.abs(a1(-20_833)) * 1 > Math.abs(a2(62_500)); if (name === "wedgeEllipseCallout") { const q = Math.atan2(y - h / 2, x - w / 2), at = (d: number) => `${r(w / 2 + (Math.cos(q + d) * w) / 2)} ${r(h / 2 + (Math.sin(q + d) * h) / 2)}`; return `M${r(x)} ${r(y)}L${at(0.2)}A${r(w / 2)} ${r(h / 2)} 0 1 1 ${at(-0.2)}Z`; } const body = name === "wedgeRectCallout" ? box(w, h, [0, 0, 0, 0]) : box(w, h, Array(4).fill(s * 0.167)); return body + (side ? line([[x < 0 ? 0 : w, h * (y > h / 2 ? 0.58 : 0.17)], [x, y], [x < 0 ? 0 : w, h * (y > h / 2 ? 0.83 : 0.42)]]) : line([[w * (x > w / 2 ? 0.58 : 0.17), y < 0 ? 0 : h], [x, y], [w * (x > w / 2 ? 0.83 : 0.42), y < 0 ? 0 : h]])); }
    case "heart": return `M${r(w / 2)} ${r(h * 0.25)}C${r(w * 0.71)} ${r(-h * 0.33)} ${r(w * 1.5)} ${r(h * 0.25)} ${r(w / 2)} ${r(h)}C${r(-w * 0.5)} ${r(h * 0.25)} ${r(w * 0.29)} ${r(-h * 0.33)} ${r(w / 2)} ${r(h * 0.25)}Z`;
    case "cloud": case "cloudCallout": { const p: [number, number, number, number][] = [[0.0, 0.33, 0.32, 0.4], [0.17, 0.08, 0.32, 0.45], [0.4, 0.0, 0.3, 0.42], [0.62, 0.03, 0.27, 0.4], [0.72, 0.25, 0.28, 0.4], [0.6, 0.48, 0.32, 0.42], [0.35, 0.52, 0.34, 0.46], [0.1, 0.5, 0.32, 0.4]]; return p.map(([x, y, c, d]) => round(x * w, y * h, c * w, d * h)).join("") + line([[w * 0.15, h * 0.3], [w * 0.8, h * 0.25], [w * 0.8, h * 0.7], [w * 0.2, h * 0.75]]); }
    case "arc": case "pie": case "chord": return bend(w, h, adj("adj1", name === "arc" ? 16_200_000 : name === "pie" ? 0 : 2_700_000) / 60_000, adj("adj2", name === "arc" ? 0 : 16_200_000) / 60_000, name); case "teardrop": return `M0 ${r(h / 2)}A${r(w / 2)} ${r(h / 2)} 0 0 1 ${r(w / 2)} 0H${r(w)}V${r(h / 2)}A${r(w / 2)} ${r(h / 2)} 0 0 1 0 ${r(h / 2)}Z`;
    case "blockArc": { const from = adj("adj1", 10_800_000) / 60_000, to = adj("adj2", 0) / 60_000, t = 1 - (2 * s * a(25_000, "adj3")) / s, at = (d: number, k: number) => `${r(w / 2 + (Math.cos((d * Math.PI) / 180) * w * k) / 2)} ${r(h / 2 + (Math.sin((d * Math.PI) / 180) * h * k) / 2)}`, big = (((to - from) % 360) + 360) % 360 > 180 ? 1 : 0; return `M${at(from, 1)}A${r(w / 2)} ${r(h / 2)} 0 ${big} 1 ${at(to, 1)}L${at(to, t)}A${r((w * t) / 2)} ${r((h * t) / 2)} 0 ${big} 0 ${at(from, t)}Z`; }
    case "leftBracket": case "rightBracket": { const q = Math.min(w, s * a(8333)), x = name === "leftBracket" ? w : 0, z = w - x; return `M${r(x)} 0Q${r(z)} 0 ${r(z)} ${r(q)}V${r(h - q)}Q${r(z)} ${r(h)} ${r(x)} ${r(h)}`; }
    case "leftBrace": case "rightBrace": { const x = name === "leftBrace" ? w : 0, z = w - x, q = Math.min(h / 4, s * a1(8333)), m = h * a2(50_000); return `M${r(x)} 0Q${r(w / 2)} 0 ${r(w / 2)} ${r(q)}V${r(m - q)}Q${r(w / 2)} ${r(m)} ${r(z)} ${r(m)}Q${r(w / 2)} ${r(m)} ${r(w / 2)} ${r(m + q)}V${r(h - q)}Q${r(w / 2)} ${r(h)} ${r(x)} ${r(h)}`; }
    case "bracketPair": { const q = s * a(16_667); return `M${r(q)} 0Q0 0 0 ${r(q)}V${r(h - q)}Q0 ${r(h)} ${r(q)} ${r(h)}M${r(w - q)} 0Q${r(w)} 0 ${r(w)} ${r(q)}V${r(h - q)}Q${r(w)} ${r(h)} ${r(w - q)} ${r(h)}`; }
    case "line": case "straightConnector1": return `M0 0L${r(w)} ${r(h)}`; case "bentConnector2": return `M0 0H${r(w)}V${r(h)}`; case "bentConnector3": case "bentConnector4": case "bentConnector5": { const x = w * a1(50_000); return `M0 0H${r(x)}V${r(h)}H${r(w)}`; } case "curvedConnector2": return `M0 0Q${r(w)} 0 ${r(w)} ${r(h)}`; case "curvedConnector3": case "curvedConnector4": case "curvedConnector5": { const x = w * a1(50_000); return `M0 0C${r(x)} 0 ${r(x)} 0 ${r(x)} ${r(h / 2)}S${r(x)} ${r(h)} ${r(w)} ${r(h)}`; }
    default: return null;
  }
}

/** How far the words stay away from the sides of a shape: above, right, below and left. */
export function room(name: string, w: number, h: number, adj: Adjust = (_, d) => d): [number, number, number, number] {
  const s = Math.min(w, h), a = (d: number, n = "adj") => adj(n, d) / 100_000, all = (x: number, y: number): [number, number, number, number] => [y, x, y, x];
  switch (name) {
    case "ellipse": case "donut": case "flowChartConnector": case "flowChartOr": case "flowChartSummingJunction": case "wedgeEllipseCallout": case "smileyFace": case "cloud": case "cloudCallout": case "noSmoking": case "teardrop": case "chord": return all(w * 0.146, h * 0.146);
    case "diamond": case "flowChartDecision": case "sun": case "flowChartSort": return all(w / 4, h / 4); case "triangle": case "flowChartExtract": return [h / 2, w / 4, 0, w / 4]; case "flowChartMerge": return [0, w / 4, h / 2, w / 4]; case "rtTriangle": return [h * 0.583, w * 0.417, h / 12, w / 12];
    case "roundRect": case "plaque": return all(s * Math.min(0.5, a(16_667)) * 0.293, s * Math.min(0.5, a(16_667)) * 0.293); case "flowChartTerminator": return all(w * 0.047, h * 0.146); case "octagon": return all((s * a(29_289)) / 2, (s * a(29_289)) / 2); case "hexagon": case "trapezoid": return all((s * a(25_000)) / 2, 0); case "parallelogram": return all((s * a(25_000)) / 2, 0); case "flowChartInputOutput": case "flowChartPreparation": case "flowChartManualOperation": return all(w / 5, 0); case "flowChartPredefinedProcess": return all(w / 8, 0); case "flowChartInternalStorage": return [h / 8, 0, 0, w / 8];
    case "chevron": return all(Math.min(w / 3, s * a(50_000)), 0); case "homePlate": return [0, (s * a(50_000)) / 2, 0, 0]; case "rightArrow": case "notchedRightArrow": case "stripedRightArrow": case "leftArrow": case "leftRightArrow": { const y = (h * (1 - a(50_000, "adj1"))) / 2, x = s * a(50_000, "adj2") * a(50_000, "adj1"); return [y, name === "leftArrow" ? 0 : x, y, /^left/.test(name) ? x : 0]; }
    case "upArrow": case "downArrow": case "upDownArrow": { const x = (w * (1 - a(50_000, "adj1"))) / 2, y = s * a(50_000, "adj2") * a(50_000, "adj1"); return [name === "downArrow" ? 0 : y, x, name === "upArrow" ? 0 : y, x]; }
    case "star4": return all(w * 0.36, h * 0.36); case "star5": return [h * 0.382, w * 0.309, h * 0.236, w * 0.309]; case "star6": case "star7": case "star8": case "star10": case "star12": case "star16": case "star24": case "star32": return all(w * 0.2, h * 0.22);
    case "can": case "flowChartMagneticDisk": return [s * a(25_000), 0, 0, 0]; case "cube": return [s * a(25_000), s * a(25_000), 0, 0]; case "frame": return all(s * a(12_500, "adj1"), s * a(12_500, "adj1")); case "bevel": return all(s * a(12_500), s * a(12_500)); case "plus": return all(0, Math.min(h / 3, s * a(25_000))); case "foldedCorner": case "flowChartDocument": case "flowChartMultidocument": return [0, 0, s * 0.167, 0]; case "heart": return [h / 4, w * 0.17, h / 3, w * 0.17]; case "pentagon": case "gear6": case "gear9": return all(w * 0.19, h * 0.2);
    default: return [0, 0, 0, 0];
  }
}

/** A shape that someone drew, or a named one written out in full. */
export function customPath(geom: Element, w: number, h: number): Stroke[] {
  const known = new Map<string, number>(), s = Math.min(w, h) * 9525, W = w * 9525, H = h * 9525;
  for (const [k, v] of Object.entries({ w: W, h: H, ss: s, ls: Math.max(W, H), l: 0, t: 0, r: W, b: H, hc: W / 2, vc: H / 2, wd2: W / 2, hd2: H / 2, wd3: W / 3, hd3: H / 3, wd4: W / 4, hd4: H / 4, wd5: W / 5, hd5: H / 5, wd6: W / 6, hd6: H / 6, wd8: W / 8, hd8: H / 8, wd10: W / 10, wd32: W / 32, ssd2: s / 2, ssd4: s / 4, ssd6: s / 6, ssd8: s / 8, ssd16: s / 16, ssd32: s / 32, cd2: 10_800_000, cd4: 5_400_000, cd8: 2_700_000, "3cd4": 16_200_000, "3cd8": 8_100_000, "5cd8": 13_500_000, "7cd8": 18_900_000 })) known.set(k, v);
  const val = (t: string | null) => (t === null ? 0 : known.get(t) ?? (Number(t) || 0)), rad = (n: number) => (n / 60_000) * (Math.PI / 180);
  for (const g of all(geom, "gd")) {
    const [op, ...rest] = (attr(g, "fmla") ?? "").trim().split(/\s+/), [x = 0, y = 0, z = 0] = rest.map(val);
    known.set(attr(g, "name") ?? "", op === "val" ? x : op === "*/" ? (x * y) / (z || 1) : op === "+-" ? x + y - z : op === "+/" ? (x + y) / (z || 1) : op === "?:" ? (x > 0 ? y : z) : op === "abs" ? Math.abs(x) : op === "sqrt" ? Math.sqrt(Math.max(0, x)) : op === "min" ? Math.min(x, y) : op === "max" ? Math.max(x, y) : op === "pin" ? Math.max(x, Math.min(y, z)) : op === "mod" ? Math.hypot(x, y, z) : op === "sin" ? x * Math.sin(rad(y)) : op === "cos" ? x * Math.cos(rad(y)) : op === "tan" ? x * Math.tan(rad(y)) : op === "at2" ? (Math.atan2(y, x) * 180 * 60_000) / Math.PI : op === "cat2" ? x * Math.cos(Math.atan2(z, y)) : op === "sat2" ? x * Math.sin(Math.atan2(z, y)) : 0);
  }
  const out: Stroke[] = [];
  for (const p of all(geom, "path").slice(0, 60)) {
    let d = "";
    const kx = w / (Number(attr(p, "w")) || W || 1), ky = h / (Number(attr(p, "h")) || H || 1), at = (q: Element): Point => [val(attr(q, "x")) * kx, val(attr(q, "y")) * ky];
    let now: Point = [0, 0];
    for (const c of kids(p)) {
      const pts = all(c, "pt").map(at), say = (l: string) => { if (pts.length) { d += l + pts.map((q) => q.map(r).join(" ")).join(" "); now = pts.at(-1)!; } };
      if (c.localName === "moveTo") say("M"); else if (c.localName === "lnTo") say("L"); else if (c.localName === "cubicBezTo") say("C"); else if (c.localName === "quadBezTo") say("Q"); else if (c.localName === "close") d += "Z";
      else if (c.localName === "arcTo") [d, now] = turn(d, now, val(attr(c, "wR")) * kx, val(attr(c, "hR")) * ky, rad(val(attr(c, "stAng"))), rad(val(attr(c, "swAng"))));
    }
    if (d) out.push({ d, ...(attr(p, "fill") === "none" ? { bare: true } : {}), ...(attr(p, "stroke") === "0" || attr(p, "stroke") === "false" ? { still: true } : {}) });
  }
  return out;
}

/** OpenDocument writes shapes as a drawing with sums in it. `stay` is how far words keep away from the sides: above, right, below, left. */
export function openShape(geom: Element, w: number, h: number): { ways: Stroke[]; stay: [number, number, number, number] } {
  const view = (attr(geom, "viewBox") ?? "0 0 21600 21600").split(/\s+/).map(Number) as [number, number, number, number], mods = (attr(geom, "modifiers") ?? "").split(/\s+/).map(Number), sums = new Map(all(geom, "equation").map((e) => [attr(e, "name") ?? "", attr(e, "formula") ?? "0"])), done = new Map<string, number>();
  // Newer files say it twice: once so that everyone can read it, and once with everything in it.
  const path = [...geom.attributes].filter((a) => a.localName === "enhanced-path").map((a) => a.value).sort((a, b) => b.length - a.length)[0];
  if (!view[2]) view[2] = w * MM; if (!view[3]) view[3] = h * MM;
  const names: Record<string, number> = { pi: Math.PI, left: view[0], top: view[1], right: view[0] + view[2], bottom: view[1] + view[3], width: view[2], height: view[3], xstretch: view[2] / 2, ystretch: view[3] / 2, hasstroke: 1, hasfill: 1, logwidth: w * MM, logheight: h * MM };
  const sum = (name: string, deep = 0): number => { const have = done.get(name); if (have !== undefined) return have; if (deep > 60) return 0; done.set(name, 0); const v = reckon(sums.get(name) ?? "0", deep + 1); done.set(name, v); return v; };
  const reckon = (text: string, deep: number): number => {
    const t = text.match(/\?\w+|\$\d+|[a-z]\w*|[\d.]+(?:e[+-]?\d+)?|[-+*/(),]/gi) ?? [];
    let i = 0;
    const many = (): number => { let v = few(); while (t[i] === "+" || t[i] === "-") v = t[i++] === "+" ? v + few() : v - few(); return v; }, few = (): number => { let v = one(); while (t[i] === "*" || t[i] === "/") { if (t[i++] === "*") v *= one(); else v /= one() || 1; } return v; };
    const one = (): number => {
      const q = t[i++] ?? "0";
      if (q === "-") return -one(); if (q === "+") return one(); if (q === "(") { const v = many(); i++; return v; }
      if (q[0] === "?") return sum(q.slice(1), deep); if (q[0] === "$") return mods[Number(q.slice(1))] ?? 0; if (/^[\d.]/.test(q)) return Number(q);
      if (t[i] !== "(") return names[q] ?? 0;
      const list: number[] = []; do { i++; list.push(many()); } while (t[i] === ","); i++;
      const [x = 0, y = 0, z = 0] = list;
      return q === "if" ? (x > 0 ? y : z) : q === "min" ? Math.min(...list) : q === "max" ? Math.max(...list) : q === "abs" ? Math.abs(x) : q === "sqrt" ? Math.sqrt(Math.max(0, x)) : q === "sin" ? Math.sin(x) : q === "cos" ? Math.cos(x) : q === "tan" ? Math.tan(x) : q === "atan" ? Math.atan(x) : q === "atan2" ? Math.atan2(x, y) : 0;
    };
    const v = many();
    return Number.isFinite(v) ? v : 0;
  };
  const values = (rest: string) => (rest.match(/\?\w+|\$\d+|-?[\d.]+(?:e[+-]?\d+)?|[a-z]\w*/g) ?? []).map((q) => (/^-?[\d.]/.test(q) ? Number(q) : reckon(q, 0)));
  const kx = w / view[2], ky = h / view[3], X = (n: number) => (n - view[0]) * kx, Y = (n: number) => (n - view[1]) * ky, area = values(attr(geom, "text-areas") ?? "").slice(0, 4), stay: [number, number, number, number] = area.length === 4 ? [Y(area[1]!), w - X(area[2]!), h - Y(area[3]!), X(area[0]!)] : [0, 0, 0, 0], ways: Stroke[] = [];
  let d = "", now: Point = [0, 0], bare = false, still = false;
  const close = () => { if (d) ways.push({ d, ...(bare ? { bare } : {}), ...(still ? { still } : {}) }); d = ""; bare = still = false; };
  for (const [, op, rest] of (path ?? "").matchAll(/([A-Z])([^A-Z]*)/g)) {
    if (op === "N") { close(); continue; } if (op === "F") { bare = true; continue; } if (op === "S") { still = true; continue; }
    const n = values(rest!), pair = (i: number): Point => [X(n[i] ?? 0), Y(n[i + 1] ?? 0)], say = (p: Point) => p.map(r).join(" ");
    if (op === "M" || op === "L") { for (let i = 0; i + 1 < n.length; i += 2) { now = pair(i); d += `${op === "M" && !i ? "M" : "L"}${say(now)}`; } }
    else if (op === "C") { for (let i = 0; i + 5 < n.length; i += 6) { now = pair(i + 4); d += `C${say(pair(i))} ${say(pair(i + 2))} ${say(now)}`; } }
    else if (op === "Q") { for (let i = 0; i + 3 < n.length; i += 4) { now = pair(i + 2); d += `Q${say(pair(i))} ${say(now)}`; } }
    else if (op === "Z") d += "Z";
    else if (op === "G") for (let i = 0; i + 3 < n.length; i += 4) { const [rx, ry, a, sweep] = [n[i]! * kx, n[i + 1]! * ky, (n[i + 2]! * Math.PI) / 180, (n[i + 3]! * Math.PI) / 180] as const; [d, now] = turn(d, now, rx, ry, a, sweep); }
    else if (op === "U" || op === "T") for (let i = 0; i + 5 < n.length; i += 6) { const [cx, cy, rx, ry, a, z] = [X(n[i]!), Y(n[i + 1]!), n[i + 2]! * kx, n[i + 3]! * ky, n[i + 4]!, n[i + 5]!]; if (Math.abs(z - a) >= 359.9) d += round(cx - rx, cy - ry, rx * 2, ry * 2); else { const at = (g: number): Point => [cx + Math.cos((g * Math.PI) / 180) * rx, cy + Math.sin((g * Math.PI) / 180) * ry]; now = at(z); d += `${op === "U" ? "M" : "L"}${say(at(a))}A${r(rx)} ${r(ry)} 0 ${(((z - a) % 360) + 360) % 360 > 180 ? 1 : 0} 1 ${say(now)}`; } }
    else if (op === "A" || op === "B" || op === "W" || op === "V") for (let i = 0; i + 7 < n.length; i += 8) { const [l, t] = pair(i), [q, b] = pair(i + 2), rx = Math.abs(q - l) / 2 || 1, ry = Math.abs(b - t) / 2 || 1, cx = (l + q) / 2, cy = (t + b) / 2, on = (p: Point): [Point, number] => { const g = Math.atan2((p[1] - cy) / ry, (p[0] - cx) / rx); return [[cx + Math.cos(g) * rx, cy + Math.sin(g) * ry], g]; }, [a, ga] = on(pair(i + 4)), [z, gz] = on(pair(i + 6)), clock = op === "W" || op === "V", sweep = clock ? (gz - ga + Math.PI * 4) % (Math.PI * 2) : (ga - gz + Math.PI * 4) % (Math.PI * 2); d += `${op === "B" || op === "V" || !d ? "M" : "L"}${say(a)}A${r(rx)} ${r(ry)} 0 ${sweep > Math.PI ? 1 : 0} ${clock ? 1 : 0} ${say(z)}`; now = z; }
    else if (op === "X" || op === "Y") { let flat = op === "X"; for (let i = 0; i + 1 < n.length; i += 2) { const p = pair(i), rx = Math.abs(p[0] - now[0]), ry = Math.abs(p[1] - now[1]), right = p[0] > now[0], down = p[1] > now[1]; d += `A${r(rx)} ${r(ry)} 0 0 ${flat === (right === down) ? 1 : 0} ${say(p)}`; now = p; flat = !flat; } }
  }
  close();
  return { ways, stay };
}
/** Hundredths of a millimetre in a pixel. */
const MM = 2540 / 96;
/** On along an ellipse, from one angle and by another. */
function turn(d: string, now: Point, rx: number, ry: number, a: number, sweep: number): [string, Point] {
  const at = (g: number): Point => [now[0] - Math.cos(a) * rx + Math.cos(g) * rx, now[1] - Math.sin(a) * ry + Math.sin(g) * ry], arc = (big: number, p: Point) => `A${r(Math.abs(rx))} ${r(Math.abs(ry))} 0 ${big} ${sweep > 0 ? 1 : 0} ${p.map(r).join(" ")}`;
  if (Math.abs(sweep) > 6.27) return [`${d}${arc(1, at(a + sweep / 2))}${arc(1, now)}`, now];
  return [d + arc(Math.abs(sweep) > Math.PI ? 1 : 0, at(a + sweep)), at(a + sweep)];
}

const STEP: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7 }, steps = (d: string) => [...d.matchAll(/([mlhvcsqtaz])([^mlhvcsqtaz]*)/gi)].map((m) => [m[1]!, (m[2]!.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number)] as const);
/** The same way, wider and higher. */
export const scaled = (d: string, kx: number, ky: number): string => steps(d).map(([op, n]) => { const c = op.toLowerCase(); return op + n.map((v, i) => r(c === "h" ? v * kx : c === "v" ? v * ky : c === "a" ? v * [kx, ky, 1, 1, 1, kx, ky][i % 7]! : v * (i % 2 ? ky : kx))).join(" "); }).join("");
/** The points it goes through, with those that only pull at it. */
function through(d: string): Point[] {
  const out: Point[] = [];
  let x = 0, y = 0;
  for (const [op, n] of steps(d)) { const c = op.toLowerCase(), rel = op === c, by = STEP[c]; if (by) for (let i = 0; i + by <= n.length; i += by) { const q = n.slice(i, i + by), px = rel ? x : 0, py = rel ? y : 0; if (c === "h") out.push([q[0]! + px, y]); else if (c === "v") out.push([x, q[0]! + py]); else for (let k = c === "a" ? 5 : 0; k + 1 < by; k += 2) out.push([q[k]! + px, q[k + 1]! + py]); [x, y] = out.at(-1)!; } }
  return out;
}

/** The tip at the end of a line: what it looks like, and how many times the line it is wide. */
export interface Tip { kind: string; size: number }
export interface Paint { /** Any CSS background. */ fill: string; ink: string; thick: number; dash?: string; start?: Tip | null; end?: Tip | null; /** Turned over. */ flip?: string; /** Parts of it lie on each other. */ heaped?: boolean; veil?: string }
/** A shape as HTML: filled, drawn around, and with tips at the ends of its line. */
export function drawn(ways: Stroke[], w: number, h: number, p: Paint): string {
  const plain = !p.fill || /^(#|rgb|[a-z]+$)/i.test(p.fill), filled = ways.filter((q) => !q.bare).map((q) => q.d).join(""), wide = (n: number) => Math.max(1, n).toFixed(1);
  let html = "", tips = "";
  if (!plain && filled) html += `<div style="position:absolute;inset:0;background:${p.fill};clip-path:path(evenodd,'${filled}');${p.veil ?? ""}"></div>`;
  if (p.ink) for (const [tip, back] of [[p.start, true], [p.end, false]] as const) {
    if (!tip) continue;
    const pts = through(ways.at(-1)?.d ?? ""), all = back ? pts : pts.reverse(), to = all[0], from = to && all.find((q) => Math.hypot(q[0] - to[0], q[1] - to[1]) > 0.5), size = Math.max(p.thick, 2.67) * tip.size;
    if (!to || !from) continue;
    const a = Math.atan2(to[1] - from[1], to[0] - from[0]), at = (d: number, side: number): Point => [to[0] - Math.cos(a) * d + Math.sin(a) * side, to[1] - Math.sin(a) * d - Math.cos(a) * side], half = size / 2;
    tips += tip.kind === "oval" ? `<path d="${round(to[0] - half, to[1] - half, size, size)}" style="fill:${p.ink}"/>` : tip.kind === "arrow" ? `<path d="${line([at(size, half), to, at(size, -half)], false)}" style="fill:none;stroke:${p.ink};stroke-width:${p.thick}"/>` : `<path d="${line(tip.kind === "diamond" ? [at(-half, 0), at(0, half), at(half, 0), at(0, -half)] : tip.kind === "stealth" ? [to, at(size, half), at(size * 0.6, 0), at(size, -half)] : [to, at(size, half), at(size, -half)])}" style="fill:${p.ink}"/>`;
  }
  const paths = ways.map((q) => { const f = plain && p.fill && !q.bare ? p.fill : "", s = p.ink && !q.still ? p.ink : ""; return f || s ? `<path d="${q.d}" style="fill:${f || "none"};${f ? "fill-rule:evenodd;" : ""}${s ? `stroke:${s};stroke-width:${p.heaped && f ? p.thick * 2 : p.thick};${p.heaped && f ? "paint-order:stroke;fill-rule:nonzero;" : ""}${p.dash ? `stroke-dasharray:${p.dash};` : ""}` : ""}"/>` : ""; }).join("");
  const svg = paths || tips ? `<svg style="position:absolute;left:0;top:0;width:${wide(w)}px;height:${wide(h)}px;overflow:visible">${paths}${tips}</svg>` : "";
  return p.flip && (html || svg) ? `<div style="position:absolute;inset:0;transform:${p.flip}">${html}${svg}</div>` : html + svg;
}
