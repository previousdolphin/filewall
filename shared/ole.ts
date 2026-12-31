// Word, Excel and PowerPoint files from before 2007 are small disks inside a file, with their own table of what
// is where. This finds the files inside.

const dec = new TextDecoder("utf-16le");
/** Whether these bytes are one of those. Newer files that are locked with a password also come wrapped in one. */
export const isOle = (b: Uint8Array): boolean => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;

export class Box {
  private b: Uint8Array;
  private v: DataView;
  private size: number;
  private fat: number[] = [];
  private entries: { name: string; start: number; size: number; root: boolean; /** Not inside a folder of the file. */ top: boolean; at: number; home: number }[] = [];
  private mini: Uint8Array | null = null;
  private miniFat: number[] = [];
  constructor(b: Uint8Array) {
    this.b = b; this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b.length < 1536 || this.v.getUint32(0, true) !== 0xe011cfd0) throw new Error("It isn't a complete file.");
    // A sector is 512 or 4096 bytes, a small one always 64.
    if (![9, 12].includes(this.v.getUint16(30, true)) || this.v.getUint16(32, true) !== 6) throw new Error("It may be damaged.");
    this.size = 1 << this.v.getUint16(30, true);
    const table: number[] = [], once = () => { const seen = new Set<number>(); return (s: number): boolean => s >= 0 && !seen.has(s) && !!seen.add(s); }, more = once(), part = once(); // damaged tables lead back to themselves
    for (let i = 0; i < 109; i++) table.push(this.v.getInt32(76 + i * 4, true));
    for (let at = this.v.getInt32(68, true); more(at); ) { const p = this.at(at); for (let i = 0; i < this.size / 4 - 1; i++) table.push(this.v.getInt32(p + i * 4, true)); at = this.v.getInt32(p + this.size - 4, true); }
    for (const s of table) if (part(s)) { const p = this.at(s); if (p + this.size <= b.length) for (let i = 0; i < this.size / 4; i++) this.fat.push(this.v.getInt32(p + i * 4, true)); }
    const dir = this.chain(this.v.getInt32(48, true)), d = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    // The names in a folder hang from it like the leaves of a tree.
    const home = new Map<number, number>(), sort = (folder: number) => { const hang = [(folder + 1) * 128 <= dir.length ? d.getInt32(folder * 128 + 76, true) : -1]; for (let i = hang.pop(); i !== undefined; i = hang.pop()) if (i > 0 && (i + 1) * 128 <= dir.length && !home.has(i)) { home.set(i, folder); hang.push(d.getInt32(i * 128 + 68, true), d.getInt32(i * 128 + 72, true)); if (dir[i * 128 + 66] === 1) sort(i); } };
    sort(0);
    for (let p = 0; p + 128 <= dir.length; p += 128) { const len = Math.min(64, d.getUint16(p + 64, true)); if (len > 2) this.entries.push({ top: home.get(p / 128) === 0, at: p / 128, home: home.get(p / 128) ?? -1, name: dec.decode(dir.subarray(p, p + len - 2)), start: d.getInt32(p + 116, true), size: d.getUint32(p + 120, true), root: dir[p + 66] === 5 }); }
    const mf = this.v.getInt32(60, true);
    if (mf >= 0) { const m = this.chain(mf), w = new DataView(m.buffer, m.byteOffset, m.byteLength); for (let i = 0; i + 4 <= m.length; i += 4) this.miniFat.push(w.getInt32(i, true)); }
  }
  private at(sector: number): number { return (sector + 1) * this.size; }
  private chain(start: number): Uint8Array {
    const parts: Uint8Array[] = [], seen = new Set<number>();
    for (let s = start; s >= 0 && !seen.has(s); s = this.fat[s] ?? -2) { seen.add(s); parts.push(this.b.subarray(this.at(s), this.at(s) + this.size)); }
    return join(parts);
  }
  /** `top` looks past anything of that name that belongs to something else inside the file, like a letter attached to a letter. */
  stream(name: string, top = false): Uint8Array | null {
    const e = this.entries.find((q) => q.top && q.name === name) ?? (top ? undefined : this.entries.find((q) => q.name === name) ?? this.entries.find((q) => q.name.toLowerCase() === name.toLowerCase()));
    return e ? this.read(e) : null;
  }
  /** A file in one of its folders. */
  inside(folder: string, name: string): Uint8Array | null { const f = this.entries.find((q) => q.name === folder), e = f && this.entries.find((q) => q.home === f.at && q.name === name); return e ? this.read(e) : null; }
  private read(e: { start: number; size: number }): Uint8Array {
    if (e.size >= this.v.getUint32(56, true)) return this.chain(e.start).subarray(0, e.size);
    this.mini ??= this.chain(this.entries.find((q) => q.root)?.start ?? -2);
    const parts: Uint8Array[] = [], step = 1 << this.v.getUint16(32, true), seen = new Set<number>();
    for (let s = e.start; s >= 0 && !seen.has(s); s = this.miniFat[s] ?? -2) { seen.add(s); parts.push(this.mini.subarray(s * step, (s + 1) * step)); }
    return join(parts).subarray(0, e.size);
  }
}
function join(parts: Uint8Array[]): Uint8Array { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; }
