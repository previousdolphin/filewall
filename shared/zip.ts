// Just enough of the zip format to look inside Word, Excel, PowerPoint, OpenDocument and EPUB files.

import { isOle } from "./ole.ts";

/** Stops with TOO_BIG as soon as more than `most` bytes come out. */
export type Inflate = (raw: Uint8Array, most: number) => Uint8Array | Promise<Uint8Array>;
const MB = 1024 * 1024, TOO_BIG = "It is too big to show.";
/** The most that one part of a file may unpack to, all of them together, and one that says it is smaller than it is. */
const PART = 400 * MB, WHOLE = 1024 * MB, LIAR = 16 * MB;
/** Unpacks piece by piece, so that a small file which never stops growing is dropped on the way. */
export async function unpack(raw: Uint8Array, how: "deflate" | "deflate-raw", most: number): Promise<Uint8Array> {
  const from = new Blob([raw as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(how)).getReader(), parts: Uint8Array[] = [];
  let size = 0;
  for (let r = await from.read(); !r.done; r = await from.read()) { size += r.value.length; if (size > most) { void from.cancel().catch(() => {}); throw new Error(TOO_BIG); } parts.push(r.value); }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
let inflate: Inflate = (raw, most) => unpack(raw, "deflate-raw", most);
/** Node has a faster one built in. This takes its `inflateRawSync`. */
export const inflateWith = (fn: (raw: Uint8Array, o: { maxOutputLength: number }) => Uint8Array) => { inflate = (raw, most) => { try { return fn(raw, { maxOutputLength: most }); } catch (e) { throw (e as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" ? new Error(TOO_BIG) : e; } }; };

const dec = new TextDecoder();

/** Puts files together as they are, without squeezing them. The result never leaves the app, so nobody checks its sums. */
export function zipUp(files: [string, Uint8Array][]): Uint8Array {
  const names = files.map(([n]) => new TextEncoder().encode(n)), body = files.reduce((s, [, b], i) => s + 30 + names[i]!.length + b.length, 0), out = new Uint8Array(body + names.reduce((s, n) => s + 46 + n.length, 0) + 22), v = new DataView(out.buffer);
  let at = 0, dir = body;
  files.forEach(([, b], i) => {
    const n = names[i]!;
    for (const [p, mark, more] of [[at, 0x04034b50, 0], [dir, 0x02014b50, 2]] as const) { v.setUint32(p, mark, true); v.setUint16(p + 4 + more, 20, true); v.setUint32(p + 18 + more, b.length, true); v.setUint32(p + 22 + more, b.length, true); v.setUint16(p + 26 + more, n.length, true); }
    v.setUint32(dir + 42, at, true);
    out.set(n, at + 30); out.set(b, at + 30 + n.length); out.set(n, dir + 46);
    at += 30 + n.length + b.length; dir += 46 + n.length;
  });
  v.setUint32(dir, 0x06054b50, true); v.setUint16(dir + 8, files.length, true); v.setUint16(dir + 10, files.length, true); v.setUint32(dir + 12, dir - body, true); v.setUint32(dir + 16, body, true);
  return out;
}

/** Whether these bytes are a zip at all. */
export const isZip = (b: Uint8Array): boolean => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;

export class Zip {
  private at = new Map<string, { from: number; packed: number; size: number; how: number }>();
  private b: Uint8Array;
  /** What has been unpacked so far. Reading a part again doesn't count twice. */
  private spent = 0;
  private counted = new Set<string>();
  constructor(b: Uint8Array) {
    this.b = b;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let end = b.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error(isOle(b) ? "It is protected with a password." : "It isn't a complete file.");
    let p = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0 && p + 46 <= b.length && v.getUint32(p, true) === 0x02014b50; n--) {
      const len = v.getUint16(p + 28, true), more = v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
      this.at.set(dec.decode(b.subarray(p + 46, p + 46 + len)).replace(/\\/g, "/"), { from: v.getUint32(p + 42, true), packed: v.getUint32(p + 20, true), size: v.getUint32(p + 24, true), how: v.getUint16(p + 10, true) });
      p += 46 + len + more;
    }
  }
  get names(): string[] { return [...this.at.keys()]; }
  has(name: string): boolean { return this.at.has(name); }
  /** The first file whose name looks like this. */
  find(re: RegExp): string { return this.names.find((n) => re.test(n)) ?? ""; }
  async bytes(name: string): Promise<Uint8Array | null> {
    const e = this.at.get(name);
    if (!e) return null;
    if (e.size > PART) throw new Error(TOO_BIG);
    const v = new DataView(this.b.buffer, this.b.byteOffset), from = e.from + 30 + v.getUint16(e.from + 26, true) + v.getUint16(e.from + 28, true), raw = this.b.subarray(from, from + e.packed);
    if (e.how !== 8) return e.how === 0 ? raw : null;
    // A small file can unpack into a very large one, and say nothing about it. What it says is set aside before anything is unpacked, as several parts can be on their way at once.
    const fresh = !this.counted.has(name);
    if (fresh) { if ((this.spent += e.size) > WHOLE) throw new Error(TOO_BIG); this.counted.add(name); }
    const out = await inflate(raw, Math.max(e.size, LIAR));
    if (fresh && (this.spent += out.length - e.size) > WHOLE) throw new Error(TOO_BIG);
    return out;
  }
  async text(name: string): Promise<string> { const b = await this.bytes(name); return b ? dec.decode(b) : ""; }
}

/** The text of a document that is a folder or a zip with pictures beside it. */
export async function wordsIn(zip: Uint8Array): Promise<Uint8Array> { const z = new Zip(zip), b = await z.bytes(z.find(/(^|\/)(TXT|text)\.\w+$/i) || z.find(/\.(rtf|md|markdown|txt)$/i)); if (!b) throw new Error("There is no text in it."); return b; }
