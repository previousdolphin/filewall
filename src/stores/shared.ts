// The wall as a shared view shows it. To the wall this is a storage like the others: it has documents, they hang
// somewhere, and what is moved is written down. Only that it is written into the view's own file, and that the
// documents are those of the real storages below. So everything that works on a wall works in a view.
import { type Answer, type Left, only } from "../../shared/find.ts";
import { idOf, refusal } from "../../shared/disk.ts";
import { arrange, justBelow, Lattice, ROWS_PER_PAGE } from "../../shared/lattice.ts";
import { titleOf } from "../../shared/paths.ts";
import { holds } from "../../shared/rules.ts";
import type { Doc, Group, GroupPatch, MetaPatch, Place, Version } from "../../shared/types.ts";
import { type Head, head, keyIn, lay, lineFor, mergeViews, MOST_LINES, readView, seal, type Shared, VIEW, type ViewDoc, type ViewGroup } from "../../shared/views.ts";
import type { DesktopStore } from "./desktop.ts";
import type { Look, StorageDesk, Store, StoreEvent, SyncState, WallInfo, Written } from "./store.ts";

/** The wall under a view, which knows every document there is. */
export interface Under { id: string; name: string; parts: WallInfo["parts"] extends (infer P)[] ? ReadonlyMap<string, P> : never; docs: ReadonlyMap<string, Doc>; syncs: ReadonlyMap<string, SyncState> }
/** How a view stands: kept in its file, on its way there, or only here because this person can't change it for others. */
export type Keeping = "kept" | "keeping" | "here";

export const NOT_YOURS = "You can’t open this one. It may not be shared with you, or it was moved or deleted.";
const said = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export class SharedStore implements Store {
  readonly base: Store;
  readonly under: Under;
  /** The document that this view is. */
  readonly file: string;
  v: Shared;
  keeping: Keeping = "kept";
  /** Whether what is moved here goes to everybody right away. Somebody who only looks at a view and moves things about in it shouldn't change it for the others, so they have to say so first. */
  free: boolean;
  /** Something was moved here that only this person sees. */
  changed = false;
  /** Why it can't be kept in its file. */
  why = "";
  /** Something about the view itself is different. */
  tell: () => void = () => {};
  private stamp: string;
  private at: Doc;
  private fns = new Set<(e: StoreEvent) => void>();
  private off: () => void;
  /** By document, its line in the view. The ids are mostly the same, unless the file has another one here. */
  private lines = new Map<string, string>();
  /** By key, the lines whose document isn't here. */
  private open = new Map<string, string>();
  /** In a view that fills itself: where those hang that nobody has put anywhere. */
  private auto = new Map<string, ViewDoc>();
  private autoGroups = new Map<string, ViewGroup>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private filling: ReturnType<typeof setTimeout> | undefined;
  private busy: Promise<void> = Promise.resolve();
  private dirty = false;

  constructor(base: Store, under: Under, file: Doc, v: Shared, stamp: string, o: { free?: boolean; mine?: Shared } = {}) {
    this.base = base; this.under = under; this.file = file.id; this.at = file; this.stamp = stamp; this.free = !!o.free;
    this.v = o.mine?.id === v.id ? mergeViews(o.mine, v) : v; this.changed = o.mine?.id === v.id;
    this.match();
    this.off = base.on((e) => this.hear(e));
  }
  /** `mine` is what this person had moved in it before, and not shared. */
  static async open(base: Store, under: Under, file: Doc, o: { free?: (view: string) => boolean; mine?: Shared } = {}): Promise<SharedStore> {
    const { bytes, stamp } = await base.read(file.id), v = readView(bytes);
    if (!v) throw new Error("This file isn't a view that can be read here. It may be from a newer version of FileWall.");
    return new SharedStore(base, under, file, v, stamp, { free: o.free?.(v.id), mine: o.mine });
  }
  get kind() { return this.base.kind; }
  get bridge() { return (this.base as DesktopStore).bridge; }
  get desk(): StorageDesk | undefined { return undefined; }
  set leaving(f: (() => Promise<boolean>) | undefined) { this.base.leaving = f; }
  get leaving() { return this.base.leaving; }
  stop(): void { this.off(); clearTimeout(this.filling); this.fns.clear(); }

  // ── Which documents ───────────────────────────────────────────────────────

  /** Where the view lies now. */
  private get spot(): Doc { return (this.at = this.under.docs.get(this.file) ?? this.at); }
  get name(): string { return titleOf(this.spot.path); }
  private keyOf(d: Doc): string { return keyIn(this.v.id, this.spot, d); }
  private match(): void {
    this.lines.clear(); this.open.clear();
    for (const l of this.v.docs.values()) { if (this.under.docs.has(l.id)) this.lines.set(l.id, l.id); else this.open.set(l.key || l.id, l.id); }
    // Only if some are missing: their files may go by another id here.
    if (this.open.size) for (const d of this.under.docs.values()) { if (this.lines.has(d.id)) continue; const key = this.keyOf(d), id = this.open.get(key); if (id) { this.lines.set(d.id, id); this.open.delete(key); } if (!this.open.size) break; }
    this.fill();
  }
  private lineOf(id: string): ViewDoc | undefined { return this.v.docs.get(this.lines.get(id) ?? id) ?? this.auto.get(id); }
  /** A view with a rule takes in whatever fits it, in the order of the folders. */
  private fill(): void {
    this.auto.clear(); this.autoGroups.clear();
    if (!this.v.rule) return;
    const r = { when: this.v.rule }, part = this.under.docs.get(this.file)?.part, files: { id: string; path: string; seq: number }[] = [];
    for (const d of this.under.docs.values()) if (d.part === part && files.length < MOST_LINES && !this.v.docs.has(this.lines.get(d.id) ?? d.id) && !d.path.toLowerCase().endsWith(`.${VIEW}`) && holds(r, d.path)) files.push({ id: d.id, path: d.path, seq: -d.at });
    const { places, groups } = arrange(files, "", (dir) => `in-${idOf(`${this.v.id}/${dir}`)}`), l = new Lattice(() => 1);
    // Under what somebody put there. Folders that were moved since don't count, or the others would run away from them.
    for (const g of this.v.groups.values()) if (!g.gone && !g.id.startsWith("in-")) l.setGroup({ ...g });
    for (const d of this.v.docs.values()) if (!d.gone && !d.grp.startsWith("in-")) l.setDoc({ ...d, path: d.name, gone: false });
    l.update();
    const foot = l.bodies.reduce((y, b) => Math.max(y, b.y + b.h + 6), 0);
    for (const g of groups) if (!this.v.groups.has(g.id)) this.autoGroups.set(g.id, { id: g.id, name: g.name, x: g.x, y: g.y + foot, lt: 0, gone: false, set: "", box: "" });
    for (const [id, p] of places) this.auto.set(id, { ...lineFor(this.under.docs.get(id)!, p), lt: 0 });
  }

  /** A document as it hangs in this view, or its empty place. */
  private row(l: ViewDoc, d: Doc | undefined): Doc {
    const { grp, col, ord, rows, fit, min, shape, lt } = l, at = { grp, col, ord, rows, fit, min, shape: shape ?? "", lt };
    return d ? { ...d, ...at } : { id: l.id, path: l.name, ...at, rows: Math.min(rows, ROWS_PER_PAGE), fit: false, shut: true, stamp: "", hash: "", size: 0, rev: 0, by: "", at: 0, gone: false };
  }
  private rows(): Doc[] {
    const out: Doc[] = [], real = new Map([...this.lines].map(([id, line]) => [line, id]));
    for (const l of this.v.docs.values()) if (!l.gone) out.push(this.row(l, this.under.docs.get(real.get(l.id) ?? "")));
    for (const [id, l] of this.auto) out.push(this.row(l, this.under.docs.get(id)));
    return out;
  }
  private groups(): Group[] { return [...this.v.groups.values(), ...this.autoGroups.values()].filter((g) => !g.gone).map((g) => ({ ...g })); }
  info(): WallInfo { return { id: this.under.id, name: this.name, parts: [...this.under.parts.values()], docs: this.rows(), groups: this.groups() }; }
  /** How many of them this person can't open. */
  get shut(): number { let n = 0; for (const id of this.open.values()) if (!this.v.docs.get(id)?.gone) n++; return n; }

  private emit(e: StoreEvent): void { for (const fn of [...this.fns]) fn(e); }
  private hear(e: StoreEvent): void {
    if (e.type !== "rows") { this.emit(e); return; }
    const docs: Doc[] = []; let more = false;
    for (const d of e.docs) {
      if (d.id === this.file && !d.gone && d.stamp !== this.stamp) void this.catchUp();
      let l = this.lineOf(d.id);
      if (!l && !d.gone && this.open.size) { const key = this.keyOf(d), id = this.open.get(key); if (id) { this.open.delete(key); this.lines.set(d.id, id); l = this.v.docs.get(id); if (id !== d.id && l) docs.push({ ...this.row(l, undefined), gone: true }); } }
      if (this.v.rule && (!l || d.gone || (this.auto.has(d.id) && this.auto.get(d.id)!.name !== titleOf(d.path)))) more = true;
      if (!l || (l.gone && !this.auto.has(d.id))) continue;
      if (!d.gone) { if (this.open.delete(l.key || l.id)) this.lines.set(d.id, l.id); docs.push(this.row(l, d)); continue; }
      docs.push({ ...d, gone: true });
      if (this.auto.delete(d.id)) continue;
      this.lines.delete(d.id); this.open.set(l.key || l.id, l.id); docs.push(this.row(l, undefined));
    }
    if (docs.length) this.emit({ type: "rows", docs, groups: [] });
    if (more) { clearTimeout(this.filling); this.filling = setTimeout(() => this.again(), 700); }
    if (docs.length) this.tell();
  }
  /** Everything is worked out again, and the wall hears what is different. */
  private again(): void {
    const was = new Map(this.rows().map((d) => [d.id, d]));
    this.match();
    const now = this.rows(), ids = new Set(now.map((d) => d.id)), gone = [...was.values()].filter((d) => !ids.has(d.id)).map((d) => ({ ...d, gone: true }));
    this.emit({ type: "rows", docs: [...gone, ...now.filter((d) => JSON.stringify(d) !== JSON.stringify(was.get(d.id)))], groups: [...[...this.v.groups.values()].filter((g) => g.gone), ...this.groups()].map((g) => ({ ...g, lt: Math.max(g.lt, 1) })) });
    this.tell();
  }
  /** Somebody else has changed the view. What was done here in the meantime stays in it. */
  private catchUp(): Promise<void> {
    return (this.busy = this.busy.then(async () => {
      const { bytes, stamp } = await this.base.read(this.file);
      if (stamp === this.stamp) return;
      const theirs = readView(bytes);
      if (!theirs) return;
      this.stamp = stamp; this.v = mergeViews(this.v, theirs); this.again();
    }).catch(() => {}));
  }

  // ── Writing it down ───────────────────────────────────────────────────────

  /** What the view says about itself. */
  say(h: Partial<Head>): void { const { note, by, names, rule } = this.v; Object.assign(this.v, head({ note, by, names, rule, ...h, lt: Date.now() })); if (h.rule !== undefined) this.again(); this.soon(); this.tell(); }
  private soon(): void {
    if (!this.changed) { this.changed = true; this.tell(); }
    if (!this.free || this.keeping === "here") return;
    this.dirty = true;
    if (this.keeping !== "keeping") { this.keeping = "keeping"; this.tell(); }
    clearTimeout(this.timer); this.timer = setTimeout(() => void this.keep(), 700);
  }
  /** From now on everybody sees what is moved here, beginning with what was moved already. */
  share(): Promise<void> { this.free = true; this.keeping = "kept"; this.why = ""; this.soon(); return this.keep(); }
  /** Forgets what was moved here, and shows the view as the others have it. */
  async drop(): Promise<void> {
    const { bytes, stamp } = await this.base.read(this.file), v = readView(bytes);
    if (!v) return;
    this.v = v; this.stamp = stamp; this.changed = false; this.dirty = false; this.again();
  }
  /** Reads the file first, and puts what somebody else did together with what was done here. */
  keep(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.dirty) return this.busy;
    return (this.busy = this.busy.then(async () => {
      if (!this.dirty) return;
      this.dirty = false;
      try {
        const { bytes, stamp } = await this.base.read(this.file), theirs = stamp === this.stamp ? null : readView(bytes);
        if (theirs) { this.v = mergeViews(this.v, theirs); this.again(); }
        const real = new Map([...this.lines].map(([id, line]) => [line, id])), w = await this.base.write(this.file, seal(this.v, this.spot, (line) => this.under.docs.get(real.get(line) ?? "")), stamp);
        if (w.id === this.file) this.stamp = w.stamp; else this.emit({ type: "notice", text: "Somebody else changed this view at the same moment. Both are kept, side by side on the wall." });
        this.keeping = this.dirty ? "keeping" : "kept"; this.changed = this.dirty; this.why = "";
      } catch (e) {
        if (refusal(e)) { this.keeping = "here"; this.why = said(e); }
        else { this.dirty = true; clearTimeout(this.timer); this.timer = setTimeout(() => void this.keep(), 5000); this.why = said(e); }
      }
      this.tell();
    }));
  }

  async patch(docs: MetaPatch[], groups: GroupPatch[]): Promise<void> {
    const below: MetaPatch[] = [], lt = Date.now(); let own = false;
    for (const { id, path, ...rest } of docs) {
      if (path !== undefined && this.under.docs.has(id)) below.push({ id, path });
      if (!Object.keys(rest).length) continue;
      const l = this.lineOf(id);
      if (!l) continue;
      Object.assign(l, rest, { lt }); own = true;
      if (this.auto.delete(id)) this.v.docs.set(id, l);
      const a = this.autoGroups.get(l.grp);
      if (a) { this.autoGroups.delete(a.id); this.v.groups.set(a.id, { ...a, lt }); }
    }
    for (const { hold: _, part: _p, ...g } of groups) { const was = this.v.groups.get(g.id) ?? this.autoGroups.get(g.id) ?? { id: g.id, name: "", x: 0, y: 0, lt, gone: false, set: "", box: "" }; this.autoGroups.delete(g.id); this.v.groups.set(g.id, { ...was, ...g, lt }); own = true; }
    if (own) this.soon();
    if (below.length) await this.base.patch(below, []);
  }
  /** Takes documents out of the view. The files stay where they are. */
  async remove(ids: string[]): Promise<void> {
    const lt = Date.now(), out: Doc[] = [];
    for (const id of ids) {
      const l = this.lineOf(id);
      if (!l) continue;
      out.push({ ...this.row(l, this.under.docs.get(id)), gone: true });
      this.auto.delete(id); this.v.docs.set(l.id, { ...l, gone: true, lt });
    }
    this.emit({ type: "rows", docs: out, groups: [] }); this.soon();
  }
  /** The copies are a matter of the wall below, whatever is shown of it. */
  get apart() { return this.base.apart; }
  async putBack(docs: Doc[]): Promise<void> { this.put(docs.map((d) => { const l = this.lineOf(d.id)!; return { ...l, gone: false, lt: Date.now() }; }), []); }
  private put(lines: ViewDoc[], groups: ViewGroup[]): void {
    for (const g of groups) this.v.groups.set(g.id, g);
    for (const l of lines) { this.v.docs.set(l.id, l); if (this.under.docs.has(l.id)) this.lines.set(l.id, l.id); }
    const real = new Map([...this.lines].map(([id, line]) => [line, id]));
    this.emit({ type: "rows", docs: lines.map((l) => this.row(l, this.under.docs.get(real.get(l.id) ?? ""))), groups: groups.map((g) => ({ ...g })) });
    this.soon();
  }
  /** New ones, in a group of their own under all the others. */
  add(docs: Doc[]): void { const p = lay(this.v, docs.filter((d) => { const l = this.lineOf(d.id); return !l || l.gone; })); if (p.docs.length) this.put(p.docs, p.groups); }

  async create(path: string, bytes: Uint8Array, _place: Place | null, part?: string, at?: number): Promise<Doc> {
    const d = await this.base.create(path, bytes, null, part ?? this.under.docs.get(this.file)?.part, at);
    for (let i = 0; i < 300 && !this.under.docs.has(d.id); i++) await new Promise((r) => setTimeout(r, 10));
    this.add([this.under.docs.get(d.id) ?? d]);
    return d;
  }
  async write(id: string, bytes: Uint8Array, base: string): Promise<Written> {
    const w = await this.base.write(id, bytes, base);
    if (w.id === id) return w;
    // Somebody else had written in it. The copy with what was written here hangs right under it, here as well.
    for (let i = 0; i < 300 && !this.under.docs.has(w.id); i++) await new Promise((r) => setTimeout(r, 10));
    const l = this.lineOf(id), d = this.under.docs.get(w.id), spot = l && justBelow(this.rows().filter((q) => q.grp === l.grp), id);
    if (d) { if (spot) this.put([lineFor(d, { ...spot, rows: l.rows, fit: l.fit, min: false })], []); else this.add([d]); }
    return w;
  }
  private real(id: string): string { if (!this.under.docs.has(id)) throw new Error(NOT_YOURS); return id; }
  async read(id: string): Promise<{ bytes: Uint8Array; stamp: string }> { return this.base.read(this.real(id)); }
  load(): Promise<WallInfo | null> { return Promise.resolve(this.info()); }
  versions(id: string): Promise<Version[]> { return this.base.versions(id); }
  readVersion(id: string, hash: string): Promise<Uint8Array> { return this.base.readVersion(id, hash); }
  async find(q: string, parts: Left[], stop?: AbortSignal): Promise<Answer[]> { return (await this.base.find(q, parts, stop)).map((a) => only(a, (id) => { const l = this.lineOf(id); return !!l && !l.gone; })); }
  looks(ids: string[]): Promise<Look[]> { return this.base.looks(ids.filter((id) => this.under.docs.has(id))); }
  keepLook(id: string, stamp: string, look: Omit<Look, "id">): void { this.base.keepLook(id, stamp, look); }
  picture(id: string, large?: boolean): Promise<string> { return this.under.docs.has(id) ? this.base.picture(id, large) : Promise.resolve(""); }
  syncNow(): void { this.base.syncNow(); }
  async settle(part: string, who: string | null): Promise<void> { await this.base.settle?.(part, who); }
  mayChange(id: string): Promise<boolean> { return this.under.docs.has(id) && this.base.mayChange ? this.base.mayChange(id) : Promise.resolve(true); }
  confirmVanished(part: string): void { this.base.confirmVanished?.(part); }
  on(fn: (e: StoreEvent) => void): () => void { this.fns.add(fn); for (const [part, sync] of this.under.syncs) fn({ type: "sync", part, sync }); return () => { this.fns.delete(fn); }; }
}
