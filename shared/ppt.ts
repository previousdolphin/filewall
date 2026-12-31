// PowerPoint files from before 2007: what is written on each slide and where, its pictures, and the design
// that the slides share.
import { allAtoms, type Atom, atomAt, atomsIn, type Blip, blipOf, props } from "./blips.ts";
import { Box } from "./ole.ts";
import { hex, signs } from "./word.ts";

export interface OldRun { text: string; size?: number; bold?: boolean; italic?: boolean; under?: boolean; color?: string; font?: string; up?: number }
export interface OldPara { runs: OldRun[]; align?: string; bullet?: boolean; mark?: string; tint?: string; level: number; /** Where it starts, and where its first line does. */ left?: number; first?: number; before?: number; after?: number; lead?: number }
export interface OldShape { x: number; y: number; w: number; h: number; kind: "title" | "body" | "other"; paras: OldPara[]; picture?: number; fill?: string; line?: { color: string; wide: number }; form?: string; turn?: number; stand?: "top" | "middle" | "bottom" }
export interface OldSlide { shapes: OldShape[]; back?: string; backPicture?: number }
export interface OldDeck { w: number; h: number; slides: OldSlide[]; pictures: Map<number, Blip> }

const wide = new TextDecoder("utf-16le"), ansi = new TextDecoder("windows-1252");
type Look = Omit<OldRun, "text"> & { scheme?: number };
type Stand = Omit<OldPara, "runs" | "level" | "tint"> & { tint?: string; tintScheme?: number };
interface Master { scheme: string[]; styles: Map<number, { stand: Stand; look: Look }[]>; back?: string; backPicture?: number; shapes: OldShape[] }
const FORMS: Record<number, string> = { 2: "roundRect", 3: "ellipse", 4: "diamond", 5: "triangle", 6: "rtTriangle", 7: "parallelogram", 8: "trapezoid", 9: "hexagon", 13: "rightArrow", 15: "homePlate", 20: "line", 32: "line", 55: "chevron", 56: "pentagon", 66: "leftArrow", 176: "roundRect" };

export function readPpt(bytes: Uint8Array): OldDeck {
  const box = new Box(bytes), b = box.stream("PowerPoint Document");
  if (!b) throw new Error(box.stream("EncryptedPackage") || box.stream("EncryptedSummary") ? "It is protected with a password." : "It isn't a presentation.");
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u32 = (p: number) => v.getUint32(p, true), u16 = (p: number) => v.getUint16(p, true), i16 = (p: number) => v.getInt16(p, true);
  const atom = (p: number): Atom | null => atomAt(b, p), inside = (a: { at: number; end: number }) => atomsIn(b, a), all = (a: { at: number; end: number }) => allAtoms(b, a);

  // Saving adds to the end of the file. The last edit knows where the newest state of everything is.
  const user = box.stream("Current User"), where = new Map<number, number>();
  let edit = user && user.length >= 20 ? new DataView(user.buffer, user.byteOffset).getUint32(16, true) : 0, doc = 0;
  if (atom(edit)?.type !== 4085) edit = ([...inside({ at: 0, end: b.length })].findLast((a) => a.type === 4085)?.at ?? 8) - 8;
  for (let n = 0; edit && n < 2000; n++) {
    const a = atom(edit);
    if (a?.type !== 4085) break;
    if (a.end - a.at >= 32) throw new Error("It is protected with a password.");
    const dir = atom(u32(a.at + 12));
    doc ||= u32(a.at + 16);
    if (dir?.type === 6002) for (let p = dir.at; p + 4 <= dir.end; ) { const head = u32(p), id = head & 0xfffff, count = head >>> 20; for (let i = 0; i < count; i++) if (!where.has(id + i)) where.set(id + i, u32(p + 4 + i * 4)); p += 4 + count * 4; }
    edit = u32(a.at + 8);
  }
  const main = atom(where.get(doc) ?? -8) ?? [...inside({ at: 0, end: b.length })].filter((a) => a.type === 1000).at(-1);
  if (main?.type !== 1000) throw new Error("There are no slides in it.");
  let w = 5760, h = 4320;
  const slides: OldSlide[] = [], lists: { id: number; texts: OldPara[][]; kinds: number[] }[] = [], order: number[] = [], fonts: string[] = [], homes = new Map<number, number>();
  let usual = new Map<number, number>();
  for (const a of inside(main)) {
    if (a.type === 1001) { w = v.getInt32(a.at, true) || w; h = v.getInt32(a.at + 4, true) || h; }
    if (a.type === 1035) for (const e of all(a)) { if (e.type === 0xf007) order.push(u32(e.at + 28)); /* where each picture starts */ if (e.type === 0xf000) usual = props(b, e); }
    if (a.type === 1010) for (const e of all(a)) if (e.type === 4023) fonts[e.inst] = wide.decode(b.subarray(e.at, e.at + 64)).split("\0")[0]!;
  }
  for (const a of inside(main)) {
    if (a.type === 4080 && a.inst === 1) for (const c of inside(a)) if (c.type === 1011) homes.set(u32(c.at + 12), u32(c.at));
    if (a.type !== 4080 || a.inst !== 0) continue;
    for (const c of texts(a)) { if ("slide" in c) lists.push({ id: c.slide, texts: [], kinds: [] }); else if (lists.length) { lists.at(-1)!.texts.push(c.paras); lists.at(-1)!.kinds.push(c.kind); } }
  }
  /** How a paragraph stands, and where the next thing starts. */
  function standAt(p: number): [Stand, number] {
    const mask = u32(p), s: Stand = {};
    p += 4;
    if (mask & 0xf) { const f = u16(p); if (mask & 1) s.bullet = !!(f & 1); p += 2; }
    let char = 0, font = "";
    if (mask & 0x80) { char = u16(p); p += 2; } if (mask & 0x10) { font = fonts[u16(p)] ?? ""; p += 2; } if (mask & 0x40) p += 2;
    if (mask & 0x20) { const n = b![p + 3]!; if (n === 0xfe) s.tint = hex(b![p]!, b![p + 1]!, b![p + 2]!); else if (n < 8) s.tintScheme = n; p += 4; }
    if (char) s.mark = signs(font, String.fromCharCode(char));
    if (mask & 0x800) { s.align = ["left", "center", "right", "justify"][u16(p)]; p += 2; }
    if (mask & 0x1000) { const n = i16(p); if (n > 0) s.lead = n / 100; p += 2; } if (mask & 0x2000) { s.before = i16(p); p += 2; } if (mask & 0x4000) { s.after = i16(p); p += 2; }
    if (mask & 0x100) { s.left = i16(p); p += 2; } if (mask & 0x400) { s.first = i16(p); p += 2; } if (mask & 0x8000) p += 2;
    if (mask & 0x100000) p += 2 + u16(p) * 4;
    if (mask & 0x10000) p += 2; if (mask & 0xe0000) p += 2; if (mask & 0x200000) p += 2;
    return [s, p];
  }
  function lookAt(p: number): [Look, number] {
    const mask = u32(p), l: Look = {};
    p += 4;
    if (mask & 0xffff) { const f = u16(p); if (mask & 1) l.bold = !!(f & 1); if (mask & 2) l.italic = !!(f & 2); if (mask & 4) l.under = !!(f & 4); p += 2; }
    if (mask & 0x10000) { l.font = fonts[u16(p)]; p += 2; } if (mask & 0x200000) p += 2; if (mask & 0x400000) p += 2; if (mask & 0x800000) p += 2;
    if (mask & 0x20000) { l.size = u16(p); p += 2; }
    if (mask & 0x40000) { const n = b![p + 3]!; if (n === 0xfe) l.color = hex(b![p]!, b![p + 1]!, b![p + 2]!); else if (n < 8) l.scheme = n; p += 4; }
    if (mask & 0x80000) { l.up = i16(p); p += 2; }
    return [l, p];
  }
  /** Runs of text with the styles that follow them. */
  function* texts(a: { at: number; end: number }): Generator<{ slide: number } | { kind: number; paras: OldPara[] }> {
    let kind = 4, text: string | null = null, style: Atom | null = null;
    const done = () => { const t = text, s = style; text = style = null; return t === null ? null : { kind, paras: dress(t, s) }; };
    for (const c of inside(a)) {
      if (c.type === 1011) { const d = done(); if (d) yield d; yield { slide: u32(c.at) }; }
      else if (c.type === 3999) { const d = done(); if (d) yield d; kind = u32(c.at); }
      else if (c.type === 4000) text = wide.decode(b!.subarray(c.at, c.end)); else if (c.type === 4008) text = ansi.decode(b!.subarray(c.at, c.end));
      else if (c.type === 4001) style = c;
    }
    const d = done();
    if (d) yield d;
  }
  function dress(text: string, s: Atom | null): OldPara[] {
    const clean = text.replace(/\x0b/g, "\u2028"), n = clean.length + 1, looks: { from: number; look: Look }[] = [], paras: ({ from: number; level: number } & Stand)[] = [];
    if (s) try {
      let p = s.at;
      for (let from = 0; from < n && p + 10 <= s.end; ) { const count = u32(p), level = u16(p + 4), [stand, next] = standAt(p + 6); p = next; paras.push({ ...stand, from, level }); from += count; }
      for (let from = 0; from < n && p + 8 <= s.end; ) { const count = u32(p), [look, next] = lookAt(p + 4); p = next; looks.push({ from, look }); from += count; }
    } catch { /* styles written another way: the words are what matters */ }
    const out: OldPara[] = [];
    let i = 0;
    for (const line of clean.replace(/\r$/, "").split("\r")) {
      const { from: _, ...own } = paras.findLast((q) => q.from <= i) ?? { from: 0, level: 0 }, cuts = [i, ...looks.map((l) => l.from).filter((f) => f > i && f < i + line.length), i + line.length], runs: OldRun[] = [];
      for (let k = 0; k + 1 < cuts.length; k++) runs.push({ text: line.slice(cuts[k]! - i, cuts[k + 1]! - i), ...looks.findLast((l) => l.from <= cuts[k]!)?.look });
      out.push({ ...own, runs });
      i += line.length + 1;
    }
    return out;
  }

  // ── The design ──
  const stylesIn = (a: { at: number; end: number }, to: Master["styles"]) => { for (const c of inside(a)) if (c.type === 4003) try { const levels: { stand: Stand; look: Look }[] = []; let p = c.at + 2; for (let n = u16(c.at); n > 0 && p < c.end; n--) { if (c.inst >= 5) p += 2; const [stand, q] = standAt(p), [look, r] = lookAt(q); p = r; levels.push({ stand, look }); } to.set(c.inst, levels); } catch { /* a style written another way */ } };
  /** Words outside the usual places look the same all through the file. */
  const common: Master["styles"] = new Map();
  for (const a of inside(main)) if (a.type === 1010) stylesIn(a, common);
  const masters = new Map<number, Master>();
  const schemeOf = (s: { at: number; end: number }): string[] => { for (const a of inside(s)) if (a.type === 2032 && a.inst === 1) return Array.from({ length: 8 }, (_, i) => hex(b[a.at + i * 4]!, b[a.at + i * 4 + 1]!, b[a.at + i * 4 + 2]!)); return []; };
  const masterOf = (id: number): Master | null => {
    if (masters.has(id)) return masters.get(id)!;
    const a = atom(where.get(homes.get(id) ?? -1) ?? -8);
    if (!a || (a.type !== 1016 && a.type !== 1006)) return null;
    const m: Master = { scheme: schemeOf(a), styles: new Map(), shapes: [] };
    masters.set(id, m);
    stylesIn(a, m.styles);
    // A title page has a design of its own, which borrows its letters from the main one.
    if (!m.styles.size) { const s = [...inside(a)].find((c) => c.type === 1007), up = s && u32(s.at + 12) !== id ? masterOf(u32(s.at + 12)) : null; if (up) { m.styles = up.styles; if (!m.scheme.length) m.scheme = up.scheme; } }
    const own = shapesOf(a, undefined, m, true);
    m.shapes = own.shapes; m.back = own.back; m.backPicture = own.backPicture;
    return m;
  };
  /** What a paragraph and its letters leave open comes from the design. */
  const complete = (paras: OldPara[], kind: number, m: Master | null): OldPara[] => {
    const scheme = m?.scheme ?? [], styles = [m?.styles.get(kind), m?.styles.get(kind === 6 ? 0 : kind === 5 || kind === 7 || kind === 8 ? 1 : kind), common.get(kind)].filter((q) => !!q);
    return paras.map((p) => {
      const usual: Look = {}, stand: Stand = {};
      for (const s of styles.toReversed()) for (let l = 0; l <= Math.min(p.level, s.length - 1); l++) { Object.assign(usual, s[l]!.look); if (s[l]!.look.color) delete usual.scheme; if (s[l]!.look.scheme !== undefined) delete usual.color; Object.assign(stand, s[l]!.stand); }
      const all = { ...stand, ...Object.fromEntries(Object.entries(p).filter(([, q]) => q !== undefined)) } as OldPara & Stand;
      return { ...all, tint: p.tint ?? (all.tintScheme !== undefined ? scheme[all.tintScheme] : undefined), runs: p.runs.map((r) => { const own = r as OldRun & Look, look: OldRun & Look = { ...usual, ...own }; const n = own.color ? undefined : own.scheme ?? (usual.color ? undefined : usual.scheme ?? 1); return { ...look, color: own.color ?? (n !== undefined ? scheme[n] : usual.color) }; }) };
    });
  };

  function shapesOf(s: { at: number; end: number }, list: (typeof lists)[number] | undefined, m: Master | null, design = false): OldSlide {
    const shapes: OldShape[] = [], used = new Set<number>(), scheme = m?.scheme ?? [];
    let back: string | undefined, backPicture: number | undefined;
    const colour = (n: number | undefined): string | undefined => (n === undefined ? undefined : n >>> 24 === 0 ? hex(n & 255, (n >> 8) & 255, (n >> 16) & 255) : n >>> 24 === 8 ? scheme[n & 255] : undefined);
    const walk = (a: Atom, fit: (r: number[]) => number[]): void => {
      let own = fit;
      const kids = [...inside(a)];
      if (a.type === 0xf003 && kids[0]?.type === 0xf004) {
        // A group has a ruler of its own. Its first shape says how that fits on the slide.
        const g = [...inside(kids[0])], r = g.find((c) => c.type === 0xf009), at = g.find((c) => c.type === 0xf010), child = g.find((c) => c.type === 0xf00f);
        if (r && (at || child)) { const o = [0, 4, 8, 12].map((i) => v.getInt32(r.at + i, true)) as [number, number, number, number], [x0, y0, x1, y1] = fit(at ? anchor(at) : [0, 4, 8, 12].map((i) => v.getInt32(child!.at + i, true))) as [number, number, number, number], kx = (x1 - x0) / (o[2] - o[0] || 1), ky = (y1 - y0) / (o[3] - o[1] || 1); own = (q) => [x0 + (q[0]! - o[0]) * kx, y0 + (q[1]! - o[1]) * ky, x0 + (q[2]! - o[0]) * kx, y0 + (q[3]! - o[1]) * ky]; }
      }
      for (const c of kids) {
        if (c.type === 0xf003) { walk(c, own); continue; }
        if (c.type !== 0xf004) continue;
        const g = [...inside(c)], at = g.find((q) => q.type === 0xf010), child = g.find((q) => q.type === 0xf00f), set = props(b!, c), pic = set.get(260), head = g.find((q) => q.type === 0xf00a);
        // Placeholders take their looks from the design, which hardly ever frames them.
        const holder = g.some((q) => q.type === 0xf011 && [...inside(q)].some((z) => z.type === 3011)) || set.has(769), plain = head?.inst === 75 || head?.inst === 202 || !head?.inst || holder;
        const on = (n: number, bit: number, d: boolean) => { for (const q of plain ? [set] : [set, usual]) { const f = q.get(n); if (f !== undefined && f & (bit << 16)) return !!(f & bit); } return d; };
        if (a.type === 0xf002 && !at && !child) {
          const kind = set.get(384) ?? 0, one = colour(set.get(385)), two = colour(set.get(387)), side = (set.get(395) ?? 0) / 65536;
          if (kind === 3 || kind === 2 || kind === 1) backPicture = (set.get(390) ?? 0) - 1; else if (one) back = kind >= 4 && two ? `linear-gradient(${Math.round(180 - side)}deg,${(set.get(396) ?? 0) === 50 ? `${two},${one},${two}` : `${two},${one}`})` : one;
          continue;
        }
        if (!at && !child && pic === undefined) continue;
        const r = at ? own(anchor(at)) : child ? own([0, 4, 8, 12].map((i) => v.getInt32(child.at + i, true))) : [0, 0, w, h], [x0, y0, x1, y1] = r as [number, number, number, number], form = FORMS[head?.inst ?? 0];
        const wantsFill = on(447, 16, !plain && form !== "line"), wantsLine = on(511, 8, !plain && !pic), stand = set.get(135), turn = (set.get(4) ?? 0) << 0;
        const shape: OldShape = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0), kind: "other", paras: [], ...(pic ? { picture: pic - 1 } : {}), ...(wantsFill && !pic ? { fill: colour(set.get(385) ?? (plain ? 0xffffff : usual.get(385) ?? 0x08000004)) } : {}), ...(wantsLine ? { line: { color: colour(set.get(448) ?? usual.get(448) ?? 0x08000001) ?? "#000000", wide: (set.get(459) ?? usual.get(459) ?? 9525) / 1587.5 } } : {}), ...(form ? { form } : {}), ...(turn ? { turn: turn / 65536 } : {}), ...(stand !== undefined ? { stand: (["top", "middle", "bottom"] as const)[stand % 3] } : {}) };
        const words = g.find((q) => q.type === 0xf00d);
        // The design's own placeholders only say "Click to edit".
        if (design && holder) continue;
        if (words) {
          for (const q of inside(words)) if (q.type === 3998 && list) { const i = u32(q.at); if (list.texts[i]) { used.add(i); shape.paras.push(...complete(list.texts[i]!, list.kinds[i]!, m)); shape.kind = kindOf(list.kinds[i]!); } }
          if (!shape.paras.length) for (const t of texts(words)) if ("paras" in t) { shape.paras.push(...complete(t.paras, t.kind, m)); shape.kind = kindOf(t.kind); }
        }
        if (shape.paras.some((p) => p.runs.some((q) => q.text.trim())) || shape.picture !== undefined || shape.fill || shape.line) shapes.push(shape);
      }
    };
    const anchor = (a: Atom): number[] => { const small = a.end - a.at < 16, n = (i: number) => (small ? i16(a.at + i * 2) : v.getInt32(a.at + i * 4, true)); return [n(1), n(0), n(2), n(3)]; };
    for (const a of inside(s)) if (a.type === 1036) for (const d of inside(a)) if (d.type === 0xf002) walk(d, (r) => r);
    // Words that no shape on the slide asked for still belong to it.
    list?.texts.forEach((paras, i) => { if (!used.has(i) && paras.some((p) => p.runs.some((r) => r.text.trim()))) { const title = /title/.test(kindOf(list.kinds[i]!)); shapes.push({ x: w * 0.06, y: title ? h * 0.05 : h * 0.26, w: w * 0.88, h: title ? h * 0.16 : h * 0.66, kind: kindOf(list.kinds[i]!), paras: complete(paras, list.kinds[i]!, m) }); } });
    return { shapes, back, backPicture };
  }
  for (const l of lists) {
    const a = atom(where.get(l.id) ?? -8);
    if (a?.type !== 1006) { slides.push(shapesOf({ at: 0, end: 0 }, l, null)); continue; }
    const head = [...inside(a)].find((c) => c.type === 1007), flags = head ? u16(head.at + 20) : 7, m = head ? masterOf(u32(head.at + 12)) : null, own = schemeOf(a), dressed = m && !(flags & 2) && own.length ? { ...m, scheme: own } : m, s = shapesOf(a, l, dressed);
    slides.push(m ? { shapes: [...(flags & 1 ? m.shapes : []), ...s.shapes], ...(flags & 4 || (s.back === undefined && s.backPicture === undefined) ? { back: m.back ?? m.scheme[0], backPicture: m.backPicture } : { back: s.back, backPicture: s.backPicture }) } : s);
  }

  const pictures = new Map<number, Blip>(), pics = box.stream("Pictures");
  if (pics) { const use = new Set(slides.flatMap((s) => [s.backPicture, ...s.shapes.map((x) => x.picture)])); order.forEach((from, i) => { const b = use.has(i) ? blipOf(pics, atomAt(pics, from)) : null; if (b) pictures.set(i, b); }); }
  return { w, h, slides, pictures };
}
const kindOf = (n: number): OldShape["kind"] => (n === 0 || n === 6 ? "title" : n === 1 || n === 5 || n === 7 || n === 8 ? "body" : "other");
/** Everything that is written on it, slide by slide. */
export const pptText = (d: OldDeck): string[] => d.slides.map((s) => s.shapes.flatMap((x) => x.paras.map((p) => p.runs.map((r) => r.text).join(""))).filter((t) => t.trim()).join("\n"));
