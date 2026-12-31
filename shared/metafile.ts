// Drawings in Windows' own formats, WMF and EMF, turned into SVG. Charts, equations and icons inside Office
// files are often kept this way, and no browser shows them.
import { headed } from "./blips.ts";
import { fontStack } from "./faces.ts";
import { signs } from "./word.ts";

type Point = [number, number];
interface Pen { is: "pen"; css: string; wide: number; none: boolean }
interface Brush { is: "brush"; fill: string }
interface Font { is: "font"; high: number; turn: number; bold: boolean; italic: boolean; under: boolean; name: string }
type Thing = Pen | Brush | Font | { is: "other" };
interface State { pen: Pen; brush: Brush; font: Font; ink: string; back: string; opaque: boolean; align: number; rule: string; world: number[]; mode: number; wo: Point; we: Point; vo: Point; ve: Point; at: Point; clip: string }

const num = (n: number) => String(Math.round(n * 100) / 100), esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\0-\x08\x0b-\x1f]/g, "");
const base64 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 8190) s += btoa(String.fromCharCode(...b.subarray(i, i + 8190))); return s; };
const wide = new TextDecoder("utf-16le"), ansi = new TextDecoder("windows-1252");
const GREY = [["#ffffff"], ["#c0c0c0"], ["#808080"], ["#404040"], ["#000000"], ["none"]];

/** Stands for pictures that say for each dot how clear it is. */
const CLEAR = -1, AND = 0x8800c6, OR = 0xee0086, XOR = 0x660046;
/** The dots of a plain bitmap, blue, green and red, from the bottom up. */
function dots(dib: Uint8Array): { w: number; h: number; rgb: Uint8Array } | null {
  const v = new DataView(dib.buffer, dib.byteOffset, dib.byteLength), head = v.getUint32(0, true), w = v.getInt32(4, true), high = v.getInt32(8, true), h = Math.abs(high), bits = v.getUint16(14, true), way = v.getUint32(16, true), many = bits <= 8 ? v.getUint32(32, true) || 1 << bits : 0;
  if (head < 40 || w <= 0 || !h || w * h > 4e6 || (way !== 0 && way !== 3) || ![1, 4, 8, 16, 24, 32].includes(bits)) return null;
  const table = head + (head === 40 && way === 3 ? 12 : 0), from = table + many * 4, row = ((w * bits + 31) >> 5) * 4, out = new Uint8Array(w * h * 3), green = way === 3 && v.getUint32(44, true) === 0x7e0 ? 6 : 5;
  if (from + row * h > dib.length) return null;
  for (let y = 0; y < h; y++) for (let x = 0, q = from + (high > 0 ? y : h - 1 - y) * row, o = y * w * 3; x < w; x++, o += 3) {
    if (bits <= 8) { const n = bits === 8 ? dib[q + x]! : bits === 4 ? (dib[q + (x >> 1)]! >> (x & 1 ? 0 : 4)) & 15 : (dib[q + (x >> 3)]! >> (7 - (x & 7))) & 1; out.set(dib.subarray(table + n * 4, table + n * 4 + 3), o); }
    else if (bits === 16) { const n = v.getUint16(q + x * 2, true); out[o] = (n & 31) * 8.2; out[o + 1] = green === 6 ? ((n >> 5) & 63) * 4.05 : ((n >> 5) & 31) * 8.2; out[o + 2] = ((n >> (5 + green)) & 31) * 8.2; }
    else out.set(dib.subarray(q + x * (bits / 8), q + x * (bits / 8) + 3), o);
  }
  return { w, h, rgb: out };
}
/** Icons come as two pictures: one cuts a hole, the other fills it. Here they become one with a clear ground. */
function joined(mask: Uint8Array, face: Uint8Array, clearIs: "black" | "white", partOf: (number[] | undefined)[]): Uint8Array | null {
  /** Only the part that is shown. The hole is often the upper half of a taller picture. */
  const cut = (d: ReturnType<typeof dots>, part?: number[]) => { if (!d || !part) return d; const [x, y, w, h] = part as [number, number, number, number]; if (w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > d.w || y + h > d.h || (w === d.w && h === d.h)) return d; const rgb = new Uint8Array(w * h * 3); for (let q = 0; q < h; q++) rgb.set(d.rgb.subarray(((d.h - y - h + q) * d.w + x) * 3, ((d.h - y - h + q) * d.w + x + w) * 3), q * w * 3); return { w, h, rgb }; };
  const m = cut(dots(mask), partOf[0]), f = cut(dots(face), partOf[1]);
  if (!m || !f || m.w !== f.w || m.h !== f.h) return null;
  const out = new Uint8Array(108 + f.w * f.h * 4), o = new DataView(out.buffer);
  o.setUint32(0, 108, true); o.setInt32(4, f.w, true); o.setInt32(8, f.h, true); o.setUint16(12, 1, true); o.setUint16(14, 32, true); o.setUint32(16, 3, true); [0xff0000, 0xff00, 0xff, 0xff000000].forEach((q, i) => o.setUint32(40 + i * 4, q, true));
  for (let i = 0; i < f.w * f.h; i++) { const light = m.rgb[i * 3 + 1]!; out.set(f.rgb.subarray(i * 3, i * 3 + 3), 108 + i * 4); out[108 + i * 4 + 3] = clearIs === "black" ? light : 255 - light; }
  return out;
}
/** Makes browsers see that, by writing out what each byte of a dot means. */
function seeThrough(dib: Uint8Array): Uint8Array | null {
  const v = new DataView(dib.buffer, dib.byteOffset, dib.byteLength), head = v.getUint32(0, true), from = head + (head === 40 && v.getUint32(16, true) === 3 ? 12 : 0);
  if (head < 40 || v.getUint16(14, true) !== 32 || !dib.subarray(from).some((n, i) => i % 4 === 3 && n)) return null;
  const out = new Uint8Array(108 + dib.length - from), o = new DataView(out.buffer);
  out.set(dib.subarray(0, 40)); out.set(dib.subarray(from), 108);
  o.setUint32(0, 108, true); o.setUint32(16, 3, true); [0xff0000, 0xff00, 0xff, 0xff000000].forEach((m, i) => o.setUint32(40 + i * 4, m, true));
  // The colours were already mixed with black by as much as they are clear.
  for (let i = 108; i + 3 < out.length; i += 4) { const a = out[i + 3]!; if (a && a < 255) for (let k = 0; k < 3; k++) out[i + k] = Math.min(255, Math.round((out[i + k]! * 255) / a)); }
  return out;
}

/** The drawing as SVG, or nothing when there is none in it. */
export function metafileSvg(b: Uint8Array): string {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), i16 = (p: number) => (p + 2 <= b.length ? v.getInt16(p, true) : 0), u16 = (p: number) => (p + 2 <= b.length ? v.getUint16(p, true) : 0), i32 = (p: number) => (p + 4 <= b.length ? v.getInt32(p, true) : 0), u32 = (p: number) => i32(p) >>> 0;
  const rgb = (p: number) => `#${[b[p]!, b[p + 1]!, b[p + 2]!].map((n) => (n ?? 0).toString(16).padStart(2, "0")).join("")}`;
  let s: State = { pen: { is: "pen", css: "#000000", wide: 0, none: false }, brush: { is: "brush", fill: "#ffffff" }, font: { is: "font", high: -12, turn: 0, bold: false, italic: false, under: false, name: "Arial" }, ink: "#000000", back: "#ffffff", opaque: true, align: 0, rule: "evenodd", world: [1, 0, 0, 1, 0, 0], mode: 1, wo: [0, 0], we: [1, 1], vo: [0, 0], ve: [1, 1], at: [0, 0], clip: "" };
  const saved: State[] = [], things: (Thing | undefined)[] = [], out: string[] = [], clips = new Map<string, string>();
  let path: string | null = null, made = "", ccw = true, view: number[] = [], open = false, /** How much has been drawn. A damaged file can ask for a lot. */ heavy = 0;

  // ── From the numbers in the file to places in the picture ──
  const zoom = (): Point => (s.mode === 7 || s.mode === 8 ? [s.ve[0] / (s.we[0] || 1), s.ve[1] / (s.we[1] || 1)] : [1, 1]);
  const to = (x: number, y: number): Point => { const [a, c, d, e, f, g] = s.world as [number, number, number, number, number, number], px = x * a + y * d + f, py = x * c + y * e + g, [kx, ky] = zoom(); return [(px - s.wo[0]) * kx + s.vo[0], (py - s.wo[1]) * ky + s.vo[1]]; };
  const far = (n: number) => { const o = to(0, 0), q = to(0, n); return Math.hypot(q[0] - o[0], q[1] - o[1]); }, broad = (n: number) => { const o = to(0, 0), q = to(n, 0); return Math.hypot(q[0] - o[0], q[1] - o[1]); };
  const pt = (p: Point) => { const q = to(...p); return `${num(q[0])} ${num(q[1])}`; };
  const clipped = () => { if (!s.clip) return ""; if (!clips.has(s.clip)) clips.set(s.clip, `c${clips.size}`); return ` clip-path="url(#${clips.get(s.clip)})"`; };
  const line = () => (s.pen.none ? ' stroke="none"' : ` stroke="${s.pen.css}" stroke-width="${num(Math.max(broad(s.pen.wide), HAIR()))}"${s.pen.wide ? ' stroke-linejoin="round"' : ""}`), HAIR = () => (view.length ? Math.max(Math.abs(view[2]! - view[0]!), Math.abs(view[3]! - view[1]!)) / 700 : 1);
  const draw = (d: string, fill: boolean, stroke = true) => { heavy += d.length; if (path !== null) { path += d; return; } if (d) out.push(`<path d="${d}" fill="${fill ? s.brush.fill : "none"}"${fill && s.rule === "evenodd" ? ' fill-rule="evenodd"' : ""}${stroke ? line() : ' stroke="none"'}${clipped()}/>`); };
  const poly = (p: Point[], close: boolean) => (p.length ? `M${p.map(pt).join("L")}${close ? "Z" : ""}` : "");
  const curve = (p: Point[], on: boolean) => { let d = on || !p.length ? "" : `M${pt(p[0]!)}`; for (let i = on ? 0 : 1; i + 2 < p.length; i += 3) d += `C${pt(p[i]!)} ${pt(p[i + 1]!)} ${pt(p[i + 2]!)}`; return d; };
  const rect = (x0: number, y0: number, x1: number, y1: number) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true);
  const round = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number) => { const k = 0.5523, l = Math.min(x0, x1), r = Math.max(x0, x1), t = Math.min(y0, y1), q = Math.max(y0, y1); rx = Math.min(Math.abs(rx), (r - l) / 2); ry = Math.min(Math.abs(ry), (q - t) / 2); const c = (a: Point, b: Point, e: Point) => `C${pt(a)} ${pt(b)} ${pt(e)}`; return `M${pt([l + rx, t])}L${pt([r - rx, t])}${c([r - rx + rx * k, t], [r, t + ry - ry * k], [r, t + ry])}L${pt([r, q - ry])}${c([r, q - ry + ry * k], [r - rx + rx * k, q], [r - rx, q])}L${pt([l + rx, q])}${c([l + rx - rx * k, q], [l, q - ry + ry * k], [l, q - ry])}L${pt([l, t + ry])}${c([l, t + ry - ry * k], [l + rx - rx * k, t], [l + rx, t])}Z`; };
  const ellipse = (x0: number, y0: number, x1: number, y1: number) => round(x0, y0, x1, y1, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2);
  /** Part of an ellipse, as short straight pieces. */
  const arc = (r: number[], how: "arc" | "chord" | "pie") => { const [x0, y0, x1, y1, xs, ys, xe, ye] = r as [number, number, number, number, number, number, number, number], cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.abs(x1 - x0) / 2 || 1, ry = Math.abs(y1 - y0) / 2 || 1, a = Math.atan2((ys - cy) / ry, (xs - cx) / rx); let z = Math.atan2((ye - cy) / ry, (xe - cx) / rx); if (ccw) { while (z >= a) z -= 2 * Math.PI; } else while (z <= a) z += 2 * Math.PI; const p: Point[] = Array.from({ length: 49 }, (_, i) => { const q = a + ((z - a) * i) / 48; return [cx + rx * Math.cos(q), cy + ry * Math.sin(q)]; }); if (how === "pie") p.push([cx, cy]); draw(poly(p, how !== "arc"), how !== "arc"); };
  const points = (at: number, n: number, small: boolean): Point[] => Array.from({ length: Math.max(0, Math.min(n, 100_000, Math.floor((b.length - at) / (small ? 4 : 8)))) }, (_, i) => (small ? [i16(at + i * 4), i16(at + i * 4 + 2)] : [i32(at + i * 8), i32(at + i * 8 + 4)]));
  const take = (thing: Thing | undefined) => { if (thing?.is === "pen") s.pen = thing; else if (thing?.is === "brush") s.brush = thing; else if (thing?.is === "font") s.font = thing; };
  const penOf = (style: number, w: number, css: string): Pen => ({ is: "pen", css, wide: w, none: (style & 15) === 5 });
  const text = (raw: string, x: number, y: number, dx: number, box?: number[]) => {
    const f = s.font, high = far(Math.abs(f.high || 12)) / (f.high > 0 ? 1.15 : 1), said = signs(f.name, raw).replace(/\s+$/, ""), across = s.align & 6, down = s.align & 24, from = s.align & 1 ? s.at : ([x, y] as Point), [px, py] = to(...from), o = to(0, 0), e = to(1000, 0), turn = (Math.atan2(e[1] - o[1], e[0] - o[0]) * 180) / Math.PI - f.turn / 10;
    if (box && s.opaque) out.push(`<path d="${rect(box[0]!, box[1]!, box[2]!, box[3]!)}" fill="${s.back}"${clipped()}/>`);
    if (s.align & 1) s.at = [s.at[0] + dx, s.at[1]];
    if (!said.trim()) return;
    const drop = down === 24 ? 0 : down === 8 ? -high * 0.21 : high * 0.9, long = dx && said.length === raw.length && said.length > 1 ? broad(dx) : 0;
    out.push(`<text x="${num(px)}" y="${num(py + drop)}" font-size="${num(high)}" font-family="${esc(fontStack(/^(symbol|.*dings|mt extra)/i.test(f.name) ? "Times New Roman" : f.name)).replace(/&quot;/g, "'")}"${f.bold ? ' font-weight="bold"' : ""}${f.italic ? ' font-style="italic"' : ""}${f.under ? ' text-decoration="underline"' : ""} fill="${s.ink}"${across === 6 ? ' text-anchor="middle"' : across === 2 ? ' text-anchor="end"' : ""}${long ? ` textLength="${num(long)}" lengthAdjust="spacingAndGlyphs"` : ""}${Math.abs(turn) > 0.1 && Math.abs(Math.abs(turn) - 360) > 0.1 && f.turn ? ` transform="rotate(${num(turn)} ${num(px)} ${num(py)})"` : ""} xml:space="preserve"${clipped()}>${esc(said)}</text>`);
  };
  let half: { dib: Uint8Array; rop: number; at: string; n: number; part?: number[] } | null = null;
  const image = (dib: Uint8Array, x: number, y: number, w: number, h: number, rop: number, part?: number[]) => {
    if (dib.length < 44) return;
    if (rop === AND || rop === OR || rop === XOR) {
      const spot = `${x} ${y} ${w} ${h}`, was = half?.at === spot ? half : null, one = !was ? null : was.rop === OR && rop === AND ? joined(was.dib, dib, "black", [was.part, part]) : was.rop === AND && rop !== AND ? joined(was.dib, dib, "white", [was.part, part]) : null;
      if (one) { out.length = Math.min(out.length, was!.n); half = null; dib = one; rop = 0; part = undefined; } else { half = { dib, rop, at: spot, n: out.length, part }; if (rop !== AND) return; }
    }
    if (rop === CLEAR) { dib = seeThrough(dib) ?? dib; rop = 0; }
    const d = new DataView(dib.buffer, dib.byteOffset, dib.byteLength), iw = Math.abs(d.getInt32(4, true)), ih = Math.abs(d.getInt32(8, true)), packed = d.getUint32(16, true), kind = packed === 4 ? "jpeg" : packed === 5 ? "png" : "bmp", raw = packed === 4 || packed === 5 ? dib.subarray(d.getUint32(0, true)) : headed(dib);
    if (raw.length > 12e6 || !iw || !ih) return;
    const [x0, y0] = to(x, y), [x1, y1] = to(x + w, y + h), whole = !part || (part[2] === iw && part[3] === ih), url = `data:image/${kind};base64,${base64(raw)}`, at = `x="${num(Math.min(x0, x1))}" y="${num(Math.min(y0, y1))}" width="${num(Math.abs(x1 - x0))}" height="${num(Math.abs(y1 - y0))}"`, css = clipped();
    out.push(whole ? `<image ${at} preserveAspectRatio="none" href="${url}"${css}/>` : `<svg ${at} viewBox="${part!.join(" ")}" preserveAspectRatio="none"${css}><image width="${iw}" height="${ih}" href="${url}"/></svg>`);
  };
  const fillBox = (x: number, y: number, w: number, h: number, rop: number) => { const fill = rop === 0x42 ? "#000000" : rop === 0xff0062 ? "#ffffff" : rop === 0xf00021 ? s.brush.fill : ""; if (fill) out.push(`<path d="${rect(x, y, x + w, y + h)}" fill="${fill}"${clipped()}/>`); };
  const clipTo = (d: string) => { s = { ...s, clip: d }; }, back = (n: number) => { if (n < 0) while (n++ < 0 && saved.length) s = saved.pop()!; else if (n > 0) while (saved.length >= n) s = saved.pop()!; };
  const moved = (p: Point) => { s.at = p; if (path !== null) open = false; }, lineTo = (p: Point[]) => { const d = `${path !== null && open ? "" : `M${pt(s.at)}`}${p.map((q) => `L${pt(q)}`).join("")}`; draw(d, false); open = true; s.at = p.at(-1) ?? s.at; };

  if (u32(0) === 1 && u32(40) === 0x464d4520) {
    // ── EMF ──
    const dx = i32(72) || 1, dy = i32(76) || 1, mx = (i32(80) || 1) * 100, my = (i32(84) || 1) * 100;
    view = [(i32(24) * dx) / mx, (i32(28) * dy) / my, (i32(32) * dx) / mx, (i32(36) * dy) / my];
    if (view[2]! - view[0]! < 1 || view[3]! - view[1]! < 1) view = [i32(8), i32(12), i32(16) + 1, i32(20) + 1];
    for (let p = u32(4), n = 0; p + 8 <= b.length && n < 200_000; n++) {
      const type = u32(p), size = u32(p + 4), a = p + 8, end = Math.min(b.length, p + size);
      if (size < 8 || heavy > 30e6) break;
      const r = () => [i32(a), i32(a + 4), i32(a + 8), i32(a + 12)] as [number, number, number, number], small = type >= 85, bits = (offInfo: number, sizeInfo: number, offBits: number, sizeBits: number) => { const info = b.subarray(p + u32(p + offInfo), p + u32(p + offInfo) + u32(p + sizeInfo)), body = b.subarray(p + u32(p + offBits), p + u32(p + offBits) + u32(p + sizeBits)), both = new Uint8Array(info.length + body.length); both.set(info); both.set(body, info.length); return both; };
      switch (type) {
        case 14: p = b.length; continue;
        case 9: s.we = [i32(a), i32(a + 4)]; break; case 10: s.wo = [i32(a), i32(a + 4)]; break; case 11: s.ve = [i32(a), i32(a + 4)]; break; case 12: s.vo = [i32(a), i32(a + 4)]; break;
        case 17: s.mode = u32(a); break; case 18: s.opaque = u32(a) === 2; break; case 19: s.rule = u32(a) === 2 ? "nonzero" : "evenodd"; break; case 22: s.align = u32(a); break; case 24: s.ink = rgb(a); break; case 25: s.back = rgb(a); break;
        case 27: moved([i32(a), i32(a + 4)]); break; case 54: lineTo([[i32(a), i32(a + 4)]]); break;
        case 30: { const [x0, y0, x1, y1] = r(); clipTo(rect(x0, y0, x1, y1)); break; } case 75: clipTo(u32(a) && u32(a + 4) ? `M${i32(a + 24)} ${i32(a + 28)}H${i32(a + 32)}V${i32(a + 36)}H${i32(a + 24)}Z` : ""); break; case 67: if (made) clipTo(made); break;
        case 33: saved.push({ ...s }); break; case 34: back(i32(a)); break;
        case 35: case 36: { const m = Array.from({ length: 6 }, (_, i) => v.getFloat32(a + i * 4, true)), how = type === 35 ? 4 : u32(a + 24), x = (l: number[], q: number[]) => [l[0]! * q[0]! + l[1]! * q[2]!, l[0]! * q[1]! + l[1]! * q[3]!, l[2]! * q[0]! + l[3]! * q[2]!, l[2]! * q[1]! + l[3]! * q[3]!, l[4]! * q[0]! + l[5]! * q[2]! + q[4]!, l[4]! * q[1]! + l[5]! * q[3]! + q[5]!]; s.world = how === 1 ? [1, 0, 0, 1, 0, 0] : how === 2 ? x(m, s.world) : how === 3 ? x(s.world, m) : m; break; }
        case 37: { const id = u32(a), n = id & 0x7fffffff; if (id >>> 31) { if (n < 6) s.brush = { is: "brush", fill: GREY[n]![0]! }; else if (n < 9) s.pen = { is: "pen", css: n === 6 ? "#ffffff" : "#000000", wide: 0, none: n === 8 }; } else take(things[id]); break; }
        case 38: things[u32(a)] = penOf(u32(a + 4), i32(a + 8), rgb(a + 16)); break; case 95: things[u32(a)] = penOf(u32(a + 20), u32(a + 24), rgb(a + 32)); break;
        case 39: things[u32(a)] = { is: "brush", fill: u32(a + 4) === 1 ? "none" : rgb(a + 8) }; break; case 93: case 94: things[u32(a)] = { is: "brush", fill: "#c0c0c0" }; break;
        case 82: { let name = wide.decode(b.subarray(a + 32, a + 96)); name = name.split("\0")[0]!; things[u32(a)] = { is: "font", high: i32(a + 4), turn: i32(a + 12), bold: i32(a + 20) > 550, italic: !!b[a + 24], under: !!b[a + 25], name }; break; }
        case 40: things[u32(a)] = undefined; break;
        case 3: case 86: draw(poly(points(a + 20, u32(a + 16), small), true), true); break; case 4: case 87: draw(poly(points(a + 20, u32(a + 16), small), false), false); break;
        case 6: case 89: lineTo(points(a + 20, u32(a + 16), small)); break;
        case 2: case 85: draw(curve(points(a + 20, u32(a + 16), small), false), false); break;
        case 5: case 88: { const q = points(a + 20, u32(a + 16), small); draw(`${path !== null && open ? "" : `M${pt(s.at)}`}${curve(q, true)}`, false); open = true; s.at = q.at(-1) ?? s.at; break; }
        case 7: case 8: case 90: case 91: { const many = Math.min(u32(a + 16), 20_000), close = type === 8 || type === 91; let q = a + 24 + many * 4, d = ""; for (let i = 0; i < many && q < end; i++) { const c = u32(a + 24 + i * 4); d += poly(points(q, c, small), close); q += c * (small ? 4 : 8); } draw(d, close); break; }
        case 42: draw(ellipse(...r()), true); break; case 43: { const [x0, y0, x1, y1] = r(); draw(rect(x0, y0, x1, y1), true); break; } case 44: draw(round(...r(), i32(a + 16) / 2, i32(a + 20) / 2), true); break;
        case 45: case 46: case 47: arc(Array.from({ length: 8 }, (_, i) => i32(a + i * 4)), type === 45 ? "arc" : type === 46 ? "chord" : "pie"); break; case 57: ccw = u32(a) !== 2; break;
        case 59: path = ""; open = false; break; case 60: made = path ?? ""; path = null; break; case 61: if (path !== null) path += "Z"; open = false; break; case 68: path = null; made = ""; break;
        case 62: case 63: case 64: draw(made, type !== 64, type !== 62); made = ""; break;
        case 83: case 84: { const n = Math.min(u32(a + 36), 20_000), from = p + u32(a + 40), how = u32(a + 44), step = p + u32(a + 64); if (how & 16) break; let dx = 0; if (u32(a + 64)) for (let i = 0; i < n; i++) dx += i32(step + i * (how & 0x2000 ? 8 : 4)); text((type === 84 ? wide : ansi).decode(b.subarray(from, from + n * (type === 84 ? 2 : 1))), i32(a + 28), i32(a + 32), dx, how & 2 ? [i32(a + 48), i32(a + 52), i32(a + 56), i32(a + 60)] : undefined); break; }
        case 108: { const n = Math.min(u32(a + 8), 20_000), how = u32(a + 12), from = a + 28 + (how & 0x100 ? 0 : 16); if (how & 16) break; text((how & 0x200 ? ansi : wide).decode(b.subarray(from, from + n * (how & 0x200 ? 1 : 2))), i32(a), i32(a + 4), 0); break; }
        case 81: image(bits(48, 52, 56, 60), i32(a + 16), i32(a + 20), i32(a + 64), i32(a + 68), u32(a + 60) , [i32(a + 24), i32(a + 28), i32(a + 32), i32(a + 36)]); break;
        case 80: image(bits(48, 52, 56, 60), i32(a + 16), i32(a + 20), i32(a + 32), i32(a + 36), 0xcc0020); break;
        case 76: case 77: case 114: if (size > 100 && u32(p + 88)) image(bits(84, 88, 92, 96), i32(a + 16), i32(a + 20), i32(a + 24), i32(a + 28), type === 114 ? CLEAR : u32(a + 32), type === 76 ? undefined : [i32(a + 36), i32(a + 40), i32(a + 92), i32(a + 96)]); else fillBox(i32(a + 16), i32(a + 20), i32(a + 24), i32(a + 28), u32(a + 32)); break;
      }
      p = end;
    }
  } else {
    // ── WMF ──
    const placed = u32(0) === 0x9ac6cdd7;
    let p = placed ? 22 : 0;
    if (u16(p) !== 1 && u16(p) !== 2) return "";
    if (placed) view = [i16(6), i16(8), i16(10), i16(12)];
    s.mode = 8;
    const add = (t: Thing) => { let i = 0; while (things[i]) i++; things[i] = t; };
    let first = true;
    for (p += u16(p + 2) * 2; p + 6 <= b.length; ) {
      const size = u32(p) * 2, f = u16(p + 4), a = p + 6, w = (i: number) => i16(a + i * 2);
      if (size < 6 || f === 0 || heavy > 30e6) break;
      switch (f) {
        // The window is the whole drawing. It stays as it was when it was first opened.
        case 0x020b: s.wo = [w(1), w(0)]; break; case 0x020c: s.we = [w(1) || 1, w(0) || 1]; if (first) { s.ve = [Math.abs(s.we[0]), Math.abs(s.we[1])]; first = false; } break; case 0x020f: s.wo = [s.wo[0] + w(1), s.wo[1] + w(0)]; break;
        case 0x0102: s.opaque = w(0) === 2; break; case 0x0201: s.back = rgb(a); break; case 0x0209: s.ink = rgb(a); break; case 0x012e: s.align = u16(a); break; case 0x0106: s.rule = w(0) === 2 ? "nonzero" : "evenodd"; break;
        case 0x001e: saved.push({ ...s }); break; case 0x0127: back(w(0)); break; case 0x012d: take(things[u16(a)]); break; case 0x01f0: things[u16(a)] = undefined; break;
        case 0x02fa: add(penOf(u16(a), w(1), rgb(a + 6))); break; case 0x02fc: add({ is: "brush", fill: u16(a) === 1 ? "none" : rgb(a + 2) }); break;
        case 0x02fb: add({ is: "font", high: w(0), turn: w(2), bold: w(4) > 550, italic: !!b[a + 10], under: !!b[a + 11], name: ansi.decode(b.subarray(a + 18, Math.min(a + 50, p + size))).split("\0")[0]! }); break;
        case 0x00f7: case 0x06ff: case 0x01f9: case 0x0142: add(f === 0x0142 || f === 0x01f9 ? { is: "brush", fill: "#c0c0c0" } : { is: "other" }); break;
        case 0x0214: moved([w(1), w(0)]); break; case 0x0213: lineTo([[w(1), w(0)]]); break;
        case 0x0324: draw(poly(points(a + 2, u16(a), true), true), true); break; case 0x0325: draw(poly(points(a + 2, u16(a), true), false), false); break;
        case 0x0538: { const many = u16(a); let q = a + 2 + many * 2, d = ""; for (let i = 0; i < many && q < p + size; i++) { const c = u16(a + 2 + i * 2); d += poly(points(q, c, true), true); q += c * 4; } draw(d, true); break; }
        case 0x041b: draw(rect(w(3), w(2), w(1), w(0)), true); break; case 0x061c: draw(round(w(5), w(4), w(3), w(2), w(1) / 2, w(0) / 2), true); break; case 0x0418: draw(ellipse(w(3), w(2), w(1), w(0)), true); break;
        case 0x0817: case 0x081a: case 0x0830: arc([w(7), w(6), w(5), w(4), w(3), w(2), w(1), w(0)], f === 0x0817 ? "arc" : f === 0x081a ? "pie" : "chord"); break;
        case 0x0416: clipTo(rect(w(3), w(2), w(1), w(0))); break; case 0x012c: clipTo(""); break;
        case 0x0521: { const n = u16(a), q = a + 2 + n + (n & 1); text(ansi.decode(b.subarray(a + 2, a + 2 + n)), i16(q + 2), i16(q), 0); break; }
        case 0x0a32: { const n = u16(a + 4), how = u16(a + 6), box = how & 6 ? [0, 2, 4, 6].map((i) => i16(a + 8 + i)) : undefined, q = a + 8 + (box ? 8 : 0), step = q + n + (n & 1); let dx = 0; if (step + n * 2 <= p + size) for (let i = 0; i < n; i++) dx += i16(step + i * 2); text(ansi.decode(b.subarray(q, q + n)), w(1), w(0), dx, how & 2 ? box : undefined); break; }
        case 0x0f43: image(b.subarray(a + 22, p + size), w(10), w(9), w(8), w(7), u32(a), [w(6), w(5), w(4), w(3)]); break;
        case 0x0b41: if (size > 60) image(b.subarray(a + 20, p + size), w(9), w(8), w(7), w(6), u32(a), [w(5), w(4), w(3), w(2)]); break; case 0x0940: if (size > 60) image(b.subarray(a + 16, p + size), w(7), w(6), w(5), w(4), u32(a)); break;
        case 0x061d: fillBox(w(5), w(4), w(3), w(2), u32(a)); break;
      }
      p += size;
    }
    if (!placed) { const [x0, y0] = [0, 0], [x1, y1] = s.ve; view = [x0, y0, x1, y1]; } else { const [x0, y0] = to(view[0]!, view[1]!), [x1, y1] = to(view[2]!, view[3]!); view = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]; }
  }
  const w = view[2]! - view[0]!, h = view[3]! - view[1]!;
  if (!out.length || !(w > 0) || !(h > 0)) return "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.slice(0, 2).map(num).join(" ")} ${num(w)} ${num(h)}" width="${num(w)}" height="${num(h)}" preserveAspectRatio="none">${clips.size ? `<defs>${[...clips].map(([d, id]) => `<clipPath id="${id}"><path d="${d}"/></clipPath>`).join("")}</defs>` : ""}${out.join("")}</svg>`;
}
