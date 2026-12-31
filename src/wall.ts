// The wall's state and everything you can do to it. The components only draw this and call it.
import type { Listed } from "../shared/proposals.ts";
import { Regex, WrongPattern } from "../shared/regex.ts";
import { said, saidOf, type Sort } from "../shared/rules.ts";
import { useSyncExternalStore } from "react";
import { applyDrop, type Body, CELL_H, type Drop, dropAt, inRows, Lattice, PAGE_W, type Patch, type Rect, ROW, ROWS_PER_PAGE, STRIP, UNIT } from "../shared/lattice.ts";
import { addressIn, baseOf, byName, dirOf, extOf, join, kindOf, onlineOf, titleOf } from "../shared/paths.ts";
import { sameFiles } from "../shared/insights.ts";
import { outline, puzzle } from "../shared/shape.ts";
import { boxOf, isShut, isThing, partsOf, SETS, spineKind, spineWide } from "../shared/things.ts";
import type { Doc, Group, GroupPatch, MetaPatch } from "../shared/types.ts";
import { type Cam, Camera, MAX_K, MIN_K } from "./camera.ts";
import { around, byName as sift, type ByName, everywhere, type Filed, Names, type Outcome, type Query, worth } from "../shared/find.ts";
import { finder, type Finder, type Hit, inWords, looksFor, NO_SIEVE, parse, type Sieve } from "./find.ts";
import { type Region, regionsOf } from "./labels.ts";
import { drawable, drawing, dropStill, editable, evict, keyOf, onStill, only, setUrgency, type Still, stillKeys, stillOf, sweep, want } from "./pages/shelf.ts";
import { thumb, waitWhile } from "./pages/thumbs.ts";
import type { DesktopStore } from "./stores/desktop.ts";
import { madeHere } from "./made.ts";
import { NOT_YOURS, SharedStore } from "./stores/shared.ts";
import { lineFor } from "../shared/views.ts";
import type { Shared, ViewDoc, ViewGroup } from "../shared/views.ts";
import type { Look, Others, Part, Store, StoreEvent, SyncState, WallInfo } from "./stores/store.ts";
import { randomId } from "../shared/disk.ts";
import { drafts } from "./stores/drafts.ts";
import { offerDrafts } from "./stores/writing.ts";
import { looks } from "./ui/look.ts";
import { type Picked, type Plan, planView, sortOf, SORTS, type View } from "./view.ts";

/** Up to this many windows are put up as real pages. More than that on one screen are drawn as a map. */
export const FEW = 400;
/** A window has to be this wide on screen, in pixels, before its pages are worth drawing. */
export const READABLE = 104;

/** A document being written in. It stays until its edits are safe and its new pages are drawn. */
export interface Sheet {
  key: number;
  id: string;
  page: number;
  /** Where on the page the click landed, from 0 to 1. */
  at: { x: number; y: number } | null;
  /** The zoom it is about to be read at. */
  k: number;
  phase: "flying" | "open" | "closing";
  /** Set by the editor. Resolves once everything typed is safely stored. */
  save: (() => Promise<void>) | null;
  /** Set by the editor: whether everything typed is stored right now. */
  safe?: () => boolean;
  /** Set by the editor: turn to a page, undo and redo in the text. */
  turn: ((page: number) => void) | null;
  history: ((what: "undo" | "redo") => void) | null;
  /** Set by the editor: there is less room than before, and the caret should stay in sight. */
  sight?: (() => void) | null;
}
export type Saving = "saved" | "typing" | "saving" | "failed";
export interface Notice { id: number; text: string; tone: "calm" | "warn"; act?: { label: string; run: () => void } }
/** How the list is sorted. */
export interface Order { by: "name" | "folder" | "kind" | "date" | "size" | "found"; down: boolean }
export interface Menu { x: number; y: number; ids: string[]; group?: string }

const ASKING = "Asking the cloud whether there is another copy.";
const COUNTS = "wall-page-counts";
const ONLY_LOOKING = "This is only a way of looking. To move things, go back to your own arrangement.";

/** Stops the last wall, and the views that were open over it, from listening once another one is open. */
let ears: (() => void)[] = [];
/** Shows another wall in the window. The app says how. */
let show: (w: Wall) => void = () => {};
export const onSwitch = (fn: (w: Wall) => void): void => { show = fn; };

export class Wall {
  readonly store: Store;
  readonly camera = new Camera();
  name = "";
  parts = new Map<string, Part>();
  docs = new Map<string, Doc>();
  groups = new Map<string, Group>();
  /** Your own arrangement. It is what gets saved. */
  own = Object.assign(new Lattice((id) => this.pagesOf(id)), { spineOf: (id: string): number => { const d = this.docs.get(id); return d ? spineWide(spineKind(this.thingOf(d)), this.pagesOf(id)) : 84; }, leastOf: (id: string): number => { const d = this.docs.get(id); return d && this.thingOf(d) ? ROWS_PER_PAGE : 1; } });
  /** Another way of looking at it, while one is on. */
  view: View = { by: "folder", only: null };
  private plan: Plan | null = null;
  /** Where everything is on screen. */
  get l(): Lattice { return this.plan?.l ?? this.own; }
  get viewed(): boolean { return this.plan !== null; }
  /** Where a document is filed, as the view that is on sees it. */
  pathOf(d: Doc): string { return this.plan?.paths.get(d.id) ?? d.path; }
  sel = new Set<string>();
  sheets: Sheet[] = [];
  /** A document that is only shown here, while someone has stepped up to it to read it. */
  reading: string | null = null;
  saving: Saving = "saved";
  menu: Menu | null = null;
  panel: { kind: "versions"; id: string } | { kind: "sync" } | { kind: "storage" } | { kind: "help" } | { kind: "look" } | { kind: "agents" } | { kind: "suggestions" } | { kind: "shape" } | { kind: "insights" } | { kind: "area"; id: string } | { kind: "share" } | { kind: "shared" } | { kind: "people"; part: string } | null = null;
  /** Documents that are lit up, while the rest steps back. */
  spot: Picked | null = null;
  renaming: string | null = null;
  notices: Notice[] = [];
  /** How each storage stands with its cloud, if it has one. */
  syncs = new Map<string, SyncState>();
  find: Finder | null = null;
  /** Which page a folded window is turned to. */
  leaf = new Map<string, number>();
  areaMode = false;
  /** Set when the find box should take the keyboard. */
  wantFind = false;
  typedAt = 0;
  /** Documents that were written in here since the wall was opened. */
  written = new Set<string>();
  rev = 0;

  private fns = new Set<() => void>();
  private undoStack: Patch[] = [];
  private redoStack: Patch[] = [];
  private counts = new Map<string, number>(readCounts());
  /** The last pages drawn for each document, shown until its new ones are ready. */
  private before = new Map<string, Still>();
  private pull: { id: string; rows: number } | null = null;
  private looks = new Map<string, Omit<Look, "id">>();
  private asked = new Set<string>();
  private toAsk = new Set<string>();
  private found: { q: string; out: Outcome | "failed" } | null = null;
  private seeking: AbortController | null = null;
  private names = new Names();
  /** What the names say about the question, for as long as it stays the same and so do the files. */
  private sifted: { by: ByName; turn: number } | null = null;
  private filed: { turn: number; list: Filed[]; every: Set<string> } | null = null;
  /** Storages whose windows have been seen here before. A new one is flown to when it arrives. */
  private met = new Set<string>();
  private seq = 0;
  private queued = false;
  /** The camera has been put where it belongs. */
  private here = false;
  private findTimer = 0;

  /** Tells one opening of a folder from the next. */
  readonly key = Math.random();
  readonly id: string;
  /** What is being written, until it is saved. */
  readonly drafts = drafts;

  /** The shared view that this is, and the wall it belongs to. */
  readonly shared: SharedStore | null = null;
  private below: Wall | null = null;
  /** Another one is in the window. This one only keeps up with its files. */
  private asleep = false;

  constructor(store: Store, info: WallInfo, below: Wall | null = null) {
    this.store = store; this.id = info.id; this.below = below;
    if (below) { this.shared = store as SharedStore; this.shared.tell = () => { this.name = this.shared!.name; this.later(); }; } else { for (const off of ears) off(); ears = []; }
    ears.push(store.on((e) => this.hear(e)));
    void this.askSuggested();
    this.wake();
    this.take(info);
  }
  /** It is this one that is in the window now. */
  private wake(): void {
    this.asleep = false;
    this.store.leaving = () => this.flush();
    onStill((key) => this.drawn(key));
    setUrgency((id) => {
      const r = this.l.rect(id), s = this.camera.seen();
      if (!r) return -Infinity;
      const dx = Math.max(s.x - r.x - r.w, r.x - s.x - s.w, 0), dy = Math.max(s.y - r.y - r.h, r.y - s.y - s.h, 0);
      return -(dx + dy) * 1000 - (r.y + r.x / 10);
    }, () => this.camera.moving || performance.now() - this.typedAt < 800);
    waitWhile(() => this.camera.moving);
  }

  // ── Shared views ──────────────────────────────────────────────────────────

  /** By view, what was moved in it here and not shared with the others. */
  unshared = new Map<string, Shared>();

  /** The views that lie in the storages of this wall. */
  views(): Doc[] { return [...(this.below ?? this).docs.values()].filter((d) => kindOf(d.path) === "view").sort((a, b) => byName(a.path, b.path)); }
  /** One's own wall, also while a view is open over it. */
  get under(): Wall { return this.below ?? this; }
  /** Everything that has a place in the way of looking that is on. */
  showing(): string[] { return this.inOrder([...this.docs.keys()].filter((id) => this.l.groupOf(id))); }
  /**
   * Where these documents hang right now, for a view. If they are only some of the wall, their groups move together,
   * in the order they have here.
   */
  layoutOf(ids: string[]): { docs: ViewDoc[]; groups: ViewGroup[] } {
    const lt = Date.now(), l = new Lattice(this.pagesOf), of = new Map<string, ViewGroup>(), docs: ViewDoc[] = [];
    for (const id of ids) {
      const d = this.docs.get(id), b = this.l.groupOf(id);
      if (!d || !b || d.shut) continue;
      const { grp, col, ord, rows, fit, min } = { ...d, ...this.plan?.places.get(id) }, line = lineFor(d, { grp, col, ord, rows, fit, min, shape: this.shapeOf(d) });
      if (!of.has(b.id)) { const g = this.plan ? undefined : this.groups.get(b.id); of.set(b.id, { id: b.id, name: b.name, x: b.x, y: b.y, lt, gone: false, set: g?.set || (this.plan ? "" : this.areaOf(b.id).behind), box: g?.box ?? "" }); }
      docs.push(line); l.setDoc({ ...line, path: d.path });
    }
    const groups = [...of.values()];
    if (docs.length < this.showing().length) {
      for (const g of groups) l.setGroup({ ...g, y: 0, x: 0 });
      l.update();
      const size = (g: ViewGroup) => { const b = l.group(g.id)!; return { w: b.w, h: b.h }; }, area = groups.reduce((s, g) => { const { w, h } = size(g); return s + (w + 3) * UNIT * ((h + 4) * ROW); }, 0), wide = Math.sqrt(area * 1.7) / UNIT;
      let x = 0, y = 0, tall = 0;
      for (const g of groups.sort((a, b) => a.y - b.y || a.x - b.x)) { const { w, h } = size(g); if (x && x + w > wide) { x = 0; y += tall + 4; tall = 0; } g.x = x; g.y = y; x += w + 3; tall = Math.max(tall, h); }
    }
    return { docs, groups };
  }
  /** Shows the documents the way somebody else has laid them out. It is a wall of its own, over this one. */
  async openView(id: string): Promise<void> {
    if (this.below) { const b = this.below; await this.leaveView(); return b.openView(id); }
    const d = this.docs.get(id);
    if (!d) return;
    try {
      if (!(await this.flush())) return;
      const s = await SharedStore.open(this.store, this, d, { free: (view) => madeHere().includes(view), mine: this.unshared.get(id) }), w = new Wall(s, s.info(), this);
      this.asleep = true; this.menu = null; this.panel = null; ears.push(() => s.stop());
      show(w);
    } catch (e) { this.say(`${baseOf(d.path)} couldn't be opened: ${e instanceof Error ? e.message : e}`, "warn"); }
  }
  /** What was moved in the view that is open goes to everybody who opens it. */
  async shareView(): Promise<void> {
    const s = this.shared;
    if (!s) return;
    await s.share();
    if (s.keeping === "here") this.say(`You can’t change ${s.name} for the others. You can keep a copy of your own.`, "warn", { label: "Keep a copy", run: () => this.copyView() });
    else if (!s.changed) this.say("Saved. Everyone who opens this view sees it like this now.");
    this.bump();
  }
  /** A view of one's own that starts out like this one. */
  copyView(): void { this.sel.clear(); this.panel = { kind: "share" }; this.bump(); }
  /** Back to one's own wall, which is as it was. */
  async leaveView(): Promise<void> {
    const b = this.below, s = this.shared;
    if (!b || !s || !(await this.flush())) return;
    await s.keep();
    if (s.changed) { b.unshared.set(s.file, s.v); b.say(`What you moved in ${s.name} is there again when you come back, until you close FileWall. The others don’t see it.`); } else b.unshared.delete(s.file);
    s.stop(); this.asleep = true; b.wake(); b.relayout(); b.ask();
    show(b);
  }

  /** The storage that most needs attention speaks for all of them. */
  get sync(): SyncState {
    const all = [...this.syncs].filter(([id]) => !id || this.parts.has(id)).map((q) => q[1]).filter((s) => s.state !== "off"), one = (["refused", "offline", "busy", "ok"] as const).map((k) => all.find((s) => s.state === k && s.error) ?? all.find((s) => s.state === k)).find(Boolean);
    return one ? { ...one, pending: all.reduce((n, s) => n + s.pending, 0) } : { state: "off", pending: 0, at: 0 };
  }
  /** Few enough windows to have every page of the wall up at once. */
  get few(): boolean { return this.docs.size <= FEW; }
  get open(): Sheet | null { return this.sheets.find((s) => s.phase !== "closing") ?? null; }

  subscribe = (fn: () => void) => { this.fns.add(fn); return () => { this.fns.delete(fn); }; };
  /** Tells the components. Many changes in one go become one redraw. */
  bump = () => {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => { this.queued = false; this.told = performance.now(); this.rev++; for (const f of this.fns) f(); });
  };
  /** The same for things that happen by themselves. They wait for the next frame, so they never hold up a hand. */
  later = () => {
    if (this.timer) return;
    this.timer = window.setTimeout(() => { this.timer = 0; this.bump(); }, Math.max(0, this.told + 14 - performance.now()));
  };
  private told = 0;
  private timer = 0;
  /** The part of the wall that was on screen when it was last drawn. */
  near: Rect = { x: 0, y: 0, w: 1, h: 1 };

  // ── Coming and going ──────────────────────────────────────────────────────

  take(info: WallInfo): void {
    this.name = info.name; this.parts = new Map(info.parts.map((p) => [p.id, p]));
    this.changed();
    this.docs = new Map(info.docs.map((d) => [d.id, d])); this.groups = new Map(info.groups.map((g) => [g.id, g]));
    this.sel.clear(); this.undoStack = []; this.redoStack = []; this.leaf.clear(); this.before.clear(); this.sheets = []; this.find = null; this.typed = ""; this.sieve = NO_SIEVE; this.listing = this.fromList = false; this.panel = null; this.menu = null;
    for (const g of info.groups) this.own.setGroup(g);
    for (const d of info.docs) { this.own.setDoc(d); this.met.add(d.part ?? ""); }
    this.relayout();
    this.ask();
    setTimeout(() => void sweep(), 30_000);
  }

  /** The first look: everything. On a phone held upright that would be a thin strip, so there it starts at the left with the wall as high as the screen. */
  private start(): Cam {
    const c = this.camera, b = this.l.bounds, all = c.fit(b, { pad: c.w < 700 ? 16 : 44, over: c.w < 700 ? 18 : 0, max: 1 }), k = Math.min((c.h - c.top - 90) / b.h, c.w / PAGE_W / 1.15);
    return c.w < 700 && k > all.k * 1.4 ? { k, x: 14 - b.x * k, y: c.top + (c.h - c.top - b.h * k) / 2 + 12 - b.y * k } : all;
  }
  /** Called once the window is up: go back to where you were last time, or show everything. */
  arrive(): void {
    if (this.here) return; // back from a shared view: everything is where it was
    this.here = true;
    const c = this.camera, key = `wall-view:${this.id}${this.shared ? `:${this.shared.v.id}` : ""}`;
    let was: { x: number; y: number; k: number } | null = null;
    try { was = JSON.parse(localStorage.getItem(key) ?? "null"); } catch { /* nothing saved */ }
    c.set(this.start());
    // The middle of the screen is what is kept, so it still fits when the window has another size.
    if (was && this.docs.size) { c.set({ k: was.k, x: c.w / 2 - was.x * was.k, y: c.h / 2 - was.y * was.k }); let some = false; this.l.inside(c.seen(), () => { some = true; }); if (!some) this.whole(); }
    c.on((moving) => { if (moving) return; this.ask(); this.stillReading(); if (this.docs.size && !this.viewed) try { const m = c.toWorld(c.w / 2, c.h / 2); localStorage.setItem(key, JSON.stringify({ ...m, k: c.cam.k })); } catch { /* private window */ } });
    this.ask();
    if (!this.shared) void offerDrafts(this);
  }

  /** From the desktop app's menu. */
  command(name: string, add: () => void): void {
    const ids = this.chosen(), run: Record<string, () => void> = {
      new: () => void this.newDocument(), add, find: () => this.askFind(), undo: () => (this.open ? this.open.history?.("undo") : this.undo()), redo: () => (this.open ? this.open.history?.("redo") : this.redo()), list: () => this.turnList(), whole: () => this.whole(), actual: () => this.actualSize(), in: () => this.step(1), out: () => this.step(-1),
      area: () => { this.areaMode = true; }, storage: () => { this.panel = { kind: "storage" }; }, group: () => this.group(ids), cloud: () => { this.panel = { kind: "sync" }; }, help: () => { this.panel = { kind: "help" }; }, look: () => { this.panel = { kind: "look" }; }, agents: () => { this.panel = { kind: "agents" }; }, suggestions: () => { this.panel = { kind: "suggestions" }; },
      flush: () => void this.flush().catch(() => false).then((ok) => (this.store as DesktopStore).bridge.call("flushed", ok)),
    };
    run[name]?.();
    this.bump();
  }

  private hear(e: StoreEvent): void {
    if (this.asleep && e.type === "ask") return;
    if (e.type === "ask" && ["where", "show", "free", "group", "layout", "shape", "puzzle", "dress"].includes(e.what)) {
      const { bridge } = this.store as DesktopStore;
      try { void bridge.call("answered", e.ask, this.forAgent(e.what, e.data)); } catch (x) { void bridge.call("answered", e.ask, null, x instanceof Error ? x.message : String(x)); }
      return;
    }
    if (e.type === "ask" && e.what === "save") { void this.flush().catch(() => false).then((ok) => (this.store as DesktopStore).bridge.call("answered", e.ask, ok)); return; }
    if (e.type === "did") { this.say(`${e.by}: ${e.say}`, "calm", e.can ? { label: "Undo", run: () => void (this.store as DesktopStore).bridge.call("undoAgent", e.n).then((t) => this.say(String(t)), (x) => this.say(x instanceof Error ? x.message : String(x), "warn")) } : /^(Put|Changed|Took|Closed)/.test(e.say) ? { label: "Undo", run: () => this.undo() } : undefined); return; }
    if (this.asleep && !["rows", "part", "parts", "read", "sync"].includes(e.type)) return;
    if (e.type === "suggestions" || e.type === "parts") void this.askSuggested();
    if (e.type === "rows" || e.type === "parts") this.changed(e.type === "parts" || e.docs.some((d) => { const was = this.docs.get(d.id); return !was || !!d.gone || was.path !== d.path || was.part !== d.part || was.shut !== d.shut; }));
    if (e.type === "rows") {
      const fresh = new Set<string>();
      for (const g of e.groups) { const m = this.groups.get(g.id); if (!m || g.lt >= m.lt) { this.groups.set(g.id, g); this.own.setGroup(g); } }
      for (const d of e.docs) {
        if (d.gone) { this.docs.delete(d.id); this.sel.delete(d.id); this.own.dropDoc(d.id); this.looks.delete(d.id); this.names.drop(d.id); continue; }
        if (this.docs.get(d.id)?.stamp !== d.stamp) this.asked.delete(d.id);
        this.docs.set(d.id, d); this.own.setDoc(d);
        const part = d.part ?? "";
        if (!this.met.has(part)) { this.met.add(part); fresh.add(part); }
      }
      this.relayout();
      // The first windows of a storage: show where they are.
      if (fresh.size) { const c = this.camera, r = this.met.size > 1 ? this.around((d) => fresh.has(d.part ?? "")) : null, to = c.fit(r ?? this.l.bounds, { pad: 44, max: 1 }); if (r) c.fly(to); else c.set(to); }
      this.ask(); this.lookSoon();
    } else if (e.type === "part") { if (this.parts.get(e.part.id)?.name !== e.part.name) this.changed(true); this.parts.set(e.part.id, e.part); this.later(); }
    else if (e.type === "parts") {
      if (e.name) this.name = e.name;
      this.parts = new Map(e.parts.map((p) => [p.id, p]));
      for (const d of [...this.docs.values()]) if (d.part && !this.parts.has(d.part)) { this.docs.delete(d.id); this.sel.delete(d.id); this.own.dropDoc(d.id); this.met.delete(d.part); }
      this.relayout(); this.lookSoon();
    } else if (e.type === "read") { for (const id of e.ids) this.asked.delete(id); this.askAgain(); if (e.ids.length) this.later(); }
    else if (e.type === "sync") { this.syncs.set(e.part ?? "", e.sync); this.later(); }
    else if (e.type === "notice") this.say(e.text, e.tone);
  }

  /** Changes that somebody suggested and nobody has answered yet. */
  suggested: Listed[] = [];
  /** How many more a sync service has announced and not brought yet. */
  late = 0;
  private async askSuggested(): Promise<void> {
    if (this.store.kind !== "desktop") return;
    // Only the desktop app keeps suggestions so far.
    const all = (await (this.store as DesktopStore).bridge.call("suggestions").catch(() => null)) as { list: Listed[]; late: number } | null;
    this.suggested = all?.list ?? []; this.late = all?.late ?? 0;
    this.bump();
  }

  /** A new document's row travels separately from the answer that names it, and can arrive a moment later. */
  async arrived(id: string): Promise<void> { for (let i = 0; i < 300 && !this.docs.has(id); i++) await new Promise((r) => setTimeout(r, 10)); }

  /** Has pages drawn, nearest first: every page of a small wall, or whatever is close enough to read on a large one. */
  private ask(): void {
    if (this.asleep || !this.here && !this.few) return; // nobody knows yet which part will be looked at
    if (this.afar.size && this.camera.cam.k * PAGE_W >= 44) this.l.inside(this.camera.seen(), (id) => { if (this.afar.delete(id)) this.shrink(id); });
    const writing = this.open?.id, job = (d: Doc) => { if (d.id !== writing && drawable(d) && !stillOf(keyOf(d))) want({ id: d.id, key: keyOf(d), path: d.path, read: () => this.store.read(d.id).then((r) => r.bytes), picture: () => this.store.picture(d.id, true).catch(() => "") }); };
    if (this.few) { for (const d of this.docs.values()) job(d); return; }
    const near = new Set<string>(), s = this.camera.seen(), c = this.camera;
    if (c.cam.k * PAGE_W >= READABLE) this.l.inside({ x: s.x - s.w * 0.5, y: s.y - s.h * 0.5, w: s.w * 2, h: s.h * 2 }, (id) => near.add(id));
    // Whoever spread out a long document wants to see its pages, also from farther away. A few of them, or it would never end.
    else if (c.cam.k * PAGE_W >= 11) this.l.inside(s, (id, _x, _y, _rows, wide) => { if (wide > 1 && near.size < 6) near.add(id); });
    only(near);
    for (const id of near) { const d = this.docs.get(id); if (d) job(d); }
    if (stillKeys().length > FEW * 1.5) for (const key of evict(FEW)) { const id = key.slice(0, key.indexOf(".")); if (id !== writing) this.before.delete(id); }
  }

  /** A rough picture of a document that hasn't been drawn, once the store has one. */
  lookOf(id: string): Omit<Look, "id"> | undefined {
    if (!this.asked.has(id)) {
      this.asked.add(id);
      if (!this.toAsk.size) setTimeout(() => void this.fetchLooks(), 30);
      this.toAsk.add(id);
    }
    return this.looks.get(id);
  }
  private async fetchLooks(): Promise<void> {
    const ids = [...this.toAsk];
    this.toAsk.clear();
    const got = new Set<string>();
    for (const { id, ...look } of await this.store.looks(ids).catch(() => [])) { this.looks.delete(id); this.looks.set(id, look); got.add(id); }
    if (this.looks.size > 40_000) for (const id of [...this.looks.keys()].slice(0, 10_000)) { this.looks.delete(id); this.asked.delete(id); }
    for (const id of ids) if (!got.has(id)) this.shrink(id);
    if (got.size) this.later();
  }
  /** Pictures that would have to travel here first. They wait until someone goes closer. */
  private afar = new Set<string>();
  /** Pictures are made small here, because the window is the one who knows how to read them. */
  private shrink(id: string): void {
    const d = this.docs.get(id), seen = () => { const r = this.l.rect(id), s = this.camera.seen(); return !!r && r.x < s.x + s.w && s.x < r.x + r.w && r.y < s.y + s.h && s.y < r.y + r.h; };
    if (!d) return;
    if ((this.parts.get(d.part ?? "")?.kind ?? "folder") !== "folder" && this.camera.cam.k * PAGE_W < 44) { this.afar.add(id); return; }
    thumb(d, this.store, seen, (look) => { if (look) { this.looks.set(id, look); this.later(); } else this.asked.delete(id); });
  }

  /** The pages to show for a document: its own, or the ones before the last edit until those are drawn. */
  stillFor(id: string): Still | undefined {
    const d = this.docs.get(id), s = d && stillOf(keyOf(d));
    if (s) this.before.set(id, s);
    return s ?? this.before.get(id);
  }
  get undrawn(): number { return drawing(); }

  private drawn(key: string): void {
    const id = key.slice(0, key.indexOf(".")), d = this.docs.get(id), s = stillOf(key);
    if (!d || !s || keyOf(d) !== key) return;
    const old = this.before.get(id), had = this.pagesOf(id);
    if (old && old.key !== key) dropStill(old.key);
    this.before.set(id, s);
    const n = Math.max(1, s.pages.length);
    if (this.counts.get(key) !== n) {
      const held = this.pin(d.fit && this.written.has(id) ? [id] : []);
      this.counts.delete(key); this.counts.set(key, n); this.saveCounts();
      // Mostly it is as long as it was thought to be, and then no way of looking has to be sorted again.
      if (had !== n) this.changed();
      this.own.recount(id); this.plan?.l.recount(id);
      this.measure();
      // Writing made it longer. It stays where it is, even if a neighbour was moved more recently.
      const slid = held.filter((h) => { const g = this.own.group(h.id); return g && (g.x !== h.x || g.y !== h.y); });
      if (slid.length) { for (const g of slid) { const row = { ...this.groups.get(g.id)!, ...g, lt: Date.now() }; this.groups.set(g.id, row); this.own.setGroup(row); } this.measure(); void this.store.patch([], slid).catch(() => {}); }
    }
    this.lookSoon();
    this.later();
  }
  private saveTimer = 0;
  private saveCounts(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => { try { localStorage.setItem(COUNTS, JSON.stringify([...this.counts].slice(-4000))); } catch { /* private window */ } }, 500);
  }

  pagesOf = (id: string): number => { const d = this.docs.get(id); return d ? (this.counts.get(keyOf(d)) ?? this.before.get(id)?.pages.length ?? this.looks.get(id)?.pages ?? 1) || 1 : 1; };
  /** Documents have come, gone or changed. */
  relayout(): void { this.areas.clear(); this.own.update(); if (this.plan) this.replan(); this.bump(); }
  /** Only sizes have changed. */
  private measure(): void { this.own.update(); this.plan?.l.update(); this.bump(); }

  // ── Other ways of looking ─────────────────────────────────────────────────

  private cameFrom: Cam | null = null;
  private planned = 0;
  /** How long the last sorting took. */
  private sorting = 0;
  /** Goes up whenever a file, its place or its length changes. An arrangement from before that is out of date. */
  private edits = 0;
  private planOf = { as: "", turn: -1 };
  private lastPlan: { as: string; turn: number; plan: Plan } | null = null;
  /** Goes up when a file comes, goes, or is called something else. Hundreds of thousands of names are put in order for each. */
  private files = 0;
  private changed(files = false): void { this.edits++; if (files) this.files++; this.lastPlan = null; }
  private replan(now = false): void {
    // Nothing moves while someone is writing, and a very large wall isn't sorted again for every single file.
    const wait = now ? 0 : this.open ? 1000 : this.docs.size > 3000 ? Math.max(0, Math.max(900, this.sorting * 6) - (performance.now() - this.planned)) : 0;
    clearTimeout(this.planTimer);
    if (wait) { this.planTimer = window.setTimeout(() => { if (this.plan) { this.replan(); this.bump(); } }, wait); return; }
    const began = performance.now();
    this.planned = began;
    // Going back and forth between two ways of looking: the one before is still there, unless a file has changed since.
    const as = this.view.pick ? "" : `${this.view.by} ${this.view.only ?? ""}`, left = this.plan && this.planOf.as ? { ...this.planOf, plan: this.plan } : null, had = now && as && this.lastPlan?.as === as && this.lastPlan.turn === this.edits ? this.lastPlan.plan : null;
    this.lastPlan = left?.turn === this.edits && left.as !== as ? left : this.lastPlan?.turn === this.edits && this.lastPlan.as !== as ? this.lastPlan : null;
    this.planOf = { as, turn: this.edits };
    if (had) { this.plan = had; return; }
    const several = this.parts.size > 1, { by, only } = this.view;
    this.plan = by === "folder" && !only && !this.view.pick ? null : planView(this.view, by === "folder" ? this.own.inOrder(this.docs.keys()).map((id) => this.docs.get(id)!) : [...this.docs.values()], (d) => (several ? (this.parts.get(d.part ?? "")?.name ?? "") : ""), this.pagesOf);
    this.planned = performance.now(); this.sorting = this.planned - began;
  }
  private planTimer = 0;
  /** The way of looking that is being worked out right now. */
  turning: View | null = null;
  /** From the menu. On a very large wall it takes a moment, so what was chosen shows first. */
  turnTo(to: Partial<View>): void {
    if (this.docs.size < 20_000) { this.setView(to); return; }
    this.turning = { ...this.view, ...to }; this.bump();
    requestAnimationFrame(() => setTimeout(() => { this.turning = null; this.setView(to); this.bump(); }));
  }
  setView(to: Partial<View>): void {
    const v = { ...this.view, ...to };
    if (v.by === this.view.by && v.only === this.view.only && (v.pick ?? null) === (this.view.pick ?? null)) return;
    this.spot = null;
    void this.close();
    this.sheets = this.sheets.filter((s) => s.phase === "closing");
    this.sel.clear(); this.renaming = null; this.reading = null;
    if (!this.viewed) this.cameFrom = this.camera.cam;
    this.view = v;
    this.replan(true);
    this.camera.stop();
    // Your own arrangement comes back where you left it.
    this.camera.set(this.viewed || !this.cameFrom ? this.start() : this.cameFrom);
    if (!this.viewed) { this.cameFrom = null; this.notices = this.notices.filter((n) => n.text !== ONLY_LOOKING); }
    if (this.find) this.look(this.typed);
    this.ask(); this.bump();
  }
  /** The page that is open can be written in, now or as soon as its editor is there. */
  writable(): boolean { const d = this.open && this.docs.get(this.open.id); return !!d && editable(d); }
  /** Moving things around only makes sense in your own arrangement. */
  onlyLooking(): boolean {
    if (this.viewed) this.say(ONLY_LOOKING, "calm", { label: "Go back", run: () => this.setView({ by: "folder", only: null, pick: null }) });
    return this.viewed;
  }

  /** The part of the wall that these documents take up. */
  around(which: (d: Doc) => boolean): Rect | null {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const d of this.docs.values()) if (which(d)) { const r = this.l.rect(d.id); if (r) { x0 = Math.min(x0, r.x); y0 = Math.min(y0, r.y); x1 = Math.max(x1, r.x + r.w); y1 = Math.max(y1, r.y + r.h); } }
    return x1 > x0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  }
  private map: { rev: number; of: Lattice | null; list: Region[] } = { rev: -1, of: null, list: [] };
  /** Folders as areas of the wall, for finding your way from far off. */
  regions(): Region[] { if (this.map.rev !== this.l.frames || this.map.of !== this.l) this.map = { rev: this.l.frames, of: this.l, list: regionsOf(this) }; return this.map.list; }
  /** The window at a spot on the wall. */
  at(x: number, y: number): { id: string; title: boolean } | null { let hit: { id: string; title: boolean } | null = null; this.l.inside({ x, y, w: 0.01, h: 0.01 }, (id, _x, top) => { hit = { id, title: y - top < STRIP }; }); return hit; }
  /** The document nearest the middle of the screen, once someone has gone closer to a part of the wall. New ones are put beside it. */
  private middle(): Doc | undefined {
    const c = this.camera, s = c.seen(), b = this.l.bounds, m = c.toWorld(c.w / 2, (c.h + c.top) / 2), on = this.at(m.x, m.y);
    if ((s.x <= b.x && s.y <= b.y && s.x + s.w >= b.x + b.w && s.y + s.h >= b.y + b.h) || c.cam.k * PAGE_W < 60) return undefined;
    if (on) return this.docs.get(on.id);
    let best: string | null = null, cost = Infinity;
    this.l.inside(c.seen(), (id, x, y, _rows, wide) => { const n = Math.abs(x + (wide * PAGE_W) / 2 - m.x) + Math.abs(y + CELL_H / 2 - m.y); if (n < cost) { best = id; cost = n; } });
    return best ? this.docs.get(best) : undefined;
  }

  // ── Changing things, with undo ────────────────────────────────────────────

  /** `first` is a group that is being put down. It stays exactly there, and whatever it lands on makes room. */
  change(p: Patch, how: "do" | "undo" | "redo" = "do", first?: string): void {
    if (!p.docs.length && !p.groups.length) return;
    this.changed(p.docs.some((d) => d.path !== undefined));
    const back: Patch = { docs: [], groups: [] }, touched = new Set<string>(), shown = new Map(this.own.bodies.map((b) => [b.id, { x: b.x, y: b.y }]));
    for (const m of p.docs) {
      const d = this.docs.get(m.id);
      if (!d) continue;
      back.docs.push(Object.fromEntries(["id", ...Object.keys(m)].map((k) => [k, d[k as keyof Doc] ?? (k === "shape" ? "" : undefined)])) as unknown as MetaPatch);
      if (m.grp && m.grp !== d.grp) touched.add(d.grp);
      const next = { ...d, ...m };
      this.docs.set(d.id, next); this.own.setDoc(next);
      const here = this.plan?.places.get(d.id);
      if (here) { Object.assign(here, { fit: next.fit, min: next.min, rows: next.rows }); this.plan!.l.setDoc({ ...next, ...here }); }
    }
    const old = new Map<string, Group | undefined>(), put = (g: GroupPatch, lt = Date.now()) => { if (!old.has(g.id)) old.set(g.id, this.groups.get(g.id)); const next = { name: "", x: 0, y: 0, gone: false, ...this.groups.get(g.id), ...g, lt }; this.groups.set(g.id, next); this.own.setGroup(next); };
    for (const g of p.groups) put(g, g.id === first ? Infinity : undefined);
    if (first) { const rooms = this.own.update().makeRoom(first); for (const g of rooms) put(g); p.groups.push(...rooms); put({ id: first }); }
    for (const g of p.groups) touched.add(g.id);
    if (p.docs.some((d) => d.shape !== undefined)) this.own.rebind();
    // Undo goes back to where things were showing, which is not always where they had been put.
    for (const id of touched) { const g = old.has(id) ? old.get(id) : this.groups.get(id), at = shown.get(id); back.groups.push(g ? { id, name: g.name, gone: g.gone, x: at?.x ?? g.x, y: at?.y ?? g.y, ...(p.groups.some((q) => q.id === id && (q.set !== undefined || q.box !== undefined)) ? { set: g.set ?? "", box: g.box ?? "" } : {}) } : { id, gone: true }); }
    (how === "undo" ? this.redoStack : this.undoStack).push(back);
    if (how === "do") this.redoStack = [];
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.measure();
    this.settle();
    this.store.patch(p.docs, p.groups).catch((e) => this.say(`That move wasn't saved: ${e instanceof Error ? e.message : e}`, "warn"));
  }
  undo = () => { const p = this.undoStack.pop(); if (p) { this.showOwn(p); this.change(p, "undo"); } };
  redo = () => { const p = this.redoStack.pop(); if (p) { this.showOwn(p); this.change(p, "redo"); } };
  /** Nothing is moved out of sight: what changes your own arrangement is shown there. */
  private showOwn(p: Patch): void { if (this.viewed && (!p.docs.length || p.docs.some((d) => d.grp !== undefined))) this.setView({ by: "folder", only: null, pick: null }); }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  /** Lets windows glide to their new places, but only just after something was moved on purpose. */
  settling = false;
  private settleTimer = 0;
  settle(): void { this.settling = true; clearTimeout(this.settleTimer); this.settleTimer = window.setTimeout(() => { this.settling = false; this.bump(); }, 320); }

  /** Holds a group where it is showing now, so that when it grows its neighbours move and it doesn't. */
  private pin(ids: Iterable<string>): GroupPatch[] {
    const out = new Map<string, GroupPatch>();
    for (const id of ids) { const g = this.own.groupOf(id); if (g) out.set(g.id, { id: g.id, x: g.x, y: g.y }); }
    return [...out.values()];
  }

  drop(ids: string[], d: Drop): void {
    if (this.onlyLooking()) return;
    const p = applyDrop(this.l, this.docs, ids, d, randomId);
    if (d.kind === "free") { this.change(p, "do", p.groups[0]!.id); return; }
    const g = this.l.group(d.grp)!;
    p.groups.push({ id: g.id, x: g.x, y: g.y });
    this.change(p);
  }
  dropFor(wx: number, wy: number, ids: ReadonlySet<string>): Drop {
    let rows = 0;
    for (const id of ids) { rows += this.l.slot(id)?.rows ?? ROWS_PER_PAGE; if (rows > 12) break; }
    return dropAt(this.l, wx, wy, ids, Math.min(rows, 12));
  }
  moveGroup(id: string, x: number, y: number): void { if (!this.onlyLooking()) this.change({ docs: [], groups: [{ id, x, y }] }, "do", id); }
  /** What stands behind an area, and the box it is kept in. */
  dress(id: string, how: { set?: string; box?: string }): void {
    if (this.onlyLooking()) return;
    const g = this.own.group(id), was = this.groups.get(id);
    if (!g || !was) return;
    if (how.box !== undefined && isShut(how.box) && this.open && this.docs.get(this.open.id)?.grp === id) void this.close();
    if (isShut(was.box) && how.box !== undefined && !isShut(how.box)) { const r = this.own.frame(g); this.burst = { grp: id, x: r.x + r.w / 2, y: r.y + r.h * 0.6 }; setTimeout(() => { this.burst = null; this.bump(); }, 560); }
    this.change({ docs: [], groups: [{ id, x: g.x, y: g.y, ...how }] });
    if (how.box !== undefined && isShut(how.box)) { for (const d of [...this.sel]) if (this.docs.get(d)?.grp === id) this.sel.delete(d); this.bump(); }
  }
  /** A box that was opened just now. Its documents come out of it. */
  burst: { grp: string; x: number; y: number } | null = null;
  /** What closing would make of it: a shelf becomes a row of spines, and papers go into a box. */
  closesTo(id: string): string {
    const g = this.groups.get(id), { behind, closed } = this.areaOf(id), name = g?.set || behind;
    if (g?.box) return boxOf(g.box);
    if (closed) return closed;
    const first = this.l.within(id)[0], d0 = first && this.docs.get(first.id);
    if (d0 && partsOf(this.thingOf(d0)).kind === "card") return "deck";
    return SETS[name]?.shelf || this.l.within(id).some((d) => { const q = this.docs.get(d.id); return q && this.thingOf(q); }) ? "spines" : "box";
  }
  /** The look has changed, and with it how wide things are. */
  restyled(): void { this.own.rebind(); this.relayout(); }
  openBox(id: string): void { const g = this.groups.get(id); if (g && isShut(g.box)) { this.dress(id, { box: `${g.box} open` }); const b = this.own.group(id); if (b) this.zoomTo(this.own.frame(b)); } }
  /** Before going to a document: it may lie in a closed box. */
  private reach(id: string): void { const d = this.docs.get(id), g = d && this.groups.get(d.grp); if (g && !this.viewed && isShut(g.box)) this.dress(g.id, { box: `${g.box} open` }); }
  nameGroup(id: string, name: string): void { if (this.onlyLooking()) return; const g = this.l.group(id); this.change({ docs: [], groups: [{ id, name: name.trim(), ...(g ? { x: g.x, y: g.y } : {}) }] }); }

  unfold(ids: string[], on: boolean): void { this.change({ docs: ids.map((id) => ({ id, fit: on, min: false, ...(on ? {} : { rows: ROWS_PER_PAGE }) })), groups: this.pin(ids) }); }
  minimize(ids: string[], on: boolean): void { if (on && this.open && ids.includes(this.open.id)) void this.close(); this.change({ docs: ids.map((id) => ({ id, min: on })), groups: this.pin(ids) }); }
  /** While the bottom edge is being dragged. Everything below follows along. */
  stretch(id: string, rows: number): void {
    if (this.pull?.rows === rows && this.pull.id === id) return;
    const d = this.docs.get(id), g = d && this.l.groupOf(id);
    if (!d || !g) return;
    if (!this.pull && !this.plan) this.own.setGroup({ ...this.groups.get(g.id)!, x: g.x, y: g.y, lt: Infinity });
    this.pull = { id, rows };
    this.l.setDoc({ ...d, ...this.plan?.places.get(id), rows, fit: false, min: false });
    this.settle(); this.measure();
  }
  stretched(): void {
    const p = this.pull, d = p && this.docs.get(p.id);
    this.pull = null;
    if (!p || !d) return;
    const pins = this.pin([p.id]);
    this.own.setDoc(d); const g = this.groups.get(d.grp); if (g) this.own.setGroup(g);
    this.own.update();
    const all = this.pagesOf(p.id) * ROWS_PER_PAGE;
    this.change({ docs: [{ id: p.id, rows: p.rows, fit: p.rows >= all && all > ROWS_PER_PAGE, min: false }], groups: pins });
  }


  /** Gathers the selection into one named group where most of it already is. */
  group(ids: string[]): void {
    if (!ids.length || this.onlyLooking()) return;
    const list = this.inOrder(ids), at = this.l.rect(list[0]!)!;
    const patch = applyDrop(this.l, this.docs, list, { kind: "free", x: Math.round(at.x / UNIT), y: Math.round(at.y / ROW), mark: at }, randomId);
    const { id } = patch.groups[0]!;
    patch.groups[0]!.name = "New group";
    this.change(patch, "do", id);
    this.sel.clear();
    // From the list, over to where the new group stands. It is waiting for a name there.
    const made = this.own.group(id); if (this.listing) { this.turnList(false); if (made) this.zoomTo(this.own.frame(made)); }
    this.renaming = `g:${id}`;
    this.bump();
  }
  /** What stands on the wall in place of its page: a case, a book, or nothing special. */
  thingOf(d: Doc): string { const s = this.shapeOf(d); return s && !d.min && isThing(s) ? s : ""; }
  /** Whether it turns into its page when someone comes close. */
  opensNear(d: Doc): boolean { return (said(looks.now.rules, "near", d.path) ?? looks.now.near) === "page"; }
  /** Its shape: its own, or what the rules of the look say, or the look itself. */
  shapeOf(d: Doc): string { return d.shape || (said(looks.now.rules, "as", d.path) ?? looks.now.shape ?? ""); }
  /** What the look says about an area. Worked out once, until something moves. */
  private areas = new Map<string, { behind: string; closed: string }>();
  areaOf(id: string): { behind: string; closed: string } {
    let a = this.areas.get(id);
    if (!a) { const { rules, set, closed } = looks.now, paths = rules ? this.l.within(id).flatMap((d) => this.docs.get(d.id)?.path ?? []) : []; this.areas.set(id, a = { behind: saidOf(rules, "behind", paths) ?? set ?? "", closed: saidOf(rules, "closed", paths) ?? closed ?? "" }); }
    return a;
  }
  /** The outline a document has: its own, or the one the look gives to all. */
  outlineOf(d: Doc, w: number, h: number): string {
    const s = this.shapeOf(d);
    if (!s || d.min || s === "plain" || isThing(s)) return "";
    const key = `${d.id} ${w} ${h} ${s}`;
    let o = this.outlines.get(key);
    if (o === undefined) { if (this.outlines.size > 8000) this.outlines.clear(); this.outlines.set(key, (o = outline(s, w, h, d.id))); }
    return o;
  }
  private outlines = new Map<string, string>();
  /** Gives windows a shape. Empty is whatever the look says. */
  shape(to: { id: string; shape: string }[]): void { if (!this.onlyLooking()) this.change({ docs: to.filter((t) => this.docs.has(t.id)), groups: [] }); }
  /** Cuts windows so that they fit into each other wherever they touch. */
  puzzle(ids: Iterable<string>): number {
    const all = [...ids].flatMap((id) => { const r = this.l.rect(id), d = this.docs.get(id); return r && d && !d.min ? [{ id, ...r }] : []; }), out = [...puzzle(all)].map(([id, shape]) => ({ id, shape }));
    this.shape(out);
    return out.filter((o) => o.shape !== "jigsaw 0 0 0 0").length;
  }

  /** What an agent may ask of the window. The desktop app has checked by then that it is allowed. */
  forAgent(what: string, data: unknown): unknown {
    if (this.viewed && ["free", "dress", "shape", "puzzle", "group"].includes(what)) throw new Error("The person is looking at the wall another way right now. Ask them to go back to their own order first.");
    if (what === "free") return true;
    if (what === "where") { const seen: string[] = []; this.l.inside(this.camera.seen(), (id) => { seen.push(id); }); return { seen: seen.length > 60 ? [] : this.inOrder(seen), selected: this.inOrder(this.sel), open: this.open?.id ?? null }; }
    if (what === "show") { const id = String(data); this.reach(id); const r = this.l.rect(id); if (!r) throw new Error("That document isn't in this view."); this.sel = new Set([id]); this.zoomTo(r); this.bump(); return true; }
    if (what === "layout") return (data as string[]).flatMap((id) => { const r = this.l.rect(id), d = this.docs.get(id); return r && d ? [{ id, title: titleOf(d.path), x: r.x, y: Math.round(r.y), w: r.w, h: Math.round(r.h), ...(d.shape ? { shape: d.shape } : {}) }] : []; });
    if (what === "dress") { const { ids, set, box } = data as { ids: string[]; set?: string; box?: string }, on = new Set(ids.map((i) => this.docs.get(i)?.grp).filter((g) => g !== undefined)); for (const g of on) this.dress(g, { ...(set === undefined ? {} : { set }), ...(box === undefined ? {} : { box }) }); return on.size; }
    if (what === "shape") { this.shape(data as { id: string; shape: string }[]); return true; }
    if (what === "puzzle") return this.puzzle(data as string[]);
    if (what === "group") {
      const { ids, name, columns } = data as { ids: string[]; name: string; columns: number }, here = ids.filter((id) => this.docs.has(id)), list = columns ? here : this.inOrder(here), at = list.length ? this.l.rect(list[0]!) : undefined;
      if (!at) throw new Error("Those documents aren't on this wall.");
      const patch = applyDrop(this.l, this.docs, list, { kind: "free", x: Math.round(at.x / UNIT), y: Math.round(at.y / ROW), mark: at }, randomId);
      patch.groups[0]!.name = name;
      if (columns) { const r = inRows(list.map((id) => this.l.slot(id)?.rows ?? ROWS_PER_PAGE), columns); patch.docs.forEach((d, i) => Object.assign(d, r.at[i])); }
      this.change(patch, "do", patch.groups[0]!.id);
      return true;
    }
    throw new Error("The window doesn't do that.");
  }
  /** Closes up a group into even columns, in name order, or into as many as someone wants. */
  tidy(grp: string, columns?: number): void {
    if (this.onlyLooking()) return;
    const g = this.l.group(grp);
    if (!g) return;
    const ids = g.cols.flatMap((c) => c.ids).sort((a, b) => byName(this.docs.get(a)!.path, this.docs.get(b)!.path)), r = inRows(ids.map((id) => g.slots.get(id)!.rows), columns);
    this.change({ docs: ids.map((id, i) => ({ id, ...r.at[i]! })), groups: this.pin(ids.slice(0, 1)) });
  }
  /** Reading order: group by group, left to right, then down. */
  inOrder(ids: Iterable<string>): string[] { return this.l.inOrder(ids); }

  rename(id: string, name: string): void {
    const d = this.docs.get(id);
    this.renaming = null;
    this.bump();
    // A slash in a name would be a new folder, and the file would move into it.
    const called = name.trim().replace(/[/\\]/g, "-");
    if (!d || d.shut || !called || called === titleOf(d.path)) return;
    this.change({ docs: [{ id, path: join(dirOf(d.path), `${called}${extOf(d.path) ? `.${extOf(d.path)}` : ""}`) }], groups: [] });
  }

  /** Each copy of a file is deleted by itself. If this is the last one, it takes a second click. */
  /** Whether another file on the wall has the same name. */
  private twins(d: Doc): boolean { const name = baseOf(d.path); for (const o of this.docs.values()) if (o.id !== d.id && baseOf(o.path) === name) return true; return false; }
  async remove(ids: string[], sure = false): Promise<void> {
    const docs = ids.map((i) => this.docs.get(i)).filter((d) => d !== undefined), names = docs.map((d) => baseOf(d.path) || "That place"), what = names.length === 1 ? names[0] : `${names.length} documents`, { store } = this, desk = store.kind === "desktop";
    if (!names.length) return;
    let on: string[] = [];
    if (store.others && !this.shared) {
      // Words that were typed a moment ago belong to the copy that stays.
      await this.flush().catch(() => false);
      const slow = setTimeout(() => this.say(ASKING), 500), o = await store.others(ids).catch((): Others => ({ only: [], unsure: ids, on: [] }));
      clearTimeout(slow); this.notices = this.notices.filter((n) => n.text !== ASKING); this.bump();
      const alone = o.only.length || o.unsure.length;
      if (alone && !sure) {
        const lone = o.only.length ? o.only : o.unsure, n = ids.length, m = lone.length, many = m > 1, first = this.docs.get(lone[0]!), name = first ? (this.twins(first) ? first.path : baseOf(first.path)) : "One file";
        const it = many ? (m === n ? `These ${m.toLocaleString()} files` : `${m.toLocaleString()} of these ${n.toLocaleString()} files`) : n > 1 ? `${name}, one of these ${n.toLocaleString()} files,` : name, low = it.replace(/^These/, "these").replace(/,$/, "");
        const text = !o.only.length ? `The cloud can’t be reached, so it isn’t certain that there is another copy of ${low}.` : desk ? `${it} ${many ? "are" : "is"} only on this computer. The cloud doesn’t have ${many ? "these versions" : "this version"}.` : `${it} ${many ? "are" : "is"} only in the cloud the way ${many ? "they are" : "it is"} now. None of your computers has ${many ? "these versions" : "this version"}.`;
        // The button says how much it deletes, which can be more than what the sentence is about.
        const label = n === 1 ? (desk ? "Move to the trash" : o.only.length ? "Delete the last copy" : "Delete it anyway") : desk ? `Move all ${n.toLocaleString()} to the trash` : `Delete all ${n.toLocaleString()}`;
        this.say(`Nothing has been deleted yet. ${text}`, "warn", { label, run: () => void this.remove(ids, true) });
        return;
      }
      if (!alone) ({ on } = o);
    }
    if (this.open && ids.includes(this.open.id)) await this.close();
    this.sheets = this.sheets.filter((q) => !ids.includes(q.id));
    this.sel.clear();
    try {
      await this.store.remove(ids);
      const kept = on.length ? ` ${on.length > 1 ? `${on.slice(0, -1).join(", ")} and ${on.at(-1)} keep` : `${on[0]![0]!.toUpperCase()}${on[0]!.slice(1)} keeps`} ${on.length > 1 ? "their" : "its"} ${names.length > 1 ? "copies" : "copy"}.` : "";
      if (!store.putBack) { this.say(`${what} moved to the trash.${kept}`); return; }
      const gone = docs.filter((d) => !this.docs.has(d.id)), back = () => { store.putBack!(gone).then(() => this.say(`${what} ${gone.length === 1 ? "is" : "are"} back.`), (e) => this.say(`That didn't work: ${e instanceof Error ? e.message : e}`, "warn", { label: "Try again", run: back })); };
      if (gone.length) this.say(this.shared ? `${what} taken out of this view. The ${gone.length === 1 ? "file stays" : "files stay"} where ${gone.length === 1 ? "it is" : "they are"}.` : `${what} deleted from this wall.${kept}`, "calm", { label: "Put back", run: back });
    } catch (e) { this.say(`Couldn’t delete ${what}: ${e instanceof TypeError ? "the cloud can’t be reached right now" : e instanceof Error ? e.message.replace(/\.$/, "") : e}.`, "warn"); }
  }

  async add(files: { path: string; bytes: Uint8Array; at?: number }[], place: { x: number; y: number } | null): Promise<void> {
    const made: Doc[] = [], under = place && this.at(place.x, place.y), part = (under ? this.docs.get(under.id) : this.middle())?.part;
    for (const f of files) try { made.push(await this.store.create(f.path, f.bytes, null, part, f.at)); } catch (e) { this.say(`${baseOf(f.path)} wasn't added: ${e instanceof Error ? e.message : e}`, "warn"); }
    if (!made.length) return;
    await Promise.all(made.map((d) => this.arrived(d.id)));
    const ids = made.map((d) => d.id);
    if (place && !this.viewed) this.drop(ids, this.dropFor(place.x, place.y, new Set(ids)));
    this.sel = new Set(ids);
    this.bump();
  }

  async newDocument(): Promise<void> {
    const { blankDocumentBytes } = await import("@docx-editor.dev/core/editor");
    const near = this.docs.get(this.open?.id ?? [...this.sel][0] ?? "") ?? this.middle();
    const d = await this.store.create(join(dirOf(near?.path ?? ""), "Untitled.docx"), new Uint8Array(blankDocumentBytes()), null, near?.part);
    await this.arrived(d.id);
    // A view that has no place for it gives way.
    if (!this.l.slot(d.id)) this.reach(d.id);
    if (!this.l.slot(d.id)) { this.replan(true); if (!this.l.slot(d.id)) this.setView({ by: "folder", only: null, pick: null }); }
    this.openDoc(d.id, 0, null);
  }

  /** Opens a document in the program it belongs to. What is saved there shows up here by itself. On the web it is handed over as a file. */
  async outside(id: string): Promise<void> {
    const d = this.docs.get(id), desk = this.store.kind === "desktop" ? (this.store as DesktopStore).bridge : null;
    if (!d) return;
    try {
      if (this.open?.id === id) await this.close();
      if (onlineOf(d.path)) {
        const at = addressIn(d.path, new TextDecoder().decode((await this.store.read(id)).bytes));
        if (at) { window.open(at, "_blank", "noopener"); return; }
      }
      if (desk) { await desk.call("openOutside", id); return; }
      const { bytes } = await this.store.read(id), a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes as BlobPart])); a.download = baseOf(d.path); a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
    } catch (e) { this.say(`Couldn't open ${baseOf(d.path)}: ${e instanceof Error ? e.message : e}`, "warn"); }
  }
  /** Everything that is showing. */
  selectAll(): void { this.sel = new Set([...this.docs.keys()].filter((id) => this.l.slot(id))); this.bump(); }

  // ── Looking around ────────────────────────────────────────────────────────

  whole(): void { this.reading = null; this.camera.fly(this.camera.fit(this.l.bounds, { pad: 44, max: 1 })); }
  zoomTo(r: Rect, max = 1.4): void { this.camera.fly(this.camera.fit(r, { pad: 24, max })); }
  /** The first page a window shows. While you search, folded windows turn to the first page that matches. */
  firstOf(id: string): number {
    const w = this.l.slot(id), n = this.pagesOf(id);
    if (!w || w.rows * w.wide >= n * ROWS_PER_PAGE) return 0;
    const hit = this.find?.pageFor(id);
    return Math.min(hit ?? this.leaf.get(id) ?? 0, n - 1);
  }
  turn(id: string, by: number): void {
    const n = Math.max(0, Math.min(this.pagesOf(id) - 1, this.firstOf(id) + by)), s = this.open;
    if (s?.id === id && s.turn) { s.turn(n); return; }
    this.leaf.set(id, n);
    this.bump();
  }
  /** Slides the wall so that a page sits exactly where the editor had it. */
  lineUp(id: string, page: number, left: number, top: number): void {
    const c = this.cell(id, page), cam = this.camera, { x, y, k } = cam.cam;
    if (!c || cam.moving || !this.isWhole(id)) return;
    const to = { x: left - c.x * k, y: top - (c.y + STRIP) * k, k };
    if (Math.abs(to.y - y) > 1 || Math.abs(to.x - x) > 1) cam.set(to);
  }
  private isWhole(id: string): boolean { const s = this.l.slot(id); return !!s && s.rows * s.wide >= this.pagesOf(id) * ROWS_PER_PAGE; }
  /** Where one page of a document is on the wall. */
  cell(id: string, page: number): Rect | null {
    const r = this.l.rect(id), wide = this.l.slot(id)?.wide ?? 1, i = Math.max(0, page - this.firstOf(id));
    if (!r) return null;
    const y = r.y + Math.floor(i / wide) * CELL_H;
    return { x: r.x + (i % wide) * PAGE_W, y, w: PAGE_W, h: Math.min(CELL_H, r.y + r.h - y) };
  }

  private going: { id: string; page: number; to: Cam; at: number } | null = null;
  /** Steps up to a page and, if it can be edited, opens it right there. */
  openDoc(id: string, page: number, at: { x: number; y: number } | null): void {
    const d = this.docs.get(id);
    if (!d) return;
    if (d.shut) { this.sel = new Set([id]); this.say(NOT_YOURS); this.bump(); return; }
    if (kindOf(d.path) === "view") { void this.openView(id); return; }
    const was = this.open;
    if (was?.id !== id && this.reading !== id) this.fromList = false;
    if (was && was.id !== id) void this.close();
    if (d.min) this.minimize([id], false);
    const c = this.cell(id, page);
    if (!c) return;
    // A case or a card is looked at as a whole first. Another click goes right up to it.
    if (this.thingOf(d) && !this.opensNear(d) && !editable(d)) {
      const all = this.camera.fit(c, { pad: 14, max: 1.4 }), is = this.camera.cam;
      if (is.k < all.k * 0.97 || (this.reading !== id && is.k <= all.k * 1.03)) { if (is.k < all.k * 0.97) this.cameUp = is; this.sel = new Set([id]); this.reading = id; this.past = { by: 0, at: 0 }; if (d.away) this.bring(d); this.bump(); this.camera.fly(all); return; }
    }
    const cam = this.camera, { k, x, y } = cam.cam, snug = cam.w < 700 ? cam.w / PAGE_W : Math.min(1.2, (cam.w - 48) / PAGE_W);
    // Already close enough to read: stay put, unless part of the page is off to the side.
    const near = k >= Math.min(0.72, snug * 0.98) && k <= Math.max(1.6, snug), left = x + c.x * k, right = left + PAGE_W * k, z = near ? k : snug;
    const stay = near && ((left >= -1 && right <= cam.w + 1) || (left <= 1 && right >= cam.w - 1)), head = y + c.y * k, hand = at && y + (c.y + at.y * CELL_H) * k;
    // Further down a page: whoever clicks there wants to write there, so nothing moves.
    const shown = stay && head <= cam.top + 40 && (head > cam.top - CELL_H * k * 0.4 || (hand !== null && hand > cam.top && hand < cam.h - 30));
    // The second half of a double click comes while it is still on its way, and changes nothing about that.
    const now = performance.now(), to = this.going?.id === id && this.going.page === page && now - this.going.at < 700 ? this.going.to : { k: z, x: stay ? x : (cam.w - PAGE_W * z) / 2 - c.x * z, y: shown ? y : cam.top + 8 - c.y * z };
    this.going = { id, page, to, at: now };
    this.sel = new Set([id]);
    const edit = editable(d) && !stillOf(keyOf(d))?.error;
    if (!edit && !near) this.cameUp = cam.cam;
    this.reading = edit ? null : id; this.past = { by: 0, at: 0 };
    if (d.away) this.bring(d);
    let s = this.sheets.find((q) => q.id === id);
    if (edit) {
      if (s) Object.assign(s, { phase: "flying", page, at, k: z }); else this.sheets = [...this.sheets, (s = { key: ++this.seq, id, page, at, k: z, phase: "flying", save: null, turn: null, history: null })];
    }
    if (edit) void this.store.mayChange?.(id).then((can) => { if (this.fixed.has(id) === can) { if (can) this.fixed.delete(id); else this.fixed.add(id); this.bump(); } }, () => {});
    this.bump();
    cam.fly(to, () => { if (s?.phase === "flying") { s.phase = "open"; this.bump(); } });
  }

  // ── Reading ───────────────────────────────────────────────────────────────

  /** Where the wall was before someone stepped up to the document. */
  private cameUp: Cam | null = null;
  private past = { by: 0, at: 0 };
  /** Which page of the document being read is in front of the reader. */
  get pageRead(): number {
    const id = this.reading, r = id && this.l.rect(id), c = this.camera;
    if (!id || !r) return 0;
    if (!this.isWhole(id)) return this.firstOf(id);
    const wide = this.l.slot(id)!.wide, m = c.toWorld(c.w / 2, c.top + (c.h - c.top) * 0.4), over = Math.max(0, Math.min(wide - 1, Math.floor((m.x - r.x) / PAGE_W))), down = Math.max(0, Math.floor((m.y - r.y) / CELL_H));
    return Math.min(this.pagesOf(id) - 1, down * wide + over);
  }
  /** Scrolls the document that is being read, and stops at its ends. If the scrolling goes on, the next page comes, where pages don't hang under each other. */
  scroll(by: number): void {
    const id = this.reading, s = id && this.l.slot(id), r = id && s ? (s.wide > 1 ? this.cell(id, this.pageRead) : this.l.rect(id)) : null, c = this.camera, { y, k } = c.cam;
    if (!id || !r) return;
    const top = y + r.y * k, foot = top + r.h * k, move = by > 0 ? Math.max(-by, Math.min(0, c.h - 24 - foot)) : Math.min(-by, Math.max(0, c.top + 8 - top)), now = performance.now();
    if (Math.abs(move) > 0.5) { this.past = { by: 0, at: now }; c.pan(0, move); return; }
    this.past = { by: now - this.past.at > 700 || Math.sign(by) !== Math.sign(this.past.by || by) ? by : this.past.by + by, at: now };
    if (Math.abs(this.past.by) >= 300) this.page(by > 0 ? 1 : -1, by < 0);
  }
  /** Goes to the next page of it, and starts at the top, or at the foot when scrolling back. */
  page(by: 1 | -1, foot = false): void {
    const id = this.reading, c = this.camera, { x, k } = c.cam, n = this.pageRead + by;
    if (!id || n < 0 || n >= this.pagesOf(id)) return;
    this.past = { by: 0, at: performance.now() };
    if (!this.isWhole(id)) this.turn(id, by);
    const q = this.cell(id, n), wide = this.l.slot(id)?.wide ?? 1;
    if (q) c.set({ x: wide > 1 ? c.w / 2 - (q.x + PAGE_W / 2) * k : x, y: foot && q.h * k > c.h - c.top - 32 ? c.h - 24 - (q.y + q.h) * k : c.top + 8 - q.y * k, k });
  }
  /** Back to where the wall was. */
  stepBack(): void {
    const id = this.reading, to = this.cameUp, g = id && this.l.groupOf(id);
    this.reading = null; this.cameUp = null;
    this.bump();
    if (to) this.camera.fly(to); else if (g) this.zoomTo(this.l.frame(g));
  }
  /** Somebody clicked beside the page they were reading. The wall stays where it is, as it does after writing. */
  letGo(): void { if (this.reading) { this.reading = null; this.cameUp = null; this.bump(); } }
  /** Below this nobody reads or writes. A narrow phone shows a whole page smaller than that. */
  get small(): number { return Math.min(0.42, (this.camera.w / PAGE_W) * 0.86); }
  /** Someone went somewhere else without saying so. */
  private stillReading(): void {
    const r = this.reading && this.l.rect(this.reading), { x, y, k } = this.camera.cam, c = this.camera;
    if (this.reading && (!r || k < this.small || x + r.x * k > c.w - 60 || x + (r.x + r.w) * k < 60 || y + r.y * k > c.h - 60 || y + (r.y + r.h) * k < c.top + 60)) { this.reading = null; this.cameUp = null; this.bump(); }
  }

  /** Fetches a document that was only a name so far, because its contents were still in someone's cloud. */
  private bring(d: Doc): void { this.store.read(d.id).then(() => this.ask(), (e) => this.say(`Couldn't fetch ${baseOf(d.path)}: ${e instanceof Error ? e.message : e}`, "warn")); }

  /** Puts the document back on the wall. Resolves when its edits are stored. */
  async close(): Promise<void> {
    const s = this.open;
    if (!s) return;
    // Let go of the keyboard at once, so the next key is for the wall and not for the text.
    (document.activeElement as HTMLElement | null)?.blur?.();
    s.phase = "closing";
    this.bump();
    await s.save?.();
  }
  /** The editor is finished with this sheet. */
  putAway(key: number): void { this.sheets = this.sheets.filter((q) => q.key !== key); if (this.plan) this.replan(); this.ask(); this.bump(); }
  /** Before quitting, or going to another wall. False if something couldn't be saved. */
  async flush(): Promise<boolean> { const { sheets } = this; await Promise.all(sheets.map((s) => s.save?.())); return sheets.every((s) => s.safe?.() ?? true); }
  /** An edit was kept as a copy, so writing goes on in the copy. */
  follow(key: number, id: string): void {
    const s = this.sheets.find((q) => q.key === key);
    if (!s) return;
    const a = this.l.rect(s.id), b = this.l.rect(id), { x, y, k } = this.camera.cam;
    if (this.leaf.has(s.id)) this.leaf.set(id, this.leaf.get(s.id)!);
    s.id = id;
    this.sel = new Set([id]);
    this.bump();
    // The copy takes the place of the original on screen, so nothing moves under your hands.
    if (a && b && s.phase === "open") this.camera.set({ k, x: x + (a.x - b.x) * k, y: y + (a.y - b.y) * k });
  }
  /** Documents that this person can read and not change, as far as that is known. */
  fixed = new Set<string>();
  setSaving(v: Saving): void { if (this.saving !== v) { this.saving = v; this.bump(); } }

  step(by: 1 | -1): void {
    const c = this.camera, x = c.w / 2, y = (c.h + c.top) / 2, k = Math.min(MAX_K, Math.max(MIN_K, c.cam.k * (by > 0 ? 1.35 : 1 / 1.35)));
    c.fly({ k, x: x - ((x - c.cam.x) / c.cam.k) * k, y: y - ((y - c.cam.y) / c.cam.k) * k });
  }
  actualSize(): void {
    const c = this.camera, id = [...this.sel][0], r = id ? this.l.rect(id) : null;
    if (r) { this.camera.fly({ k: 1, x: c.w / 2 - r.x - r.w / 2, y: c.top + 12 - r.y }); return; }
    const x = c.w / 2, y = (c.h + c.top) / 2;
    c.fly({ k: 1, x: x - (x - c.cam.x) / c.cam.k, y: y - (y - c.cam.y) / c.cam.k });
  }
  /** Moves the selection to the next window over, and brings it into view. */
  nudge(dir: "up" | "down" | "left" | "right", add: boolean): void {
    const c = this.camera, last = [...this.sel].at(-1), from = last ? this.l.rect(last) : null, mid = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + Math.min(r.h, CELL_H) / 2 }), eye = c.toWorld(c.w / 2, c.h / 2), o = from ? mid(from) : eye;
    const side = dir === "left" || dir === "right", sign = dir === "right" || dir === "down" ? 1 : -1;
    let best: { id: string; rect: Rect } | null = from && last ? { id: last, rect: from } : null, cost = Infinity;
    const look = (id: string, x: number, y: number, rows: number, wide: number) => {
      const rect = { x, y, w: wide * PAGE_W, h: rows * ROW }, m = mid(rect), along = (side ? m.x - o.x : m.y - o.y) * sign, off = Math.abs(side ? m.y - o.y : m.x - o.x), n = from ? along + off * 2.2 : Math.hypot(m.x - o.x, m.y - o.y);
      if ((!from || along > 1) && id !== last && n < cost) { best = { id, rect }; cost = n; }
    };
    // Close by first. Only when there is nothing there is the whole wall searched.
    for (const reach of [8 * PAGE_W, Infinity]) { this.l.inside(reach < Infinity ? { x: o.x - reach, y: o.y - reach, w: 2 * reach, h: 2 * reach } : this.l.bounds, look); if (cost < Infinity) break; }
    if (!best) return;
    const to = best as { id: string; rect: Rect };
    if (!add) this.sel.clear();
    this.sel.add(to.id);
    this.bump();
    const { x, y, k } = c.cam, r = to.rect, l = x + r.x * k, t = y + r.y * k, h = Math.min(r.h, CELL_H) * k, pad = 24;
    const dx = l < pad ? pad - l : l + r.w * k > c.w - pad ? Math.max(pad - l, c.w - pad - l - r.w * k) : 0, dy = t < c.top + pad ? c.top + pad - t : t + h > c.h - pad ? Math.max(c.top + pad - t, c.h - pad - t - h) : 0;
    if (dx || dy) c.fly({ k, x: x + dx, y: y + dy });
  }
  askFind(): void { this.wantFind = true; if (this.open) void this.close(); this.bump(); }
  escape(): void {
    if (this.menu) this.menu = null;
    else if (this.panel) this.panel = null;
    else if (this.areaMode) this.areaMode = false;
    else if (this.open) this.back();
    else if (this.reading && this.fromList) this.back();
    else if (this.find || this.typed) this.clearFind();
    else if (this.spot) this.spot = null;
    else if (this.reading) this.stepBack();
    else if (this.sel.size) this.sel.clear();
    else if (this.listing) this.turnList(false);
    else this.whole();
    this.bump();
  }

  // ── Search ────────────────────────────────────────────────────────────────

  // ── The list ──────────────────────────────────────────────────────────────

  /** The same documents as rows, with the wall behind them. */
  listing = false;
  /** A document was opened from the list, so that is where the way back leads. */
  fromList = false;
  private order: Order = { by: "name", down: false };
  /** While words are looked for, the best come first, until somebody wants another order. */
  private byBest = true;
  ordered(): Order { return this.find?.query.any.length ? (this.byBest ? { by: "found", down: true } : this.order) : this.order.by === "found" ? { by: "name", down: false } : this.order; }
  sortBy(by: Order["by"]): void {
    const is = this.ordered();
    this.byBest = by === "found";
    if (by !== "found") this.order = { by, down: is.by === by ? !is.down : by === "date" || by === "size" };
    this.bump();
  }
  private table: { as: string; find: Finder | null; ids: string[] } = { as: "", find: null, ids: [] };
  private ranks: { turn: number; of: Map<string, number> } = { turn: -1, of: new Map() };
  /** Names in the order of the alphabet, with 2 before 10. Worked out once, and good until a file changes. */
  private rankOf(): Map<string, number> {
    if (this.ranks.turn === this.files) return this.ranks.of;
    const list = [...this.docs.values()].filter((d) => !d.shut).map((d) => ({ id: d.id, k: titleOf(d.path).normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase().replace(/\d+/g, (n) => n.padStart(12, "0")) })).sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0));
    this.ranks = { turn: this.files, of: new Map(list.map((q, i) => [q.id, i])) };
    return this.ranks.of;
  }
  private tallied: { turn: number; of: Tallied } | null = null;
  /** How many documents there are in each folder and of each kind, and the years they are from. */
  tally(): Tallied {
    if (this.tallied?.turn === this.files) return this.tallied.of;
    const count = this.counting();
    for (const d of this.docs.values()) if (!d.shut) count.add(d);
    return (this.tallied = { turn: this.files, of: count.done() }).of;
  }
  private counting(): { add(d: Doc): void; done(): Tallied } {
    const own = new Map<string, number>(), dirs = new Map<string, number>(), kinds = new Map<Sort, number>(), years = new Set<number>();
    return {
      add: (d) => { const dir = dirOf(this.hung(d)), k = sortOf(d.path); own.set(dir, (own.get(dir) ?? 0) + 1); kinds.set(k, (kinds.get(k) ?? 0) + 1); if (d.at) years.add(new Date(d.at).getFullYear()); },
      done: () => {
        for (const [dir, n] of own) { const bits = dir ? dir.split("/") : []; for (let i = 1; i <= Math.min(3, bits.length); i++) { const p = bits.slice(0, i).join("/"); dirs.set(p, (dirs.get(p) ?? 0) + n); } }
        return { dirs: [...dirs], kinds, years: [...years].sort((a, b) => b - a) };
      },
    };
  }
  private picked: { rows: string[] | null; sel: Set<string>; size: number; rev: number; ids: string[] } | null = null;
  /** What is selected and can be seen, in its order. Whatever is done to a selection is done to these and no others. */
  chosen(): string[] {
    const { sel } = this, rows = this.listing ? this.rows() : null, was = this.picked;
    if (!sel.size) return [];
    if (was && was.rows === rows && was.sel === sel && was.size === sel.size && was.rev === this.rev) return was.ids;
    const ids = rows ? rows.filter((id) => sel.has(id)) : this.inOrder(sel);
    this.picked = { rows, sel, size: sel.size, rev: this.rev, ids };
    return ids;
  }
  /** What the list shows, in its order. */
  rows(): string[] {
    const f = this.find, o = this.ordered(), as = `${this.edits} ${o.by} ${o.down} ${this.view.by} ${this.view.only ?? ""} ${this.view.pick?.name ?? ""}${this.view.pick?.ids.size ?? ""}`;
    if (this.table.as === as && this.table.find === f) return this.table.ids;
    let ids: string[];
    if (o.by === "found") ids = this.hits();
    else {
      const rank = this.rankOf(), up = o.down ? -1 : 1, list: { id: string; k: number; r: number }[] = [], dirs = new Map<string, number>(), kinds = Object.keys(SORTS);
      if (o.by === "folder") { for (const d of this.docs.values()) dirs.set(dirOf(this.hung(d)), 0); [...dirs.keys()].sort(byName).forEach((d, i) => dirs.set(d, i)); }
      for (const d of this.docs.values()) {
        if (d.shut || (f && !f.lit(d.id)) || (this.plan && !this.plan.paths.has(d.id))) continue;
        const r = rank.get(d.id) ?? 0;
        list.push({ id: d.id, r, k: o.by === "date" ? d.at : o.by === "size" ? d.size : o.by === "folder" ? dirs.get(dirOf(this.hung(d)))! : o.by === "kind" ? kinds.indexOf(sortOf(d.path)) : r });
      }
      ids = list.sort((a, b) => (a.k - b.k) * up || a.r - b.r).map((q) => q.id);
    }
    this.table = { as, find: f, ids };
    return ids;
  }
  private summed: { ids: string[]; bytes: number } = { ids: [], bytes: 0 };
  sum(ids: string[]): number { if (this.summed.ids !== ids) { let bytes = 0; for (const id of ids) bytes += this.docs.get(id)?.size ?? 0; this.summed = { ids, bytes }; } return this.summed.bytes; }
  /** The line around the first match in a document. */
  bitOf(id: string): string {
    const f = this.find, d = this.docs.get(id), said = f?.said.get(id)?.bit;
    if (said || !f?.on.has(id) || !d) return said ?? "";
    for (const p of stillOf(keyOf(d))?.pages ?? []) { const at = f.query.near?.exec(p.text)?.index ?? f.query.spans(p.text, 1)[0]?.[0]; if (at !== undefined) return around(p.text, at); }
    return "";
  }
  turnList(on = !this.listing): void {
    if (on && this.open) void this.close();
    this.listing = on; this.fromList = false; this.reading = null; this.renaming = null; this.areaMode = false;
    if (!on && this.sel.size) { const r = this.l.rect([...this.sel][0]!); if (r) this.zoomTo(r, 0.8); }
    this.bump();
  }
  /** Goes from the list to the document on the wall. The way back leads to the list again. */
  openFromList(id: string): void {
    const d = this.docs.get(id);
    if (!d) return;
    this.listing = false; this.reach(id);
    if (!this.l.slot(id)) this.setView({ by: "folder", only: null, pick: null });
    const page = this.find?.first(id).page ?? 0;
    this.openDoc(id, page > 0 ? page : this.firstOf(id), null);
    if (this.open?.id === id || this.reading === id) this.fromList = true;
  }
  /** Out of the document that is open, to where it was opened from. */
  back(): void {
    const list = this.fromList;
    if (this.open) void this.close(); else this.stepBack();
    if (list) { this.fromList = false; this.listing = true; }
    this.bump();
  }

  /** What is in the box, and what was chosen beside it. */
  typed = "";
  sieve: Sieve = NO_SIEVE;
  /** What is wrong with the pattern in the box. */
  wrong = "";
  /** How long the last answer took. What takes long isn't asked again for every document that has been read. */
  private took = 0;
  /** Where a document hangs, with the name of its storage if there are several. */
  hung(d: Doc): string { const p = this.parts.size > 1 && this.parts.get(d.part ?? "")?.name; return p ? `${p}/${d.path}` : d.path; }
  /** Chooses something beside the box: a folder, a kind, a time, or how the words are meant. */
  sift(to: Partial<Sieve>): void { this.sieve = { ...this.sieve, ...to }; this.look(this.typed); }
  /** Nothing is looked for any more. How the words are meant stays. */
  clearFind(): void { this.sieve = { ...this.sieve, in: "", kind: "", when: "" }; this.look(""); }
  look(typed: string): void {
    this.typed = typed; this.wrong = "";
    const text = inWords(typed, this.sieve), q = parse(text);
    if (text) this.spot = null;
    if (this.asking && this.asking !== text) { clearTimeout(this.findTimer); this.seeking?.abort(); this.asking = ""; }
    // What stands in the box is read as it is, before it is made part of a line: a backslash at its end isn't finished yet.
    if (this.sieve.how === "pattern" && typed.trim()) try { new Regex(typed.trim(), !this.sieve.strict); } catch (e) { if (!(e instanceof WrongPattern)) throw e; this.wrong = e.message; this.find = this.found = null; this.bump(); return; }
    if (typed.trim() && q.wrong) { this.wrong = q.wrong; this.find = this.found = null; this.bump(); return; }
    if (!looksFor(text)) { this.find = this.found = null; this.bump(); return; }
    const by = this.byName(q), on = (id: string) => !!this.l.slot(id), here = this.plan ? new Set([...by.ok].filter(on)) : by.ok, names = new Set(this.plan ? [...by.all].filter(on) : by.all);
    const drawn = !q.any.length ? [] : stillKeys().map((key) => key.slice(0, key.indexOf("."))).filter((id) => { if (!here.has(id)) return false; const d = this.docs.get(id), s = d && stillOf(keyOf(d)); return s && !s.part; }).map((id) => { const d = this.docs.get(id)!, { pages, more } = stillOf(keyOf(d))!; return { id, path: this.hung(d), pages, more }; });
    const all = (!q.any.length && !q.not.length) || (q.any.length > 0 && drawn.length >= here.size && !drawn.some((d) => d.more)), up = (path: string) => dirOf(path).split("/").join(" / ");
    // Folders are only offered while words are looked for in names as well, and not for a file with certain traits.
    const hit = (s: string) => !q.sieved && q.any.some((r) => r.every((t) => t.how !== "pattern" && t.named(s)));
    const regions = this.regions().filter((r) => r.name && hit(r.name)), own = new Set(regions.map((r) => r.own));
    const areas = [...regions.map((r) => ({ key: r.key, name: r.name, where: up(r.key.slice(r.key.indexOf(":") + 1)), rect: r.rect })), ...this.l.bodies.filter((b) => b.name && !own.has(b.id) && hit(b.name)).map((b) => ({ key: b.id, name: b.name, where: up(dirOf(((d) => (d ? this.pathOf(d) : ""))(this.docs.get(b.cols[0]?.ids[0] ?? "")))) , rect: this.l.frame(b) }))];
    const known = this.found?.q === text ? this.among(this.found.out, here) : null;
    this.find = finder(q, drawn, known ?? (all ? { found: new Map(), no: new Set(), share: by.share ?? null } : null), names, areas, (ids) => this.l.inOrder(ids), this.find);
    if (!known && (!all || this.find.slow)) { this.find.busy = true; this.askSoon(text, 130); }
    // What the list doesn't show any more isn't selected any more either.
    else if (this.listing && this.sel.size) { const rows = new Set(this.rows()); for (const id of [...this.sel]) if (!rows.has(id)) this.sel.delete(id); }
    this.bump();
  }
  /** Somebody is about to search. With very many files, getting their names and folders ready takes half a second, so it happens now and in small steps, and typing doesn't hang. */
  async readyToFind(): Promise<void> {
    const turn = this.files;
    if (this.readied === turn || this.docs.size < 5000) return;
    this.readied = turn;
    const list: Filed[] = [], count = this.counting();
    let rested = performance.now();
    for (const d of [...this.docs.values()]) {
      if (d.shut) continue;
      list.push(this.onFile(d)); count.add(d);
      if (performance.now() - rested < 8) continue;
      await new Promise((ok) => setTimeout(ok)); if (turn !== this.files) return; rested = performance.now();
    }
    if (this.filed?.turn !== turn) this.filed = { turn, list, every: new Set(list.map((f) => f.id)) };
    if (this.tallied?.turn !== turn) this.tallied = { turn, of: count.done() };
  }
  private readied = -1;
  private onFile(d: Doc): Filed { return new OnFile(d.id, this.names.of(d.id, d.path, this.parts.size > 1 ? this.parts.get(d.part ?? "")?.name : ""), this.docs); }
  private byName(q: Query): ByName {
    // Only when it was changed is another question than what it is called.
    const timed = q.from > -Infinity || q.to < Infinity || q.but.time.length > 0, turn = timed ? this.edits : this.files;
    if (this.sifted?.by.q === q && this.sifted.turn === turn) return this.sifted.by;
    if (this.filed?.turn !== this.files) {
      const list = [...this.docs.values()].filter((d) => !d.shut).map((d) => this.onFile(d));
      this.filed = { turn: this.files, list, every: new Set(list.map((d) => d.id)) };
    }
    const by = sift(q, this.filed.list, this.filed.every); this.sifted = { by, turn };
    return by;
  }
  /** Only what hangs here now. */
  private among(out: Outcome | "failed", here: Set<string>): Outcome | "failed" { return out === "failed" || (!this.plan && this.sifted?.by.ok === here && [...out.found.keys()].every((id) => here.has(id))) ? out : { ...out, found: new Map([...out.found].filter(([id]) => here.has(id))) }; }
  private lookTimer = 0;
  /** Looks again with what is known: pages have been drawn, or files have come, gone or been renamed. A question that is under way goes on. */
  private lookSoon(): void {
    if (!this.find || this.lookTimer) return;
    this.lookTimer = window.setTimeout(() => { this.lookTimer = 0; if (!this.find) return; const from = performance.now(); this.look(this.typed); this.looked = performance.now() - from; }, Math.max(200, this.looked * 5));
  }
  private looked = 0;
  /** What the index is being asked, or is about to be. */
  private asking = "";
  /** More has been read since then. */
  private stale = false;
  private askSoon(q: string, wait: number): void {
    if (this.asking === q) return;
    clearTimeout(this.findTimer); this.seeking?.abort();
    this.asking = q;
    const mine = (this.seeking = new AbortController());
    this.findTimer = window.setTimeout(async () => {
      this.stale = false;
      const from = performance.now(), out = await everywhere(this.byName(parse(q)), (t, parts) => this.store.find(t, parts, mine.signal)).catch((e) => { if (!mine.signal.aborted) console.warn(e); return "failed" as const; });
      if (mine.signal.aborted) return;
      this.asking = ""; this.seeking = null; this.took = performance.now() - from;
      if (this.find?.q !== q) return;
      this.found = { q, out };
      this.look(this.typed);
      if (this.stale) this.askAgain();
    }, wait);
  }
  /** More texts have been read. The same question is asked once more, but never before the last answer is here. */
  private askAgain(): void { if (!this.find) return; if (this.asking) this.stale = true; else this.askSoon(this.find.q, Math.max(130, this.took * 4)); }
  /** Everything that was found, the best first. */
  hits(): string[] {
    const f = this.find;
    if (!f) return [];
    if (this.ranked?.on === f.on) return this.ranked.ids;
    const n = (id: string) => (f.on.get(id) ?? []).reduce((a, b) => a + b, 0), at = (id: string) => this.docs.get(id)?.at ?? 0, how = new Map<string, number>();
    for (const id of new Set([...f.names, ...f.on.keys()])) how.set(id, worth(f.names.has(id) && f.query.any.length > 0, f.said.get(id) ?? { id, n: n(id) }));
    // Of two that are just as good, the newer one.
    const ids = [...how].sort((a, b) => b[1] - a[1] || at(b[0]) - at(a[0])).map(([id]) => id);
    this.ranked = { on: f.on, ids };
    return ids;
  }
  private ranked: { on: Finder["on"]; ids: string[] } | null = null;
  /** Shows only what was found, side by side. */
  onlyFound(): void { const f = this.find; if (!f) return; const ids = new Set([...f.names, ...f.on.keys()]), name = this.typed.trim() || "What was found"; this.look(""); this.clearFind(); this.setView({ by: "folder", only: null, pick: { name, ids } }); }
  /** Types a word into the box for you. */
  findFor(q: string): void { this.spot = null; if (this.view.pick || this.view.only) this.setView({ only: null, pick: null }); this.sieve = NO_SIEVE; this.look(q); this.whole(); }
  /** Lights some documents up where they hang, and steps back far enough to see them. */
  shine(to: Picked | null): void {
    if (to) this.listing = false;
    if (to && (this.find || this.view.pick)) { this.clearFind(); if (this.view.pick) this.setView({ by: "folder", only: null, pick: null }); }
    this.spot = to; this.sel.clear();
    if (to) { let r: Rect | null = null; for (const id of to.ids) { const q = this.l.rect(id); if (q) { const x = Math.min(r?.x ?? q.x, q.x), y = Math.min(r?.y ?? q.y, q.y); r = { x, y, w: Math.max(r ? r.x + r.w : 0, q.x + q.w) - x, h: Math.max(r ? r.y + r.h : 0, q.y + q.h) - y }; } } if (r) this.zoomTo(r, 0.6); }
    this.bump();
  }
  /** Puts what is lit up side by side, for as long as you like. Your own arrangement stays as it was. */
  gather(): void { const { spot } = this; if (spot) this.setView({ by: "folder", only: null, pick: spot }); }
  goTo(id: string): void { this.listing = false; this.reach(id); const r = this.l.rect(id); if (!r) return; this.sel = new Set([id]); this.zoomTo(r, 0.8); this.bump(); }
  /** Documents that are the same, byte for byte. */
  async same(): Promise<string[][]> { return this.store.same ? this.store.same().catch(() => []) : (await sameFiles([...this.docs.values()], () => Promise.resolve(""))).sets; }
  /** The hits one after the other, on the wall. */
  nextHit(by: 1 | -1): void { const h = this.find?.step(by); if (h) this.visit(h); }
  /** Goes to a match, or to the top of a document whose name matches. */
  visit(h: Hit): void {
    this.listing = false;
    if (this.find) this.find.now = h;
    this.bump();
    const c = this.cell(h.id, Math.max(0, h.page));
    const cam = this.camera, k = cam.w < 700 ? cam.w / PAGE_W : Math.max(0.8, Math.min(1, (cam.w - 48) / PAGE_W));
    // Close enough already? Then only the light moves, not the wall.
    if (c) {
      const l = cam.cam.x + c.x * cam.cam.k, t = cam.cam.y + c.y * cam.cam.k, z = cam.cam.k;
      if (z >= 0.6 && l >= 0 && l + PAGE_W * z <= cam.w && t >= cam.top - STRIP && t < cam.h * 0.3) return;
      cam.fly({ k, x: cam.w / 2 - (c.x + PAGE_W / 2) * k, y: cam.top + 12 - c.y * k });
    }
  }

  // ── Messages ──────────────────────────────────────────────────────────────

  say(text: string, tone: "calm" | "warn" = "calm", act?: Notice["act"]): void {
    if (this.notices.some((n) => n.text === text)) {
      // Two files can have one name. The button always belongs to what was done last, and each deletion keeps its own way back.
      if (!act) return;
      if (act.label !== "Put back") this.notices = this.notices.filter((n) => n.text !== text);
    }
    const n: Notice = { id: ++this.seq, text, tone, act };
    this.notices = [...this.notices.slice(-3), n];
    this.bump();
    if (!act) setTimeout(() => this.unsay(n.id), tone === "warn" ? 14_000 : 6500);
  }
  unsay(id: number): void { this.notices = this.notices.filter((n) => n.id !== id); this.bump(); }
}

function readCounts(): [string, number][] { try { return JSON.parse(localStorage.getItem(COUNTS) ?? "[]") as [string, number][]; } catch { return []; } }

interface Tallied { dirs: [string, number][]; kinds: Map<Sort, number>; years: number[] }
/** A document as the search sees it. Its name is looked up once, and when it was changed each time. */
class OnFile implements Filed {
  readonly id: string; readonly name: Filed["name"]; private docs: Map<string, Doc>;
  constructor(id: string, name: Filed["name"], docs: Map<string, Doc>) { this.id = id; this.name = name; this.docs = docs; }
  get at(): number { return this.docs.get(this.id)?.at ?? 0; }
}

export function useWall(w: Wall): number { return useSyncExternalStore(w.subscribe, () => w.rev); }
