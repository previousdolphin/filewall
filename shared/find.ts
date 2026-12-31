// What counts as a match. Everyone who searches uses this, so the wall and the index can't disagree.

/** A document with matches in it, and how many. 0 means nobody counted. */
export interface Found { id: string; n: number }

/** One letter would light up the whole wall. One Chinese character can be a word. */
export const looksFor = (q: string) => q.trim().length >= 2 || unspaced(q);

export function pattern(q: string): RegExp {
  const s = q.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+").replace(/['’‘]/g, "['’‘]").replace(/["“”]/g, "[\"“”]").replace(/[-–—]/g, "[-–—]");
  return new RegExp(s, "giu");
}

/** Written without spaces between words, so an index of words is no help. */
export const unspaced = (q: string): boolean => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(q);

/** The words in what was typed, the way the index cuts text into words. */
export const words = (q: string): string[] => q.match(/[\p{L}\p{N}\p{M}\p{Co}]+/gu) ?? [];

/** The tables that a storage's memory and the cloud both keep. */
export const INDEX = `
  CREATE TABLE IF NOT EXISTS skims (n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, stamp TEXT NOT NULL, how INTEGER NOT NULL, pages INTEGER NOT NULL, look TEXT NOT NULL);
  CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(text, tokenize = "unicode61 remove_diacritics 2");`;

/** Documents that hold these words, and how often. At most `exact` of them are counted one by one. */
export function lookUp(q: string, ask: (sql: string, ...given: (string | number)[]) => Iterable<unknown>, exact: number): Found[] {
  const w = words(q);
  if (!w.length) return [];
  const re = pattern(q), out: Found[] = [], every = unspaced(q), from = "FROM words w JOIN skims s ON s.n = w.rowid WHERE";
  // The index finds the documents; reading them again gives the exact count.
  const what = w.map((t, i) => (i === w.length - 1 ? `"${t}"*` : `"${t}"`)).join(" + ");
  const found = every ? ask(`SELECT s.id, w.text ${from} instr(w.text, ?) LIMIT ?`, q.trim(), exact) : ask(`SELECT s.id, w.text ${from} words MATCH ? LIMIT ?`, what, exact);
  let seen = 0;
  for (const r of found as Iterable<{ id: string; text: string }>) { seen++; const n = r.text.match(re)?.length ?? 0; if (n) out.push({ id: r.id, n }); }
  // A very common word. The rest light up too, without being counted one by one.
  if (!every && seen >= exact) for (const r of ask(`SELECT s.id ${from} words MATCH ? LIMIT -1 OFFSET ?`, what, exact) as Iterable<{ id: string }>) out.push({ id: r.id, n: 0 });
  return out;
}
