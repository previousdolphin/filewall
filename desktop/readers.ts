// The threads that read files for Find and for the rough pictures of pages.
import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import type { Skim } from "../shared/skim.ts";
import type { Ask } from "./reader.ts";

const PATIENCE = 45_000, IDLE = 20_000, MEMORY = 2048; // megabytes for one thread. A file that wants more only loses its thread, not the app
/** The answer is null for a file that can't be read, and undefined when nobody could try. */
interface Waiting { ask: Omit<Ask, "n">; done: (s: Skim | null | undefined) => void }

/** A few threads, shared by every storage. They go away when there is nothing left to read. */
export class Readers {
  /** Fewer hands while running on battery. */
  careful = false;
  private file: string;
  private memory: number;
  private hands: { worker: Worker; busy: Waiting | null; timer: NodeJS.Timeout | null }[] = [];
  private queue: Waiting[] = [];
  private n = 0;
  private worked = false;
  /** The threads can't be started at all. */
  private broken = 0;
  constructor(file: string, memory = MEMORY) { this.file = file; this.memory = memory; }
  get most(): number { return this.careful ? 1 : Math.max(1, Math.min(4, availableParallelism() - 1)); }

  read(ask: Omit<Ask, "n">): Promise<Skim | null | undefined> { return new Promise((done) => { if (this.broken > 3) { done(undefined); return; } this.queue.push({ ask, done }); this.next(); }); }
  stop(): void { for (const h of this.hands) void h.worker.terminate(); this.hands = []; for (const w of this.queue.splice(0)) w.done(undefined); }

  private next(): void {
    while (this.queue.length) {
      let h = this.hands.find((q) => !q.busy);
      if (!h) { if (this.hands.length >= this.most) return; h = this.hire(); }
      const w = this.queue.shift()!, hand = h;
      hand.busy = w;
      if (hand.timer) clearTimeout(hand.timer);
      hand.timer = setTimeout(() => { this.fire(hand); }, PATIENCE); // some files are made to never end
      hand.worker.postMessage({ ...w.ask, n: ++this.n } satisfies Ask);
    }
  }
  private hire() {
    const h: Readers["hands"][number] = { worker: new Worker(this.file, { resourceLimits: { maxOldGenerationSizeMb: this.memory } }), busy: null, timer: null };
    h.worker.on("message", (m: { skim?: Skim; ready?: true; away?: true }) => { if (m.ready) { this.worked = true; return; } const w = h.busy; h.busy = null; this.worked = true; if (h.timer) clearTimeout(h.timer); h.timer = setTimeout(() => this.fire(h), IDLE); h.timer.unref(); w?.done(m.away ? undefined : m.skim ?? null); this.next(); });
    h.worker.on("error", () => { if (!this.worked && ++this.broken > 3) { this.stop(); h.busy?.done(undefined); return; } this.fire(h); });
    h.worker.unref();
    this.hands.push(h);
    return h;
  }
  private fire(h: Readers["hands"][number]): void {
    if (h.timer) clearTimeout(h.timer);
    this.hands = this.hands.filter((q) => q !== h);
    void h.worker.terminate();
    const w = h.busy;
    h.busy = null;
    w?.done(this.worked ? null : undefined);
    this.next();
  }
}
