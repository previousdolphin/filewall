// One wall over any number of storages. Each keeps its own memory and its own corner of the wall; you can
// still arrange windows from all of them side by side, and no file ever leaves the storage it is in.
import { Lattice } from "./lattice.ts";
import { type Person, type Place, type PlaceEvent, strip, type Written } from "./place.ts";
import type { S3At } from "./s3.ts";
import type { Doc, Group, GroupPatch, MetaPatch, Place as Spot, Version } from "./types.ts";
import type { DavAt } from "./webdav.ts";

export type PartKind = "folder" | "bucket" | "server" | "cloud";
/** A bucket or a server that the cloud holds the key to, as far as the browser may know. */
export interface Kept { id: string; kind: PartKind; name: string; where: string; s3?: Omit<S3At, "secret" | "id">; dav?: Omit<DavAt, "password" | "user"> }
/** A storage as the wall shows it. */
export interface Part { id: string; name: string; kind: PartKind; where: string; count: number; /** "shut" is a storage that belongs to this wall but couldn't be opened. */ state: "looking" | "ok" | "away" | "shut"; why?: string; found: number; /** How many documents have been read for Find, and how many can be. */ read: [number, number]; /** Folders in it that couldn't be opened. */ blind?: string[]; /** How many files were deleted here and are still in its cloud. */ apart?: number; /** The cloud that has them. */ cloud?: string; /** Others who have arranged it, until the person here has said whether one of them is theirs. */ people?: Person[]; /** Nothing can be written in it, so how it hangs is only remembered on this computer. */ shutOut?: boolean; /** It holds more than fits on a wall. */ full?: boolean; /** Files that are listed, but still in someone's cloud. */ distant?: number }
export type HubEvent =
  | { type: "rows"; docs: Doc[]; groups: Group[] }
  | { type: "part"; part: Part }
  | { type: "notice"; text: string; tone?: "calm" | "warn" }
  | { type: "vanished"; part: string; ids: string[] }
  | { type: "apart"; part: string; ids: string[]; names: string[]; lost: string[]; none: string[]; cloud: "sure" | "unsure" | "off" };

interface Held { place: Place; kind: PartKind; where: string; /** Its corner of the wall. Null until it is known how large it is. */ at: { x: number; y: number } | null; state: Part["state"]; found: number; read: [number, number]; off: () => void }

export class Hub {
  held = new Map<string, Held>();
  /** Called when a storage has been given its corner. */
  placed: (id: string, at: { x: number; y: number }) => void = () => {};
  /** Called when it turned out which storage one is. Until then it went by another id. */
  settled: (was: string, id: string) => void = () => {};
  /** Called when something may be new in the drawer of a storage. */
  drawer: (id: string) => void = () => {};
  private emit: (e: HubEvent) => void;
  constructor(emit: (e: HubEvent) => void) { this.emit = emit; }

  get places(): Place[] { return [...this.held.values()].map((h) => h.place); }
  of(id: string): Place | undefined { for (const h of this.held.values()) if (h.place.docs.has(id)) return h.place; return undefined; }
  private need(id: string): Place { const p = this.of(id); if (!p) throw new Error("That document isn't on the wall any more."); return p; }
  part(id: string): Part { const h = this.held.get(id)!; return { id, name: h.place.name, kind: h.kind, where: h.where, count: h.place.docs.size, state: h.state, ...(h.place.trouble ? { why: h.place.trouble } : {}), found: h.found, read: h.read, ...(h.place.missed.length ? { apart: h.place.missed.length, ...(h.place.link ? { cloud: h.place.link.url } : {}) } : {}), blind: h.place.blind.slice(0, 200), ...(h.place.full ? { full: true } : {}), ...(h.place.others.length ? { people: h.place.others.slice(0, 50) } : {}), ...(h.place.shutOut ? { shutOut: true } : {}), distant: h.place.distant }; }
  parts(): Part[] { return [...this.held.keys()].map((id) => this.part(id)); }
  tell(id: string, to: Partial<Pick<Held, "state" | "read">> = {}): void { const h = this.held.get(id); if (h) { Object.assign(h, to); this.emit({ type: "part", part: this.part(id) }); } }

  /** Puts a storage on the wall. One that has been here before knows its corner; a new one gets the next free one. */
  add(place: Place, kind: PartKind, where: string, at: { x: number; y: number } | null): void {
    if (!at && !this.held.size) at = { x: 0, y: 0 };
    const h: Held = { place, kind, where, at, state: "looking", found: 0, read: [0, 0], off: () => {} };
    this.held.set(place.id, h);
    if (at) this.placed(place.id, at);
    h.off = place.on((e) => this.hear(h, e));
    this.tell(place.id);
    if (place.docs.size && at) this.emit(this.all(h));
  }
  drop(id: string): Place | undefined { const h = this.held.get(id); h?.off(); this.held.delete(id); return h?.place; }

  private hear(h: Held, e: PlaceEvent): void {
    const { id } = h.place;
    if (e.type === "settled") {
      if (e.was !== id) this.held = new Map([...this.held].map(([k, v]) => [k === e.was ? id : k, v]));
      this.settled(e.was, id); this.tell(id); return;
    }
    if (e.type === "rows") { if (h.at) this.emit({ type: "rows", docs: e.docs.map((d) => ({ ...d, part: id })), groups: e.groups.map((g) => this.out(h, g)) }); }
    else if (e.type === "looking") {
      h.found = e.found; h.state = e.done ? (h.place.away ? "away" : "ok") : "looking";
      if (e.done && !h.at && h.place.docs.size) { h.at = this.corner(h); this.placed(id, h.at); this.emit(this.all(h)); }
      this.tell(id);
    } else if (e.type === "drawer") this.drawer(id);
    else if (e.type === "people") this.tell(id);
    else if (e.type === "vanished" || e.type === "apart") this.emit({ ...e, part: id });
    else if (e.type === "notice") this.emit(e);
  }
  private out(h: Held, g: Group): Group { return { ...g, x: g.x + h.at!.x, y: g.y + h.at!.y, part: h.place.id }; }
  private all(h: Held): HubEvent & { type: "rows" } { if (h.place.filling) return { type: "rows", docs: [], groups: [] }; return { type: "rows", docs: h.place.live().map((d) => ({ ...strip(d), part: h.place.id })), groups: h.at ? [...h.place.groups.values()].map(({ cloudLt: _, ...g }) => this.out(h, g)) : [] }; }
  rows(): { docs: Doc[]; groups: Group[] } { const all = [...this.held.values()].filter((h) => h.at).map((h) => this.all(h)); return { docs: all.flatMap((a) => a.docs), groups: all.flatMap((a) => a.groups) }; }

  /** Beside the others or under them, whichever keeps the wall closer to the shape of a screen. */
  private corner(h: Held): { x: number; y: number } {
    const size = (p: Place, at: { x: number; y: number }) => { const l = new Lattice(); for (const g of p.groups.values()) l.setGroup(g); for (const d of p.docs.values()) l.setDoc(d); l.update(); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const b of l.bodies) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); } return { x0: x0 + at.x, y0: y0 + at.y, x1: x1 + at.x, y1: y1 + at.y }; };
    const others = [...this.held.values()].filter((o) => o !== h && o.at && o.place.docs.size).map((o) => size(o.place, o.at!)), me = size(h.place, { x: 0, y: 0 });
    if (!others.length) return { x: 0, y: 0 };
    const x0 = Math.min(...others.map((o) => o.x0)), y0 = Math.min(...others.map((o) => o.y0)), x1 = Math.max(...others.map((o) => o.x1)), y1 = Math.max(...others.map((o) => o.y1)), w = me.x1 - me.x0, t = me.y1 - me.y0, off = (r: number) => Math.max(r, 1 / r);
    // Units are three quarters as wide as they are high.
    const beside = off(((x1 - x0 + 10 + w) * 0.745) / Math.max(y1 - y0, t) / 1.6), under = off((Math.max(x1 - x0, w) * 0.745) / (y1 - y0 + 9 + t) / 1.6);
    return beside <= under ? { x: x1 + 10 - me.x0, y: y0 - me.y0 } : { x: x0 - me.x0, y: y1 + 9 - me.y0 };
  }

  // ── What the wall asks for ────────────────────────────────────────────────

  read(id: string): Promise<{ bytes: Uint8Array; stamp: string }> { return this.need(id).read(id); }
  async write(id: string, bytes: Uint8Array, base: string): Promise<Written> {
    // Deleted while someone was writing in it: it comes back in the storage it was in.
    const p = this.of(id) ?? this.places.find((q) => q.remembers(id));
    // From a wall that was open before, or a storage that was taken off. It doesn't belong in any of these.
    if (!p) throw new Error("The storage it belongs to isn't on this wall any more.");
    return p.write(id, bytes, base);
  }
  change(id: string, turn: (bytes: Uint8Array, hash: string) => Uint8Array | null): Promise<{ before: string; after: string } | null> { return this.need(id).change(id, turn); }
  async create(rel: string, bytes: Uint8Array, spot: Spot | null, part?: string): Promise<Doc> {
    const p = (part && this.held.get(part)?.place) || this.places[0];
    if (!p) throw new Error("Put a storage on this wall first.");
    return { ...strip(await p.create(rel, bytes, spot)), part: p.id };
  }
  async patch(docs: MetaPatch[], groups: GroupPatch[]): Promise<void> {
    await Promise.all([...this.held.values()].map((h) => {
      const mine = docs.filter((d) => h.place.docs.has(d.id)), at = h.at ?? { x: 0, y: 0 }, into = new Set(mine.map((d) => d.grp).filter((g) => g !== undefined)), gs: GroupPatch[] = [];
      for (const g of groups) if (into.delete(g.id) || h.place.groups.has(g.id)) gs.push({ ...g, ...(g.x === undefined ? {} : { x: g.x - at.x }), ...(g.y === undefined ? {} : { y: g.y - at.y }) });
      // A window joining a group from another storage brings a copy of that group's row home.
      for (const id of into) if (!h.place.groups.has(id)) { const o = [...this.held.values()].find((q) => q.place.groups.has(id)), g = o?.place.groups.get(id); if (o && g) gs.push({ id, name: g.name, gone: false, x: g.x + o.at!.x - at.x, y: g.y + o.at!.y - at.y }); }
      return mine.length || gs.length ? h.place.patch(mine, gs) : undefined;
    }));
  }
  async remove(ids: string[]): Promise<void> { for (const p of this.places) { const mine = ids.filter((id) => p.docs.has(id)); if (mine.length) await p.remove(mine); } }
  versions(id: string): Promise<Version[]> { return this.need(id).versions(id); }
  readVersion(id: string, hash: string): Promise<Uint8Array> { return this.need(id).readVersion(id, hash); }
}
