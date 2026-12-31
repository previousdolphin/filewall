import { type Found, looksFor, pattern } from "../shared/find.ts";
import type { Rect } from "../shared/lattice.ts";
import type { Page } from "./pages/flatten.ts";

export { looksFor, pattern };
/** One match. `page` is -1 while the document hasn't been drawn, so nobody knows yet. `n` is -1 when only its name matches. */
export interface Hit { id: string; page: number; n: number }
export interface Finder {
  q: string;
  re: RegExp;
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
  pageFor(id: string): number | null;
  step(by: 1 | -1): Hit | null;
}

/** `drawn` are documents whose pages are here; `index` is what the store knows about all the others. */
export function finder(q: string, drawn: { id: string; pages: Page[]; more?: boolean }[], index: Found[] | null, names: Set<string>, areas: Finder["areas"], inOrder: (ids: Iterable<string>) => string[], before: Finder | null): Finder {
  const re = pattern(q), on = new Map<string, number[]>(), rough = new Set<string>(), here = new Set<string>();
  for (const d of drawn) {
    const per = d.pages.map((p) => (p.text.match(re) ?? []).length), some = per.some(Boolean);
    if (some) on.set(d.id, per);
    // The rest of a very long file is only in the index.
    if (some || !d.more) here.add(d.id);
  }
  let more = false;
  for (const f of index ?? []) if (!here.has(f.id)) { on.set(f.id, [f.n || 1]); rough.add(f.id); if (!f.n) more = true; }
  let order: string[] | null = null, total = 0;
  for (const per of on.values()) for (const n of per) total += n;
  const list = () => (order ??= inOrder(new Set([...on.keys(), ...names]))), first = (id: string, last = false): Hit => { const per = on.get(id); if (!per) return { id, page: 0, n: -1 }; const page = last ? per.findLastIndex(Boolean) : per.findIndex(Boolean); return { id, page: rough.has(id) ? -1 : page, n: last ? per[page]! - 1 : 0 }; };
  // The match someone is looking at stays the current one while results keep coming in.
  let now = before?.q === q && before.now && (on.has(before.now.id) || names.has(before.now.id)) ? before.now : null;
  if (now && on.has(now.id) && !rough.has(now.id) && (now.n < 0 || !(on.get(now.id)![now.page]! > now.n))) now = first(now.id);
  const f: Finder = {
    q, re, on, rough, names, areas, total, more, docs: on.size, now, busy: index === null, lit: (id) => on.has(id) || names.has(id), first,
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
