// What can be said about someone's files without opening them again: how many, how old, what is there twice, what
// has a name that says nothing. The wall shows it, and agents get the same answers.
import { baseOf, dirOf, extOf, isNoise, kindOf, titleOf } from "./paths.ts";
import type { Doc } from "./types.ts";

export interface Insight { id: "new" | "same" | "versions" | "nameless" | "large" | "old" | "empty"; title: string; about: string; ids: string[]; /** Documents that belong together, for copies and versions. */ sets?: string[][] }
const DAY = 86_400_000, YEAR = 365.25 * DAY;

/** "Letter final (2)", "Letter v3" and "Copy of Letter" are all Letter. */
export function stem(path: string): string {
  let s = titleOf(path).normalize("NFC").toLowerCase().replace(/[_\s]+/g, " ").trim(), was = "";
  while (s !== was) { was = s; s = s.replace(/^(copy of|kopie van|kopie von|copie de) /, "").replace(/[ .-]*(\(\d+\)|\bcopy( \d+)?|\bkopie|\bfinal\d*|\bfinished|\bdraft( ?\d+)?|\bedited|\bedits|\brevised|\brev ?\d*|\bversion ?\d+|\bv ?\d+(\.\d+)*|\bnew|\bold|\blatest|\bsigned|\bclean|\d{4}-\d\d-\d\d|\d{1,2}[.-]\d{1,2}[.-]\d{2,4})$/, "").trim(); }
  return s;
}
/** A name that a camera, a scanner or a program gave, and that says nothing about what is in it. */
export const nameless = (path: string): boolean => /^(untitled|unnamed|new (document|text document|file|note)|document|doc|scan(ned)?( document)?|img|image|dsc[fn]?|dcim|pxl|photo|pic|picture|screen ?shot|screen ?recording|bildschirmfoto|download|file|unknown|presentation|book|sheet|whatsapp image|signal|received)?[\s_.-]*(\d[\d\s_.,:x()-]*(at \d[\d\s_.,:-]*)?([ap]m)?)?(\s*(copy|\(\d+\)))*$/i.test(titleOf(path)) || /^[0-9a-f]{8}-?[0-9a-f-]{8,}$/i.test(titleOf(path));

const total = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const bytes = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : n >= 1000 ? `${Math.round(n / 1000)} KB` : `${n} bytes`);

/** `same` are the documents known to be equal, byte for byte. */
export function insights(docs: Doc[], same: string[][], now = Date.now()): Insight[] {
  const out: Insight[] = [], real = docs.filter((d) => !d.gone && !isNoise(baseOf(d.path))), by = new Map(real.map((d) => [d.id, d])), add = (id: Insight["id"], title: string, about: string, ids: string[], sets?: string[][]) => { if (ids.length) out.push({ id, title, about, ids, ...(sets ? { sets } : {}) }); };
  const fresh = real.filter((d) => d.at > now - 7 * DAY && d.at <= now + DAY).sort((a, b) => b.at - a.at);
  // On a new wall, or one that was just copied, everything is from this week, and saying so helps nobody.
  if (fresh.length < real.length * 0.8) add("new", "Changed this week", total(fresh.length, "document", "documents"), fresh.map((d) => d.id));

  const twice = same.map((s) => s.filter((id) => by.has(id))).filter((s) => s.length > 1), spare = twice.reduce((n, s) => n + (by.get(s[0]!)!.size * (s.length - 1)), 0);
  add("same", "Here more than once", `${total(twice.length, "document has", "documents have")} an exact copy${spare > 1e6 ? `, ${bytes(spare)} in all` : ""}`, twice.flat(), twice);

  const twin = new Set(twice.flat()), kin = new Map<string, Doc[]>();
  for (const d of real) { const k = kindOf(d.path), s = stem(d.path); if (k === "image" || k === "media" || nameless(d.path) || !/\p{L}{3}/u.test(s)) continue; const key = `${d.part ?? ""}/${dirOf(d.path)}/${s}`; kin.set(key, [...(kin.get(key) ?? []), d]); }
  // The same name as Word and as PDF is one document sent out, not two versions of it.
  const sets = [...kin.values()].filter((l) => l.length > 1 && l.some((a) => l.some((b) => a !== b && extOf(a.path) === extOf(b.path))) && !l.every((d) => twin.has(d.id))).map((l) => l.sort((a, b) => b.at - a.at).map((d) => d.id));
  add("versions", "In several versions", `${total(sets.length, "document", "documents")} with names like “final” or “(2)”`, sets.flat(), sets);

  add("nameless", "Names that say nothing", "Like “Scan 003” or “Untitled”", real.filter((d) => nameless(d.path)).map((d) => d.id));
  const all = real.reduce((n, d) => n + d.size, 0), big = [...real].sort((a, b) => b.size - a.size).slice(0, Math.min(20, Math.ceil(real.length / 5))), most = big.reduce((n, d) => n + d.size, 0);
  if (all > 5e7 && most > all * 0.3) add("large", "Take the most room", `${total(big.length, "file", "files")}, ${bytes(most)} of ${bytes(all)}`, big.map((d) => d.id));
  const old = real.filter((d) => d.at > 0 && d.at < now - 3 * YEAR);
  if (old.length < real.length) add("old", "Not touched for three years", total(old.length, "document", "documents"), old.sort((a, b) => a.at - b.at).map((d) => d.id));
  add("empty", "Nothing in them", total(real.filter((d) => !d.size && !d.away).length, "empty file", "empty files"), real.filter((d) => !d.size && !d.away).map((d) => d.id));
  return out;
}

/** Finds the documents that are equal, byte for byte. Only files of the same size are read, and at most `most` bytes of them. */
export async function sameFiles(docs: Doc[], hashOf: (d: Doc) => Promise<string>, most = 400e6): Promise<{ sets: string[][]; left: number }> {
  const sizes = new Map<string, Doc[]>(), sets: string[][] = [];
  let read = 0, left = 0;
  for (const d of docs) if (d.size > 0 && !d.away && !d.gone) { const k = `${d.size} ${extOf(d.path)}`; sizes.set(k, [...(sizes.get(k) ?? []), d]); }
  // Small ones first, so that a few films don't use up what may be read.
  for (const list of [...sizes.values()].filter((l) => l.length > 1).sort((a, b) => a[0]!.size - b[0]!.size)) {
    const by = new Map<string, string[]>();
    for (const d of list) {
      let { hash } = d;
      if (!hash) { if (read + d.size > most) { left++; continue; } read += d.size; hash = await hashOf(d).catch(() => ""); }
      if (hash) by.set(hash, [...(by.get(hash) ?? []), d.id]);
    }
    for (const s of by.values()) if (s.length > 1) sets.push(s);
  }
  return { sets, left };
}

const COMMON = new Set("about above after again against almost along already although always among another around because become becomes been before began begin behind being below between beyond both bring brought cannot could course despite different doesn doing during each early either enough especially even ever every everyone everything example first following found from further gave getting given goes going great having hence here himself herself however include included includes including indeed inside instead into itself know known large later least leave less like likely little long longer made make makes making many maybe means might more most much must myself near nearly need needs never next nothing often once only other others otherwise over page pages part people perhaps place please point possible quite rather really right said same second section seem seems seen several shall should shown since small some someone something sometimes still such taken takes than that their them themselves then there therefore these they thing things think this those though thought three through together toward towards under until upon used using usually very want wanted well were what whatever when where whether which while whole whose will with within without would write year years your yours https image images title width height style false true null type name value table strong class color wurde werden einen einer eines nicht auch oder aber noch nach über durch gegen immer schon wieder diese dieser dieses avec dans pour plus sont vous nous cette comme mais tout leur leurs entre para como pero esta este desde hasta cuando donde sobre voor niet maar zijn deze naar worden heeft".split(" "));
/** Words that run through some of the files, but not through all of them. */
export function themes(rows: Iterable<{ term: string; doc: number; cnt: number }>, docs: number, most = 14): { word: string; docs: number }[] {
  const lo = docs > 60 ? 3 : 2, list = [...rows].filter((r) => r.doc >= lo && r.doc <= Math.max(3, docs * 0.35) && /^\p{L}{5,20}$/u.test(r.term) && !COMMON.has(r.term)).map((r) => ({ word: r.term, docs: r.doc, score: Math.sqrt(r.cnt) * r.doc ** 0.6 * Math.log(1 + docs / r.doc) })).sort((a, b) => b.score - a.score), out: typeof list = [];
  // "letter" and "letters" are one theme.
  for (const r of list) { if (out.length >= most) break; if (!out.some((o) => o.word.slice(0, Math.max(5, o.word.length - 2)) === r.word.slice(0, Math.max(5, o.word.length - 2)))) out.push(r); }
  return out.map(({ word, docs: n }) => ({ word, docs: n }));
}
