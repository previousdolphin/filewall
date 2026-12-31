// What agents on this computer can do with the wall. Off until the person turns it on. The person says which folders,
// and whether agents may only look, have to ask each time, or may change files. Everything is written down and can be
// taken back, and nothing can be deleted.
import { boxOf, CLOSED, isShut, likeOf, SETS, toBox, toSet } from "../shared/things.ts";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { sha256 } from "../shared/disk.ts";
import type { Hub } from "../shared/hub.ts";
import { insights, sameFiles } from "../shared/insights.ts";
import { baseOf, canEdit, cleanPath, dirOf, extOf, kindOf, titleOf } from "../shared/paths.ts";
import { inTurn } from "../shared/place.ts";
import type { Did, Listed, Op, Proposals } from "../shared/proposals.ts";
import { type Answer, byName, everywhere, type Left, Names, parse, worth } from "../shared/find.ts";
import { holds } from "../shared/rules.ts";
import { addTo, byFolder, keyIn, makeView, MOST_LINES, readView, VIEW } from "../shared/views.ts";
import { shapeGuide, wrongShape } from "../shared/shape.ts";
import { readText } from "../shared/text.ts";
import { type Level, toolNamed } from "../shared/tools.ts";
import type { Doc } from "../shared/types.ts";
import { type FromBridge, keyFile, meeting, type ToBridge } from "./bridge.ts";
import { swap } from "./own.ts";

export interface Allowed { on: boolean; level: Level; /** Paths that begin with the id of a storage. Empty means everything on the wall. */ folders: string[] }
interface Wrote { id: string; before: string; after: string }
interface Undo { moves?: { id: string; from: string; to: string }[]; wrote?: Wrote | Wrote[]; made?: string | string[] }
export interface Entry { n: number; at: number; by: string; say: string; undo?: Undo; undone?: boolean; /** The suggestion it came from, and which parts of it. */ from?: { id: string; ops: number[] } }
/** What became of a suggestion that was accepted. */
interface Carried { change: number; did: Map<number, Did>; left: { n: number; why: string }[] }
export interface AgentsNow extends Allowed { here: string[]; log: { n: number; at: number; by: string; say: string; can: boolean; undone: boolean }[]; areas: { path: string; name: string }[] }

export interface Around {
  data: string;
  hub(): Hub | null;
  /** Where suggestions are kept until somebody answers. */
  proposals(): Proposals | null;
  find(q: string, parts: Left[]): Answer[] | Promise<Answer[]>;
  /** The words of a document that was read before. */
  words(id: string): string | undefined;
  /** Word files as clean text, by the reader in Blood. */
  word(bytes: Uint8Array): string | null;
  /** Asks the window, which knows what the person sees. */
  ask(what: "save" | "where" | "show" | "free" | "group" | "layout" | "shape" | "puzzle" | "dress" | "look" | "allow", by: string, data: unknown, ms?: number): Promise<unknown>;
  changed(): void;
  /** An agent has changed something, and the person should hear of it. */
  did(by: string, say: string, n: number, can: boolean): void;
}
type Args = Record<string, unknown>;
class No extends Error {}
const ASIDE = "Set aside", PART = 60_000, MOST = 500;
/** How long an agent waits for an answer. After that its suggestion stays, and it can go on with something else. */
const PATIENCE = 25_000;

export class Agents {
  allowed: Allowed;
  private o: Around;
  private server: Server | null = null;
  private here = new Map<Socket, string>();
  private log: Entry[] = [];
  private names = new Names();
  private key = "";

  constructor(o: Around, allowed: Partial<Allowed> | undefined) {
    this.o = o;
    this.allowed = { on: allowed?.on === true, level: allowed?.level === 1 || allowed?.level === 2 ? allowed.level : 0, folders: Array.isArray(allowed?.folders) ? allowed.folders.map(String) : [] };
    try { this.log = (JSON.parse(readFileSync(this.logFile, "utf8")) as Entry[]).slice(-MOST); } catch { /* the first time */ }
  }
  private get logFile() { return path.join(this.o.data, "agents.json"); }

  now(): AgentsNow {
    const hub = this.o.hub(), areas = new Map<string, string>();
    for (const p of hub?.places ?? []) { areas.set(`${p.id}/`, p.name); for (const d of p.docs.values()) if (!d.gone && d.path.includes("/")) { const top = d.path.slice(0, d.path.indexOf("/")); areas.set(`${p.id}/${top}/`, `${p.name}/${top}`); } }
    return { ...this.allowed, here: [...new Set(this.here.values())], log: this.log.slice(-60).reverse().map((e) => ({ n: e.n, at: e.at, by: e.by, say: e.say, can: !!e.undo && !e.undone, undone: !!e.undone })), areas: [...areas].map(([p, name]) => ({ path: p, name })).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 300) };
  }
  async set(to: Partial<Allowed>): Promise<void> {
    if (typeof to.on === "boolean") this.allowed.on = to.on;
    if (to.level === 0 || to.level === 1 || to.level === 2) this.allowed.level = to.level;
    if (Array.isArray(to.folders)) this.allowed.folders = to.folders.map(String).slice(0, 300);
    if (this.allowed.on) await this.start(); else this.stop();
    for (const s of this.here.keys()) this.tell(s, { level: this.allowed.level });
    this.o.changed();
  }

  // ── Coming in ─────────────────────────────────────────────────────────────

  async start(): Promise<void> {
    if (this.server || !this.allowed.on) return;
    const at = meeting(this.o.data), server = (this.server = createServer((s) => this.meet(s)));
    this.key = randomBytes(32).toString("hex");
    if (process.platform !== "win32") rmSync(at, { force: true });
    writeFileSync(keyFile(this.o.data), this.key, { mode: 0o600 }); chmodSync(keyFile(this.o.data), 0o600);
    await new Promise<void>((ok, no) => { server.once("error", no); server.listen(at, ok); });
    if (process.platform !== "win32") chmodSync(at, 0o600);
  }
  stop(): void { for (const s of this.here.keys()) s.destroy(); this.here.clear(); this.server?.close(); this.server = null; if (process.platform !== "win32") rmSync(meeting(this.o.data), { force: true }); rmSync(keyFile(this.o.data), { force: true }); }
  private tell(s: Socket, m: ToBridge) { if (!s.destroyed) s.write(`${JSON.stringify(m)}\n`); }

  private meet(s: Socket): void {
    s.setEncoding("utf8");
    const dropped = new Set<number>(), late = setTimeout(() => { if (!this.here.has(s)) s.destroy(); }, 5000);
    s.on("error", () => {}).on("close", () => { clearTimeout(late); if (this.here.delete(s)) this.o.changed(); });
    createInterface({ input: s }).on("error", () => {}).on("line", (line) => {
      let m: FromBridge;
      try { m = JSON.parse(line) as FromBridge; } catch { s.destroy(); return; }
      if ("hello" in m) {
        const a = Buffer.from(String(m.key)), b = Buffer.from(this.key);
        if (a.length !== b.length || !timingSafeEqual(a, b)) { s.destroy(); return; }
        this.here.set(s, String(m.hello).slice(0, 40)); this.tell(s, { level: this.allowed.level }); this.o.changed();
      } else if (!this.here.has(s)) s.destroy();
      else if ("by" in m) { this.here.set(s, String(m.by).slice(0, 40)); this.o.changed(); }
      else if ("cancel" in m) dropped.add(m.cancel);
      else { const { call, tool, args } = m; void this.call(this.here.get(s)!, tool, args).then((r) => { if (!dropped.delete(call)) this.tell(s, { call, ...r }); }); }
    });
  }

  /** One call. Whatever goes wrong comes back as words that help. */
  async call(by: string, name: string, args: Args): Promise<{ good: boolean; text: string }> {
    try {
      const t = toolNamed(name);
      if (!t || !Object.hasOwn(this.tools, name)) throw new No("There is no such tool.");
      if (!this.allowed.on) throw new No("The person has turned agents off.");
      if (t.level > this.allowed.level) throw new No("The person lets agents look, but not change anything. They can allow it in FileWall, under Agents.");
      if (!this.o.hub()?.places.length) throw new No("No wall is open in FileWall.");
      const r = await this.tools[name]!(args, by);
      return { good: true, text: typeof r === "string" ? r : JSON.stringify(r) };
    } catch (e) { return { good: false, text: e instanceof Error ? e.message : String(e) }; }
  }

  // ── What they may see ─────────────────────────────────────────────────────

  private hub(): Hub { return this.o.hub()!; }
  private inside(part: string, p: string): boolean { return !this.allowed.folders.length || this.allowed.folders.some((f) => `${part}/${p}`.startsWith(f)); }
  private docs(): Doc[] { return this.hub().places.flatMap((p) => p.live().filter((d) => this.inside(p.id, d.path)).map((d) => ({ ...d, part: p.id }))); }
  private doc(id: unknown): Doc { const p = typeof id === "string" ? this.hub().of(id) : undefined, d = p?.docs.get(id as string); if (!p || !d || d.gone || !this.inside(p.id, d.path)) throw new No(`There is no document with the id ${String(id).slice(0, 60)}. Take ids from search or list_folder.`); return { ...d, part: p.id }; }
  /** The storages in which an agent may see anything at all. */
  private places() { return this.hub().places.filter((p) => !this.allowed.folders.length || this.allowed.folders.some((f) => f.startsWith(`${p.id}/`))); }
  /** Whether everything a change was about lies where an agent may look. */
  private mine(e: Entry): boolean {
    const u = e.undo!, within = (id: string, more: string[] = []) => { const p = this.hub().of(id), d = p?.docs.get(id); return !!p && !!d && [d.path, ...more].every((q) => this.inside(p.id, q)); };
    return !this.allowed.folders.length || ((u.moves ?? []).every((m) => within(m.id, [m.from, m.to])) && [u.wrote ?? []].flat().every((w) => within(w.id)) && [u.made ?? []].flat().every((id) => within(id)));
  }
  private nameOf(part: string): string { return this.hub().held.get(part)!.place.name; }
  private pathOf(d: Doc): string { return `${this.nameOf(d.part!)}/${d.path}`; }
  private short = (d: Doc) => ({ id: d.id, title: titleOf(d.path), path: this.pathOf(d), changed: d.at ? new Date(d.at).toISOString().slice(0, 10) : undefined });
  /** "Storage/Folder/Name.md" as a storage and a path in it. */
  private place(full: unknown): { part: string; path: string } {
    const s = String(full).trim().replace(/^\/+/, ""), all = this.places(), p = all.filter((q) => s === q.name || s.startsWith(`${q.name}/`)).sort((a, b) => b.name.length - a.name.length)[0] ?? (all.length === 1 ? all[0] : undefined);
    if (!p) throw new No(`Begin with the name of a storage: ${all.map((q) => q.name).join(", ")}.`);
    const rel = s === p.name ? "" : s.startsWith(`${p.name}/`) ? s.slice(p.name.length + 1) : s;
    if (rel.split("/").some((q) => q === ".." || q.startsWith("."))) throw new No("A path can't leave its storage or lead to hidden files.");
    return { part: p.id, path: rel };
  }
  private target(full: unknown): { part: string; path: string } {
    const t = this.place(full);
    if (!t.path) throw new No("The name of the file is missing.");
    // Folders that are there keep their names, whatever is in them.
    const dirs = new Set(this.docs().filter((d) => d.part === t.part).flatMap((d) => { const out = []; for (let q = dirOf(d.path); q; q = dirOf(q)) out.push(q); return out; }));
    t.path = cleanPath(t.path, (dir) => dirs.has(dir));
    if (!this.inside(t.part, t.path)) throw new No("That folder isn't one the person has given to agents.");
    return t;
  }
  /** A shared view, as the list of the documents in it. Those that the person or the agent can't open are only counted. */
  private async view(d: Doc): Promise<unknown> {
    const v = readView((await this.hub().read(d.id)).bytes);
    if (!v) throw new No("That file isn't a view that can be read here.");
    const lines = [...v.docs.values()].filter((l) => !l.gone), ids = new Set(lines.map((l) => l.id)), keys = new Set(lines.map((l) => l.key)), all = this.docs().filter((q) => ids.has(q.id) || keys.has(keyIn(v.id, d, q)) || (v.rule && q.part === d.part && kindOf(q.path) !== "view" && holds({ when: v.rule }, q.path)));
    return { id: d.id, view: titleOf(d.path), by: v.by, note: v.note, ...(v.rule ? { fills_itself_with: v.rule } : { closed: Math.max(0, lines.length - all.length) }), documents: all.slice(0, 1000).map((q) => this.short(q)), ...(all.length > 1000 ? { more: all.length - 1000 } : {}), url: this.url(d) };
  }
  private taken(part: string, p: string, but?: string): boolean { const d = this.hub().held.get(part)!.place.at(p, true); return !!d && d.id !== but; }

  // ── Changing ──────────────────────────────────────────────────────────────

  /** With "ask first" the person sees what is about to happen and says yes or no. */
  private async may(by: string, title: string, lines: string[]): Promise<void> {
    if (this.allowed.level >= 2) return;
    const said = await this.o.ask("allow", by, { title, lines: lines.slice(0, 200) }, 110_000).catch(() => null);
    if (said === true) return;
    throw new No(said === false ? "The person said no. Ask them what they would like instead." : "The person hasn't answered yet. Tell them that FileWall is asking, then try again.");
  }

  // ── Suggestions ───────────────────────────────────────────────────────────

  /** Somebody answered in the list, while the agent was still waiting. */
  private asking = new Map<string, (v: Carried | false) => void>();
  /**
   * With "ask first", what an agent wants to do to files is written down before the person is asked. If they answer
   * later, or on another computer, it is still there. Null means: go ahead, it is allowed.
   */
  private async suggest(by: string, part: string, title: string, ops: Op[], lines: string[]): Promise<Carried | { waiting: string; say: string } | null> {
    const all = this.o.proposals();
    if (this.allowed.level >= 2) return null;
    let id = "";
    try { id = (await all?.make(part, by, true, title, ops)) ?? ""; } catch (e) { if (/waiting already/.test(String(e))) throw new No((e as Error).message); }
    // A storage that can't be written to can't keep a suggestion either. Then the question is all there is.
    if (!id) { await this.may(by, title, lines); return null; }
    const told = new Promise<Carried | false>((ok) => this.asking.set(id, ok)), said = await Promise.race([this.o.ask("allow", by, { title, lines: lines.slice(0, 200), id }, PATIENCE).then((v) => (typeof v === "boolean" ? v : null), () => null), told]).finally(() => this.asking.delete(id));
    if (said === false) { await all!.decline(id).catch(() => {}); throw new No("The person said no. Ask them what they would like instead."); }
    if (said === null) return { waiting: id.slice(0, 8), say: "Nothing has changed yet. The person hasn't answered, so your suggestion waits in FileWall, under Agents. They can accept it whenever they like. Go on with something else, and call suggestions later to see what became of it." };
    return said === true ? this.carry(id) : said;
  }
  /** What somebody is typing at this moment goes into its file first, or it would end up in a copy. */
  private async settle(): Promise<void> { if ((await this.o.ask("save", "", null, 10_000).catch(() => true)) === false) throw new No("What is being written on the wall can't be saved right now, so nothing else was changed. Try again in a moment."); }
  /** Does what was suggested, as far as it still fits, and writes it down so that it can be taken back. */
  private async carry(id: string, which?: number[], sure = false): Promise<Carried> {
    await this.settle();
    const { p, did, left } = await this.o.proposals()!.accept(id, which, sure), moves: NonNullable<Undo["moves"]> = [], wrote: Wrote[] = [], made: string[] = [];
    for (const d of did.values()) { if (d.made) made.push(d.made); else if (d.doc && d.before && d.after) wrote.push({ id: d.doc, before: d.before, after: d.after }); else if (d.doc && d.from && d.to) moves.push({ id: d.doc, from: d.from, to: d.to }); }
    if (!did.size) return { change: 0, did, left };
    const undo: Undo = { ...(moves.length ? { moves } : {}), ...(wrote.length ? { wrote } : {}), ...(made.length ? { made } : {}) };
    return { change: this.note(p.by, toldAs(p.ops.filter((_, n) => did.has(n)), p.say), Object.keys(undo).length ? undo : undefined, { id, ops: [...did.keys()] }), did, left };
  }
  /** The person answers in the list. */
  async answer(id: string, yes: boolean, which?: number[], sure = false): Promise<string> {
    const all = this.o.proposals();
    if (!all) throw new No("No wall is open in FileWall.");
    const told = this.asking.get(id);
    if (!yes) { await all.decline(id, which); if (!which) told?.(false); return ""; }
    const r = await this.carry(id, which, sure);
    if (!which && r.did.size) told?.(r);
    if (!r.did.size && r.left.length) throw new No(r.left[0]!.why);
    return r.left.length ? `${r.did.size} of ${r.did.size + r.left.length} done. ${r.left[0]!.why} What is left stays in the list.` : "";
  }
  private note(by: string, say: string, undo?: Undo, from?: Entry["from"]): number {
    const n = (this.log.at(-1)?.n ?? 0) + 1;
    this.log = [...this.log, { n, at: Date.now(), by, say, undo, from }].slice(-MOST);
    void this.save(); this.o.changed();
    if (by !== "You") this.o.did(by, say, n, !!undo);
    return n;
  }
  private saving: Promise<void> = Promise.resolve();
  /** Settles when everything is written down. */
  saved(): Promise<void> { return this.saving.catch(() => {}); }
  private save(): Promise<void> { return (this.saving = this.saving.catch(() => {}).then(async () => { await swap(this.logFile, JSON.stringify(this.log)); })); }

  /** Each storage keeps the suggestions about its own files, so there is one for each. */
  private async suggestMoves(by: string, title: string, moves: { d: Doc; to: { part: string; path: string } }[]): Promise<unknown> {
    if (this.allowed.level >= 2) return null;
    const parts = [...new Set(moves.map((m) => m.d.part!))], all: Record<string, unknown>[] = [];
    for (const part of parts) {
      const mine = moves.filter((m) => m.d.part === part), got = await this.suggest(by, part, title, mine.map(({ d, to }) => ({ do: "move", doc: d.id, path: d.path, to: to.path, size: d.size, hash: d.hash })), mine.map(({ d, to }) => (to.path.startsWith(`${ASIDE}/`) ? d.path : `${d.path}  →  ${to.path}`)));
      if (!got) all.push(await this.move(by, mine, title[0]!.toUpperCase() + title.slice(1)));
      else if ("waiting" in got) all.push(got);
      else if (!got.did.size) throw new No(got.left[0]?.why ?? "Nothing was moved. The storage didn't allow it.");
      else all.push({ done: got.did.size, change: got.change, ...(got.left.length ? { not_moved: got.left.map((l) => l.why) } : {}) });
    }
    return all.length === 1 ? all[0] : { storages: all };
  }
  private async move(by: string, moves: { d: Doc; to: { part: string; path: string } }[], say: string): Promise<{ done: number; change: number }> {
    await this.hub().patch(moves.map(({ d, to }) => ({ id: d.id, path: to.path })), []);
    // Where they really are now. A storage may have had a reason to choose another name.
    const did = moves.map(({ d }) => ({ id: d.id, from: d.path, to: this.hub().of(d.id)?.docs.get(d.id)?.path ?? d.path })).filter((m) => m.from !== m.to);
    if (!did.length) throw new No("Nothing was moved. The storage didn't allow it.");
    return { done: did.length, change: this.note(by, say, { moves: did }) };
  }

  /** Takes a change back, if nothing has happened to those files since. */
  async undo(n?: number, by = "You"): Promise<string> {
    const e = n === undefined ? this.log.findLast((q) => q.undo && !q.undone) : this.log.find((q) => q.n === n);
    if (!e?.undo) throw new No(n === undefined ? "There is nothing to undo." : `Change ${n} can't be undone.`);
    if (e.undone) throw new No(`Change ${e.n} was undone before.`);
    const hub = this.hub(), { moves, wrote, made } = e.undo, live = (id: string) => { const d = hub.of(id)?.docs.get(id); return d && !d.gone ? d : undefined; };
    if (moves) {
      // A name that another of them is about to give back counts as free.
      const there = moves.filter((m) => live(m.id)?.path === m.to), leaving = new Set(there.map((m) => m.id)), back = there.filter((m) => { const d = hub.of(m.id)!.at(m.from, true); return !d || leaving.has(d.id); });
      if (!back.length) throw new No("Those files have been moved again since, or something else is in their place.");
      await hub.patch(back.map((m) => ({ id: m.id, path: m.from })), []);
    }
    const texts = [wrote ?? []].flat(), wrong: string[] = [];
    for (const t of texts) {
      if (!live(t.id)) { wrong.push("It isn't on the wall any more."); continue; }
      const { bytes, stamp } = await hub.read(t.id);
      if ((await sha256(bytes)) !== t.after) { wrong.push("Someone has written in it since. Earlier versions, in the menu of the document, has the old text."); continue; }
      await hub.write(t.id, await hub.readVersion(t.id, t.before), stamp);
    }
    // Even what an agent made is only set aside. Someone may have written in it.
    const files = [made ?? []].flat();
    for (const id of files) { const d = live(id); if (!d) wrong.push("It isn't on the wall any more."); else await hub.patch([{ id, path: aside(d.path) }], []); }
    if (wrong.length && wrong.length === texts.length + files.length && !moves) throw new No(wrong[0]!);
    e.undone = true;
    if (e.from) await this.o.proposals()?.undone(e.from.id, e.from.ops).catch(() => {});
    this.note(by, `Undid: ${e.say}`);
    return `Undone: ${e.say}`;
  }

  // ── The tools ─────────────────────────────────────────────────────────────

  private tools: Record<string, (a: Args, by: string) => Promise<unknown>> = {
    overview: async () => {
      const docs = this.docs(), kinds: Record<string, number> = {}, folders = new Map<string, number>();
      for (const d of docs) { const k = extOf(d.path) || "other"; kinds[k] = (kinds[k] ?? 0) + 1; for (let q = dirOf(this.pathOf(d)); q; q = dirOf(q)) if (q.split("/").length <= 3) folders.set(q, (folders.get(q) ?? 0) + 1); }
      return { storages: this.hub().parts().filter((p) => this.places().some((q) => q.id === p.id)).map((p) => ({ name: p.name, documents: docs.filter((d) => d.part === p.id).length, state: p.state })), documents: docs.length, kinds, folders: [...folders].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([p, n]) => ({ path: p, documents: n })), worth_a_look: insights(docs, []).map((i) => ({ what: i.title, about: i.about, documents: i.ids.length, for_example: i.ids.slice(0, 5).map((id) => this.pathOf(docs.find((d) => d.id === id)!)) })), newest: [...docs].sort((a, b) => b.at - a.at).slice(0, 12).map(this.short), you_may: ["look", "suggest changes, and the person is asked each time", "change files"][this.allowed.level] };
    },
    list_folder: async (a) => {
      const docs = this.docs(), from = Math.max(0, Math.floor(Number(a.from) || 0));
      if (!a.folder) return { folders: [...new Set(docs.map((d) => this.nameOf(d.part!)))] };
      const { part, path: dir } = this.place(a.folder), inside = docs.filter((d) => d.part === part && (!dir || d.path.startsWith(`${dir}/`)));
      if (!inside.length) throw new No("There is nothing in that folder, or no such folder.");
      const rest = inside.map((d) => ({ d, rel: dir ? d.path.slice(dir.length + 1) : d.path })), own = rest.filter((q) => !q.rel.includes("/")).map((q) => q.d).sort((x, y) => x.path.localeCompare(y.path, undefined, { numeric: true }));
      return { folders: from ? [] : [...new Set(rest.filter((q) => q.rel.includes("/")).map((q) => q.rel.slice(0, q.rel.indexOf("/"))))].sort(), documents: own.slice(from, from + 200).map(this.short), ...(own.length > from + 200 ? { go_on_from: from + 200 } : {}) };
    },
    search: async (a) => {
      const text = String(a.query).trim(), q = parse(text), docs = this.docs(), byId = new Map(docs.map((d) => [d.id, d]));
      if (!text) throw new No("What should it look for?");
      if (q.wrong) throw new No(q.wrong);
      if (!q.any.length && !q.not.length && !q.sieved) throw new No("There is nothing in that to look for.");
      const by = byName(q, docs.map((d) => ({ id: d.id, name: this.names.of(d.id, this.pathOf(d)), at: d.at }))), { found, no, share } = await everywhere(by, (t, parts) => this.o.find(t, parts));
      const ids = [...new Set([...by.all, ...found.keys()])].filter((id) => byId.has(id) && !no.has(id)), how = new Map(ids.map((id) => [id, worth(by.all.has(id) && !!q.any.length, found.get(id))])), top = ids.sort((x, y) => how.get(y)! - how.get(x)! || byId.get(y)!.at - byId.get(x)!.at).slice(0, 40);
      return { results: top.map((id) => { const d = byId.get(id)!, bit = found.get(id)?.bit; return { id, title: titleOf(d.path), url: this.url(d), path: this.pathOf(d), ...(bit ? { text: bit } : {}) }; }), ...(ids.length > 40 ? { more: ids.length - 40 } : {}), ...(share !== null ? { note: `Only about ${share} percent could be looked through in time. A longer piece of plain text in the pattern makes it faster.` } : {}) };
    },
    fetch: async (a) => {
      const d = this.doc(a.id);
      if (kindOf(d.path) === "view") return this.view(d);
      const text = await this.text(d), from = Math.max(0, Math.floor(Number(a.from) || 0)), part = text.slice(from, from + PART);
      return { id: d.id, title: titleOf(d.path), text: part || "FileWall has no text for this file. It may be a picture, a recording or a scan.", url: this.url(d), metadata: { path: this.pathOf(d), kind: extOf(d.path), size: d.size, changed: d.at ? new Date(d.at).toISOString() : null, letters: text.length, ...(text.length > from + PART ? { go_on_from: from + PART } : {}) } };
    },
    looking_at: async (_, by) => {
      const w = (await this.o.ask("where", by, null)) as { seen: string[]; selected: string[]; open: string | null }, name = (ids: string[]) => ids.flatMap((id) => { try { return [this.short(this.doc(id))]; } catch { return []; } });
      return { in: name(w.open ? [w.open] : [])[0] ?? null, selected: name(w.selected.slice(0, 100)), on_screen: name(w.seen.slice(0, 60)) };
    },
    show: async (a, by) => { const d = this.doc(a.id); await this.o.ask("show", by, d.id); return `${titleOf(d.path)} is on the person's screen.`; },
    duplicates: async () => {
      const docs = this.docs(), { sets, left } = await sameFiles(docs, async (d) => sha256((await this.hub().read(d.id)).bytes)), by = new Map(docs.map((d) => [d.id, d]));
      return { duplicates: sets.slice(0, 100).map((s) => ({ size: by.get(s[0]!)!.size, documents: s.map((id) => this.short(by.get(id)!)) })), ...(sets.length > 100 ? { more: sets.length - 100 } : {}), ...(left ? { not_compared: left } : {}) };
    },
    get_look: async (_, by) => this.o.ask("look", by, null),
    try_look: async (a, by) => {
      const r = (await this.o.ask("look", by, String(a.look))) as { ok: boolean; notes: string[] };
      if (!r.ok) throw new No(r.notes.join("\n"));
      return { shown: true, say: "The person sees it now and can keep it or undo it.", ...(r.notes.length ? { could_be_better: r.notes } : {}) };
    },

    create_document: async (a, by) => {
      const t = this.target(a.path), text = String(a.text);
      if (!/\.(md|markdown|txt)$/i.test(t.path)) throw new No("It can make Markdown and text files. End the name with .md or .txt.");
      if (this.taken(t.part, t.path)) throw new No("There is a file of that name already. Choose another name, or edit that one.");
      if (text.length > 5_000_000) throw new No("That is too long for one document.");
      const where = `${this.nameOf(t.part)}/${t.path}`;
      const got = await this.suggest(by, t.part, `create ${where}`, [{ do: "create", path: t.path, text }], text.split("\n").slice(0, 40));
      if (got && "waiting" in got) return got;
      if (got) { const m = got.did.get(0); if (!m?.made) throw new No(got.left[0]?.why ?? "It couldn't be made."); return { id: m.made, path: `${this.nameOf(t.part)}/${m.to}`, change: got.change }; }
      const d = await this.hub().create(t.path, new TextEncoder().encode(text), null, t.part);
      return { id: d.id, path: `${this.nameOf(t.part)}/${d.path}`, change: this.note(by, `Created ${titleOf(d.path)}`, { made: d.id }) };
    },
    edit_document: async (a, by) => {
      const d = this.doc(a.id), find = String(a.find).replace(/\r\n?/g, "\n"), put = String(a.replace).replace(/\r\n?/g, "\n"), kind = kindOf(d.path);
      if (!canEdit(d.path) || kind === "docx") throw new No(kind === "docx" ? "Word files can't be edited by agents yet. You could put your version in a new Markdown document next to it." : "That kind of file can't be edited here.");
      if (!find) throw new No("The passage to find is empty.");
      const { bytes, stamp } = await this.hub().read(d.id), f = readText(bytes), n = f.text.split(find).length - 1;
      if (!n) throw new No("That passage isn't in the document. Fetch it again and copy the passage exactly.");
      if (n > 1 && a.all !== true) throw new No(`That passage is there ${n} times. Take a longer one, or set all.`);
      const next = f.encode(f.text.split(find).join(put)), before = await sha256(bytes), after = await sha256(next);
      const got = await this.suggest(by, d.part!, `edit ${this.pathOf(d)}${n > 1 ? `, in ${n} places` : ""}`, [{ do: "edit", doc: d.id, path: d.path, base: before, after, edits: [[find, put, n]] }], [...find.split("\n").slice(0, 60).map((l) => `- ${l}`), ...put.split("\n").slice(0, 60).map((l) => `+ ${l}`)]);
      if (got && "waiting" in got) return got;
      if (got) { const m = got.did.get(0); if (!m) throw new No(got.left[0]?.why ?? "It couldn't be changed."); return m.made ? { id: m.made, say: `The person changed it at the same moment, so your version is a new document next to it: ${baseOf(m.to!)}.`, change: got.change } : { id: m.doc, replaced: n, change: got.change }; }
      await this.settle();
      const w = await this.hub().write(d.id, next, stamp);
      if (w.copied) return { id: w.id, say: `The person changed it at the same moment, so your version is a new document next to it: ${baseOf(w.copied)}.`, change: this.note(by, `Edited ${titleOf(d.path)}, as a copy`, { made: w.id }) };
      return { id: d.id, replaced: n, change: this.note(by, `Edited ${titleOf(d.path)}`, { wrote: { id: d.id, before, after } }) };
    },
    move_documents: async (a, by) => {
      const moves = (a.moves as string[]).map((m) => { const i = m.indexOf("->"); if (i < 0) throw new No(`Write each one as: id -> Storage/Folder/Name.docx. This isn't: ${m.slice(0, 80)}`); const d = this.doc(m.slice(0, i).trim()), to = this.target(m.slice(i + 2)); return { d, to }; }), wrong: string[] = [], seen = new Set<string>(), leaving = new Set(moves.map((m) => m.d.id));
      if (!moves.length) throw new No("There is nothing to move.");
      if (moves.length > 1000) throw new No("At most 1,000 at a time.");
      for (const { d, to } of moves) {
        // A name without an ending would no longer open.
        if (extOf(d.path) && extOf(to.path) !== extOf(d.path)) to.path += `.${baseOf(d.path).split(".").at(-1)}`;
        const key = `${to.part}/${to.path.toLowerCase()}`;
        if (to.part !== d.part) wrong.push(`${titleOf(d.path)} can't go to another storage`);
        else if (seen.has(key)) wrong.push(`Two documents would be called ${to.path}`);
        else { const q = this.hub().held.get(to.part)!.place.at(to.path, true); if (q && q.id !== d.id && !leaving.has(q.id)) wrong.push(`${to.path} is there already`); }
        seen.add(key);
      }
      if (wrong.length) throw new No(`Nothing was moved. ${wrong.slice(0, 20).join(". ")}.`);
      const free = new Set<string>(), at = new Map(moves.map((m) => [m.d.id, m.d.path]));
      for (const m of inTurn(moves.map((m) => ({ id: m.d.id, path: m.to.path, part: m.d.part! })), (id) => at.get(id))) { if (this.taken(m.part, m.path, m.id) && !free.has(`${m.part}/${m.path.toLowerCase()}`)) throw new No(`Nothing was moved. ${baseOf(m.path)} is one of a ring of files that take each other's names. Give one of them another name first.`); free.add(`${m.part}/${at.get(m.id)!.toLowerCase()}`); }
      const lines = moves.map(({ d, to }) => `${d.path}  →  ${to.path}`);
      if (a.only_check === true) return { would_move: moves.length, moves: lines };
      const say = moves.length === 1 ? `move ${moves[0]!.d.path} to ${moves[0]!.to.path}` : `move or rename ${moves.length} documents`;
      return (await this.suggestMoves(by, say, moves)) ?? this.move(by, moves, moves.length === 1 ? `Moved ${titleOf(moves[0]!.d.path)} to ${moves[0]!.to.path}` : `Moved or renamed ${moves.length} documents`);
    },
    set_aside: async (a, by) => {
      const docs = [...new Set(a.ids as string[])].map((id) => this.doc(id)).filter((d) => baseOf(dirOf(d.path)) !== ASIDE), seen = new Set<string>();
      if (!docs.length) throw new No("They are set aside already.");
      const moves = docs.map((d) => { let p = aside(d.path); for (let n = 2; this.taken(d.part!, p) || seen.has(`${d.part}/${p.toLowerCase()}`); n++) p = aside(d.path.replace(/(\.[^./]+)?$/, ` ${n}$1`)); seen.add(`${d.part}/${p.toLowerCase()}`); return { d, to: { part: d.part!, path: p } }; });
      return (await this.suggestMoves(by, `set aside ${docs.length === 1 ? titleOf(docs[0]!.path) : `${docs.length} documents`}`, moves)) ?? this.move(by, moves, `Set aside ${docs.length === 1 ? titleOf(docs[0]!.path) : `${docs.length} documents`}`);
    },
    group: async (a, by) => {
      const docs = [...new Set(a.ids as string[])].map((id) => this.doc(id)), name = String(a.name ?? "").trim().slice(0, 80);
      if (!docs.length) throw new No("Which documents?");
      await this.o.ask("free", by, null); // Before the person is asked about something that can't happen now.
      await this.may(by, `put ${docs.length} documents side by side${name ? ` as "${name}"` : ""}`, docs.map((d) => titleOf(d.path)));
      await this.o.ask("group", by, { ids: docs.map((d) => d.id), name, columns: Math.min(60, Math.max(0, Math.floor(Number(a.columns) || 0))) });
      this.note(by, `Put ${docs.length} documents side by side${name ? `: ${name}` : ""}`);
      return "They hang side by side now. The person can undo it on the wall.";
    },
    save_view: async (a, by) => {
      const t = this.target(`${String(a.path).replace(/\.wall$/i, "")}.${VIEW}`), docs = [...new Set(a.ids as string[])].map((id) => this.doc(id)).filter((d) => kindOf(d.path) !== "view"), name = titleOf(t.path), there = this.hub().held.get(t.part)!.place.at(t.path, true);
      if (!docs.length) throw new No("Which documents?");
      if (docs.length > MOST_LINES) throw new No(`A view holds up to ${MOST_LINES.toLocaleString("en")} documents.`);
      await this.may(by, `${there ? "add" : "save a view of"} ${docs.length === 1 ? "one document" : `${docs.length} documents`} ${there ? "to the view" : "as"} ${this.nameOf(t.part)}/${t.path}`, docs.map((d) => d.path));
      if (there) { const n = await addTo(this.hub(), { ...there, part: t.part }, docs); return n ? { id: there.id, added: n, change: this.note(by, `Added ${n === 1 ? "a document" : `${n} documents`} to the view ${name}`) } : "They are all in it already."; }
      const { doc } = await makeView(this.hub(), { name, head: { by, note: String(a.note ?? "") }, ...byFolder(docs), dir: dirOf(t.path), part: t.part, docOf: (id) => docs.find((d) => d.id === id) });
      return { id: doc.id, path: `${this.nameOf(t.part)}/${doc.path}`, documents: docs.length, change: this.note(by, `Saved the view ${name}`, { made: doc.id }) };
    },
    layout: async (a, by) => {
      const ids = Array.isArray(a.ids) && a.ids.length ? (a.ids as string[]).map((id) => this.doc(id).id) : null, dir = !ids && a.folder ? this.place(a.folder) : null, all = ids ?? (dir ? this.docs().filter((d) => d.part === dir.part && (!dir.path || d.path.startsWith(`${dir.path}/`))).map((d) => d.id) : ((await this.o.ask("where", by, null)) as { seen: string[] }).seen.filter((id) => this.docs().some((d) => d.id === id)));
      if (!all.length) throw new No("There are no documents there. If you didn't say which, the person may be looking at too many at once: give ids or a folder.");
      return { a_page_is: { w: 816, h: 1096 }, documents: await this.o.ask("layout", by, all.slice(0, 1000)), ...(all.length > 1000 ? { more: all.length - 1000 } : {}), shapes: shapeGuide() };
    },
    set_shapes: async (a, by) => {
      const puzzle = Array.isArray(a.puzzle) ? [...new Set((a.puzzle as string[]).map((id) => this.doc(id).id))] : [], to = (Array.isArray(a.shapes) ? (a.shapes as string[]) : []).map((s) => { const i = s.indexOf("->"); if (i < 0) throw new No(`Write each one as: id -> shape. This isn't: ${s.slice(0, 80)}`); const d = this.doc(s.slice(0, i).trim()), shape = s.slice(i + 2).trim(), wrong = wrongShape(shape); if (wrong) throw new No(`${titleOf(d.path)}: ${wrong}`); return { id: d.id, shape }; });
      if (!to.length && !puzzle.length) throw new No("Give shapes, or the ids for a puzzle.");
      const n = to.length + puzzle.length, say = `${n === 1 ? titleOf(this.doc(to[0]?.id ?? puzzle[0]).path) : `${n} documents`}`;
      await this.o.ask("free", by, null);
      await this.may(by, `change the shape of ${say} on the wall`, to.map((t) => `${titleOf(this.doc(t.id).path)}: ${t.shape.slice(0, 60) || "none"}`));
      if (to.length) await this.o.ask("shape", by, to);
      const fit = puzzle.length ? await this.o.ask("puzzle", by, puzzle) : 0;
      this.note(by, `Changed the shape of ${say}`);
      return { done: n, ...(puzzle.length ? { pieces_that_touch_another: fit } : {}), say: "Only the frames on the wall changed, not the files. The person can undo it on the wall." };
    },
    dress_area: async (a, by) => {
      const ids = (Array.isArray(a.ids) ? (a.ids as string[]) : []).map((id) => this.doc(id).id), pic = (v: string) => { if (likeOf(v)) this.doc(likeOf(v)); return v; };
      if (!ids.length) throw new No("Give the id of at least one document in the area.");
      const set = a.backdrop === undefined || a.backdrop === null ? undefined : String(a.backdrop).trim(), box = a.closed === undefined || a.closed === null ? undefined : String(a.closed).trim();
      if (set === undefined && box === undefined) throw new No("Give a backdrop, a closed view, or both.");
      if (set && set !== "none" && toSet(pic(set)) !== set) throw new No(`There is no backdrop "${set.slice(0, 40)}". There are: ${Object.keys(SETS).join(", ")}, none, or: like <id of a picture>`);
      if (box && toBox(pic(boxOf(box))) !== boxOf(box)) throw new No(`An area can't close to "${box.slice(0, 40)}". It can be: ${Object.keys(CLOSED).join(", ")}, or any thing. Add " open" to choose it without closing the area now.`);
      const say = [set === undefined ? "" : set && set !== "none" ? `put ${SETS[set]?.name ?? "a picture"} behind an area` : "take away the backdrop of an area", box === undefined ? "" : isShut(box) ? "close an area" : "change how an area opens and closes"].filter(Boolean).join(" and ");
      await this.o.ask("free", by, null);
      await this.may(by, `${say} on the wall`, ids.map((i) => titleOf(this.doc(i).path)));
      const n = await this.o.ask("dress", by, { ids, set, box });
      const did = say.replace("take away", "took away").replace("close an", "closed an").replace("change how", "changed how");
      this.note(by, did[0]!.toUpperCase() + did.slice(1));
      return { areas: n, say: "Only the wall changed, not the files. The person can undo it on the wall." };
    },
    suggestions: async () => {
      const all = this.o.proposals(), mine = (all?.list(true) ?? []).filter((l) => { const p = this.hub().held.get(l.part)?.place; return p && all!.pathsOf(l.id).every((q) => this.inside(l.part, q)); });
      return { suggestions: mine.slice(0, 100).map((l) => ({ number: l.id.slice(0, 8), by: l.by, about: l.say, when: new Date(l.at).toISOString(), state: stateOf(l) })), ...(mine.length > 100 ? { more: mine.length - 100 } : {}) };
    },
    undo: async (a, by) => {
      // Without a number it is the newest change. If that can't be taken back here, an older one isn't what was meant.
      const newest = this.log.findLast((q) => !q.undone && !q.say.startsWith("Undid: ") && (!q.undo || this.mine(q)));
      if ((a.number === undefined || a.number === null) && newest && !newest.undo) throw new No("The newest change was to the wall and not to a file, so it can't be taken back here. The person can do that on the wall. To take back an earlier change to a file, give its number.");
      const n = a.number === undefined || a.number === null ? undefined : Number(a.number), e = n === undefined ? this.log.findLast((q) => q.undo && !q.undone && this.mine(q)) : this.log.find((q) => q.n === n);
      if (e?.undo && !this.mine(e)) throw new No(`Change ${n} can't be undone.`);
      if (!e && n === undefined) throw new No("There is nothing to undo.");
      if (e?.undo) await this.may(by, `undo: ${e.say}`, []);
      return this.undo(e?.n ?? n, by);
    },
  };
  private url(d: Doc): string { return `filewall://${encodeURIComponent(this.nameOf(d.part!))}/${d.path.split("/").map(encodeURIComponent).join("/")}`; }
  private async text(d: Doc): Promise<string> {
    const kind = kindOf(d.path);
    if (kind === "docx" && d.size < 60e6) try { const t = this.o.word((await this.hub().read(d.id)).bytes); if (t !== null) return t; } catch { /* the words that were read for Find will do */ }
    if ((kind === "txt" || kind === "md") && !/\.text(bundle|pack)$/i.test(d.path) && d.size < 20e6) return readText((await this.hub().read(d.id)).bytes).text;
    return this.o.words(d.id) ?? "";
  }
}

/** Beside where it was, so that the same people can read it as before. */
const aside = (p: string): string => { const dir = dirOf(p); return `${dir ? `${dir}/` : ""}${ASIDE}/${baseOf(p)}`; };
/** What was done, in the words of the list. */
function toldAs(ops: Op[], say: string): string {
  const one = ops.length === 1 ? ops[0]! : null, aside = ops.every((o) => o.do === "move" && baseOf(dirOf(o.to)) === ASIDE);
  if (aside) return `Set aside ${one ? titleOf(one.path) : `${ops.length} documents`}`;
  if (ops.every((o) => o.do === "move")) return one && one.do === "move" ? `Moved ${titleOf(one.path)} to ${one.to}` : `Moved or renamed ${ops.length} documents`;
  if (one) return `${one.do === "create" ? "Created" : "Edited"} ${titleOf(one.path)}`;
  return say ? say[0]!.toUpperCase() + say.slice(1) : `Changed ${ops.length} documents`;
}
const stateOf = (l: Listed): string => (l.open === l.parts ? "waiting" : l.open ? `${l.yes} of ${l.parts} accepted, ${l.open} waiting` : l.yes === l.parts ? "accepted" : l.no === l.parts ? "turned down" : l.undone === l.parts ? "accepted, then undone" : `${l.yes} of ${l.parts} accepted`);
