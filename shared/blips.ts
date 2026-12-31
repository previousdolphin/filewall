// Pictures the way Word, PowerPoint and Excel files from before 2007 keep them.

export interface Blip { type: "png" | "jpeg" | "bmp" | "tiff" | "emf" | "wmf"; bytes: Uint8Array; /** Still squeezed. */ packed?: boolean }
export interface Atom { type: number; inst: number; open: boolean; at: number; end: number }

/** Drawings are records inside records. This is the one that starts here. */
export function atomAt(b: Uint8Array, p: number, stop = b.length): Atom | null {
  if (p < 0 || p + 8 > stop) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), head = v.getUint16(p, true);
  return { type: v.getUint16(p + 2, true), inst: head >> 4, open: (head & 15) === 15, at: p + 8, end: Math.min(stop, p + 8 + v.getUint32(p + 4, true)) };
}
export function* atomsIn(b: Uint8Array, a: { at: number; end: number }): Generator<Atom> { for (let p = a.at; p < a.end; ) { const c = atomAt(b, p, a.end); if (!c || c.end <= p) return; yield c; p = c.end; } }
export function* allAtoms(b: Uint8Array, a: { at: number; end: number }, deep = 0): Generator<Atom> { for (const c of atomsIn(b, a)) { yield c; if (c.open && deep < 30) yield* allAtoms(b, c, deep + 1); } }
/** The settings of a shape, by number. */
export function props(b: Uint8Array, shape: { at: number; end: number }): Map<number, number> {
  const out = new Map<number, number>(), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (const c of atomsIn(b, shape)) if (c.type === 0xf00b || c.type === 0xf122) for (let i = 0; i < c.inst && c.at + i * 6 + 6 <= c.end; i++) out.set(v.getUint16(c.at + i * 6, true) & 0x3fff, v.getUint32(c.at + i * 6 + 2, true));
  return out;
}

/** The picture in a record, or in the entry of a list of pictures. `far` is where the entries keep theirs when not at hand. */
export function blipOf(b: Uint8Array, a: Atom | null, far?: Uint8Array | null): Blip | null {
  if (!a) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (a.type === 0xf007) {
    const near = atomAt(b, a.at + 36 + (b[a.at + 33] ?? 0), a.end);
    if (near) return blipOf(b, near);
    const from = v.getUint32(a.at + 28, true);
    return far && from !== 0xffffffff ? blipOf(far, atomAt(far, from)) : null;
  }
  const two = [0x3d5, 0x217, 0x543, 0x46b, 0x6e3, 0x6e1, 0x7a9, 0x6e5].includes(a.inst) ? 32 : 16;
  if (a.type === 0xf01a || a.type === 0xf01b) { const p = a.at + two; return p + 34 < a.end ? { type: a.type === 0xf01a ? "emf" : "wmf", bytes: b.subarray(p + 34, Math.min(a.end, p + 34 + (v.getUint32(p + 28, true) || a.end))), packed: b[p + 32] === 0 } : null; }
  const type = ({ 0xf01d: "jpeg", 0xf02a: "jpeg", 0xf01e: "png", 0xf01f: "bmp", 0xf029: "tiff" } as Record<number, "jpeg" | "png" | "bmp" | "tiff">)[a.type];
  if (!type) return null;
  const raw = b.subarray(a.at + two + 1, a.end);
  return raw.length > 20 ? { type, bytes: type === "bmp" ? headed(raw) : raw } : null;
}
/** A bitmap without the few bytes that say it is one. */
export function headed(raw: Uint8Array): Uint8Array {
  const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength), head = v.getUint32(0, true), bits = v.getUint16(head === 12 ? 10 : 14, true), used = head > 12 ? v.getUint32(32, true) : 0, colours = bits <= 8 ? used || 1 << bits : 0, out = new Uint8Array(raw.length + 14), o = new DataView(out.buffer);
  out.set([0x42, 0x4d]); o.setUint32(2, out.length, true); o.setUint32(10, 14 + head + colours * (head === 12 ? 3 : 4) + (head === 40 && v.getUint32(16, true) === 3 ? 12 : 0), true); out.set(raw, 14);
  return out;
}

/** What a picture really is. Names can be wrong, and some files don't give any. */
export function kindOf(b: Uint8Array, name: string): string {
  const is = (at: number, ...l: number[]) => l.every((n, i) => b[at + i] === n);
  return is(0, 0x89, 0x50) ? "png" : is(0, 0xff, 0xd8) ? "jpeg" : is(0, 0x47, 0x49, 0x46) ? "gif" : is(0, 0x42, 0x4d) ? "bmp" : is(8, 0x57, 0x45, 0x42, 0x50) ? "webp" : is(40, 0x20, 0x45, 0x4d, 0x46) ? "emf" : is(0, 0xd7, 0xcd) || is(0, 1, 0, 9, 0) ? "wmf" : /<svg\b/.test(new TextDecoder().decode(b.subarray(0, 1000))) ? "svg" : /\.svg$/i.test(name) ? "svg" : "";
}
