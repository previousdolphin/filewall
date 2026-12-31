// Changes that somebody suggests, an agent or a person. Nothing happens to a document until a person says yes.
//
// A suggestion is one small file in the drawer of the folder it is about. If it is about several folders it is a set of
// files, one in each, and whoever can't open one of the folders sees the rest. It quotes from the documents, so it has
// to have the same readers. Each file is named after its own contents, written once and never changed. Every answer is a file of its own. So any number of computers can share the folder, in any
// order and with any delay: putting them together means having all of them. A file that arrived halfway doesn't match
// its name, and the copy a sync service makes of two versions has a name that doesn't fit. Both are passed over.
//
// What is written here only tells what people said. It never makes anything happen: only the app in which somebody
// clicked changes a document.
import { sha256 } from "./disk.ts";
import type { Hub } from "./hub.ts";
import { homeOf } from "./bundles.ts";
import { baseOf, canEdit, cleanPath, dirOf, extOf, isId, isPath, kindOf, titleOf } from "./paths.ts";
import { few } from "./pieces.ts";
import { inTurn, type Place } from "./place.ts";
import { readText } from "./text.ts";
import type { Doc } from "./types.ts";

/** A passage, what goes in its place, and how often it was there. */
export type Edit = [find: string, put: string, times: number];
export type Op =
  /** `base` is what the document held when this was suggested, `after` what it holds once this is done. */
  | { do: "edit"; doc: string; path: string; base: string; after: string; edits: Edit[] }
  | { do: "move"; doc: string; path: string; to: string; size?: number; /** Empty if nobody had read it yet. */ hash?: string }
  | { do: "create"; path: string; text: string };
export interface Proposal { format: 1; by: string; agent: boolean; device: string; /** The id of that device. Only there can the id of a document be taken at its word. */ from: string; at: number; /** Makes two that say the same two different ones. */ salt: string; say: string; ops: Op[]; /** The set it belongs to, the number of its first part in there, and how many parts there are. */ set?: { id: string; first: number; of: number } }

export type Said = "yes" | "no" | "undone";
/** What was really done, which is what taking it back needs. */
export interface Did { doc?: string; before?: string; after?: string; from?: string; to?: string; made?: string }
interface Answer { said: Said; at: number; device: string; ops: Map<number, Did>; /** The answers that this one takes back. */ takes: string[] }

export type State = "ready" | "changed" | "misfit" | "already" | Said;
/** One part of a suggestion, the way a person sees it. `lines` begin with "+ ", "- " or neither. */
export interface Shown { n: number; do: Op["do"]; doc?: string; title: string; path: string; state: State; why?: string; /** It fits, but it would fit a second time as well. So it could be in there already, in other words. */ unsure?: boolean; lines: string[] }
export interface Listed { id: string; part: string; by: string; agent: boolean; device: string; at: number; say: string; docs: string[]; parts: number; open: number; yes: number; no: number; undone: number; /** Parts about documents that can't be opened here, or that haven't arrived. */ hidden: number; /** The newest answer to it: when, and on which device. */ last?: { at: number; device: string } }

const DIR = "proposals", FORMAT = 1, OPS = 1000, LARGEST = 8_000_000, TEXT = 5_000_000, DAY = 86_400_000;
/** Open ones in one storage. An agent that has lost its way shouldn't bury the rest. */
export const MOST_OPEN = 200;
const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });
const HASH = /^[0-9a-f]{64}$/, NAME = /^([0-9a-f]{64})\.json$/, ANSWER = /^([0-9a-f]{64})~(yes|no|undone)~([0-9a-z]{1,11})~([A-Za-z0-9_-]{1,64})\.json$/;
/** What a Mac shows for a file that is only in iCloud so far. */
const ICLOUD = /^\.[0-9a-f]{64}(~[^/]*)?\.json\.icloud$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const short = (v: unknown, most: number): string => (typeof v === "string" ? v : "").replace(/[\p{Cc}\p{Cf}]/gu, " ").trim().slice(0, most);
/** Leads to a document, never to something hidden or out of the storage. */
const open = (p: unknown): p is string => isPath(p) && p.length < 1000 && !p.split("/").some((s) => s.startsWith("."));
export const canSuggestIn = (path: string): boolean => canEdit(path) && kindOf(path) !== "docx";

/** Other people can write in a shared folder as well. What doesn't make sense in one place counts for nothing as a whole. */
export function sound(v: unknown): Proposal | null {
  if (!isObject(v) || v.format !== FORMAT || typeof v.at !== "number" || !Number.isFinite(v.at) || !Array.isArray(v.ops) || !v.ops.length || v.ops.length > OPS) return null;
  const ops: Op[] = [];
  for (const o of v.ops as unknown[]) {
    if (!isObject(o) || !open(o.path)) return null;
    const { path } = o;
    if (o.do === "edit") {
      if (!isId(o.doc) || !HASH.test(String(o.base)) || !HASH.test(String(o.after)) || !canSuggestIn(path) || !Array.isArray(o.edits) || !o.edits.length || o.edits.length > OPS) return null;
      if (!(o.edits as unknown[]).every((e) => Array.isArray(e) && e.length === 3 && typeof e[0] === "string" && e[0] && typeof e[1] === "string" && Number.isSafeInteger(e[2]) && (e[2] as number) > 0)) return null;
      ops.push({ do: "edit", doc: o.doc, path, base: String(o.base), after: String(o.after), edits: o.edits as Edit[] });
    } else if (o.do === "move") {
      // An ending never changes on the way, or a harmless file could come back as a program.
      if (!isId(o.doc) || !open(o.to) || extOf(o.to) !== extOf(path)) return null;
      ops.push({ do: "move", doc: o.doc, path, to: o.to, ...(Number.isSafeInteger(o.size) ? { size: o.size as number } : {}), ...(HASH.test(String(o.hash)) ? { hash: String(o.hash) } : {}) });
    } else if (o.do === "create") {
      if (typeof o.text !== "string" || o.text.length > TEXT || !/\.(md|markdown|txt)$/i.test(path)) return null;
      ops.push({ do: "create", path, text: o.text });
    } else return null;
  }
  return { format: FORMAT, by: short(v.by, 60) || "Somebody", agent: v.agent === true, device: short(v.device, 60), from: isId(v.from) ? v.from : "", at: Math.min(v.at, Date.now() + DAY), salt: short(v.salt, 64), say: short(v.say, 400), ops, ...soundSet(v.set, ops.length) };
}
function soundSet(v: unknown, many: number): Pick<Proposal, "set"> {
  if (!isObject(v) || !HASH.test(String(v.id)) || !Number.isSafeInteger(v.first) || !Number.isSafeInteger(v.of)) return {};
  const { id, first, of } = v as { id: string; first: number; of: number };
  return first >= 0 && first + many <= of && of <= OPS ? { set: { id, first, of } } : {};
}

function soundDid(v: unknown): Did {
  const o = isObject(v) ? v : {}, d: Did = {};
  if (isId(o.doc)) d.doc = o.doc;
  if (isId(o.made)) d.made = o.made;
  if (HASH.test(String(o.before))) d.before = String(o.before);
  if (HASH.test(String(o.after))) d.after = String(o.after);
  if (open(o.from)) d.from = o.from;
  if (open(o.to)) d.to = o.to;
  return d;
}

const times = (text: string, find: string): number => text.split(find).length - 1;
/** The text with every edit in it, or null if a passage isn't there exactly as often as it was. */
export function fit(text: string, edits: Edit[]): string | null {
  for (const [find, put, n] of edits) { if (times(text, find) !== n) return null; text = text.split(find).join(put); }
  return text;
}
/** What somebody wrote, as the passages that differ. Each one brings enough around it to be there only once. */
export function editsOf(was: string, is: string): Edit[] {
  const a = was.split("\n"), b = is.split("\n"), whole: Edit[] = was ? [[was, is, 1]] : [], spans = differ(a, b);
  if (!spans) return whole;
  const wide = spans.map(([a0, a1, b0, b1]) => {
    let x = a0, y = a1;
    const text = () => a.slice(x, y).join("\n");
    while ((!text() || times(was, text()) !== 1) && (x > 0 || y < a.length)) { if (x > 0) x--; if (y < a.length) y++; }
    return { x, y, b0: b0 - (a0 - x), b1: b1 + (y - a1) };
  });
  const joined: typeof wide = [];
  for (const s of wide) { const last = joined.at(-1); if (last && s.x < last.y) { last.b1 = s.b1 + Math.max(0, last.y - s.y); last.y = Math.max(last.y, s.y); } else joined.push(s); }
  const edits = joined.map((s): Edit => [a.slice(s.x, s.y).join("\n"), b.slice(s.b0, s.b1).join("\n"), 1]);
  // Only what gives exactly the same text again is good enough.
  return edits.every(([f]) => f) && fit(was, edits) === is ? edits : whole;
}
/** Which lines differ: from and to in the old text, from and to in the new one. Null if that takes too long to find out. */
export function differ(a: string[], b: string[]): [number, number, number, number][] | null {
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) s++;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const n = ea - s, m = eb - s;
  if (!n && !m) return [];
  if (!n || !m) return [[s, ea, s, eb]];
  if (n * m > 4_000_000) return null;
  // The longest run of lines that both have, counted from the end.
  const w = m + 1, t = new Uint32Array((n + 1) * w), out: [number, number, number, number][] = [];
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i * w + j] = a[s + i] === b[s + j] ? t[(i + 1) * w + j + 1]! + 1 : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!);
  for (let i = 0, j = 0; i < n || j < m; ) {
    if (i < n && j < m && a[s + i] === b[s + j]) { i++; j++; continue; }
    const i0 = i, j0 = j;
    while ((i < n || j < m) && !(i < n && j < m && a[s + i] === b[s + j])) { if (j >= m || (i < n && t[(i + 1) * w + j]! >= t[i * w + j + 1]!)) i++; else j++; }
    out.push([s + i0, s + i, s + j0, s + j]);
  }
  return out;
}

/** One file, and the answers beside it. */
interface Kept { id: string; part: string; /** The folder whose drawer it is in. */ at: string; p: Proposal; answers: Map<string, Answer> }
/** A suggestion the way a person sees it, put together from its files. */
interface Whole { id: string; part: string; p: Proposal; ops: Map<number, Op>; of: number; files: Kept[] }
const firstOf = (k: Kept): number => k.p.set?.first ?? 0;

/** All suggestions on a wall, from every storage on it. */
export class Proposals {
  private hub: Hub;
  private device: string;
  private deviceId: string;
  private changed: () => void;
  private all = new Map<string, Kept>();
  /** Names that were looked at and count for nothing, with their stamps. They are read again only if they change. */
  private poor = new Map<string, string>();
  private tail: Promise<unknown> = Promise.resolve();

  /** This device has another id from now on. */
  call(id: string): void { this.deviceId = id; }
  constructor(hub: Hub, o: { device: string; deviceId: string; changed: () => void }) { this.hub = hub; this.device = o.device; this.deviceId = o.deviceId; this.changed = o.changed; }

  /** One thing at a time, so that two clicks can't do the same change twice. */
  private run<T>(job: () => Promise<T>): Promise<T> { const next = this.tail.then(job, job); this.tail = next.catch(() => {}); return next; }
  private place(part: string): Place | undefined { return this.hub.held.get(part)?.place; }

  /** Reads what is new in the drawer of one storage. What was read before never changes, so it isn't read again. */
  look(part: string): Promise<void> { return this.run(() => this.lookNow(part)); }
  private async lookNow(part: string): Promise<void> {
    const place = this.place(part);
    if (!place) return;
    let news = false, late = 0;
    await few([...place.asking], async (at) => {
      const names = await place.disk.notes.list(DIR, at).catch(() => null);
      if (!names?.length) return;
      late += names.filter((n) => ICLOUD.test(n.name)).length;
      const read = async (name: string) => { const b = await place.disk.notes.read(`${DIR}/${name}`, at).catch(() => null); return b; }, spot = (n: { name: string }) => `${part}/${at}/${n.name}`, skip = (n: { name: string; stamp: string; size: number }) => n.size > LARGEST || this.poor.get(spot(n)) === n.stamp;
      await few(names, async (n) => {
        const id = NAME.exec(n.name)?.[1], have = id && this.all.get(id);
        if (have && have.part === part) have.at = at; // the folder may have been moved
        if (!id || have || skip(n)) return;
        const b = await read(n.name);
        let p: Proposal | null = null;
        try { if (b && (await sha256(b)) === id) p = sound(JSON.parse(dec.decode(b))); } catch { /* not a suggestion */ }
        if (p) { this.all.set(id, { id, part, at, p, answers: new Map() }); news = true; } else this.poor.set(spot(n), n.stamp);
      });
      await few(names, async (n) => {
        const [, id, said, when] = ANSWER.exec(n.name) ?? [], k = id ? this.all.get(id) : undefined;
        if (!k || k.part !== part || k.answers.has(n.name) || skip(n)) return;
        try {
          const v = JSON.parse(dec.decode((await read(n.name))!)) as { ops?: unknown; device?: unknown; takes?: unknown };
          if (!isObject(v.ops)) throw new Error("no answer");
          k.answers.set(n.name, { said: said as Said, at: Math.min(parseInt(when!, 36), Date.now() + DAY), device: short(v.device, 60), takes: Array.isArray(v.takes) ? v.takes.filter((t) => typeof t === "string" && ANSWER.test(t)).slice(0, OPS) : [], ops: new Map(Object.entries(v.ops).filter(([i]) => /^\d{1,4}$/.test(i) && +i < k.p.ops.length).map(([i, d]) => [+i, soundDid(d)])) });
          news = true;
        } catch { this.poor.set(spot(n), n.stamp); }
      });
    });
    if (this.arriving.get(part) !== late && (late > 0 || this.arriving.has(part))) news = true;
    this.arriving.set(part, late);
    if (news) this.changed();
  }

  /**
   * The files that make up one suggestion. Which part has which number is settled by the file that was here first, so
   * nothing that arrives later can put something else in the place of what a person is looking at.
   */
  private wholes(): Whole[] {
    const out = new Map<string, Whole>();
    for (const k of this.all.values()) {
      const { set, ops, salt: _, ...who } = k.p, key = set ? JSON.stringify([k.part, set.id, set.of, who]) : k.id, first = firstOf(k);
      const w = out.get(key) ?? out.set(key, { id: set?.id ?? k.id, part: k.part, p: k.p, ops: new Map(), of: set?.of ?? ops.length, files: [] }).get(key)!;
      if (ops.some((_o, i) => w.ops.has(first + i))) continue;
      ops.forEach((o, i) => w.ops.set(first + i, o));
      w.files.push(k);
    }
    for (const w of out.values()) if (w.files.length > 1) w.ops = new Map([...w.ops].sort((a, b) => a[0] - b[0]));
    return [...out.values()];
  }
  private fileOf(w: Whole, n: number): Kept { return w.files.find((k) => n >= firstOf(k) && n < firstOf(k) + k.p.ops.length)!; }

  /**
   * What was said about one part. Yes weighs more than no, because after a yes the file has changed. A yes counts until
   * an answer takes back that very one. No clock decides anything, since any of them can be wrong.
   */
  private saidOf(w: Whole, at: number): Said | null {
    const k = this.fileOf(w, at), n = at - firstOf(k);
    const back = new Set<string>();
    let undone = false, no = false;
    for (const a of k.answers.values()) if (a.ops.has(n)) { if (a.said === "undone") { undone = true; for (const t of a.takes) back.add(t); } else if (a.said === "no") no = true; }
    for (const [name, a] of k.answers) if (a.said === "yes" && a.ops.has(n) && !back.has(name)) return "yes";
    return undone ? "undone" : no ? "no" : null;
  }
  /** Suggestions that a sync service has announced and not brought yet. */
  late(): number { let n = 0; for (const [part, k] of this.arriving) if (this.hub.held.has(part)) n += k; return n; }
  private arriving = new Map<string, number>();
  private sums(k: Whole) { const n = { open: 0, yes: 0, no: 0, undone: 0 }; for (const i of k.ops.keys()) n[this.saidOf(k, i) ?? "open"]++; return n; }
  private openOf(k: Whole): number[] { return [...k.ops.keys()].filter((n) => !this.saidOf(k, n)); }
  /** An id, or the beginning of one. */
  private get(id: string): Whole {
    const k = /^[0-9a-f]{8,64}$/.test(id) ? this.wholes().filter((q) => q.id.startsWith(id)) : [], one = k.length === 1 ? k[0] : undefined;
    if (!one || !this.place(one.part)) throw new Error("There is no suggestion with that number any more.");
    return one;
  }

  /** Newest first. The ones that are settled come along if they are asked for. */
  list(settled = false): Listed[] {
    return this.wholes().filter((k) => this.hub.held.has(k.part)).map((k) => ({ id: k.id, part: k.part, by: k.p.by, agent: k.p.agent, device: k.p.device, at: k.p.at, say: k.p.say, docs: [...new Set([...k.ops.values()].flatMap((o) => ("doc" in o ? [o.doc] : [])))], parts: k.ops.size, hidden: k.of - k.ops.size, ...this.sums(k), ...lastOf(k) })).filter((l) => settled || l.open).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
  }
  /** The ones that have been answered, whatever the answer was. Nothing in here is ever thrown away. */
  settled(doc?: string): Listed[] { return this.list(true).filter((l) => !l.open && (!doc || l.docs.includes(doc) || this.made(doc).has(l.id))); }
  /** The suggestions that a document was made by. */
  private made(doc: string): Set<string> { return new Set(this.wholes().filter((w) => w.files.some((k) => [...k.answers.values()].some((a) => [...a.ops.values()].some((d) => d.made === doc)))).map((w) => w.id)); }
  /** Where the documents it is about are, or were. */
  pathsOf(id: string): string[] { const k = this.get(id), place = this.place(k.part)!; return [...k.ops.values()].flatMap((o) => [o.path, ...(o.do === "move" ? [o.to] : []), ...("doc" in o ? [place.docs.get(o.doc)?.path ?? o.path] : [])]); }

  async make(part: string, by: string, agent: boolean, say: string, ops: Op[]): Promise<string> {
    return this.run(async () => {
      const place = this.place(part);
      if (!place || !ops.length || ops.length > OPS) throw new Error("That can't be suggested.");
      // Each part goes where its document is. A file that is new goes where the folder is that it will be in.
      const by_ = new Map<string, Op[]>(), nearest = (dir: string): string => (!dir || place.knows(dir) ? dir : nearest(dirOf(dir)));
      for (const o of ops) { const at = o.do === "create" ? nearest(homeOf(o.path)) : homeOf(place.docs.get(o.doc)?.path ?? o.path); (by_.get(at) ?? by_.set(at, []).get(at)!).push(o); }
      const set = by_.size > 1 ? await sha256(enc.encode(crypto.randomUUID())) : "", when = Date.now(), files: { k: Kept; bytes: Uint8Array }[] = [];
      let first = 0;
      for (const [at, own] of by_) {
        const p = sound({ format: FORMAT, by, agent, device: this.device, from: this.deviceId, at: when, salt: crypto.randomUUID(), say, ops: own, ...(set ? { set: { id: set, first, of: ops.length } } : {}) });
        if (!p) throw new Error("That can't be suggested.");
        const bytes = enc.encode(JSON.stringify(p));
        if (bytes.length > LARGEST) throw new Error("That is too much for one suggestion.");
        files.push({ k: { id: await sha256(bytes), part, at, p, answers: new Map() }, bytes });
        first += own.length;
      }
      if (this.list().filter((l) => l.part === part).length >= MOST_OPEN) throw new Error(`${MOST_OPEN} suggestions are waiting already. Somebody has to look at those first.`);
      const done: Kept[] = [];
      try { for (const { k, bytes } of files) { await place.disk.notes.write(`${DIR}/${k.id}.json`, bytes, k.at); done.push(k); } }
      catch (e) { for (const k of done) await place.disk.notes.remove(`${DIR}/${k.id}.json`, k.at).catch(() => {}); throw e; } // all of it or nothing
      for (const { k } of files) { this.all.set(k.id, k); place.drawers.add(k.at); }
      this.changed();
      return set || files[0]!.k.id;
    });
  }

  /**
   * The document it is about, or nothing if that isn't certain. Another computer may know a file by another id, and a
   * file of that name may be a new one. Where the two disagree, only the contents can tell.
   */
  private async find(k: Whole, o: Extract<Op, { doc: string }>): Promise<Doc | undefined> {
    const place = this.place(k.part)!, byId = place.docs.get(o.doc), byPath = place.at(o.path);
    if (byId && (byId === byPath || k.p.from === this.deviceId)) return byId;
    const hash = o.do === "edit" ? o.base : o.hash;
    for (const d of [byId, byPath]) if (d && hash && !(o.do === "move" && o.size !== undefined && d.size !== o.size) && (d.hash || (await place.read(d.id).then(({ bytes }) => sha256(bytes), () => ""))) === hash) return d;
    return undefined;
  }
  private taken(k: Whole, path: string, but: Set<string>): boolean { const d = this.place(k.part)!.at(path, true); return !!d && !but.has(d.id); }

  /** One suggestion as it stands now, worked out from the documents and not from what its author says about it. */
  async show(id: string): Promise<{ say: string; by: string; device: string; at: number; hidden: number; ops: Shown[] }> {
    const k = this.get(id), found = new Map<number, Doc>(), ops: Shown[] = [];
    for (const [n, o] of k.ops) { const d = "doc" in o ? await this.find(k, o) : undefined; if (d) found.set(n, d); }
    const leaving = new Set([...k.ops].flatMap(([n, o]) => (o.do === "move" && !this.saidOf(k, n) ? [found.get(n)?.id ?? ""] : [])));
    for (const [n, o] of k.ops) {
      const said = this.saidOf(k, n), d = found.get(n), path = d?.path ?? o.path, one = { n, do: o.do, title: titleOf(path), path, ...(d ? { doc: d.id } : {}) };
      if (o.do === "edit") {
        const lines = o.edits.flatMap(([f, p]) => linesOf(f, p));
        if (said) { ops.push({ ...one, state: said, lines }); continue; }
        const now = d && (await this.text(k.part, d).catch(() => null));
        if (!d || !now) { ops.push({ ...one, state: "misfit", why: d ? "The document can’t be read right now." : this.lost(k, o), lines }); continue; }
        const next = fit(now.text, o.edits);
        ops.push(now.hash === o.after || inAlready(now.text, o.edits) ? { ...one, state: "already", lines } : next === null ? { ...one, state: "misfit", why: "The passage has changed since.", lines } : { ...one, state: now.hash === o.base ? "ready" : "changed", lines: around(linesOf(now.text, next)), ...(now.hash !== o.base && fit(next, o.edits) !== null ? { unsure: true } : {}) });
      } else if (o.do === "move") {
        const lines = [`${said ? o.path : path}  →  ${o.to}`];
        ops.push({ ...one, lines, ...(said ? { state: said } : !d ? { state: "misfit" as const, why: this.lost(k, o) } : d.path === o.to ? { state: "already" as const } : this.taken(k, o.to, leaving) ? { state: "misfit" as const, why: "Another file has that name now." } : { state: d.path === o.path ? "ready" as const : "changed" as const }) });
      } else {
        const lines = o.text.split("\n").map((l) => `+ ${l}`);
        ops.push({ ...one, lines, ...(said ? { state: said } : this.taken(k, o.path, new Set()) ? { state: "misfit" as const, why: "A file of that name is there now." } : { state: "ready" as const }) });
      }
    }
    return { say: k.p.say, by: k.p.by, device: k.p.device === this.device ? "" : k.p.device, at: k.p.at, hidden: k.of - k.ops.size, ops };
  }
  private lost(k: Whole, o: Extract<Op, { doc: string }>): string { const place = this.place(k.part)!; return place.docs.has(o.doc) || place.at(o.path) ? "The file of that name isn’t the one that was meant, or it has changed since." : "The document isn’t on this wall."; }
  private async text(part: string, d: Doc) { const { bytes, stamp } = await this.place(part)!.read(d.id), f = readText(bytes); return { ...f, stamp, hash: await sha256(bytes) }; }

  /**
   * Yes to all of it, or to the parts in `which`. What no longer fits stays open, and `left` says why. With `sure`, so
   * does what might be in there already.
   */
  accept(id: string, which?: number[], sure = false): Promise<{ p: Proposal; did: Map<number, Did>; left: { n: number; why: string }[] }> {
    return this.run(async () => {
      const k = this.get(id), place = this.place(k.part)!, want = this.openOf(k).filter((n) => !which || which.includes(n)), did = new Map<number, Did>(), left: { n: number; why: string }[] = [], moves: { n: number; id: string; from: string; path: string }[] = [];
      for (const n of want) {
        const o = k.ops.get(n)!, no = (why: string) => void left.push({ n, why });
        try {
          if (o.do === "create") {
            if (this.taken(k, o.path, new Set())) { no(`There is a file called ${baseOf(o.path)} already.`); continue; }
            const d = await this.hub.create(o.path, enc.encode(o.text), null, k.part); did.set(n, { made: d.id, to: d.path }); continue;
          }
          const d = await this.find(k, o);
          if (!d) { no(this.lost(k, o)); continue; }
          if (o.do === "move") { if (d.path === o.to) did.set(n, { doc: d.id }); else moves.push({ n, id: d.id, from: d.path, path: o.to }); continue; }
          let why = "", there = false;
          // Worked out again from what the file holds in that very moment, whoever has saved it in between.
          const done = await this.hub.change(d.id, (bytes, hash) => {
            const f = readText(bytes), next = fit(f.text, o.edits);
            why = ""; there = hash === o.after || inAlready(f.text, o.edits);
            if (there) return null;
            if (next === null) why = `The passage in ${baseOf(d.path)} has changed since.`;
            else if (sure && hash !== o.base && fit(next, o.edits) !== null) why = `${baseOf(d.path)} has changed since, so have a look at this one yourself.`;
            return why ? null : f.encode(next!);
          });
          if (why) no(why); else did.set(n, there || !done ? { doc: d.id } : { doc: d.id, ...done });
        } catch (e) { no(e instanceof Error ? e.message : String(e)); }
      }
      if (moves.length) {
        // Each name has to be free by the time it is needed, so the ones that free a name go first.
        const at = new Map(moves.map((m) => [m.id, m.from])), free: typeof moves = [], leaving = new Set<string>();
        for (const m of inTurn(moves, (i) => at.get(i))) {
          const why = this.taken(k, m.path, new Set([...leaving, m.id])) ? `Another file is called ${baseOf(m.path)} now.` : cleanPath(m.path, (dir) => place.knows(dir)) !== m.path ? `${baseOf(m.path)} can’t be a name here.` : "";
          if (why) left.push({ n: m.n, why }); else { free.push(m); leaving.add(m.id); }
        }
        await this.hub.patch(free.map((m) => ({ id: m.id, path: m.path })), []);
        for (const m of free) { const to = place.docs.get(m.id)?.path ?? m.from; if (to === m.from) left.push({ n: m.n, why: `${baseOf(m.from)} couldn’t be moved.` }); else did.set(m.n, { doc: m.id, from: m.from, to }); }
      }
      // The files have changed, whether or not this can be written down. Without it, they show as "already" the next time.
      if (did.size) await this.write(k, "yes", did).catch(() => {});
      return { p: k.p, did, left };
    });
  }
  /** No to all of it, or to the parts in `which`. */
  decline(id: string, which?: number[]): Promise<void> { return this.run(async () => { const k = this.get(id), ops = this.openOf(k).filter((n) => !which || which.includes(n)); if (ops.length) await this.write(k, "no", new Map(ops.map((n) => [n, {}]))); }); }
  /** Taken back again. The files are as they were, and this says so to everyone. */
  undone(id: string, which: number[]): Promise<void> { return this.run(async () => { const k = this.get(id), ops = which.filter((n) => this.saidOf(k, n) === "yes"); if (ops.length) await this.write(k, "undone", new Map(ops.map((n) => [n, {}])), true); }); }

  private async write(w: Whole, said: Said, all: Map<number, Did>, back = false): Promise<void> {
    for (const k of w.files) { const ops = new Map([...all].filter(([n]) => this.fileOf(w, n) === k).map(([n, d]) => [n - firstOf(k), d])); if (ops.size) await this.answer(k, said, ops, back ? [...k.answers].flatMap(([name, a]) => (a.said === "yes" && [...ops.keys()].some((n) => a.ops.has(n)) ? [name] : [])) : []); }
  }
  private async answer(k: Kept, said: Said, ops: Map<number, Did>, takes: string[]): Promise<void> {
    const at = Math.max(Date.now(), ...[...k.answers.values()].map((a) => a.at + 1)), name = `${k.id}~${said}~${at.toString(36)}~${this.deviceId}.json`;
    k.answers.set(name, { said, at, device: this.device, ops, takes });
    this.changed();
    await this.place(k.part)!.disk.notes.write(`${DIR}/${name}`, enc.encode(JSON.stringify({ format: FORMAT, device: this.device, ...(takes.length ? { takes } : {}), ops: Object.fromEntries(ops) })), k.at);
  }
}

const lastOf = (k: Whole): Pick<Listed, "last"> => { let last: Answer | undefined; for (const f of k.files) for (const a of f.answers.values()) if (!last || a.at > last.at) last = a; return last ? { last: { at: last.at, device: last.device } } : {}; };
/** The same edit twice would say the same thing twice: "salt" to "sea salt" also fits a text that has it already. */
const inAlready = (text: string, edits: Edit[]): boolean => edits.every(([find, put, n]) => put !== find && put.includes(find) && times(text, put) === n);
/** Only the lines that change, each with the one before and after it that has words. */
function around(lines: string[]): string[] {
  const keep = new Set<number>(), stays = (i: number) => lines[i]!.startsWith("  ");
  lines.forEach((_, i) => { if (stays(i)) return; keep.add(i); for (const by of [-1, 1]) { let j = i + by; while (j >= 0 && j < lines.length && stays(j) && !lines[j]!.trim() && Math.abs(j - i) < 3) { keep.add(j); j += by; } if (j >= 0 && j < lines.length) keep.add(j); } });
  const out: string[] = [];
  let last = -1;
  for (const i of [...keep].sort((a, b) => a - b)) { if (last >= 0 && i > last + 1) out.push("  …"); out.push(lines[i]!); last = i; }
  return out;
}
/** What goes and what comes, line by line, with the lines that stay left plain. */
export function linesOf(was: string, is: string): string[] {
  const a = was.split("\n"), b = is ? is.split("\n") : [], spans = differ(a, b);
  if (!spans) return [...a.map((l) => `- ${l}`), ...b.map((l) => `+ ${l}`)];
  const out: string[] = [];
  let at = 0;
  for (const [a0, a1, b0, b1] of spans) { for (const l of a.slice(at, a0)) out.push(`  ${l}`); for (const l of a.slice(a0, a1)) out.push(`- ${l}`); for (const l of b.slice(b0, b1)) out.push(`+ ${l}`); at = a1; }
  for (const l of a.slice(at)) out.push(`  ${l}`);
  return out;
}
