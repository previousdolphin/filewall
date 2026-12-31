// Where everything goes. The same rows give the same wall on every device.
import { boxOf, isShut, onShelves, SPINE_EDGE } from "./things.ts";
import { toShape } from "./shape.ts";
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import type { Doc, Group, GroupPatch, MetaPatch, Place } from "./types.ts";
import { baseOf, folderName, byName, dirOf, kindOf } from "./paths.ts";

/** One Letter page at 100%. Every window is one page wide, except a long document with all of its pages out. */
export const PAGE_W = 816;
export const PAGE_H = 1056;
/** The strip above each page that carries its title or page number. */
export const STRIP = 40;
export const CELL_H = STRIP + PAGE_H;
export const ROWS_PER_PAGE = 4;
export const ROW = CELL_H / ROWS_PER_PAGE;
/** Groups sit on quarter columns, so they can be nudged closer than a whole page. */
export const UNIT = PAGE_W / 4;
const GAP_X = 1;
const GAP_Y = 1;

export interface Rect { x: number; y: number; w: number; h: number }
/** `y` and `rows` count lattice rows from the top of the group. */
export interface Slot { col: number; index: number; y: number; rows: number; /** Pages side by side. */ wide: number }
/** `x` and `wide` count pages from the left of the group. */
export interface Column { key: string; ids: string[]; rows: number; x: number; wide: number }
/** A group as it shows. `x`, `y`, `w` and `h` are in quarter columns and rows. */
export interface Body { id: string; name: string; x: number; y: number; w: number; h: number; cols: Column[]; slots: Map<string, Slot>; /** Closed: its windows have no place of their own, and this is one of them. */ box?: string }
interface Block { id: string; x: number; y: number; w: number; h: number; lt: number }
type Placed = Pick<Doc, "id" | "path" | "gone"> & Place;

const order = (a: Placed, b: Placed) => (a.col < b.col ? -1 : a.col > b.col ? 1 : a.ord < b.ord ? -1 : a.ord > b.ord ? 1 : a.id < b.id ? -1 : 1);

/** With all of its pages out, a long document is spread like a contact sheet. Up to four pages hang under each other. */
export const wideOf = (d: Pick<Place, "fit" | "min">, pages: number): number => (d.fit && !d.min && pages > 4 ? columnsFor(pages) : 1);

export function rowsOf(d: Place, pages: number): number {
  if (d.min) return 1;
  const all = Math.max(1, pages) * ROWS_PER_PAGE;
  return d.fit ? Math.ceil(Math.max(1, pages) / wideOf(d, pages)) * ROWS_PER_PAGE : Math.min(Math.max(1, Math.round(d.rows) || 1), Math.max(all, ROWS_PER_PAGE));
}

/** As far from the middle as anything can hang. Numbers beyond that are mistakes or mischief, and adding one to them changes nothing. */
const FAR = 1e6;
/** Longer than any document. */
const MOST_PAGES = 50_000;
export const isSpot = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= FAR;
/** The nearest number that a group can really hang at. */
export const toSpot = (n: unknown): number => { const v = Math.round(Number(n)); return Number.isNaN(v) ? 0 : Math.min(FAR, Math.max(-FAR, v)); };
/** The outline of a window, from wherever it came. Undefined doesn't say anything about it, so what is there stays; empty says that there is none. */
export const shaped = (d: { shape?: unknown }): { shape?: string } => (d.shape === undefined || d.shape === null ? {} : { shape: toShape(d.shape) });
/** A key that says where in a row of things something stands. */
export const isKey = (k: unknown): k is string => typeof k === "string" && /^[0-9A-Za-z]{1,500}$/.test(k);

const firstOf = (b: Body): string | undefined => b.box ?? b.cols[0]?.ids[0];
const sameFrame = (a: Body, b: Body): boolean => a.w === b.w && a.h === b.h && !!a.box === !!b.box;
const sameInside = (a: Body, b: Body): boolean => {
  if (a.box || b.box || a.cols.length !== b.cols.length || a.slots.size !== b.slots.size) return false;
  for (const [i, c] of a.cols.entries()) { const d = b.cols[i]!; if (c.key !== d.key || c.x !== d.x || c.wide !== d.wide || c.rows !== d.rows) return false; }
  for (const [id, s] of a.slots) { const t = b.slots.get(id); if (!t || s.col !== t.col || s.index !== t.index || s.y !== t.y || s.rows !== t.rows || s.wide !== t.wide) return false; }
  return true;
};

/** Finds what a block would touch without asking every other block. */
class Neighbours {
  private cells = new Map<number, Block[]>();
  private each(b: Block, fn: (key: number) => Block | undefined): Block | undefined {
    for (let x = Math.floor((b.x - GAP_X) / 40); x <= Math.floor((b.x + b.w + GAP_X) / 40); x++)
      for (let y = Math.floor((b.y - GAP_Y) / 40); y <= Math.floor((b.y + b.h + GAP_Y) / 40); y++) { const r = fn(x * 4_000_037 + y); if (r) return r; }
    return undefined;
  }
  add(b: Block): void { this.each(b, (k) => { const c = this.cells.get(k); if (c) c.push(b); else this.cells.set(k, [b]); return undefined; }); }
  hit(b: Block): Block | undefined { return this.each(b, (k) => this.cells.get(k)?.find((o) => touch(b, o))); }
}
const touch = (a: Block, b: Block) => a.x < b.x + b.w + GAP_X && b.x < a.x + a.w + GAP_X && a.y < b.y + b.h + GAP_Y && b.y < a.y + a.h + GAP_Y;

/** The open spot nearest to where a block wants to be. Always tries the shortest way first. */
function nearest(b: Block, done: Neighbours, anyway: boolean): Block {
  if (!done.hit(b)) return b;
  const open = [{ x: b.x, y: b.y, cost: 0 }], tried = new Set<string>();
  let at = open[0]!;
  for (let i = 0; open.length && i < 4000; i++) {
    let best = 0;
    for (let k = 1; k < open.length; k++) if (open[k]!.cost < open[best]!.cost) best = k;
    at = open.splice(best, 1)[0]!;
    const o = done.hit({ ...b, x: at.x, y: at.y });
    if (!o) break;
    const ways: [number, number][] = [[o.x + o.w + GAP_X, at.y], [at.x, o.y + o.h + GAP_Y]];
    if (anyway) ways.push([o.x - b.w - GAP_X, at.y], [at.x, o.y - b.h - GAP_Y]);
    for (const [x, y] of ways) {
      if (tried.has(`${x},${y}`)) continue;
      tried.add(`${x},${y}`);
      open.push({ x, y, cost: Math.abs(x - b.x) * UNIT + Math.abs(y - b.y) * ROW });
    }
  }
  return { ...b, x: at.x, y: at.y };
}

/**
 * The whole wall, kept up to date as rows change. Only the groups that changed are measured again, so a
 * wall of a hundred thousand windows can still follow a finger.
 */
export class Lattice {
  bodies: Body[] = [];
  bounds: Rect = { x: 0, y: 0, w: PAGE_W, h: CELL_H };
  /** Goes up whenever something has moved. */
  rev = 0;
  /** Goes up when a group has moved, or has another size or another first document. Most changes stay inside one group. */
  frames = 0;
  private docs = new Map<string, Placed>();
  private groups = new Map<string, Group>();
  private members = new Map<string, Set<string>>();
  private body = new Map<string, Body>();
  private stale = new Set<string>();
  private moved = false;
  private pagesOf: (id: string) => number;

  /** How wide its spine is, for groups that are closed that way. */
  spineOf: (id: string) => number = () => 84;
  /** The least room it takes, in rows. A case or a card needs a whole place, whatever its page would do with. */
  leastOf: (id: string) => number = () => 1;

  constructor(pagesOf: (id: string) => number = () => 1) { this.pagesOf = (id) => Math.min(MOST_PAGES, pagesOf(id) || 1); }

  get size(): number { return this.docs.size; }

  setDoc(d: Placed): void {
    const was = this.docs.get(d.id);
    if (d.gone) { this.dropDoc(d.id); return; }
    if (was && was.grp !== d.grp) this.leave(was);
    this.docs.set(d.id, d);
    if (!was || was.grp !== d.grp) { const m = this.members.get(d.grp); if (m) m.add(d.id); else this.members.set(d.grp, new Set([d.id])); }
    else if (was.col === d.col && was.ord === d.ord && was.rows === d.rows && was.fit === d.fit && was.min === d.min) return;
    this.stale.add(d.grp);
  }
  dropDoc(id: string): void { const was = this.docs.get(id); if (was) { this.leave(was); this.docs.delete(id); } }
  private leave(d: Placed): void {
    const m = this.members.get(d.grp);
    m?.delete(d.id);
    if (!m?.size) { this.members.delete(d.grp); this.body.delete(d.grp); this.moved = true; } else this.stale.add(d.grp);
  }
  setGroup(g: Group): void {
    const was = this.groups.get(g.id), b = this.body.get(g.id);
    this.groups.set(g.id, g);
    if (b) b.name = g.name;
    if (isShut(was?.box) || isShut(g.box)) this.stale.add(g.id);
    if (!was || was.x !== g.x || was.y !== g.y || was.lt !== g.lt || was.hold !== g.hold) this.moved = true;
  }
  /** Its page count is known now, or has changed. */
  recount(id: string): void { const d = this.docs.get(id); if (d && (d.fit || d.rows !== 1 || isShut(this.groups.get(d.grp)?.box))) this.stale.add(d.grp); }
  /** What documents are on the wall has changed, and with it how much room they take. */
  rebind(): void { for (const id of this.members.keys()) this.stale.add(id); }

  /** Brings the wall up to date. Cheap when nothing changed. */
  update(): this {
    if (!this.stale.size && !this.moved) return this;
    const was: [Body | undefined, string][] = [];
    for (const id of this.stale) {
      const m = this.members.get(id);
      if (!m) continue;
      was.push([this.body.get(id), id]);
      const shut = this.groups.get(id);
      if (shut && boxOf(shut.box) === "spines" && isShut(shut.box)) {
        // Up to four pages wide, and then one shelf under the other.
        const wide = this.within(id).map((d) => this.spineOf(d.id)), w = Math.max(3, Math.min(16, Math.ceil((wide.reduce((s, q) => s + q, 0) + SPINE_EDGE * 2) / UNIT)));
        this.body.set(id, { id, name: shut.name, x: toSpot(shut.x), y: toSpot(shut.y), w, h: ROWS_PER_PAGE * onShelves(wide, w * UNIT - SPINE_EDGE * 2).length, cols: [], slots: new Map(), box: m.values().next().value! }); continue;
      }
      if (shut && isShut(shut.box)) { this.body.set(id, { id, name: shut.name, x: toSpot(shut.x), y: toSpot(shut.y), w: 4, h: ROWS_PER_PAGE, cols: [], slots: new Map(), box: m.values().next().value! }); continue; }
      const list: Placed[] = [], cols: Column[] = [], slots = new Map<string, Slot>();
      for (const i of m) list.push(this.docs.get(i)!);
      let h = 0;
      for (const d of list.sort(order)) {
        let c = cols.at(-1);
        if (!c || c.key !== d.col) cols.push((c = { key: d.col, ids: [], rows: 0, x: 0, wide: 1 }));
        const pages = this.pagesOf(d.id), rows = d.min ? 1 : Math.max(rowsOf(d, pages), this.leastOf(d.id)), wide = wideOf(d, pages);
        slots.set(d.id, { col: cols.length - 1, index: c.ids.length, y: c.rows, rows, wide });
        c.ids.push(d.id); c.rows += rows;
        if (c.rows > h) h = c.rows;
        if (wide > c.wide) c.wide = wide;
      }
      let across = 0;
      for (const c of cols) { c.x = across; across += c.wide; }
      // A window whose group row hasn't arrived yet still gets shown.
      const g = this.groups.get(id);
      this.body.set(id, { id, name: g?.name ?? "", x: toSpot(g?.x ?? 0), y: toSpot(g?.y ?? 0), w: across * 4, h, cols, slots });
    }
    this.stale.clear();
    if (!this.moved && was.every(([old, id]) => old && sameFrame(old, this.body.get(id)!))) return this.inPlace(was as [Body, string][]);
    this.moved = false; this.frames++;
    const spots = settle([...this.body.values()].map((b) => this.block(b)));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of this.body.values()) {
      const s = spots.get(b.id)!;
      b.x = s.x; b.y = s.y;
      x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
    }
    this.bodies = [...this.body.values()].sort((a, b) => a.y - b.y || a.x - b.x);
    this.bounds = this.bodies.length ? { x: x0 * UNIT, y: y0 * ROW, w: (x1 - x0) * UNIT, h: (y1 - y0) * ROW } : { x: 0, y: 0, w: PAGE_W, h: CELL_H };
    this.rev++;
    return this;
  }
  /** No group is larger or smaller than before, so none of them moves, and nobody has to look at the others. */
  private inPlace(was: [Body, string][]): this {
    let changed = false;
    for (const [old, id] of was) {
      const b = this.body.get(id)!;
      if (sameInside(old, b)) { this.body.set(id, old); continue; }
      b.x = old.x; b.y = old.y; changed = true;
      if (firstOf(old) !== firstOf(b)) this.frames++;
    }
    if (changed) { this.bodies = this.bodies.map((b) => this.body.get(b.id)!); this.rev++; }
    return this;
  }
  private block(b: Body): Block { const g = this.groups.get(b.id); return { id: b.id, x: toSpot(g?.x ?? 0), y: toSpot(g?.y ?? 0), w: b.w, h: b.h, lt: Math.max(g?.lt ?? 0, g?.hold ?? 0) }; }

  // ── Looking things up ─────────────────────────────────────────────────────

  /** The documents of a group in their order, also of one that is closed. */
  within(id: string): Placed[] { return [...(this.members.get(id) ?? [])].map((i) => this.docs.get(i)!).sort(order); }
  group(id: string): Body | undefined { return this.body.get(id); }
  groupOf(id: string): Body | undefined { const d = this.docs.get(id); return d && this.body.get(d.grp); }
  slot(id: string): Slot | undefined { return this.groupOf(id)?.slots.get(id); }
  rect(id: string): Rect | null {
    const b = this.groupOf(id), s = b?.slots.get(id);
    return b && s ? { x: b.x * UNIT + b.cols[s.col]!.x * PAGE_W, y: (b.y + s.y) * ROW, w: s.wide * PAGE_W, h: s.rows * ROW } : null;
  }
  frame(b: Body): Rect { return { x: b.x * UNIT, y: b.y * ROW, w: b.w * UNIT, h: b.h * ROW }; }

  /** Every window that shows inside a part of the wall. */
  inside(r: Rect, each: (id: string, x: number, y: number, rows: number, wide: number) => void): void {
    for (const b of this.bodies) {
      const bx = b.x * UNIT, by = b.y * ROW;
      if (bx >= r.x + r.w || bx + b.w * UNIT <= r.x || by >= r.y + r.h || by + b.h * ROW <= r.y) continue;
      const left = (r.x - bx) / PAGE_W, right = (r.x + r.w - bx) / PAGE_W, even = b.w === b.cols.length * 4;
      for (let c = even ? Math.max(0, Math.floor(left)) : 0; c < b.cols.length; c++) {
        const { ids, x, wide } = b.cols[c]!;
        if (x > right) break;
        if (x + wide <= left) continue;
        const top = (r.y - by) / ROW, end = (r.y + r.h - by) / ROW;
        // The first window that reaches into view, by halving.
        let lo = 0, hi = ids.length;
        while (lo < hi) { const m = (lo + hi) >> 1, s = b.slots.get(ids[m]!)!; if (s.y + s.rows <= top) lo = m + 1; else hi = m; }
        for (let i = lo; i < ids.length; i++) { const s = b.slots.get(ids[i]!)!; if (s.y >= end) break; if (x + s.wide > left) each(ids[i]!, bx + x * PAGE_W, by + s.y * ROW, s.rows, s.wide); }
      }
    }
  }
  /** Reading order: group by group, left to right, then down. */
  inOrder(ids: Iterable<string>): string[] {
    const inside = new Map<string, [id: string, y: number, col: number][]>(), out: string[] = [];
    for (const id of new Set(ids)) { const d = this.docs.get(id), s = this.slot(id); if (!d || !s) continue; const g = inside.get(d.grp); if (g) g.push([id, s.y, s.col]); else inside.set(d.grp, [[id, s.y, s.col]]); }
    for (const b of this.bodies) for (const [id] of inside.get(b.id)?.sort((p, q) => p[1] - q[1] || p[2] - q[2]) ?? []) out.push(id);
    return out;
  }

  /**
   * Where the others go when a group is put down. It stays exactly there; whatever it lands on steps aside
   * by the shortest way, for good.
   */
  makeRoom(first: string): GroupPatch[] {
    const put = this.body.get(first);
    if (!put) return [];
    const me = this.block(put), others = [...this.body.values()].filter((b) => b !== put).map((b) => this.block(b)), shown = settle(others), done = new Neighbours(), hit: Block[] = [], out: GroupPatch[] = [];
    done.add(me);
    for (const b of others) { const c = { ...b, ...shown.get(b.id)! }; if (touch(c, me)) hit.push(c); else done.add(c); }
    for (const b of hit) { const c = nearest(b, done, true); done.add(c); out.push({ id: b.id, x: c.x, y: c.y }); }
    return out;
  }

  /** An open spot of this size, as near as possible to a place on the wall. */
  openSpot(x: number, y: number, w: number, h: number): { x: number; y: number } {
    const done = new Neighbours();
    for (const b of this.bodies) done.add({ ...b, lt: 0 });
    const c = nearest({ id: "", x, y, w, h, lt: 0 }, done, false);
    return { x: c.x, y: c.y };
  }
}

/**
 * Keeps groups apart. The group you touched last stays where it is; one that it has grown into moves right
 * or down, whichever is shorter. Its own position isn't rewritten, so when a long document is folded again
 * everything that made way for it comes back.
 */
export function settle(blocks: Block[]): Map<string, { x: number; y: number }> {
  const done = new Neighbours(), out = new Map<string, { x: number; y: number }>();
  for (const b of blocks.sort((p, q) => q.lt - p.lt || p.y - q.y || p.x - q.x || (p.id < q.id ? -1 : 1))) { const c = nearest(b, done, false); done.add(c); out.set(b.id, { x: c.x, y: c.y }); }
  return out;
}

// ── First arrangement ───────────────────────────────────────────────────────

/** Splits a run of items into columns that together look like a page spread rather than a ribbon. */
export function columnsFor(n: number): number { return Math.max(1, Math.min(Math.ceil(n), Math.round(Math.sqrt(2 * n)))); }

const keys = new Map<number, string[]>();
const nKeys = (n: number): string[] => keys.get(n) ?? keys.set(n, generateNKeysBetween(null, null, n)).get(n)!;

/**
 * Column and row keys for a run of windows that reads left to right, then down, like a contact sheet.
 * Each window goes to the shortest column, so shorter ones fill up the rows under the taller ones.
 */
export function inRows(rows: number[], cols = columnsFor(rows.reduce((s, r) => s + r, 0) / ROWS_PER_PAGE)): { cols: number; rows: number; at: { col: string; ord: string }[] } {
  const n = Math.min(cols, rows.length), high = new Array<number>(n).fill(0), count = new Array<number>(n).fill(0);
  const picks = rows.map((r) => { let c = 0; for (let i = 1; i < n; i++) if (high[i]! < high[c]!) c = i; high[c]! += r; return [c, count[c]!++] as const; });
  const ck = nKeys(n), ok = nKeys(Math.max(1, ...count));
  return { cols: n, rows: Math.max(0, ...high), at: picks.map(([c, i]) => ({ col: ck[c]!, ord: ok[i]! })) };
}

/** How tall a window starts out: a page for documents, half a page in a folder full of pictures, a card for the rest. */
function startRows(path: string, pictures: number): number { const k = kindOf(path); return k === "card" ? 1 : k === "image" && pictures > 12 ? 2 : k === "media" ? 2 : ROWS_PER_PAGE; }
const rank = (path: string): number => { const k = kindOf(path); return k === "card" ? 2 : k === "image" || k === "media" ? 1 : 0; };

export interface Folder { id: string; name: string; w: number; h: number; x: number; y: number }
export interface Arranged { places: Map<string, Place>; groups: Folder[] }
interface File { id: string; path: string; /** Its place in an order that someone chose. */ seq?: number }
interface Dir { dir: string; name: string; files: File[]; kids: Dir[] }

/** Something that takes up room on the first wall: the files of one folder, or a folder with everything in it. */
interface Bulk { deep: number; size: number; kids: Bulk[]; sheet: { id: string; name: string; files: File[]; rows: number[] } | null; fits: Map<number, Fit> }
/** How a bulk is laid out when it may be this high: in rows of shelves, or as columns of windows. */
interface Fit { w: number; h: number; cols: number; shelves: { from: number; to: number; high: number; h: number }[] }

/** Space between folders, by how many levels of folders there are inside them. */
const GAPS = [[1, 1], [2, 2], [3, 3], [5, 4], [7, 6]] as const;
/** The heights that are tried, in rows: few enough to try them all, close enough together to fit well. */
const HEIGHTS: number[] = [];
for (let h = 4; h < 1e6; h = h < 40 ? h + 4 : Math.ceil((h * 1.14) / 4) * 4) HEIGHTS.push(h);
const atMost = (h: number): number => { let lo = 0, hi = HEIGHTS.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (HEIGHTS[m]! <= h) lo = m; else hi = m - 1; } return HEIGHTS[lo]!; };

/**
 * Lays out a whole folder tree, like a contact sheet of contact sheets. Each folder gets an area of its own,
 * its own files first and then its folders by name, left to right and then down. Areas next to each other are
 * made equally high, so they stand on shelves and little of the wall is left empty. Bigger branches have more
 * air around them, so that the tree can be read from far away.
 */
export function arrange(files: File[], rootName: string, groupId: (dir: string) => string): Arranged {
  const root: Dir = { dir: "", name: rootName, files: [], kids: [] }, dirs = new Map<string, Dir>([["", root]]);
  const at = (dir: string): Dir => { let n = dirs.get(dir); if (!n) { n = { dir, name: folderName(dir), files: [], kids: [] }; dirs.set(dir, n); at(dirOf(dir)).kids.push(n); } return n; };
  for (const f of files) at(dirOf(f.path)).files.push(f);
  const order = (a = Infinity, b = Infinity) => (a === b ? 0 : a - b), least = new Map<Dir, number>(), firstIn = (d: Dir): number => { let n = least.get(d); if (n === undefined) { n = Infinity; for (const f of d.files) if (f.seq !== undefined && f.seq < n) n = f.seq; for (const k of d.kids) n = Math.min(n, firstIn(k)); least.set(d, n); } return n; };
  const inTurn = (kids: Dir[]) => kids.sort((a, b) => order(firstIn(a), firstIn(b)) || byName(a.name, b.name));
  let sheets = 0;
  for (const d of dirs.values()) if (d.files.length) sheets++;
  // A small wall can afford more air.
  const air = sheets > 40 ? 0 : 1, gap = (deep: number) => GAPS[Math.min(deep + air, GAPS.length - 1)]!;

  const sheet = (d: Dir, name: string): Bulk => {
    const pictures = d.files.reduce((n, f) => n + (kindOf(f.path) === "image" ? 1 : 0), 0);
    const list = d.files.map((f) => ({ f, r: rank(f.path), n: baseOf(f.path) })).sort((a, b) => order(a.f.seq, b.f.seq) || a.r - b.r || byName(a.n, b.n) || (a.f.path < b.f.path ? -1 : 1)), rows = list.map((q) => startRows(q.f.path, pictures));
    return { deep: 0, size: rows.reduce((s, r) => s + r, 0) + 2, kids: [], sheet: { id: groupId(d.dir), name, files: list.map((q) => q.f), rows }, fits: new Map() };
  };
  const together = (kids: Bulk[], deep: number): Bulk => (kids.length === 1 ? kids[0]! : { deep, size: kids.reduce((s, k) => s + k.size, 0), kids, sheet: null, fits: new Map() });
  /** Small neighbours share a place, so that they don't each take up a whole shelf's height. */
  const bundled = (kids: Bulk[], deep: number): Bulk => {
    const least = kids.reduce((s, k) => s + k.size, 0) / 10, out: Bulk[] = [];
    let run: Bulk[] = [], sum = 0;
    const flush = () => { if (run.length === kids.length) for (const k of run) out.push(k); else if (run.length) out.push(run.length > 10 ? bundled(run, deep) : together(run, deep)); run = []; sum = 0; };
    for (const k of kids) { if (k.size >= least) { flush(); out.push(k); continue; } if (sum + k.size > least * 1.3) flush(); run.push(k); sum += k.size; }
    flush();
    return together(out, deep);
  };
  /** All the sheets of a small branch, one after the other, in the order you would open the folders. */
  const flat = (d: Dir, prefix: string): Bulk[] => {
    if (!d.files.length && d.kids.length === 1) return flat(d.kids[0]!, d === root ? "" : `${prefix}${d.name} / `);
    return [...(d.files.length ? [sheet(d, prefix + d.name)] : []), ...inTurn(d.kids).flatMap((k) => flat(k, ""))];
  };
  const inside = new Map<Dir, number>(), count = (d: Dir): number => { const n = (d.files.length ? 1 : 0) + d.kids.reduce((s, k) => s + count(k), 0); inside.set(d, n); return n; };
  count(root);
  const bulk = (d: Dir, prefix: string): Bulk => {
    // Folders inside folders inside folders cost room at every level. A small branch reads as well in one row.
    if (inside.get(d)! <= 14) { const all = flat(d, prefix); return all.length === 1 ? all[0]! : bundled(all, 1); }
    // A folder that only holds one folder isn't worth a level of its own.
    if (!d.files.length && d.kids.length === 1) return bulk(d.kids[0]!, d === root ? "" : `${prefix}${d.name} / `);
    const kids = d.files.length ? [sheet(d, prefix + d.name)] : [];
    for (const k of inTurn(d.kids)) kids.push(bulk(k, ""));
    return kids.length === 1 ? kids[0]! : bundled(kids, 1 + kids.reduce((m, k) => Math.max(m, k.deep), 0));
  };

  const fit = (b: Bulk, high: number): Fit => {
    const have = b.fits.get(high);
    if (have) return have;
    let best: Fit;
    if (b.sheet) {
      const n = b.sheet.rows.length, total = b.size - 2, tall = b.sheet.rows[0]!, even = b.sheet.rows[n - 1] === tall;
      // Never so narrow or so wide that it stops looking like a sheet of pages.
      const need = even ? Math.ceil(n / Math.max(1, Math.floor(high / tall))) : Math.ceil(total / Math.max(1, high - tall + 1)), usual = columnsFor(total / ROWS_PER_PAGE), cols = Math.min(n, Math.max(Math.ceil(usual * 0.53), Math.min(Math.round(usual * (air ? 1.4 : 3)), need)));
      best = { w: cols * 4, h: even ? Math.ceil(n / cols) * tall : Math.ceil(total / cols) + tall - 1, cols, shelves: [] };
    } else {
      const [gx, gy] = gap(b.deep - 1);
      best = { w: Infinity, h: Infinity, cols: 0, shelves: [] };
      for (let n = 1; n <= Math.min(16, b.kids.length); n++) {
        const room = Math.floor((high - (n - 1) * gy) / n);
        if (room < ROWS_PER_PAGE && n > 1) break;
        const each = atMost(room), wide = b.kids.map((k) => fit(k, each).w + gx);
        // The narrowest width at which everything still fits on this many shelves, in order.
        let lo = Math.max(...wide), hi = wide.reduce((s, w) => s + w, 0);
        while (lo < hi) { const mid = (lo + hi) >> 1; let c = 1, x = 0; for (const w of wide) { if (x + w > mid) { c++; x = 0; } x += w; } if (c <= n) hi = mid; else lo = mid + 1; }
        const shelves: Fit["shelves"] = [];
        let from = 0, x = 0, h = 0, w = 0;
        const end = (to: number) => { let t = 0; for (let i = from; i < to; i++) t = Math.max(t, fit(b.kids[i]!, each).h); shelves.push({ from, to, high: each, h: t }); h += t + (shelves.length > 1 ? gy : 0); w = Math.max(w, x - gx); from = to; x = 0; };
        wide.forEach((q, i) => { if (x + q > lo) end(i); x += q; });
        end(wide.length);
        if (w < best.w || (w === best.w && h < best.h)) best = { w, h, cols: 0, shelves };
      }
    }
    b.fits.set(high, best);
    return best;
  };

  const places = new Map<string, Place>(), groups: Folder[] = [];
  const put = (b: Bulk, high: number, x: number, y: number): void => {
    const f = fit(b, high);
    if (b.sheet) {
      const { id, name, files: list, rows } = b.sheet, r = inRows(rows, f.cols);
      list.forEach((q, i) => places.set(q.id, { grp: id, ...r.at[i]!, rows: rows[i]!, fit: false, min: false }));
      groups.push({ id, name, x, y, w: f.w, h: r.rows });
      return;
    }
    const [gx, gy] = gap(b.deep - 1);
    for (const s of f.shelves) { let at = x; for (let i = s.from; i < s.to; i++) { put(b.kids[i]!, s.high, at, y); at += fit(b.kids[i]!, s.high).w + gx; } y += s.h + gy; }
  };
  if (files.length) {
    const all = bulk(root, "");
    // The height that comes closest to the shape of a screen without wasting much.
    let best = HEIGHTS[0]!, cost = Infinity;
    for (const h of HEIGHTS) { const f = fit(all, h), w = f.w * UNIT, t = f.h * ROW, shape = w / t / 1.55, c = w * t * Math.max(shape, 1 / shape) ** 0.8; if (c < cost) { best = h; cost = c; } else if (shape < 0.3) break; }
    put(all, best, 0, 0);
  }
  return { places, groups };
}

// ── Moving things ───────────────────────────────────────────────────────────

export type Drop =
  | { kind: "stack"; grp: string; col: number; index: number; mark: Rect }
  | { kind: "column"; grp: string; col: number; mark: Rect }
  | { kind: "box"; grp: string; mark: Rect }
  | { kind: "free"; x: number; y: number; mark: Rect };

/** What a drop at this point would do. `ids` are the windows in hand; they don't count as neighbours. */
export function dropAt(l: Lattice, px: number, py: number, ids: ReadonlySet<string>, rows: number): Drop {
  const edge = PAGE_W * 0.14, reach = PAGE_W * 0.45;
  for (const g of l.bodies) {
    const r = l.frame(g);
    if (g.box) { if (px > r.x && px < r.x + r.w && py > r.y && py < r.y + r.h) return { kind: "box", grp: g.id, mark: r }; continue; }
    if (px < r.x - reach || px > r.x + r.w + reach || py < r.y - ROW * 2 || py > r.y + r.h + ROW * 1.5) continue;
    if (!g.cols.some((c) => c.ids.some((id) => !ids.has(id)))) continue;
    const on = (px - r.x) / PAGE_W, at = g.cols.findIndex((c) => on < c.x + c.wide), c = g.cols[at], inCol = c ? px - r.x - c.x * PAGE_W : 0;
    const between = px < r.x ? 0 : !c ? g.cols.length : inCol < edge ? at : inCol > c.wide * PAGE_W - edge ? at + 1 : -1;
    if (between >= 0 || !c) return { kind: "column", grp: g.id, col: between, mark: { x: r.x + (g.cols[between]?.x ?? g.w / 4) * PAGE_W, y: r.y, w: 0, h: r.h } };
    let index = 0, y = r.y;
    for (const id of c.ids) {
      if (ids.has(id)) continue;
      const w = l.rect(id)!;
      if (py > w.y + Math.min(w.h, CELL_H) / 2) { index++; y = w.y + w.h; } else { y = w.y; break; }
    }
    return { kind: "stack", grp: g.id, col: at, index, mark: { x: r.x + c.x * PAGE_W, y, w: c.wide * PAGE_W, h: 0 } };
  }
  const x = Math.round((px - PAGE_W / 2) / UNIT), y = Math.round((py - STRIP) / ROW);
  return { kind: "free", x, y, mark: { x: x * UNIT, y: y * ROW, w: PAGE_W, h: rows * ROW } };
}

export interface Patch { docs: MetaPatch[]; groups: GroupPatch[] }

const between = (a: string | null, b: string | null) => (a && b && a >= b ? null : generateKeyBetween(a, b));

/** Turns a drop into row changes. Only the windows in hand are rewritten, except when keys have run together. */
export function applyDrop(l: Lattice, docs: ReadonlyMap<string, Doc>, ids: string[], drop: Drop, newId: () => string): Patch {
  const patch: Patch = { docs: [], groups: [] };
  const held = new Set(ids);
  if (drop.kind === "free") {
    const grp = newId(), r = inRows(ids.map((id) => l.slot(id)?.rows ?? ROWS_PER_PAGE));
    patch.groups.push({ id: grp, name: "", x: drop.x, y: drop.y, gone: false });
    ids.forEach((id, i) => patch.docs.push({ id, grp, ...r.at[i]! }));
    return patch;
  }
  if (drop.kind === "box") {
    const last = l.within(drop.grp).filter((d) => !held.has(d.id)).at(-1), ks = generateNKeysBetween(last?.ord ?? null, null, ids.length);
    ids.forEach((id, i) => patch.docs.push({ id, grp: drop.grp, col: last?.col ?? "a0", ord: ks[i]! }));
    return patch;
  }
  const g = l.group(drop.grp)!;
  if (drop.kind === "column") {
    const keep = g.cols.filter((c) => c.ids.some((id) => !held.has(id)));
    const left = g.cols.slice(0, drop.col).filter((c) => keep.includes(c)).at(-1)?.key ?? null;
    const right = g.cols.slice(drop.col).find((c) => keep.includes(c))?.key ?? null;
    const col = between(left, right) ?? generateKeyBetween(left, null), ords = nKeys(ids.length);
    ids.forEach((id, i) => patch.docs.push({ id, grp: g.id, col, ord: ords[i]! }));
    return patch;
  }
  const c = g.cols[drop.col]!, rest = c.ids.filter((id) => !held.has(id));
  const above = rest[drop.index - 1], below = rest[drop.index];
  const a = above ? docs.get(above)!.ord : null, b = below ? docs.get(below)!.ord : null;
  if (!(a && b && a >= b)) {
    const ords = generateNKeysBetween(a, b, ids.length);
    ids.forEach((id, i) => patch.docs.push({ id, grp: g.id, col: c.key, ord: ords[i]! }));
  } else {
    const all = [...rest.slice(0, drop.index), ...ids, ...rest.slice(drop.index)], ords = nKeys(all.length);
    all.forEach((id, i) => patch.docs.push({ id, grp: g.id, col: c.key, ord: ords[i]! }));
  }
  return patch;
}

/** Room for more windows in a group: the foot of a column that is shorter than its neighbours, or else a new column or row. */
export function roomFor(members: Doc[], grp: string, sizes: number[]): Pick<Place, "grp" | "col" | "ord">[] {
  const cols: { key: string; last: string | null; rows: number }[] = [];
  for (const d of members.sort(order)) { let c = cols.at(-1); if (!c || c.key !== d.col) cols.push((c = { key: d.col, last: null, rows: 0 })); c.last = d.ord; c.rows += rowsOf(d, 1); }
  let total = cols.reduce((s, c) => s + c.rows, 0);
  return sizes.map((rows) => {
    let short = cols[0], tall = 0;
    for (const c of cols) { if (c.rows < short!.rows) short = c; if (c.rows > tall) tall = c.rows; }
    if (!short || (short.rows === tall && cols.length < columnsFor((total + rows) / ROWS_PER_PAGE))) cols.push((short = { key: generateKeyBetween(cols.at(-1)?.key ?? null, null), last: null, rows: 0 }));
    short.last = generateKeyBetween(short.last, null); short.rows += rows; total += rows;
    return { grp, col: short.key, ord: short.last };
  });
}

/** The spot right under a window, for a copy that belongs beside its original. */
export function justBelow(members: Doc[], id: string): Pick<Place, "grp" | "col" | "ord"> | null {
  const d = members.find((q) => q.id === id);
  if (!d) return null;
  const col = members.filter((q) => q.col === d.col).sort(order), next = col[col.indexOf(d) + 1];
  return { grp: d.grp, col: d.col, ord: generateKeyBetween(d.ord, next && next.ord > d.ord ? next.ord : null) };
}
