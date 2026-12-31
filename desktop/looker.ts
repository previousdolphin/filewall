// Looks for words on a thread of its own. It reads the same databases that the app writes into, through connections that
// can't change anything, so neither a common word nor a slow pattern ever holds up the wall.
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { parentPort } from "node:worker_threads";
import { type Answer, lookUp, type Left, Stopped } from "../shared/find.ts";

export type Order = { n: number; file: string; q: string; parts: Left[] } | { stop: number } | { close: string };
export type Said = { ready: true } | { n: number; answer: Answer } | { n: number; error: string; stopped?: boolean };
interface Shelf { db: DatabaseSync; known: Map<string, StatementSync> }
const shelves = new Map<string, Shelf>(), stopped = new Set<number>(), say = (s: Said) => parentPort!.postMessage(s);
function shelf(file: string): Shelf { let s = shelves.get(file); if (!s) shelves.set(file, (s = { db: new DatabaseSync(file, { readOnly: true }), known: new Map() })); return s; }

parentPort!.on("message", async (o: Order) => {
  if ("stop" in o) { stopped.add(o.stop); return; }
  if ("close" in o) { shelves.get(o.close)?.db.close(); shelves.delete(o.close); return; }
  try {
    const s = shelf(o.file), ask = (sql: string, ...given: (string | number)[]) => { let q = s.known.get(sql); if (!q) s.known.set(sql, (q = s.db.prepare(sql))); return q.iterate(...given); };
    // Stopping comes as a message, and messages arrive in the pauses.
    say({ n: o.n, answer: await lookUp(o.q, ask, { exact: 4000, stop: () => stopped.has(o.n), rest: () => new Promise((ok) => setImmediate(ok)) }, o.parts) });
  } catch (e) { say({ n: o.n, error: e instanceof Error ? e.message : String(e), stopped: e instanceof Stopped }); }
  stopped.delete(o.n);
});
say({ ready: true });
