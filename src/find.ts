import { type Found, looksFor, type Outcome, parse, type Query, quote, type Term } from "../shared/find.ts";
import { TooLong, within } from "../shared/regex.ts";
import type { Rect } from "../shared/lattice.ts";
import type { Page } from "./pages/flatten.ts";

export { looksFor, parse };
/** What is chosen beside the box instead of being typed. */
export interface Sieve { /** A folder, as it is named on the wall. */ in: string; kind: string; /** Like changed:30d. */ when: string; how: "words" | "pattern"; strict: boolean; whole: boolean }
export const NO_SIEVE: Sieve = { in: "", kind: "", when: "", how: "words", strict: false, whole: false };
/** All of it as one line, the way it could be typed. */
export function inWords(typed: string, s: Sieve): string {
  const t = typed.trim(), text = !t ? "" : s.how === "pattern" ? `/${t.replace(/\\.|\//g, (m) => (m === "/" ? "\\/" : m))}/${s.strict ? "" : "i"}` : typed.trimStart();
  return [text, s.in && `in:${quote(`/${s.in}`)}`, s.kind && `kind:${s.kind}`, s.when, t && s.how === "words" && s.strict && "case:yes", t && s.how === "words" && s.whole && "words:whole"].filter(Boolean).join(" ");
}
/** One match. `page` is -1 while the document hasn't been drawn, so nobody knows yet. `n` is -1 when only its name matches. */
export interface Hit { id: string; page: number; n: number }
export interface Finder {
  /** All that was asked for, as one line. */
  q: string;
  query: Query;
  /** The words around the first match, where the index said them. */
  said: Map<string, Found>;
  /** So many percent of the texts were looked through before time ran out. */
  part: number | null;
  /** The index couldn't be asked. */
  failed: boolean;
  total: number;
  /** There are more than that; not all of them were counted. */
  more: boolean;
  docs: number;
  /** Matches on each page, by document. For documents that haven't been drawn, one number for all of it. */
  on: Map<string, number[]>;
  rough: Set<string>;
  /** Documents whose name matches, whatever is in them. */
  names: Set<string>;
  /** Folders and groups with a matching name. */
  areas: { key: string; name: string; where: string; rect: Rect }[];
  /** It has something to do with what was typed. */
  lit(id: string): boolean;
  /** Where to land in this document. */
  first(id: string): Hit;
  now: Hit | null;
  /** Still asking the index. */
  busy: boolean;
  /** The pages that are drawn couldn't be looked through in time, so the index has to say it. */
  slow: boolean;
  pageFor(id: string): number | null;
  step(by: 1 | -1): Hit | null;
}

/**
 * The index says which documents have it. The pages that are drawn say where, and they know what was typed a moment ago.
 * So nothing that was found is gone again because somebody came closer.
 */
export function finder(query: Query, drawn: { id: string; path: string; pages: Page[]; more?: boolean }[], index: Outcome | null | "failed", names: Set<string>, areas: Finder["areas"], inOrder: (ids: Iterable<string>) => string[], before: Finder | null): Finder {
  const q = query.text, on = new Map<string, number[]>(), rough = new Set<string>(), not = new Set<string>(), known = index === "failed" ? null : index, said = known?.found ?? new Map<string, Found>();
  let slow = false, more = false;
  for (const id of known?.no ?? []) { names.delete(id); not.add(id); }
  const look = () => { for (const d of drawn) {
    if (not.has(d.id)) continue;
    const has = (t: Term) => d.pages.some((p) => t.test(p.text));
    if (query.not.some(has)) { names.delete(d.id); not.add(d.id); continue; }
    if (!query.any.some((r) => r.every((t) => has(t) || (r.length > 1 && t.named(d.path))))) continue;
    const per = d.pages.map((p) => query.count(p.text));
    if (per.some(Boolean)) on.set(d.id, per);
  } };
  // This is done while somebody types, so a pattern that takes long is left to the index.
  if (![...query.any.flat(), ...query.not].some((t) => t.how === "pattern")) look(); else try { within({ ms: 80 }, look); } catch (e) { if (!(e instanceof TooLong)) throw e; slow = true; }
  for (const f of said.values()) { if (on.has(f.id) || not.has(f.id)) continue; on.set(f.id, [f.n || 1]); rough.add(f.id); if (!f.n) more = true; }
  let order: string[] | null = null, total = 0;
  for (const per of on.values()) for (const n of per) total += n;
  const list = () => (order ??= inOrder(new Set([...on.keys(), ...names]))), first = (id: string, last = false): Hit => { const per = on.get(id); if (!per) return { id, page: 0, n: -1 }; const page = last ? per.findLastIndex(Boolean) : per.findIndex(Boolean); return { id, page: rough.has(id) ? -1 : page, n: last ? per[page]! - 1 : 0 }; };
  // The match someone is looking at stays the current one while results keep coming in.
  let now = before?.q === q && before.now && (on.has(before.now.id) || names.has(before.now.id)) ? before.now : null;
  if (now && on.has(now.id) && !rough.has(now.id) && (now.n < 0 || !(on.get(now.id)![now.page]! > now.n))) now = first(now.id);
  const f: Finder = {
    q, query, said, part: known?.share ?? null, failed: index === "failed", on, rough, names, areas, total, more, docs: on.size, now, slow, busy: index === null, lit: (id) => on.has(id) || names.has(id), first,
    pageFor: (id) => { if (f.now?.id === id && f.now.page >= 0) return f.now.page; const p = rough.has(id) ? -1 : (on.get(id)?.findIndex(Boolean) ?? -1); return p >= 0 ? p : null; },
    step(by) {
      const all = list();
      if (!all.length) return null;
      const h = f.now;
      if (!h) return (f.now = first(all[by > 0 ? 0 : all.length - 1]!, by < 0));
      const per = on.get(h.id), page = Math.max(0, h.page);
      if (per && !rough.has(h.id)) {
        if (h.n + by >= 0 && h.n + by < per[page]!) return (f.now = { ...h, page, n: h.n + by });
        for (let p = page + by; p >= 0 && p < per.length; p += by) if (per[p]) return (f.now = { id: h.id, page: p, n: by > 0 ? 0 : per[p]! - 1 });
      }
      return (f.now = first(all[(all.indexOf(h.id) + by + all.length) % all.length]!, by < 0));
    },
  };
  return f;
}
