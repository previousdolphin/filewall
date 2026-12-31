// Colours in files from Office.
import { attr, kids } from "./xml.ts";

const NAMED: Record<string, string> = { black: "000000", white: "ffffff", red: "ff0000", green: "008000", blue: "0000ff", yellow: "ffff00", gray: "808080", grey: "808080", orange: "ffa500", ltGray: "d3d3d3", dkGray: "a9a9a9", silver: "c0c0c0", navy: "000080", maroon: "800000", teal: "008080", purple: "800080" };
/** A colour the way Office writes it: by number, by name or by its place in the colours of the document, then made lighter or darker. */
export function colourOf(n: Element | null | undefined, scheme: Map<string, string>, map: Element | null): string | null {
  const c = n && kids(n).find((q) => /Clr$/.test(q.localName));
  if (!c) return null;
  let hex = attr(c, "val") ?? "";
  if (c.localName === "schemeClr") { const name = attr(map, hex) ?? ({ tx1: "dk1", bg1: "lt1", tx2: "dk2", bg2: "lt2" } as Record<string, string>)[hex] ?? hex; hex = scheme.get(name) ?? "808080"; }
  else if (c.localName === "sysClr") hex = attr(c, "lastClr") ?? "000000";
  else if (c.localName === "prstClr") { if (!NAMED[hex]) return /^[a-z]+$/i.test(hex) ? hex.toLowerCase() : "#000"; hex = NAMED[hex]!; }
  else if (c.localName === "scrgbClr") hex = ["r", "g", "b"].map((q) => Math.round(gamma(Number(attr(c, q) ?? 0) / 100_000)).toString(16).padStart(2, "0")).join("");
  else if (c.localName !== "srgbClr" && c.localName !== "hslClr") return null;
  let rgb = c.localName === "hslClr" ? fromHsl([Number(attr(c, "hue") ?? 0) / 21_600_000, Number(attr(c, "sat") ?? 0) / 100_000, Number(attr(c, "lum") ?? 0) / 100_000]) : [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0), alpha = 1;
  for (const m of kids(c)) {
    const v = Number(attr(m, "val")) / 100_000, part = /^(hue|sat|lum)(Mod|Off)?$/.exec(m.localName);
    if (m.localName === "shade") rgb = rgb.map((q) => gamma(ungamma(q) * v));
    else if (m.localName === "tint") rgb = rgb.map((q) => gamma(1 - (1 - ungamma(q)) * v));
    else if (m.localName === "alpha") alpha = v; else if (m.localName === "alphaMod") alpha *= v; else if (m.localName === "alphaOff") alpha += v;
    else if (part) { const h = toHsl(rgb), i = part[1] === "hue" ? 0 : part[1] === "sat" ? 1 : 2, by = i || part[2] === "Mod" ? v : v / 216; h[i] = part[2] === "Mod" ? h[i]! * by : part[2] === "Off" ? h[i]! + by : by; rgb = fromHsl([h[0]! - Math.floor(h[0]!), Math.max(0, Math.min(1, h[1]!)), Math.max(0, Math.min(1, h[2]!))]); }
  }
  return `rgb(${rgb.map((q) => Math.round(Math.max(0, Math.min(255, q)))).join(" ")}${alpha < 1 ? ` / ${Math.max(0, alpha)}` : ""})`;
}
/** Tints and shades are mixed the way light is, not the way numbers are. */
const ungamma = (q: number) => (q / 255 <= 0.04045 ? q / 255 / 12.92 : ((q / 255 + 0.055) / 1.055) ** 2.4), gamma = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
function toHsl(rgb: number[]): number[] { const [r, g, b] = rgb.map((q) => q / 255) as [number, number, number], hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo; return [!d ? 0 : (hi === r ? (g - b) / d + (g < b ? 6 : 0) : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6, !d ? 0 : d / (1 - Math.abs(2 * l - 1) || 1), l]; }
function fromHsl([h, s, l]: number[]): number[] { const a = s! * Math.min(l!, 1 - l!); return [0, 8, 4].map((n) => { const k = (n + h! * 12) % 12; return 255 * (l! - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }); }
/** Back to six letters. */
export const hexOf = (c: string): string => { const m = /^rgb\((\d+) (\d+) (\d+)/.exec(c); return m ? m.slice(1, 4).map((q) => Number(q).toString(16).padStart(2, "0")).join("") : NAMED[c] ?? "808080"; };
