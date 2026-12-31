// The parts of FileWall that are written in Blood come as WebAssembly. They import nothing, so they can't reach a
// file or the network: bytes go in, bytes come out. This is how they are spoken to.

export interface Blood { memory: WebAssembly.Memory; __wasm_call_ctors?(): void; blood_alloc(n: number, align: number): number; blood_free(p: number, n: number): void }

export function start<T extends Blood>(module: WebAssembly.Module): T { const x = new WebAssembly.Instance(module, {}).exports as unknown as T; x.__wasm_call_ctors?.(); return x; }

const room = (x: Blood, n: number): number => { const p = x.blood_alloc(Math.max(1, n), 16) >>> 0; if (!p) throw new Error("There is no memory left."); return p; };
export function give<T>(x: Blood, bytes: Uint8Array, use: (p: number, n: number) => T): T {
  const p = room(x, bytes.length);
  new Uint8Array(x.memory.buffer).set(bytes, p);
  const r = use(p, bytes.length);
  x.blood_free(p, Math.max(1, bytes.length));
  return r;
}
/** Room for `n` bytes that the other side fills. `fill` answers how many it used, or null. */
export function get(x: Blood, n: number, fill: (p: number, n: number) => number | null): string | null {
  const p = room(x, n), used = fill(p, n), text = used === null ? null : new TextDecoder().decode(new Uint8Array(x.memory.buffer, p, used));
  x.blood_free(p, Math.max(1, n));
  return text;
}

/** A Word file as clean text, or null when it can't be read. Each file gets a fresh start, so none can spoil the next. */
export function readWord(module: WebAssembly.Module, bytes: Uint8Array): string | null {
  const x = start<Blood & { wall_word(p: number, n: number, out: number, most: number): number }>(module);
  try { return give(x, bytes, (p, n) => get(x, Math.min(48_000_000, 1_000_000 + n * 12), (out, most) => { const r = x.wall_word(p, n, out, most) >>> 0; return r >= 4_000_000_000 ? null : r; })); } catch { return null; }
}
