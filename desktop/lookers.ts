// The thread that looks for words. It starts with the first question and goes away when nobody has asked for a while.
import { Worker } from "node:worker_threads";
import { type Answer, type Left, Stopped } from "../shared/find.ts";
import type { Order, Said } from "./looker.ts";

const IDLE = 300_000;
interface Waiting { ok: (a: Answer) => void; no: (e: Error) => void }

export class Lookers {
  private file: string;
  private worker: Worker | null = null;
  private waiting = new Map<number, Waiting>();
  private n = 0;
  private timer: NodeJS.Timeout | null = null;
  private broken = false;
  constructor(file: string) { this.file = file; }

  /** `here` answers instead if there can't be a thread. */
  async find(file: string, q: string, parts: Left[], stop: AbortSignal | undefined, here: () => Promise<Answer>): Promise<Answer> {
    if (this.broken) return here();
    if (stop?.aborted) throw new Stopped();
    // The time of doing nothing is over.
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const n = ++this.n, away = () => { if (this.worker) this.tell({ stop: n }); };
    try { return await new Promise<Answer>((ok, no) => { this.waiting.set(n, { ok, no }); stop?.addEventListener("abort", away, { once: true }); this.tell({ n, file, q, parts }); }); }
    catch (e) { if (this.broken) return here(); throw e; }
    finally { stop?.removeEventListener("abort", away); this.waiting.delete(n); this.rest(); }
  }
  /** Lets go of a database that is about to be closed. */
  close(file: string): void { this.worker?.postMessage({ close: file } satisfies Order); }
  stop(): void { if (this.timer) clearTimeout(this.timer); const w = this.worker; this.worker = null; void w?.terminate(); for (const q of [...this.waiting.values()]) q.no(new Stopped()); }

  private rest(): void { if (this.timer) clearTimeout(this.timer); if (this.waiting.size) return; this.worker?.unref(); this.timer = setTimeout(() => this.stop(), IDLE); this.timer.unref(); }
  private tell(o: Order): void { const w = (this.worker ??= this.hire()); w.ref(); w.postMessage(o); }
  private hire(): Worker {
    const w = new Worker(this.file);
    let worked = false;
    const gone = (e: Error) => { if (this.worker !== w) return; this.worker = null; if (!worked) this.broken = true; for (const q of [...this.waiting.values()]) q.no(e); };
    w.on("message", (m: Said) => { worked = true; if ("ready" in m) return; const q = this.waiting.get(m.n); if ("answer" in m) q?.ok(m.answer); else q?.no(m.stopped ? new Stopped() : new Error(m.error)); });
    w.on("error", gone); w.on("exit", () => gone(new Error("The search stopped.")));
    return w;
  }
}
