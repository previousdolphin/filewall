// A shared view: some of the documents of a storage, the way one person has laid them out, for others to look at. It is
// a file like any other, "Board pack.wall" for example, in one of the folders. So the storage decides about it as well:
// whoever can open that folder can open the view, and whoever can change files there can change it.
//
// It holds no documents. It says which ones, and everybody sees those that they can open themselves. For the others an
// empty place is left, and only if the maker wanted that, with the name on it.
//
// The same shared folder can lie somewhere else for each person: in Google Drive or OneDrive everybody puts it where
// they like, and some have only one project of it open. So a view finds its documents by the way that leads to them
// from the folder it lies in, which is the same for everybody. The view's own random id is mixed in, so that the way
// itself can't be read from it. The name of a view is the name of its file, and is written down nowhere else.
import { generateKeyBetween } from "fractional-indexing";
import { idOf, randomId } from "./disk.ts";
import { arrange, isKey, Lattice, ROWS_PER_PAGE, shaped, toSpot } from "./lattice.ts";
import { cleanName, dirOf, isId, join, titleOf } from "./paths.ts";
import { wrongWhen } from "./rules.ts";
import { dressed } from "./things.ts";
import type { Doc, Place } from "./types.ts";

export const VIEW = "wall", LARGEST_VIEW = 8_000_000, MOST_LINES = 20_000;
const FORMAT = 1, DAY = 86_400_000;
/** One document in a view. `gone` was taken out again, which has to be known when two people change a view at once. */
export interface ViewDoc extends Place { /** What it goes by on the wall of whoever put it there. */ id: string; /** Where it is, from the folder of the view. */ key: string; lt: number; /** For people who can't open it. */ name: string; gone: boolean }
export interface ViewGroup { id: string; name: string; x: number; y: number; lt: number; gone: boolean; set: string; box: string }
/** What a view says about itself. The newest `lt` counts. */
export interface Head { note: string; /** Who made it, or so it says. */ by: string; lt: number; /** Write down the names of documents, for people who can't open them. */ names: boolean; /** A view that fills itself: every document of the storage that this fits, as shared/rules.ts knows it. */ rule: string }
export interface Shared extends Head { id: string; docs: Map<string, ViewDoc>; groups: Map<string, ViewGroup> }

const text = (v: unknown, most: number): string => (typeof v === "string" ? v : "").normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === "\n" ? c : " ")).trim().slice(0, most);
const line = (v: unknown, most: number): string => text(v, most).replace(/\s+/g, " ");
const time = (v: unknown): number => Math.min(Math.max(0, Math.floor(Number(v)) || 0), Date.now() + DAY);

export const head = (h: Partial<Head>): Head => ({ note: text(h.note, 2000), by: line(h.by, 60), lt: time(h.lt), names: h.names === true, rule: typeof h.rule === "string" && h.rule && !wrongWhen(h.rule) ? h.rule.trim() : "" });
export const newView = (id: string, h: Partial<Head>): Shared => ({ id, ...head(h), docs: new Map(), groups: new Map() });

/** The way from a folder to a file, as in "../Legal/Offer.docx". */
export function wayTo(from: string, to: string): string {
  const a = from ? from.split("/") : [], b = to.split("/");
  let n = 0;
  while (n < a.length && n < b.length - 1 && a[n] === b[n]) n++;
  return [...a.slice(n).map(() => ".."), ...b.slice(n)].join("/");
}
interface Spot { part?: string; path: string }
/** What a view calls a document. `file` is where the view itself lies. */
export const keyIn = (view: string, file: Spot, d: Spot): string => idOf(`${view}/${(d.part ?? "") === (file.part ?? "") ? wayTo(dirOf(file.path), d.path) : `/${d.part}/${d.path}`}`.normalize("NFC"));

type DocOut = [id: string, key: string, grp: string, col: string, ord: string, rows: number, fit: number, min: number, lt: number, shape: string, name: string, gone: number];
type GroupOut = [id: string, name: string, x: number, y: number, lt: number, gone: number, set: string, box: string];

/** Other people write these. What makes no sense in one is left out, and what isn't a view at all is null. */
export function readView(bytes: Uint8Array): Shared | null {
  if (bytes.length > LARGEST_VIEW) return null;
  let v: Record<string, unknown>;
  try { v = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>; } catch { return null; }
  if (!v || typeof v !== "object" || v.format !== FORMAT || !isId(v.id) || !Array.isArray(v.docs) || !Array.isArray(v.groups)) return null;
  const out = newView(v.id, v as Partial<Head>);
  for (const g of (v.groups as unknown[]).slice(0, MOST_LINES)) {
    if (!Array.isArray(g) || !isId(g[0])) continue;
    out.groups.set(g[0], { id: g[0], name: line(g[1], 200), x: toSpot(g[2]), y: toSpot(g[3]), lt: time(g[4]), gone: !!g[5], set: "", box: "", ...dressed({ set: g[6], box: g[7] }) });
  }
  for (const d of (v.docs as unknown[]).slice(0, MOST_LINES)) {
    if (!Array.isArray(d) || !isId(d[0])) continue;
    out.docs.set(d[0], { id: d[0], key: isId(d[1]) ? d[1] : "", grp: isId(d[2]) ? d[2] : "loose", col: isKey(d[3]) ? d[3] : "a0", ord: isKey(d[4]) ? d[4] : "a0", rows: Math.max(1, toSpot(d[5])), fit: !!d[6], min: !!d[7], lt: time(d[8]), shape: "", ...shaped({ shape: d[9] }), name: line(d[10], 200), gone: !!d[11] });
  }
  return out;
}

/** One line for each document, so that a program that compares files shows what changed. */
export function writeView(v: Shared): Uint8Array {
  const old = Date.now() - 90 * DAY, one = (l: unknown) => JSON.stringify(l), list = (all: unknown[]) => (all.length ? `[\n${all.map((l) => `    ${one(l)}`).join(",\n")}\n  ]` : "[]");
  const docs = [...v.docs.values()].filter((d) => !d.gone || d.lt > old).map((d): DocOut => [d.id, d.key, d.grp, d.col, d.ord, d.rows, +d.fit, +d.min, d.lt, d.shape ?? "", v.names && !d.gone ? d.name : "", +d.gone]);
  const used = new Set(docs.map((d) => d[2])), groups = [...v.groups.values()].filter((g) => used.has(g.id) || (g.gone && g.lt > old)).map((g): GroupOut => [g.id, g.name, g.x, g.y, g.lt, +g.gone, g.set, g.box]);
  const { id, note, by, lt, names, rule } = v, top = Object.entries({ what: "A shared view of FileWall. It says which documents, and where they hang. The documents aren't in here.", format: FORMAT, id, note, by, lt, names, rule }).map(([k, q]) => `  ${one(k)}: ${one(q)}`).join(",\n");
  return new TextEncoder().encode(`{\n${top},\n  "groups": ${list(groups)},\n  "docs": ${list(docs)}\n}\n`);
}

/** Two states of one view as one. The newest word about each document counts, so what two people did to different ones is all in it. */
export function mergeViews(mine: Shared, theirs: Shared): Shared {
  const newer = <T extends { lt: number }>(a: ReadonlyMap<string, T>, b: ReadonlyMap<string, T>): Map<string, T> => { const out = new Map(b); for (const [id, l] of a) { const o = out.get(id); if (!o || l.lt > o.lt) out.set(id, l); } return out; };
  const { note, by, lt, names, rule } = mine.lt > theirs.lt ? mine : theirs;
  return { id: theirs.id, note, by, lt, names, rule, docs: newer(mine.docs, theirs.docs), groups: newer(mine.groups, theirs.groups) };
}
/** What a view says about itself, for Find. */
export const wordsOf = (v: Shared): string => [v.note, v.by, ...[...v.groups.values()].filter((g) => !g.gone).map((g) => g.name), ...(v.names ? [...v.docs.values()].filter((d) => !d.gone).map((d) => d.name) : [])].filter(Boolean).join("\n");
export const hanging = (v: Shared): number => { let n = 0; for (const d of v.docs.values()) if (!d.gone) n++; return n; };

// ── Making one ──────────────────────────────────────────────────────────────

/** What a view writes down about a document. How to find it is added when it is written, by `seal`. */
export const lineFor = (d: Doc, at: Partial<Place> = {}): ViewDoc => ({ id: d.id, key: "", grp: d.grp, col: d.col, ord: d.ord, rows: d.rows, fit: d.fit, min: d.min, shape: d.shape ?? "", ...at, lt: Date.now(), name: titleOf(d.path), gone: false });
/** Writes down the way to each document as it is now, so that a view goes on finding what was renamed or moved. */
export function seal(v: Shared, file: Pick<Doc, "part" | "path">, docOf: (line: string) => Doc | undefined): Uint8Array {
  for (const l of v.docs.values()) { const d = docOf(l.id); if (d) { l.key = keyIn(v.id, file, d); l.name = titleOf(d.path); } }
  return writeView(v);
}
/** Where new ones go in a view: a group of their own, under all the others. */
export function lay(v: Shared, docs: Doc[]): { docs: ViewDoc[]; groups: ViewGroup[] } {
  const l = new Lattice(() => 1);
  for (const g of v.groups.values()) if (!g.gone) l.setGroup({ ...g });
  for (const d of v.docs.values()) if (!d.gone) l.setDoc({ ...d, path: d.name, gone: false });
  l.update();
  const some = l.bodies.length > 0, foot = l.bodies.reduce((y, b) => Math.max(y, b.y + b.h), 0), left = l.bodies.reduce((x, b) => Math.min(x, b.x), some ? Infinity : 0), wide = Math.max(1, Math.min(8, Math.ceil(Math.sqrt(docs.length * 1.6)))), grp = randomId(), cols: string[] = [], last: (string | null)[] = [];
  for (let i = 0; i < Math.min(wide, docs.length); i++) { cols.push(generateKeyBetween(cols.at(-1) ?? null, null)); last.push(null); }
  return { groups: [{ id: grp, name: "", x: left, y: some ? foot + 4 : 0, lt: Date.now(), gone: false, set: "", box: "" }], docs: docs.map((d, i) => { const c = i % wide; last[c] = generateKeyBetween(last[c]!, null); return lineFor(d, { grp, col: cols[c]!, ord: last[c]!, rows: Math.min(d.rows, ROWS_PER_PAGE), fit: false, min: false }); }) };
}

/** Puts documents into a view that isn't open. */
export async function addTo(store: { read(id: string): Promise<{ bytes: Uint8Array; stamp: string }>; write(id: string, bytes: Uint8Array, base: string): Promise<unknown> }, file: Doc, docs: Doc[]): Promise<number> {
  const { bytes, stamp } = await store.read(file.id), v = readView(bytes);
  if (!v) throw new Error("That file isn't a view that can be read here.");
  const has = new Set([...v.docs.values()].filter((l) => !l.gone).flatMap((l) => [l.id, l.key])), more = docs.filter((d) => !has.has(d.id) && !has.has(keyIn(v.id, file, d))), put = lay(v, more), of = new Map(more.map((d) => [d.id, d]));
  if (!more.length) return 0;
  for (const g of put.groups) v.groups.set(g.id, g);
  for (const d of put.docs) v.docs.set(d.id, d);
  await store.write(file.id, seal(v, file, (id) => of.get(id)), stamp);
  return more.length;
}
/** Makes the file of a new view. */
export async function makeView(store: { create(path: string, bytes: Uint8Array, place: null, part?: string): Promise<Doc> }, what: { name: string; head: Partial<Head>; docs: ViewDoc[]; groups: ViewGroup[]; dir: string; part?: string; docOf: (id: string) => Doc | undefined }): Promise<{ doc: Doc; view: string }> {
  const v = newView(randomId(), { ...what.head, lt: Date.now() });
  for (const g of what.groups) v.groups.set(g.id, g);
  for (const d of what.docs.slice(0, MOST_LINES)) v.docs.set(d.id, d);
  const path = join(what.dir, `${cleanName(what.name.replace(/\s+/g, " ").trim().slice(0, 120)) || "Shared view"}.${VIEW}`);
  return { doc: await store.create(path, seal(v, { part: what.part, path }, what.docOf), null, what.part), view: v.id };
}
/** Documents in the order of their folders, the way a new wall hangs them. */
export function byFolder(docs: Doc[]): { docs: ViewDoc[]; groups: ViewGroup[] } {
  const { places, groups } = arrange(docs.map((d) => ({ id: d.id, path: d.path, seq: -d.at })), "", () => randomId()), lt = Date.now();
  return { docs: docs.map((d) => lineFor(d, places.get(d.id))), groups: groups.map((g) => ({ id: g.id, name: g.name, x: g.x, y: g.y, lt, gone: false, set: "", box: "" })) };
}
