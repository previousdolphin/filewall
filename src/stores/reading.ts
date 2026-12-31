import type { Skim } from "../../shared/skim.ts";

/** One thread that reads files for Find. */
export class Reading {
  private w: Worker | null = null;
  private n = 0;
  private waiting = new Map<number, (s: Skim | null) => void>();
  /** The bytes are handed over, so they can't be used here any more. */
  read(path: string, bytes: Uint8Array): Promise<Skim | null> {
    this.w ??= this.start();
    return new Promise((ok) => { const n = ++this.n, t = setTimeout(() => { this.waiting.get(n)?.(null); this.stop(); }, 60_000); this.waiting.set(n, (s) => { clearTimeout(t); this.waiting.delete(n); ok(s); }); this.w!.postMessage({ n, path, bytes }, [bytes.buffer as ArrayBuffer]); });
  }
  private start(): Worker { const w = new Worker(new URL("./reader.ts", import.meta.url), { type: "module" }); w.onmessage = (e: MessageEvent<{ n: number; skim: Skim | null }>) => this.waiting.get(e.data.n)?.(e.data.skim); w.onerror = () => this.stop(); return w; }
  stop(): void { this.w?.terminate(); this.w = null; for (const fn of [...this.waiting.values()]) fn(null); }
}
