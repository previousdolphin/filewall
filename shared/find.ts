// What counts as a match. Everyone who searches uses this, so the wall, the index, the cloud and an agent can't disagree.
//
//   salt harbour          both words, in any order. A word is found by its beginning, and accents don't matter
//   "salt harbour"        exactly that, whole words
//   salt OR pepper        either
//   salt -pepper          without the second one
//   /PO-\d{4,6}/i         a regular expression. The i says that capitals don't matter
//   in:Contracts  kind:pdf  name:draft  after:2025-03  before:2026  changed:30d
// A minus turns any of them around: -in:Archive, -kind:pdf, -/draft \d/.
import { Regex, TooLong, within, WrongPattern } from "./regex.ts";
import { extOf, titleOf } from "./paths.ts";
import { type Sort, sortOf, SORTS } from "./rules.ts";

/** A document with matches in it, and how many. 0 means nobody counted. */
export interface Found { id: string; n: number; /** The words around the first match. */ bit?: string; /** The words stand next to each other there, as they were typed. */ near?: boolean; /** How much it is about them, compared with the others. */ score?: number }

export interface Term {
  /** As it would be typed again. */
  raw: string; text: string; how: "start" | "whole" | "pattern";
  test(text: string): boolean;
  /** Whether it is in a name. There a word may also begin in the middle. */
  named(name: string): boolean;
  /** Folded, if comparing letters is enough to find it in a name. */
  plain: string;
  /** The words of it, as the index cuts them. None if the index is no help. */
  index: string[]; open: boolean;
  /** Any one of these pieces has to be in a text that has it. */
  must: string[] | null;
}
export interface Query {
  text: string;
  /** Any one of these rows is enough, and everything in it has to be there. */
  any: Term[][]; not: Term[];
  in: string[]; kind: string[]; name: Term[]; from: number; to: number;
  /** The same with a minus before it: none of these may be true. */
  but: { in: string[]; kind: string[]; name: Term[]; time: [number, number][] };
  /** Something is asked about the file itself, not only about its words. */
  sieved: boolean;
  /** Capitals and accents matter. */
  strict: boolean;
  /** What is wrong with a pattern in it. */
  wrong: string;
  spans(text: string, most?: number): [number, number][];
  count(text: string): number;
  /** The words next to each other, if there is more than one. */
  near: RegExp | null;
}

const FOLD = new Map<string, string>([["i", "İ"]]);
for (const [a, b] of [[0xc0, 0x24f], [0x1e00, 0x1eff]] as const) for (let c = a; c <= b; c++) { const s = String.fromCharCode(c).toLowerCase(), base = s.normalize("NFD")[0]!; if (base !== s && !(FOLD.get(base) ?? "").includes(s)) FOLD.set(base, (FOLD.get(base) ?? "") + s); }
const LATIN = new RegExp(`([${[...FOLD.keys()].join("")}])\\p{M}+`, "gu");
/** Small letters without accents, the way the index does it: only in the Latin alphabet. In all others a mark makes it another letter. */
export const fold = (s: string): string => (/^[\x00-\x7f]*$/.test(s) ? s.toLowerCase() : s.normalize("NFD").toLowerCase().replace(LATIN, "$1").normalize("NFC").replaceAll("ς", "σ"));
const plainly = (c: string): string => (/['’‘]/.test(c) ? "['’‘]" : /["“”]/.test(c) ? "[\"“”]" : /[-–—]/.test(c) ? "[-–—]" : c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"));
/** A letter that can be written in one piece or in two, like が. */
const written = (c: string): string => { const two = c.normalize("NFD"); return two === c ? plainly(c) : `(?:${c}|${two})`; };
/** The letters of a word as a pattern. “resume” is also “résumé”, however its accents are written. */
const letters = (s: string, strict: boolean): string => [...(strict ? s.normalize("NFC") : fold(s))].map((c) => (!strict && FOLD.has(c) ? `[${c}${FOLD.get(c)}]\\p{M}*` : written(c))).join("").replace(/\s+/g, "\\s+");
/** Written without spaces between words, so an index of words is no help. */
export const unspaced = (q: string): boolean => /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(q);
/** The words in what was typed, the way the index cuts text into words. */
export const words = (q: string): string[] => q.match(/[\p{L}\p{N}\p{M}\p{Co}]+/gu) ?? [];

const edge = (s: string, whole: boolean, strict: boolean): string => (unspaced(s) ? letters(s, strict) : `${/^[\p{L}\p{N}]/u.test(s) ? "(?<![\\p{L}\\p{N}])" : ""}${letters(s, strict)}${whole && /[\p{L}\p{N}\p{M}]$/u.test(s) ? "(?![\\p{L}\\p{N}])" : ""}`);
function wordTerm(raw: string, text: string, whole: boolean, strict: boolean): Term {
  // One letter by itself is a word, not the beginning of all the others.
  const exact = whole || (words(text).join("").length === 1 && !unspaced(text)), flags = strict ? "u" : "iu", here = new RegExp(edge(text, exact, strict), flags), name = exact ? here : new RegExp(letters(text, strict), flags);
  // Pieces of a text without spaces are looked for as they are, where they can be written in only one way.
  const sure = unspaced(text) ? (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+/gu) ?? []).flatMap((w) => w.split(/(?:)/u).reduce<string[]>((l, c) => (c.normalize("NFD") === c && c.normalize("NFC") === c ? [...l.slice(0, -1), (l.at(-1) ?? "") + c] : [...l, ""]), [""])).sort((a, b) => b.length - a.length)[0] : "";
  return { raw, text, how: exact ? "whole" : "start", test: (t) => here.test(t), named: (n) => name.test(n), plain: !strict && /^[\p{L}\p{N}\p{M}]+$/u.test(text) ? fold(text) : "", index: unspaced(text) ? [] : words(text), open: !exact, must: sure ? [sure] : null };
}
function patternTerm(raw: string, source: string, anyCase: boolean): Term { const re = new Regex(source, anyCase); return Object.assign({ raw, text: source, how: "pattern" as const, test: (t: string) => re.test(t), named: (n: string) => re.test(n), plain: "", index: [], open: false, must: re.must }, { re }); }

const KINDS: Record<string, Sort> = { text: "writing", word: "writing", document: "writing", documents: "writing", sheet: "sheets", spreadsheet: "sheets", spreadsheets: "sheets", excel: "sheets", slide: "slides", presentation: "slides", powerpoint: "slides", picture: "pictures", photo: "pictures", photos: "pictures", image: "pictures", images: "pictures", film: "media", films: "media", video: "media", sound: "media", audio: "media", music: "media", data: "code", pdfs: "pdf" };
const DAY = 86_400_000;
/** A year, a month, a day, or a time that has passed, like 30d, 6w, 3m or 1y. As its beginning and its end. */
function timeOf(v: string, now: number): [number, number] | null {
  const ago = /^(\d{1,4})([dwmy])$/i.exec(v);
  if (ago) return [now - Number(ago[1]) * { d: 1, w: 7, m: 30.44, y: 365.25 }[ago[2]!.toLowerCase() as "d"]! * DAY, Infinity];
  if (/^today$/i.test(v)) { const d = new Date(now); return [new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), Infinity]; }
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(v);
  if (!m) return null;
  const y = Number(m[1]), mo = m[2] ? Number(m[2]) - 1 : 0, d = m[3] ? Number(m[3]) : 1;
  return [new Date(y, mo, d).getTime(), (m[3] ? new Date(y, mo, d + 1) : m[2] ? new Date(y, mo + 1, 1) : new Date(y + 1, 0, 1)).getTime()];
}

/** What stands in quotes may have a quote in it, with a backslash before it. A phone writes “ and ” by itself. */
const TOKEN = /(-)?(?:(in|kind|type|name|after|since|before|changed|case|words):)?(?:"((?:\\["\\]|[^"])*)(?:"|$)|[“„]([^“”"]*)(?:[“”"]|$)|\/((?:\\.|[^\\/\n])+)\/(i?)(?=\s|$)|(\S+))/giu;
/** Puts something in quotes, so that it is read again as what it was. */
export const quote = (s: string): string => `"${s.replace(/["\\]/g, "\\$&")}"`;
let last: Query | null = null, lastDay = 0;
/** Takes apart what was typed. The same text gives the same thing back, for as long as nothing else was asked. */
export function parse(text: string, now = Date.now()): Query {
  if (last?.text === text && now - lastDay < 60_000) return last;
  const q: Query = { text, any: [], not: [], in: [], kind: [], name: [], from: -Infinity, to: Infinity, but: { in: [], kind: [], name: [], time: [] }, sieved: false, strict: /(^|\s)case:yes(\s|$)/i.test(text), wrong: "", near: null, spans: () => [], count: () => 0 }, whole = /(^|\s)words:whole(\s|$)/i.test(text), s = text.normalize("NFC");
  let row: Term[] = []; const rows = [row], half = /(?:^|\s)(\p{L})$/u.exec(s)?.[1];
  for (const m of s.matchAll(TOKEN)) {
    const [raw, no, key, straight, curly, source, flag, bare] = m, quoted = straight?.replace(/\\(["\\])/g, "$1") ?? curly;
    let k = key?.toLowerCase();
    if (!k && !no && (bare === "OR" || bare === "|")) { rows.push((row = [])); continue; }
    let v = (quoted ?? (source === undefined ? bare! : `/${source}/`)).trim();
    if (k === "case" && /^(yes|no)$/i.test(v)) continue;
    if (k === "words" && /^(whole|parts?)$/i.test(v)) continue;
    if (k === "in") { if (v) (no ? q.but : q).in.push(plain(quoted ?? v)); q.sieved = true; continue; }
    if (k === "kind" || k === "type") { const w = v.toLowerCase().replace(/^\./, ""); if (w) (no ? q.but : q).kind.push(KINDS[w] ?? w); q.sieved = true; continue; }
    if (k === "after" || k === "since" || k === "before" || k === "changed") {
      const t = timeOf(v, now), span: [number, number] | null = t && (k === "before" ? [-Infinity, t[0]] : k === "changed" ? t : [t[0], Infinity]);
      if (span) { if (no) q.but.time.push(span); else { q.from = Math.max(q.from, span[0]); q.to = Math.min(q.to, span[1]); } q.sieved = true; continue; }
      // Nothing is typed after it yet.
      if (!v) continue;
    }
    // Not one of ours, like the number of a case: case:2024-113. Then it is what was typed.
    if (k && k !== "name") { v = `${key}:${v}`; k = undefined; }
    let term: Term | null = null;
    try {
      if (source !== undefined) term = patternTerm(raw, source, !!flag);
      else if (quoted !== undefined) term = v ? wordTerm(raw, v, true, q.strict) : null;
      else { const w = v.length > 1 ? v.replace(/^[([{,;]+|[)\]},.;:!?]+$/gu, "") : v; term = w ? wordTerm(w, w, whole, q.strict) : null; }
    } catch (e) { q.wrong = e instanceof WrongPattern ? e.message : "That pattern can't be read."; continue; }
    if (!term) continue;
    if (k === "name") { (no ? q.but : q).name.push(term); q.sieved = true; }
    else if (no) q.not.push(term);
    // A letter at the very end is a word that is still being typed.
    else if (half && bare === half && m.index + raw.length === s.length && (row.length || rows.length > 1) && !unspaced(bare)) continue;
    else row.push(term);
  }
  // Signs by themselves are nothing to look for.
  const says = (t: Term) => t.how === "pattern" || t.index.length > 0 || unspaced(t.text);
  q.any = rows.map((r) => r.filter(says)).filter((r) => r.length); q.not = q.not.filter(says);
  const all = q.any.flat(), plainTerms = all.filter((t) => t.how !== "pattern"), flags = q.strict ? "gu" : "giu", patterns = all.filter((t) => t.how === "pattern") as (Term & { re: Regex })[];
  const together = q.any.filter((r) => r.length > 1 && r.every((t) => t.how !== "pattern")).map((r) => edge(r.map((t) => t.text).join(" "), r.at(-1)!.how === "whole", q.strict));
  const re = plainTerms.length ? new RegExp([...together, ...[...plainTerms].sort((a, b) => b.text.length - a.text.length).map((t) => edge(t.text, t.how === "whole", q.strict))].join("|"), flags) : null;
  q.near = together.length ? new RegExp(together.join("|"), q.strict ? "u" : "iu") : null;
  q.spans = (t, most = Infinity) => {
    const out: [number, number][] = [];
    if (re) { re.lastIndex = 0; for (let m; out.length < most && (m = re.exec(t));) { if (m[0]) out.push([m.index, m.index + m[0].length]); else re.lastIndex++; } }
    if (!patterns.length) return out;
    for (const p of patterns) out.push(...p.re.spans(t, most));
    let end = -1; return out.sort((a, b) => a[0] - b[0] || b[1] - a[1]).filter(([a, b]) => a >= end && ((end = b), true)).slice(0, most);
  };
  q.count = (t) => (re && !patterns.length ? t.match(re)?.length ?? 0 : q.spans(t).length);
  last = q; lastDay = now;
  return q;
}
const plain = (s: string): string => fold(s).replace(/\/+$/, "");

/** One letter would light up the whole wall. One Chinese character can be a word. */
export const looksFor = (text: string): boolean => { const q = parse(text); return q.sieved || q.any.some((r) => r.some((t) => t.how === "pattern" || t.text.length >= 2 || unspaced(t.text))); };

/** The line that a match stands in, cut to a readable length. */
export function around(text: string, at: number, before = 48, after = 110): string {
  const a = Math.max(0, at - before), b = Math.min(text.length, at + after), from = a ? text.slice(a, at).search(/\s\S/) : 0;
  return `${a ? "… " : ""}${text.slice(a && from >= 0 ? a + from : a, b).replace(/\s+/g, " ").trim()}${b < text.length ? " …" : ""}`;
}
function told(q: Query, text: string): { bit: string; near?: boolean } { const by = q.near?.exec(text), at = by ? by.index : q.spans(text, 1)[0]?.[0] ?? 0; return { bit: around(text, at), ...(by ? { near: true } : {}) }; }

// ── Question and answer ─────────────────────────────────────────────────────

/** Some of the words are in the name of a document already. These are the ones that are left to look for in its text. */
export interface Left { /** Which row of the question. */ row: number; /** One bit for each of its words. */ left: number; /** The documents it is about, if they aren't too many to list. */ ids?: string[] }
/** What one storage has to say. The ids are one text, a line for each, because that travels faster than a long list. */
export interface Answer {
  /** The best ones, best first, counted, and most of them with the words around the first match. */
  best: Found[];
  /** Where only the best ones were counted: all documents that have it. */
  all: string;
  /** Documents with something in them that wasn't wanted. */
  no: string;
  /** For each part without a list of its own: all documents that have those words. */
  parts: string[];
  /** Time ran out after so many percent of the texts, or of the names. */
  share?: number;
}
/** All answers together, and what the names say. */
export interface Outcome { found: Map<string, Found>; no: Set<string>; share: number | null }
export const NOTHING: Answer = { best: [], all: "", no: "", parts: [] };
export const lines = (s: string): string[] => (s ? s.split("\n") : []);
/** Leaves only some documents in an answer. */
export const only = (a: Answer, has: (id: string) => boolean): Answer => ({ ...a, best: a.best.filter((f) => has(f.id)), all: lines(a.all).filter(has).join("\n"), parts: a.parts.map((p) => lines(p).filter(has).join("\n")) });

/** What is worth showing first: its name says all of it, the words stand together, its name says a part of it, and then how much it is about them. */
export const worth = (named: boolean, f: Found | undefined): number => (named ? 1e9 : 0) + (f?.near ? 1e6 : 0) + Math.round((f?.score ?? (f?.n ? f.n / (f.n + 2) : 0)) * 1000);
const PARTLY = 500;

/** The rows of a question, and the parts, as lists of words that all have to be there. */
interface Want { terms: Term[]; part: number; ids: Set<string> | null }
const wants = (q: Query, parts: Left[]): Want[] => [...q.any.map((terms): Want => ({ terms, part: -1, ids: null })), ...parts.flatMap((p, i): Want[] => { const terms = (q.any[p.row] ?? []).filter((_, k) => (p.left >> k) & 1); return terms.length ? [{ terms, part: i, ids: p.ids ? new Set(p.ids) : null }] : []; })];

/** Takes one text after the other and says at the end which of them fit, the best first. */
export class Tally {
  private q: Query;
  private wants: Want[];
  private fits: (Found & { long: number })[] = [];
  private no: string[] = [];
  private parts: string[][];
  private long = 0;
  private many = 0;
  /** Texts that took too long to look through. */
  missed = 0;
  constructor(q: Query, parts: Left[] = []) { this.q = q; this.wants = wants(q, parts); this.parts = parts.map(() => []); }
  take(id: string, text: string): void {
    this.long += text.length; this.many++;
    try {
      // No single text may hold everything up. The steps are for where the clock stands still meanwhile.
      within({ ms: 3000, steps: 4e8 }, () => {
        const { q } = this, had = new Map<Term, boolean>(), has = (t: Term) => had.get(t) ?? (had.set(t, t.test(text)), had.get(t)!);
        if (q.not.some(has)) { this.no.push(id); return; }
        let main = false, partly = false;
        for (const w of this.wants) {
          if ((w.part < 0 && main) || (w.ids && !w.ids.has(id)) || !w.terms.every(has)) continue;
          if (w.part < 0) main = true; else if (w.ids) partly = true; else this.parts[w.part]!.push(id);
        }
        const n = main || partly ? q.count(text) : 0;
        if (n) this.fits.push({ id, n, ...told(q, text), long: text.length, ...(main ? {} : { score: PARTLY }) });
      });
    } catch (e) { if (!(e instanceof TooLong)) throw e; this.missed++; }
  }
  done(share?: number): Answer {
    const left = this.missed && this.many ? Math.min(99, Math.floor((1 - this.missed / this.many) * (share ?? 100))) : share;
    weigh(this.fits, this.long / Math.max(1, this.many));
    return { best: short(this.fits.map(({ long: _, ...f }) => f)), all: "", no: this.no.join("\n"), parts: this.parts.map((p) => p.join("\n")), ...(left === undefined ? {} : { share: left }) };
  }
}
/** Often in a short text says more than often in a long one, and the tenth time says less than the second. */
function weigh(list: (Found & { long: number })[], usual = list.reduce((a, f) => a + f.long, 0) / Math.max(1, list.length)): void { for (const f of list) f.score = (f.score ?? 0) + f.n / (f.n + 0.3 + 0.9 * (f.long / Math.max(1, usual))); }
const BITS = 80, COMMON = 40_000;
/** The best first. Only those say what stands around the match, because nobody reads thousands of lines. */
function short(list: Found[]): Found[] { list.sort((a, b) => worth(false, b) - worth(false, a)); for (const f of list.slice(BITS)) delete f.bit; return list; }

/** Looks through texts that are all at hand, a little at a time. */
export async function lookThrough(text: string, parts: Left[], texts: Iterable<readonly [id: string, text: string]>, { stop = () => false, rest = () => new Promise<unknown>((ok) => setTimeout(ok)) }: Pick<Limits, "stop" | "rest"> = {}): Promise<Answer> {
  const q = parse(text);
  if (!q.any.length && !q.not.length) return NOTHING;
  const t = new Tally(q, parts);
  let rested = performance.now();
  for (const [id, words] of texts) { t.take(id, words); if (performance.now() - rested > 12) { await rest(); if (stop()) throw new Stopped(); rested = performance.now(); } }
  return t.done();
}
/** Somebody asked for something else in the meantime. That isn't the same as nothing. */
export class Stopped extends Error { constructor() { super("Something else was looked for in the meantime."); } }

// ── The index ───────────────────────────────────────────────────────────────

/** The tables that a storage's memory and the cloud both keep. */
export const INDEX = `
  CREATE TABLE IF NOT EXISTS skims (n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, stamp TEXT NOT NULL, how INTEGER NOT NULL, pages INTEGER NOT NULL, look TEXT NOT NULL);
  CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(text, tokenize = "unicode61 remove_diacritics 2");`;

type Ask = (sql: string, ...given: (string | number)[]) => Iterable<unknown>;
export interface Limits { /** How many documents are counted one by one, the best first. */ exact: number; /** How long it may look through texts that the index can't narrow down, in milliseconds. */ most?: number; stop?: () => boolean; rest?: () => Promise<unknown> }
const asked = (t: Term): string => t.index.map((w, i) => (i === t.index.length - 1 && t.open ? `"${w}"*` : `"${w}"`)).join(" + ");
const together = (terms: Term[]): string => terms.map((t) => `(${asked(t)})`).join(" AND ");
const either = (rows: string[]): string => rows.map((r) => `(${r})`).join(" OR ");
/** A pattern for LIKE. Cloudflare takes none that is longer than 50 bytes, and a shorter piece is still right. */
function like(piece: string): string { let out = "", size = 2; for (const c of piece) { const e = /[\\%_]/.test(c) ? `\\${c}` : c, b = new TextEncoder().encode(e).length; if (size + b > 48) break; out += e; size += b; } return `%${out}%`; }

/** What an index knows about a question. Lists of ids come first and cost little, whatever is asked. Texts are read for the best ones only. */
export async function lookUp(text: string, ask: Ask, { exact, most = Infinity, stop = () => false, rest = () => new Promise((ok) => setTimeout(ok)) }: Limits, parts: Left[] = []): Promise<Answer> {
  const q = parse(text);
  if (!q.any.length && !q.not.length) return NOTHING;
  const all = wants(q, parts), known = (r: Term[]) => r.filter((t) => t.index.length), start = performance.now();
  /** For one plain word the index is right by itself. A phrase is cut differently there, so its texts have to be read. */
  const sure = (t: Term) => !q.strict && t.how !== "pattern" && t.index.length === 1 && t.index[0] === t.text, noes = q.not.filter(sure), unsure = q.not.filter((t) => !sure(t)), but = noes.length ? ` NOT (${either(noes.map(asked))})` : "";
  let rested = start, letters = 0;
  /** On Cloudflare the clock stands still until there is a pause, so the letters count as well. */
  const breathe = async (): Promise<void> => { if (stop()) throw new Stopped(); if (letters < 2e6 && performance.now() - rested < 12) return; await rest(); if (stop()) throw new Stopped(); rested = performance.now(); letters = 0; };
  const over = () => performance.now() - start > most, textOf = (n: number): string => { for (const r of ask("SELECT text FROM words WHERE rowid = ?", n) as Iterable<{ text: string }>) { letters += r.text.length; return r.text; } return ""; };
  /** Handing over one row at a time takes longer than finding it. So lists come some thousands at a time. */
  const list = (what: "s.id" | "w.rowid", match: string): string => [...ask(`SELECT group_concat(${what}, char(10)) AS some FROM words w ${what === "s.id" ? "JOIN skims s ON s.n = w.rowid " : ""}WHERE words MATCH ? GROUP BY w.rowid >> 12`, match) as Iterable<{ some: string }>].map((r) => r.some).join("\n"), idsOf = (match: string) => list("s.id", match);

  /** Goes through all texts, or through the ones with one of these pieces in them. Says how many percent it got to, if that wasn't all. */
  const through = async (pieces: string[] | null, take: (id: string, text: string) => void): Promise<number | undefined> => {
    const sieve = pieces && pieces.length <= 12 ? pieces.map(like) : [], top = Number(([...ask("SELECT max(n) AS n FROM skims")][0] as { n: number | null }).n ?? 0);
    // So many entries at a time that everything else goes on meanwhile: fewer of the long ones, and more of the short ones.
    for (let at = 0, wide = 250; at < top; ) {
      const from = letters, until = at + wide;
      for (const r of ask(`SELECT s.id AS id, w.text AS text FROM skims s CROSS JOIN words w ON w.rowid = s.n WHERE s.n > ? AND s.n <= ?${sieve.length ? ` AND (${sieve.map(() => "w.text LIKE ? ESCAPE '\\'").join(" OR ")})` : ""} ORDER BY s.n`, at, until, ...sieve) as Iterable<{ id: string; text: string }>) { take(r.id, r.text); letters += r.text.length; }
      at = until;
      const slow = performance.now() - rested > 60 || letters - from > 4e6;
      wide = slow ? Math.max(20, wide >> 1) : Math.min(4000, wide * 2);
      if (sieve.length) letters += wide * 100;
      await breathe();
      if (over() && at < top) return Math.min(99, Math.floor((at / top) * 100));
    }
    return undefined;
  };
  /** Pieces of which one has to be in a text that fits, or null if that can't be said. */
  const piecesOf = (rows: Term[][]): string[] | null => rows.reduce<string[] | null>((l, terms) => { const p = l && terms.map((x) => x.must).filter((m) => m?.every((s) => s.length > 2 || unspaced(s))).sort((a, b) => Math.min(...b!.map((s) => s.length)) - Math.min(...a!.map((s) => s.length)))[0]; return l && p ? [...new Set([...l, ...p])] : null; }, []);
  /** Everything with something in it that isn't wanted, also in texts that nobody has to read otherwise: a name can fit whose text doesn't. */
  const unwanted = async (): Promise<{ no: string; share?: number }> => {
    const out = new Set(noes.length ? lines(idsOf(either(noes.map(asked)))) : []), cut = unsure.filter((t) => t.index.length), blind = unsure.filter((t) => !t.index.length);
    let missed = 0, share: number | undefined;
    const take = (list: Term[]) => (id: string, words: string): void => { if (out.has(id)) return; try { if (within({ ms: 3000, steps: 4e8 }, () => list.some((t) => t.test(words)))) out.add(id); } catch (e) { if (!(e instanceof TooLong)) throw e; missed++; } };
    if (cut.length) {
      const list = [...ask("SELECT s.n AS n, s.id AS id FROM words w JOIN skims s ON s.n = w.rowid WHERE words MATCH ?", either(cut.map(asked))) as Iterable<{ n: number; id: string }>], one = take(cut);
      for (let i = 0; i < list.length; i++) { one(list[i]!.id, textOf(list[i]!.n)); await breathe(); if (over()) { share = Math.floor(((i + 1) / list.length) * 100); break; } }
    }
    if (blind.length) { const s = await through(piecesOf(blind.map((t) => [t])), take(blind)); if (s !== undefined) share = Math.min(share ?? 100, s); }
    if (missed) share = Math.min(share ?? 99, 99);
    return { no: [...out].join("\n"), ...(share === undefined ? {} : { share }) };
  };
  if (!q.any.length) return { ...NOTHING, parts: parts.map(() => ""), ...(await unwanted()) };

  // The index alone can answer it.
  if (!q.strict && all.every((w) => known(w.terms).length === w.terms.length)) {
    type Row = { n: number; id: string; rank: number };
    const rows = all.filter((w) => w.part < 0), match = `(${either(rows.map((w) => together(w.terms)))})${but}`, every = idsOf(match), common = lines(every).length > COMMON;
    // A word that is nearly everywhere doesn't tell one document from another, and weighing them all takes a while. The newest will do.
    const top = (m: string): Row[] => [...ask(`SELECT s.n AS n, s.id AS id, q.rank AS rank FROM (SELECT rowid AS n, ${common ? "0 AS rank" : "rank"} FROM words WHERE words MATCH ? ORDER BY ${common ? "rowid DESC" : "rank"} LIMIT ?) q JOIN skims s ON s.n = q.n`, m, exact) as Iterable<Row>].sort((a, b) => a.rank - b.rank);
    await breathe();
    const close = rows.filter((w) => w.terms.length > 1), near = every && close.length ? top(`(${either(close.map((w) => w.terms.map((t, i) => (i < w.terms.length - 1 ? t.index.map((x) => `"${x}"`).join(" + ") : asked(t))).join(" + ")))})${but}`) : [], beside = new Set(near.map((r) => r.n));
    const partly: Row[] = [], lists = parts.map(() => ""), had = new Set<number>();
    for (const w of all) {
      if (w.part < 0) continue;
      await breathe();
      const m = `(${together(w.terms)})${but}`;
      if (!w.ids) { lists[w.part] = idsOf(m); continue; }
      const holds = new Set(lines(list("w.rowid", m)));
      for (const id of holds.size ? w.ids : []) for (const { n } of ask("SELECT n FROM skims WHERE id = ?", id) as Iterable<{ n: number }>) if (holds.has(String(n)) && !had.has(n)) { had.add(n); partly.push({ n, id, rank: -PARTLY }); }
    }
    await breathe();
    const order = [...near, ...partly.filter((r) => !beside.has(r.n)), ...(every ? top(match) : []).filter((r) => !beside.has(r.n) && !had.has(r.n))].slice(0, exact), best: (Found & { long: number })[] = [];
    // Where a word is cut in two by a sign, like PO-88213, the index also takes the two halves apart from each other.
    const loose = q.any.flat().some((t) => t.index.length > 1), wrong = new Set<string>();
    for (let i = 0, read = 0; i < order.length && read < 3e7 && !over(); i++) {
      const r = order[i]!, words = textOf(r.n), n = q.count(words); read += words.length;
      if (n || !loose) best.push({ id: r.id, n: Math.max(1, n), score: -r.rank, long: words.length, ...(i < BITS * 2 ? told(q, words) : {}), ...(beside.has(r.n) ? { near: true } : {}) }); else wrong.add(r.id);
      await breathe();
    }
    if (common) weigh(best);
    return without({ best: short(best.map(({ long: _, ...f }) => f)), all: wrong.size ? lines(every).filter((id) => !wrong.has(id)).join("\n") : every, no: "", parts: lists }, await unwanted());
  }

  // Texts have to be read. The index says which, or a piece that has to be in them, or it is all of them.
  const t = new Tally(q, parts), pieces = piecesOf(all.map((w) => w.terms));
  let share: number | undefined;
  if (all.every((w) => known(w.terms).length)) {
    const list = [...ask("SELECT s.n AS n, s.id AS id FROM words w JOIN skims s ON s.n = w.rowid WHERE words MATCH ? ORDER BY w.rowid", either(all.map((w) => together(known(w.terms))))) as Iterable<{ n: number; id: string }>];
    for (let i = 0; i < list.length; i++) { t.take(list[i]!.id, textOf(list[i]!.n)); await breathe(); if (over()) { share = Math.floor(((i + 1) / list.length) * 100); break; } }
  } else {
    share = await through(pieces, (id, words) => t.take(id, words));
    // Every text was read, so what isn't wanted has been seen as well.
    if (!pieces) return t.done(share);
  }
  const a = t.done(share);
  if (!q.not.length) return a;
  return without(a, await unwanted());
}
/** Leaves out what has something in it that wasn't wanted. */
function without(a: Answer, { no, share }: { no: string; share?: number }): Answer {
  const out = new Set(lines(no)), least = Math.min(a.share ?? 100, share ?? 100), clean = out.size ? only(a, (id) => !out.has(id)) : a;
  return { ...clean, no, ...(least < 100 ? { share: least } : {}) };
}

// ── Names, folders, kinds and dates ─────────────────────────────────────────

/** A path as the search sees it. */
export interface Named { path: string; /** Folded, and where in it the name of the file and its ending begin. */ low: string; base: number; end: number }
export function named(path: string): Named { const low = fold(path), base = low.lastIndexOf("/") + 1, dot = low.lastIndexOf("."); return { path, low, base, end: dot > base ? dot : low.length }; }
/** Names hardly ever change, and there may be hundreds of thousands of them. So they are kept as they are needed. */
export class Names {
  private by = new Map<string, Named & { own: string }>();
  /** `storage` stands before the path if there are several. */
  of(id: string, path: string, storage = ""): Named {
    const had = this.by.get(id);
    if (had?.own === path && had.path.length === path.length + (storage ? storage.length + 1 : 0) && had.path.startsWith(storage)) return had;
    const n = { ...named(storage ? `${storage}/${path}` : path), own: path };
    this.by.set(id, n);
    return n;
  }
  drop(id: string): void { this.by.delete(id); }
}
const seen = (p: string | Named): Named => (typeof p === "string" ? named(p) : p);
/** In the name of the file itself, or anywhere on the way to it. */
function inside(t: Term, n: Named, way: boolean): boolean {
  const all = t.how === "pattern" || t.text.includes(".");
  if (t.plain) { const i = n.low.indexOf(t.plain, way ? 0 : n.base); if (i < 0 || (!way && i + t.plain.length > n.end)) return false; if (t.how === "start") return true; }
  return t.named(way ? n.path : all ? n.path.slice(n.path.lastIndexOf("/") + 1) : titleOf(n.path));
}

export interface Filed { id: string; name: Named; at: number }
/** Whether a document is one of those that were asked for, whatever is in it. The path is where it hangs, with the name of its storage. */
export function passes(q: Query, path: string | Named, at: number): boolean {
  if (!q.sieved) return true;
  if (q.from > -Infinity || q.to < Infinity) if (!at || at < q.from || at >= q.to) return false;
  const n = seen(path);
  if (q.kind.length) { const ext = extOf(n.path); if (!q.kind.some((k) => (Object.hasOwn(SORTS, k) ? sortOf(n.path) === k || k === ext : ext === k))) return false; }
  if (q.name.length && !q.name.every((t) => inside(t, n, false))) return false;
  const { but } = q;
  if (but.time.some(([a, b]) => at >= a && at < b)) return false;
  if (but.kind.length) { const ext = extOf(n.path); if (but.kind.some((k) => (Object.hasOwn(SORTS, k) ? sortOf(n.path) === k || k === ext : ext === k))) return false; }
  if (but.name.some((t) => inside(t, n, false))) return false;
  if (but.in.length) { const dir = `/${n.low.slice(0, Math.max(0, n.base - 1))}/`; if (but.in.some((v) => (v.startsWith("/") ? dir.startsWith(`${v}/`) : dir.includes(`/${v}`)))) return false; }
  if (q.in.length) { const dir = `/${n.low.slice(0, Math.max(0, n.base - 1))}/`; if (!q.in.every((v) => (v.startsWith("/") ? dir.startsWith(`${v}/`) : dir.includes(`/${v}`)))) return false; }
  return true;
}
/** Which of the words are in its name and its folders already: all of them, or the ones that are left to look for in its text, as one bit for each. */
export interface InName { all: boolean; no: boolean; left: { row: number; left: number }[] }
const NONE: InName = { all: false, no: false, left: [] }, WHOLE: InName = { all: true, no: false, left: [] }, UNWANTED: InName = { all: false, no: true, left: [] };
export function inName(q: Query, path: string | Named): InName {
  const name = seen(path);
  for (const t of q.not) if (inside(t, name, false)) return UNWANTED;
  if (!q.any.length) return WHOLE;
  let left: InName["left"] | null = null;
  for (let row = 0; row < q.any.length; row++) {
    const r = q.any[row]!;
    if (r.length === 1) { if (inside(r[0]!, name, false)) return WHOLE; continue; }
    let own = false, more = 0;
    for (let k = 0; k < r.length; k++) if (inside(r[k]!, name, false)) own = true; else if (!inside(r[k]!, name, true)) more |= 1 << k;
    if (!more && own) return WHOLE;
    // All of them are folders on the way to it. Then one of them in its text is enough.
    if (!more) { for (let k = 0; k < r.length && k < 6; k++) (left ??= []).push({ row, left: 1 << k }); continue; }
    // More than thirty words are a whole sentence, and nobody files things under those.
    if (more && r.length <= 30 && more !== 2 ** r.length - 1) (left ??= []).push({ row, left: more });
  }
  return left ? { all: false, no: false, left } : NONE;
}
/** What the names say about a question, for all documents at once. */
export interface ByName { q: Query; /** The ones that can be meant. */ ok: Set<string>; /** The ones whose name says it all. */ all: Set<string>; parts: { row: number; left: number; ids: string[] }[]; /** A pattern took too long, so only so many percent of the names were looked at. */ share?: number }
/** `every` are the ids of all of them, if somebody has them at hand. Names are looked through at once, so a slow pattern gets only so much time. */
export function byName(q: Query, docs: readonly Filed[], every?: Set<string>, ms = 400): ByName {
  const free = every && !q.sieved && !q.not.length, ok = free ? every : new Set<string>(), all = new Set<string>(), parts = new Map<number, ByName["parts"][number]>();
  let at = 0;
  const go = (q: Query) => { for (; at < docs.length; at++) {
    const d = docs[at]!;
    if (!passes(q, d.name, d.at)) continue;
    const by = inName(q, d.name);
    if (by.no) continue;
    if (!free) ok.add(d.id);
    if (by.all) all.add(d.id);
    if (by.left.length) for (const l of by.left) { const key = l.row * 2 ** 31 + l.left, p = parts.get(key); if (p) p.ids.push(d.id); else parts.set(key, { ...l, ids: [d.id] }); }
  } };
  let share: number | undefined;
  const slow = (t: Term) => t.how === "pattern";
  if (![...q.any.flat(), ...q.not, ...q.name, ...q.but.name].some(slow)) go(q);
  else try { within({ ms }, () => go(q)); } catch (e) {
    if (!(e instanceof TooLong)) throw e;
    // The others can still have it in their texts. Which names the pattern is in, nobody knows for them.
    share = Math.floor((at / docs.length) * 100);
    if (!q.name.some(slow)) for (; at < docs.length; at++) { const d = docs[at]!; if (!free && passes({ ...q, but: { ...q.but, name: q.but.name.filter((t) => !slow(t)) } }, d.name, d.at)) ok.add(d.id); }
  }
  return { q, ok, all, parts: [...parts.values()].sort((a, b) => b.ids.length - a.ids.length), ...(share === undefined ? {} : { share }) };
}
/** Longer lists stay here. What comes back is compared with them. */
const LISTED = 500, MOST_PARTS = 60;
/** Documents by what is in them, and by what is partly in them and partly in their name: “acme harbour” finds the page about a harbour in the folder Acme. */
export async function everywhere(by: ByName, find: (q: string, parts: Left[]) => Answer[] | Promise<Answer[]>): Promise<Outcome> {
  const { q, ok } = by, out: Outcome = { found: new Map(), no: new Set(), share: by.share ?? null }, parts = by.parts.slice(0, MOST_PARTS);
  if (!q.any.length && !q.not.length) return out;
  const own = new Map<number, Set<string>>(), answers = await find(q.text, parts.map((p, i) => { if (p.ids.length <= LISTED) return p; own.set(i, new Set(p.ids)); return { row: p.row, left: p.left }; }));
  // Each storage has put its own in order. Together they are in order once the counted ones are sorted.
  for (const f of answers.flatMap((a) => a.best).sort((a, b) => worth(false, b) - worth(false, a))) if (ok.has(f.id)) out.found.set(f.id, f);
  for (const [i, ids] of own) for (const a of answers) for (const id of lines(a.parts[i] ?? "")) if (ids.has(id) && !out.found.has(id)) out.found.set(id, { id, n: 0, score: PARTLY });
  for (const a of answers) {
    for (const id of lines(a.all)) if (ok.has(id) && !out.found.has(id)) out.found.set(id, { id, n: 0 });
    for (const id of lines(a.no)) out.no.add(id);
    if (a.share !== undefined) out.share = Math.min(out.share ?? 100, a.share);
  }
  for (const id of out.no) out.found.delete(id);
  return out;
}
