// Charts from Excel and PowerPoint files, drawn from the numbers that the file keeps next to them.
import { show } from "../../shared/sheets.ts";

const all = (n: Element | Document | null | undefined, name: string): Element[] => (n ? [...n.getElementsByTagNameNS("*", name)] : []);
const kid = (n: Element | null | undefined, ...names: string[]): Element | null => { let at: Element | null = n ?? null; for (const name of names) at = [...(at?.children ?? [])].find((c) => c.localName === name) ?? null; return at; };
const kids = (n: Element | null | undefined, name: string): Element[] => [...(n?.children ?? [])].filter((c) => c.localName === name);
const val = (n: Element | null | undefined, ...names: string[]): string | null => kid(n, ...names)?.getAttribute("val") ?? null;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const r1 = (n: number) => Math.round(n * 10) / 10;

interface Series { name: string; cats: string[]; xs: (number | null)[]; ys: (number | null)[]; sizes: (number | null)[]; colour: string; dots: Map<number, string>; line: boolean; mark: boolean; format: string; said: boolean; wide: number }
interface Group { kind: "bar" | "line" | "area" | "pie" | "ring" | "dots" | "radar"; across: boolean; stack: "" | "sum" | "share"; series: Series[]; gap: number; over: number; second: boolean }

/** `paint` knows the colours of the document: it turns a fill into CSS. */
export function chartSvg(doc: Document, w: number, h: number, paint: (n: Element | null) => string | null): string {
  const chart = all(doc, "chart")[0], plot = kid(chart, "plotArea");
  if (!plot) return "";
  const theme = (i: number) => { const n = doc.createElementNS("x", "f"), c = doc.createElementNS("x", "schemeClr"); c.setAttribute("val", `accent${(i % 6) + 1}`); if (i >= 6) { const m = doc.createElementNS("x", "lumMod"); m.setAttribute("val", i >= 12 ? "80000" : "60000"); c.append(m); } n.append(c); return paint(n) ?? "#4d656f"; };
  const point = (n: Element | null) => { const cache = all(n, "numCache")[0] ?? all(n, "strCache")[0] ?? all(n, "numLit")[0] ?? all(n, "strLit")[0], levels = all(n, "lvl"), from = levels[0] ?? cache, out: string[] = []; for (const p of kids(from, "pt")) out[Number(p.getAttribute("idx"))] = kid(p, "v")?.textContent ?? ""; return { out, format: kid(cache, "formatCode")?.textContent ?? "", many: Number(val(cache, "ptCount") ?? out.length) }; };
  const number = (a: string[], n: number) => Array.from({ length: n }, (_, i) => { const v = a[i]; return v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v); });
  const groups: Group[] = [];
  let count = 0;
  for (const g of plot.children) {
    const m = /^(bar|line|area|pie|ofPie|doughnut|scatter|bubble|radar|surface|stock)(3D)?Chart$/.exec(g.localName);
    if (!m) continue;
    const grouping = val(g, "grouping") ?? "", kind: Group["kind"] = m[1] === "bar" ? "bar" : m[1] === "pie" || m[1] === "ofPie" ? "pie" : m[1] === "doughnut" ? "ring" : m[1] === "scatter" || m[1] === "bubble" ? "dots" : m[1] === "radar" ? "radar" : m[1] === "area" || m[1] === "surface" ? "area" : "line", vary = val(g, "varyColors") !== "0" && (kind === "pie" || kind === "ring");
    const series = kids(g, "ser").map((s): Series => {
      const order = Number(val(s, "idx") ?? count), sp = kid(s, "spPr"), stroke = kid(sp, "ln"), own = kind === "line" || kind === "dots" || kind === "radar" ? paint(kid(stroke, "solidFill")) ?? paint(kid(s, "marker", "spPr", "solidFill")) : paint(kid(sp, "solidFill")) ?? paint(all(kid(sp, "gradFill"), "gs")[0] ?? null), cat = point(kid(s, "cat") ?? kid(s, "xVal")), y = point(kid(s, "val") ?? kid(s, "yVal")), n = Math.min(2000, Math.max(cat.many, y.many)), dots = new Map<number, string>();
      count++;
      for (const d of kids(s, "dPt")) { const c = paint(kid(d, "spPr", "solidFill")); if (c) dots.set(Number(val(d, "idx")), c); }
      if (vary) for (let i = 0; i < n; i++) if (!dots.has(i)) dots.set(i, theme(i));
      const label = kid(s, "dLbls") ?? kid(g, "dLbls");
      return { name: point(kid(s, "tx")).out[0] ?? kid(s, "tx", "v")?.textContent ?? `Series ${order + 1}`, cats: Array.from({ length: n }, (_, i) => (cat.format && /[0#ymd]/i.test(cat.format) && Number.isFinite(Number(cat.out[i])) && cat.out[i] ? show(Number(cat.out[i]), cat.format) : cat.out[i] ?? "")), xs: number(cat.out, n), ys: number(y.out, n), sizes: number(point(kid(s, "bubbleSize")).out, n), colour: own ?? theme(order), dots, line: kind !== "dots" || (m[1] === "scatter" && !kid(stroke, "noFill") && val(g, "scatterStyle") !== "marker"), mark: kind === "dots" ? val(s, "marker", "symbol") !== "none" : kind === "line" || kind === "radar" ? (val(s, "marker", "symbol") ?? (val(g, "marker") === "1" && kid(s, "marker") ? "auto" : "none")) !== "none" : false, format: y.format, said: !!label && (val(label, "showVal") === "1" || val(label, "showPercent") === "1" || val(label, "showCatName") === "1"), wide: Math.max(1, Number(stroke?.getAttribute("w") ?? 28_575) / 9525) };
    });
    if (series.length) groups.push({ kind, across: val(g, "barDir") === "bar", stack: grouping === "percentStacked" ? "share" : grouping === "stacked" ? "sum" : "", series, gap: Number(val(g, "gapWidth") ?? 150) / 100, over: Number(val(g, "overlap") ?? (grouping.includes("tacked") ? 100 : 0)) / 100, second: false });
  }
  if (!groups.length) return "";

  // ── Title and legend ──
  const size = (n: Element | null | undefined, d: number) => { const s = all(n, "defRPr").concat(all(n, "rPr")).map((q) => Number(q.getAttribute("sz"))).find((q) => q > 0); return s ? s / 75 : d; }, base = Math.min(h / 9, size(kid(doc.documentElement, "txPr"), 40 / 3)), ink = "#404040", out: string[] = [];
  const text = (x: number, y: number, s: string, px: number, how = "start", more = "") => `<text x="${r1(x)}" y="${r1(y)}" font-size="${r1(px)}" text-anchor="${how}" fill="${ink}"${more}>${esc(s)}</text>`, width = (s: string, px: number) => s.length * px * 0.5, short = (s: string, px: number, room: number) => (width(s, px) > room ? `${s.slice(0, Math.max(1, Math.floor(room / px / 0.5) - 1))}…` : s);
  const heading = kid(chart, "title"), one = groups.length === 1 && groups[0]!.series.length === 1, title = heading ? all(kid(heading, "tx"), "t").map((t) => t.textContent).join("") || (one ? groups[0]!.series[0]!.name : "") : "";
  let top = 6, bottom = h - 6, left = 8, right = w - 8;
  if (title) { const px = Math.min(size(heading, base * 1.25), h / 7); out.push(text(w / 2, top + px, short(title, px, w - 16), px, "middle", kid(heading, "tx") && all(heading, "defRPr").concat(all(heading, "rPr")).some((q) => q.getAttribute("b") === "1") ? ' font-weight="bold"' : "")); top += px * 1.6; }
  const legend = kid(chart, "legend"), round = groups[0]!.kind === "pie" || groups[0]!.kind === "ring", keys = round ? groups[0]!.series[0]!.cats.map((c, i) => ({ name: c, colour: groups[0]!.series[0]!.dots.get(i) ?? theme(i) })) : groups.flatMap((g) => g.series.map((s) => ({ name: s.name, colour: s.colour })));
  if (legend && keys.length) {
    const px = Math.min(size(legend, base), h / 12), where = val(legend, "legendPos") ?? "r", step = px * 1.5, box = (x: number, y: number, c: string) => `<rect x="${r1(x)}" y="${r1(y - px * 0.72)}" width="${r1(px * 0.62)}" height="${r1(px * 0.62)}" fill="${c}"/>`;
    if (where === "b" || where === "t") {
      const lines: (typeof keys)[] = [[]]; let x = 0;
      for (const k of keys) { const q = width(k.name, px) + px * 2; if (x + q > w - 24 && lines.at(-1)!.length) { lines.push([]); x = 0; } lines.at(-1)!.push(k); x += q; }
      const shown = lines.slice(0, 4), high = shown.length * step;
      shown.forEach((l, i) => { let q = (w - l.reduce((s, k) => s + width(k.name, px) + px * 2, 0)) / 2; const y = (where === "b" ? bottom - high : top) + (i + 0.75) * step; for (const k of l) { out.push(box(q, y, k.colour), text(q + px * 0.95, y, k.name, px)); q += width(k.name, px) + px * 2; } });
      if (where === "b") bottom -= high + 4; else top += high + 4;
    } else {
      const wide = Math.min(w * 0.4, Math.max(...keys.map((k) => width(k.name, px))) + px * 1.6), shown = keys.slice(0, Math.max(1, Math.floor((bottom - top) / step))), y0 = (top + bottom) / 2 - (shown.length * step) / 2, x0 = where === "l" ? left : right - wide;
      shown.forEach((k, i) => out.push(box(x0, y0 + (i + 0.75) * step, k.colour), text(x0 + px * 0.95, y0 + (i + 0.75) * step, short(k.name, px, wide - px), px)));
      if (where === "l") left += wide + 8; else right -= wide + 8;
    }
  }

  // ── Round ones ──
  if (round) {
    const s = groups[0]!.series[0]!, sum = s.ys.reduce<number>((a, y) => a + Math.abs(y ?? 0), 0) || 1, cx = (left + right) / 2, cy = (top + bottom) / 2, R = Math.max(4, Math.min(right - left, bottom - top) / 2 - 4), hole = groups[0]!.kind === "ring" ? R * (Number(val(all(plot, "doughnutChart")[0], "holeSize") ?? 50) / 100) : 0;
    const start = all(plot, "firstSliceAng")[0], back = start?.getAttribute("back") === "1" ? -1 : 1;
    let a = -Math.PI / 2 + (Number(start?.getAttribute("val") ?? 0) * Math.PI) / 180;
    s.ys.forEach((y, i) => {
      const part = Math.abs(y ?? 0) / sum, z = a + part * Math.PI * 2 * back, at = (q: number, r: number) => `${r1(cx + Math.cos(q) * r)} ${r1(cy + Math.sin(q) * r)}`, big = part > 0.5 ? 1 : 0;
      if (part >= 0.9999) out.push(`<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(R)}" fill="${s.dots.get(i) ?? theme(i)}"/>`);
      else if (part > 0) out.push(`<path d="M${at(a, hole)}L${at(a, R)}A${r1(R)} ${r1(R)} 0 ${big} ${back > 0 ? 1 : 0} ${at(z, R)}L${at(z, hole)}${hole ? `A${r1(hole)} ${r1(hole)} 0 ${big} ${back > 0 ? 0 : 1} ${at(a, hole)}` : ""}Z" fill="${s.dots.get(i) ?? theme(i)}" stroke="#fff" stroke-width="1"/>`);
      if (s.said && part > 0.03) out.push(text(cx + Math.cos((a + z) / 2) * (hole ? (R + hole) / 2 : R * 0.68), cy + Math.sin((a + z) / 2) * (hole ? (R + hole) / 2 : R * 0.68) + base * 0.35, `${Math.round(part * 100)}%`, base * 0.95, "middle"));
      a = z;
    });
    return svg(w, h, out);
  }

  // ── The ruler ──
  const flat = groups.some((g) => g.kind === "bar" && g.across), dots = groups.some((g) => g.kind === "dots"), axes = [...plot.children].filter((c) => /^(val|cat|date|ser)Ax$/.test(c.localName)), ruler = axes.filter((a) => a.localName === "valAx"), mainAxis = (dots ? ruler[1] : ruler[0]) ?? null, catAxis = dots ? ruler[0] ?? null : axes.find((a) => a.localName !== "valAx") ?? null;
  const n = Math.max(1, ...groups.flatMap((g) => g.series.map((s) => s.ys.length))), tops: number[] = [0], lows: number[] = [];
  for (const g of groups) for (let i = 0; i < n; i++) { let up = 0, down = 0; for (const s of g.series) { const y = s.ys[i] ?? 0; if (g.stack) { if (y > 0) up += y; else down += y; } else if (s.ys[i] !== null && s.ys[i] !== undefined) { tops.push(y); lows.push(y); } } if (g.stack) { tops.push(g.stack === "share" ? 1 : up); lows.push(g.stack === "share" ? 0 : down); } }
  const scale = (hi: number, lo: number, axis: Element | null, zero: boolean): number[] => { const max = val(axis, "scaling", "max"), min = val(axis, "scaling", "min"); if (zero && lo > 0) lo = lo > hi * 0.84 && !groups.some((g) => g.kind === "bar" || g.kind === "area" || g.stack) ? lo - (hi - lo) * 0.2 : 0; if (zero && hi < 0) hi = 0; if (hi === lo) hi = lo + 1; const raw = (hi - lo) / 5, p = 10 ** Math.floor(Math.log10(raw)), step = Number(val(axis, "majorUnit") ?? 0) || [1, 2, 5, 10].map((q) => q * p).find((q) => q >= raw)!, a = min !== null ? Number(min) : Math.floor(lo / step + 1e-9) * step; let z = max !== null ? Number(max) : Math.ceil(hi / step - 1e-9) * step; if (max === null && z - hi < step * 0.05) z += step; const l: number[] = []; for (let q = a; q <= z + step * 1e-6 && l.length < 40; q += step) l.push(Number(q.toPrecision(12))); return l.length > 1 ? l : [a, z]; };
  const steps = groups.every((g) => g.stack === "share") ? [0, 0.2, 0.4, 0.6, 0.8, 1] : scale(Math.max(...tops), Math.min(...(lows.length ? lows : [0])), mainAxis, true), format = groups.every((g) => g.stack === "share") ? "0%" : (kid(mainAxis, "numFmt")?.getAttribute("sourceLinked") === "1" ? groups[0]!.series[0]!.format : kid(mainAxis, "numFmt")?.getAttribute("formatCode")) || groups[0]!.series[0]!.format || "General", say = (v: number) => show(v, format), px = Math.min(size(kid(mainAxis, "txPr"), base), h / 14), hide = (a: Element | null) => val(a, "delete") === "1" || val(a, "tickLblPos") === "none", names = groups[0]!.series[0]!.cats, everX = groups.flatMap((g) => g.series.flatMap((s) => s.xs.filter((x) => x !== null))), across = dots ? scale(everX.length ? Math.max(...everX) : n, everX.length ? Math.min(...everX) : 0, catAxis, true) : [];
  const room = hide(mainAxis) ? 0 : Math.max(...steps.map((v) => width(say(v), px))) + 8, longest = Math.max(0, ...names.map((c) => width(c, px)));
  if (flat) { if (!hide(catAxis)) left += Math.min((right - left) * 0.4, longest + 8); if (!hide(mainAxis)) bottom -= px * 1.7; } else { left += room; if (!hide(catAxis)) bottom -= px * 1.7; }
  // Names that don't fit next to each other are leant.
  const each = (flat ? bottom - top : right - left) / n, lean = !flat && !dots && !hide(catAxis) && longest > each * 1.05 && each > px * 1.1, some = flat || dots ? 1 : Math.max(1, Math.ceil((lean ? px * 1.2 : longest + 6) / each));
  if (lean) bottom -= Math.min(h * 0.22, longest * 0.7) - px * 0.6;
  const lo = steps[0]!, hi = steps.at(-1)!, along = (v: number) => (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo), Y = (v: number) => bottom - along(v) * (bottom - top), X = (v: number) => left + along(v) * (right - left), place = (i: number) => (flat ? bottom - (i + 0.5) * each : left + (i + 0.5) * each), over = (x: number) => left + ((x - across[0]!) / (across.at(-1)! - across[0]! || 1)) * (right - left);
  const lineAt = (a: string) => `<path d="${a}" stroke="#d3d8da" stroke-width="1" fill="none"/>`, grid = !!kid(mainAxis, "majorGridlines");
  for (const v of steps) { if (flat) { if (grid) out.push(lineAt(`M${r1(X(v))} ${r1(top)}V${r1(bottom)}`)); if (!hide(mainAxis)) out.push(text(X(v), bottom + px * 1.3, say(v), px, "middle")); } else { if (grid) out.push(lineAt(`M${r1(left)} ${r1(Y(v))}H${r1(right)}`)); if (!hide(mainAxis)) out.push(text(left - 6, Y(v) + px * 0.35, say(v), px, "end")); } }
  if (!hide(catAxis)) { if (dots) for (const v of across) out.push(text(over(v), bottom + px * 1.3, show(v, kid(catAxis, "numFmt")?.getAttribute("formatCode") ?? "General"), px, "middle")); else names.forEach((c, i) => { if (i % some || !c) return; if (flat) out.push(text(left - 6, place(i) + px * 0.35, short(c, px, left - 10), px, "end")); else if (lean) out.push(text(place(i) + px * 0.3, bottom + px * 1.1, short(c, px, h * 0.3), px, "end", ` transform="rotate(-45 ${r1(place(i) + px * 0.3)} ${r1(bottom + px * 1.1)})"`)); else out.push(text(place(i), bottom + px * 1.3, short(c, px, each * some), px, "middle")); }); }

  // ── What is measured ──
  const bars = groups.filter((g) => g.kind === "bar"), many = bars.reduce((s, g) => s + (g.stack ? 1 : g.series.length), 0), labels: string[] = [];
  let lane = 0;
  for (const g of groups) {
    const total = (i: number) => (g.stack === "share" ? g.series.reduce((s, q) => s + Math.abs(q.ys[i] ?? 0), 0) || 1 : 1), ups = Array<number>(n).fill(0), downs = Array<number>(n).fill(0);
    if (g.kind === "bar") {
      const over = g.stack ? 0 : Math.max(-1, Math.min(1, g.over)), thick = each / (many - (many - 1) * over + g.gap), from = -(thick * (many - (many - 1) * over)) / 2;
      g.series.forEach((s, k) => s.ys.forEach((raw, i) => {
        if (raw === null) return;
        const y = raw / total(i), a = g.stack ? (y >= 0 ? ups : downs)[i]! : 0, z = a + y, at = place(i) + (flat ? -1 : 1) * (from + (lane + (g.stack ? 0 : k)) * thick * (1 - over)) - (flat ? thick : 0);
        if (g.stack) (y >= 0 ? ups : downs)[i] = z;
        out.push(flat ? `<rect x="${r1(Math.min(X(a), X(z)))}" y="${r1(at)}" width="${r1(Math.abs(X(z) - X(a)))}" height="${r1(thick)}" fill="${s.dots.get(i) ?? s.colour}"/>` : `<rect x="${r1(at)}" y="${r1(Math.min(Y(a), Y(z)))}" width="${r1(thick)}" height="${r1(Math.abs(Y(z) - Y(a)))}" fill="${s.dots.get(i) ?? s.colour}"/>`);
        if (s.said && n * many < 60) labels.push(flat ? text(g.stack ? (X(a) + X(z)) / 2 : X(z) + 4, at + thick / 2 + px * 0.35, show(raw, s.format), px * 0.95, g.stack ? "middle" : "start") : text(at + thick / 2, g.stack ? (Y(a) + Y(z)) / 2 + px * 0.35 : Y(z) - 4, show(raw, s.format), px * 0.95, "middle"));
      }));
      lane += g.stack ? 1 : g.series.length;
      continue;
    }
    for (const s of g.series) {
      const under = [...ups], pts = s.ys.map((raw, i): [number, number] | null => { if (raw === null) return null; const y = raw / total(i) + (g.stack ? ups[i]! : 0); if (g.stack) ups[i] = y; return [g.kind === "dots" ? over(s.xs[i] ?? i + 1) : g.kind === "area" && n > 1 ? left + (i / (n - 1)) * (right - left) : place(i), Y(y)]; }), runs: [number, number][][] = [[]];
      for (const p of pts) if (p) runs.at(-1)!.push(p); else if (runs.at(-1)!.length) runs.push([]);
      if (g.kind === "area") { const back = under.map((u, i): [number, number] => [n > 1 ? left + (i / (n - 1)) * (right - left) : left, Y(g.stack ? u : Math.max(lo, 0))]).reverse(), solid = pts.map((p, i) => p ?? [back[n - 1 - i]![0], Y(Math.max(lo, 0))]); out.push(`<path d="M${[...solid, ...back].map((p) => p.map(r1).join(" ")).join("L")}Z" fill="${s.colour}"${g.stack ? "" : ' fill-opacity=".85"'}/>`); continue; }
      if (s.line) for (const r of runs) if (r.length > 1) out.push(`<path d="M${r.map((p) => p.map(r1).join(" ")).join("L")}" fill="none" stroke="${s.colour}" stroke-width="${r1(Math.min(6, s.wide))}" stroke-linejoin="round" stroke-linecap="round"/>`);
      const most = Math.max(1, ...s.sizes.map((q) => Math.abs(q ?? 0)));
      if (s.mark || (g.kind === "dots" && !s.line) || pts.length === 1) pts.forEach((p, i) => { if (p) out.push(`<circle cx="${r1(p[0])}" cy="${r1(p[1])}" r="${r1(s.sizes[i] ? Math.sqrt(Math.abs(s.sizes[i]!) / most) * Math.min(w, h) * 0.09 : Math.max(2.5, px * 0.27))}" fill="${s.dots.get(i) ?? s.colour}"${s.sizes[i] ? ' fill-opacity=".7"' : ""}/>`); });
      if (s.said && n < 30) pts.forEach((p, i) => { if (p) labels.push(text(p[0], p[1] - 6, show(s.ys[i]!, s.format), px * 0.95, "middle")); });
    }
  }
  const zero = lo < 0 && hi > 0 ? 0 : lo;
  out.push(`<path d="${flat ? `M${r1(X(zero))} ${r1(top)}V${r1(bottom)}` : `M${r1(left)} ${r1(Y(zero))}H${r1(right)}`}" stroke="#9aa5a9" stroke-width="1" fill="none"/>`, ...labels);
  return svg(w, h, out);
}
const svg = (w: number, h: number, parts: string[]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r1(w)} ${r1(h)}" width="${r1(w)}" height="${r1(h)}" style="font-family:Carlito,Calibri,'Liberation Sans',Arial,sans-serif;display:block">${parts.join("")}</svg>`;
