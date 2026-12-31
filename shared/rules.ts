// What makes a wall somebody's own: a short list of rules. "Pictures are frames on a plaster wall", "everything in
// Contracts closes into a box". A shelf of films is nothing special here, only a few such rules. The first one that
// fits a document wins, and what somebody has set by hand on the wall wins over all of them.
import { baseOf, canEdit, dirOf, extOf, kindOf, titleOf } from "./paths.ts";
import { toShape, wrongShape } from "./shape.ts";
import { boxOf, CLOSED, isThing, SETS } from "./things.ts";

export type Sort = "writing" | "pdf" | "sheets" | "slides" | "pictures" | "media" | "code" | "other";
export const SORTS: Record<Sort, string> = { writing: "Writing", pdf: "PDFs", sheets: "Spreadsheets", slides: "Slides", pictures: "Pictures", media: "Sound and film", code: "Code and data", other: "Other files" };
const PLAIN: Partial<Record<ReturnType<typeof kindOf>, Sort>> = { docx: "writing", md: "writing", rtf: "writing", odt: "writing", doc: "writing", epub: "writing", play: "writing", mail: "writing", html: "writing", pdf: "pdf", sheet: "sheets", slides: "slides", image: "pictures", media: "media" };
export function sortOf(path: string): Sort {
  const kind = kindOf(path), ext = extOf(path);
  if (kind === "iwork") return ext === "pages" ? "writing" : ext === "key" ? "slides" : "sheets";
  if (kind === "txt") return canEdit(path) || /^(srt|vtt|bib)$/.test(ext) ? "writing" : "code";
  return PLAIN[kind] ?? ({ gdoc: "writing", gsheet: "sheets", gslides: "slides", gdraw: "pictures" } as Record<string, Sort>)[ext] ?? "other";
}

export interface Rule {
  /** Which documents: "all", or conditions that all have to hold, see `wrongWhen`. */
  when: string;
  /** What each of them is on the wall: a shape or a thing, as shared/shape.ts knows it. "plain" is an ordinary page. */
  as?: string;
  /** Come close, and it turns into its page. */
  near?: "page";
  /** What stands behind an area that is mostly made of them. */
  behind?: string;
  /** What such an area closes to. */
  closed?: string;
}
export const MOST_RULES = 24;

type Test = (path: string) => boolean;
const plainWords = (s: string): string => s.normalize("NFC").toLowerCase();
/** One condition: a kind of file, "ends mp4", "in Contracts", or "named draft". Starts with "not" for the opposite. */
function one(text: string): Test | null {
  const t = text.trim(), no = /^not\s+/i.exec(t);
  if (no) { const q = one(t.slice(no[0].length)); return q && ((p) => !q(p)); }
  if (/^all$/i.test(t)) return () => true;
  if (Object.hasOwn(SORTS, t.toLowerCase())) return (p) => sortOf(p) === t.toLowerCase();
  const m = /^(ends|in|named)\s+(.+)$/i.exec(t), v = m && plainWords(m[2]!.trim());
  if (!v) return null;
  switch (m[1]!.toLowerCase()) {
    case "ends": { const any = v.split(/[\s/|]+/).map((e) => e.replace(/^\./, "")); return (p) => any.includes(extOf(p)); }
    case "in": return (p) => `/${plainWords(dirOf(p))}/`.includes(`/${v.replace(/^\/+|\/+$/g, "")}/`);
    default: return (p) => plainWords(titleOf(baseOf(p))).includes(v);
  }
}
const read = new Map<string, Test | null>();
function testOf(when: string): Test | null {
  let t = read.get(when);
  if (t === undefined) { const all = when.split(",").map(one); t = all.length && all.every((q) => q) ? (p) => all.every((q) => q!(p)) : null; if (read.size > 500) read.clear(); read.set(when, t); }
  return t;
}
export const wrongWhen = (when: unknown): string => (typeof when === "string" && when.length <= 200 && testOf(when) ? "" : `"when" is all, ${Object.keys(SORTS).join(", ")}, ends pdf, in Folder, or named word. Put a comma between conditions that all have to hold, and "not" before one for the opposite`);
export const holds = (r: Rule, path: string): boolean => testOf(r.when)?.(path) ?? false;
/** What the rules say about a document. Each part comes from the first rule that fits and says something about it. */
export const said = <K extends keyof Rule>(rules: readonly Rule[] | undefined, key: K, path: string): Rule[K] | undefined => rules?.find((r) => r[key] !== undefined && holds(r, path))?.[key];
/** The same for an area: what more than half of its documents agree on. */
export function saidOf<K extends keyof Rule>(rules: readonly Rule[] | undefined, key: K, paths: readonly string[]): Rule[K] | undefined {
  if (!rules?.some((r) => r[key] !== undefined)) return undefined;
  const some = paths.length > 60 ? paths.filter((_, i) => i % Math.ceil(paths.length / 60) === 0) : paths, many = new Map<Rule[K], number>();
  for (const p of some) { const v = said(rules, key, p); if (v !== undefined) many.set(v, (many.get(v) ?? 0) + 1); }
  return [...many].find(([, n]) => n * 2 > some.length)?.[0];
}

/** Whether an area can close to this. A look travels between walls, so it can't name a document. */
export const canClose = (v: unknown): v is string => typeof v === "string" && boxOf(v) === v && (Object.hasOwn(CLOSED, v) || isThing(v)) && !v.startsWith("like ");
export const canStand = (v: unknown): v is string => typeof v === "string" && (v === "none" || Object.hasOwn(SETS, v));
/** Reads a list of rules from somewhere else. What can't be used is left out, and said. */
export function readRules(from: unknown): { rules: Rule[]; notes: string[] } {
  const rules: Rule[] = [], notes: string[] = [];
  if (!Array.isArray(from)) return { rules, notes: ["rules has to be a list"] };
  if (from.length > MOST_RULES) notes.push(`there can be ${MOST_RULES} rules, and the rest was left out`);
  from.slice(0, MOST_RULES).forEach((v: unknown, i) => {
    const bad = (s: string) => notes.push(`rule ${i + 1}: ${s}`);
    if (!v || typeof v !== "object") return bad("isn't an object");
    const o = v as Record<string, unknown>, wrong = wrongWhen(o.when), r: Rule = { when: String(o.when).trim() };
    if (wrong) return bad(wrong);
    for (const k of Object.keys(o)) if (!["when", "as", "near", "behind", "closed"].includes(k)) bad(`"${k.slice(0, 40)}" isn't part of a rule`);
    if (o.as !== undefined) { const w = o.as === "plain" ? "" : wrongShape(o.as) || (String(o.as).startsWith("like ") ? "a look can't use a drawing from one wall. Give it to documents with set_shapes" : ""); if (w) bad(w); else r.as = o.as === "plain" ? "plain" : toShape(o.as); }
    if (o.near !== undefined) { if (o.near === "page") r.near = "page"; else bad(`near can only be "page"`); }
    if (o.behind !== undefined) { if (canStand(o.behind)) r.behind = o.behind; else bad(`behind is none, ${Object.keys(SETS).join(", ")}`); }
    if (o.closed !== undefined) { if (canClose(o.closed)) r.closed = o.closed; else bad(`closed is ${Object.keys(CLOSED).join(", ")}, or a thing`); }
    if (Object.keys(r).length > 1) rules.push(r); else bad("doesn't say what to do");
  });
  return { rules, notes };
}
