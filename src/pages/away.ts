// Spreadsheets, old Office files, Apple's documents and letters take a moment to read. That happens on a thread of its own, one file at a time,
// so the wall keeps moving, and so that a damaged file which never ends can be left behind.
import type { Iwork } from "../../shared/iwork.ts";
import type { OldDeck } from "../../shared/ppt.ts";
import type { Table } from "../../shared/sheets.ts";
import type { OldWord } from "../../shared/word.ts";

export interface Kinds { sheet: Table[]; doc: OldWord; rtf: OldWord; ppt: OldDeck; iwork: Pick<Iwork, "picture" | "html" | "text">; /** The letter as a web page. */ mail: string }
/** `beside` are the pictures that came along with the file, by name. */
export interface Task { kind: keyof Kinds; path: string; bytes: Uint8Array; beside?: Map<string, string> }
export type Answer = { got: Kinds[keyof Kinds] } | { error: string };
interface Job { task: Task; ok: (got: never) => void; no: (e: Error) => void }

const PATIENCE = 30_000, IDLE = 20_000, queue: Job[] = [];
let worker: Worker | null = null, timer = 0;

const stop = () => { worker?.terminate(); worker = null; };
function next(): void {
  clearTimeout(timer);
  const job = queue[0];
  if (!job) { timer = window.setTimeout(stop, IDLE); return; }
  const w = (worker ??= new Worker(new URL("./apart.ts", import.meta.url), { type: "module" })), done = (tell: () => void) => { queue.shift(); tell(); next(); };
  w.onmessage = (e: MessageEvent<Answer>) => done(() => ("got" in e.data ? job.ok(e.data.got as never) : job.no(new Error(e.data.error))));
  w.onerror = () => { stop(); done(() => job.no(new Error("It may be damaged."))); };
  timer = window.setTimeout(() => { stop(); done(() => job.no(new Error("It takes too long to read."))); }, PATIENCE);
  w.postMessage(job.task);
}

export const readAway = <K extends keyof Kinds>(kind: K, path: string, bytes: Uint8Array, beside?: Map<string, string>): Promise<Kinds[K]> =>
  new Promise((ok, no) => { queue.push({ task: { kind, path, bytes, ...(beside ? { beside } : {}) }, ok, no }); if (queue.length === 1) next(); });
