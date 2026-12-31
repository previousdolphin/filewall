// Where else a file is. The cloud keeps its own copy and hears from each computer what is on it, and this says what that is worth.
import type { Where } from "./types.ts";

/** A computer that nobody has heard from for this long may be gone, and its copies with it. The cloud keeps what is deleted in it for as long. */
const LONG = 30 * 86_400_000;

/**
 * Tells the names of the computers that have a document as it is in the cloud, or, of one that was deleted there, with the
 * contents that are asked for. `mine` are the computer that asks and those that share its folder: what goes there goes on
 * all of them, so they don't count.
 */
export function copiesIn(w: Where, mine: string[] = [], now = Date.now()): (id: string, hash?: string) => string[] {
  const docs = new Map(w.docs.map((d) => [d.id, d])), there = w.holders.filter((h) => now - h.at < LONG && ![h.id, ...(h.same ?? [])].some((id) => mine.includes(id)));
  return (id, hash) => { const d = docs.get(id), on = hash && d?.gone ? (d.kept ?? []).filter(([, h]) => h === hash).map(([h]) => h) : d?.on; return on?.length ? there.filter((h) => on.includes(h.id)).map((h) => h.name) : []; };
}
/** What came of asking whether there is another copy. `on` says where, for all of them together. */
export interface Others { /** Those that are nowhere else. */ only: string[]; /** Those where that can't be found out right now. */ unsure: string[]; on: string[] }
/** Files of one storage that aren't both here and in the cloud. */
export interface Apart { part: string; name: string; /** On this computer they were deleted. */ there: Lone[]; /** In the cloud they were deleted. */ here: Lone[] }
export interface Lone { id: string; path: string; size: number; /** When it was deleted here, or when it was changed last. */ at: number }
