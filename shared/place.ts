// One storage on the wall. The files in it are the documents; there is no import and no export.
// It remembers where each window hangs, notices what other programs change, and never overwrites work it
// hasn't seen. It runs the same over a folder, a bucket or a server, in the desktop app and in a browser.
import { Bundles, projectOf } from "./bundles.ts";
import { type Disk, Changed, type Entry, type Note, idOf, randomId, sha256 } from "./disk.ts";
import { arrange, isKey, isSpot, justBelow, Lattice, roomFor, shaped, toSpot } from "./lattice.ts";
import { baseOf, cleanPath, copyPath, dirOf, extOf, isId, isPath, join, kindOf, staysIn } from "./paths.ts";
import { deviceOf, depthFor, type DocLine, few, type GroupLine, GROUPS, inOrder, type Layout, lettersOf, nameOfPiece, pieceOf } from "./pieces.ts";
import { dressed } from "./things.ts";
import type { Doc, Group, GroupPatch, MetaPatch, Place as Spot, Version } from "./types.ts";
import { worthKeeping } from "./versions.ts";

export interface Row extends Doc {
  mtime: number;
  key?: string;
  /** What the cloud had, and what the file here was, when the two last agreed. */
  cloud?: { rev: number; hash: string; lt: number; stamp: string; /** What the cloud calls it, and what it was called here at that time, when its name there can't be used here. */ name?: [there: string, here: string] };
  /** The contents that the cloud wouldn't take, because they are too large. */
  refused?: string;
  /** When the file went missing. It gets a few seconds to come back, because Word saves by swapping files. */
  lost?: number;
}
export interface GroupRow extends Group { cloudLt?: number }
export interface Tomb { id: string; rev: number }
export interface Written { id: string; stamp: string; /** Set when your edit was kept as a copy, because the file had changed underneath you. */ copied?: string }
export type PlaceEvent =
  | { type: "rows"; docs: Doc[]; groups: Group[] }
  | { type: "notice"; text: string; tone?: "calm" | "warn" }
  | { type: "vanished"; ids: string[] }
  | { type: "looking"; found: number; done: boolean }
  /** Something may be new in the drawer: other devices leave things there. */
  | { type: "drawer" }
  /** Something a person did, which other devices should hear about. */
  | { type: "touched" };

export interface Facts { id: string; name: string; tombs: Tomb[]; link: Link | null; heard: Record<string, string>; /** Something was moved here that the other devices haven't been told. */ untold?: boolean; /** How finely this device's part of the index is cut. Missing if it has to be written again. */ depth?: number }
/** Which cloud, how much of its news has been heard, and the news that couldn't be followed yet. */
export interface Link { url: string; cursor: number; held?: Doc[] }
/** Where a place keeps its memory between runs. */
export interface Keeper {
  load(): Promise<{ facts: Facts; docs: Row[]; groups: GroupRow[] } | null>;
  save(what: { facts?: Facts; docs: Row[]; gone: string[]; groups: GroupRow[] }): Promise<void> | void;
  close?(): void;
}
/** For tests, and for storages that are only looked at once. */
export class NoKeeper implements Keeper { load() { return Promise.resolve(null); } save() {} }

/** More files than this in one storage would fill the memory of an ordinary computer. */
const MOST = 250_000;
const GRACE = 4000, MAX_READ = 512 * 1024 * 1024, DAY = 86_400_000;
/** In the folder of versions: the name of the first one, the file as it was before the wall touched it. */
const FIRST = "first";
const enc = new TextEncoder(), dec = new TextDecoder();

export interface PlaceOptions { device: string; deviceId?: string; name: string; keeper?: Keeper; watch?: boolean; most?: number; /** Take on the identity of a wall in the cloud, which will fill this storage. */ wall?: { id: string; name: string } }

export class Place {
  id = "";
  name: string;
  docs = new Map<string, Row>();
  groups = new Map<string, GroupRow>();
  tombs: Tomb[] = [];
  link: Link | null = null;
  /** This device's name, shown on versions and copies. */
  readonly device: string;
  readonly disk: Bundles;
  /** Files found by the look that is under way. */
  found = 0;
  looking = false;
  /** Folders that couldn't be opened the last time everything was looked at. */
  blind: string[] = [];
  /** There is more in it than can hang on one wall. */
  full = false;
  private most: number;
  /** Why it can't be reached, while it can't. */
  trouble = "";

  private deviceId: string;
  private keeper: Keeper;
  private listeners = new Set<(e: PlaceEvent) => void>();
  private tail: Promise<unknown> = Promise.resolve();
  private byPath = new Map<string, string>();
  private lower = new Map<string, number>();
  private inDir = new Map<string, Set<string>>();
  private inGrp = new Map<string, Set<string>>();
  private held = new Set<string>();
  /** What deleted documents were called, in case someone is still writing in one. */
  private names = new Map<string, string>();
  /** Contents that were read or written a moment ago, so a new date alone doesn't count as a change. */
  private known = new Map<string, string>();
  private heard: Record<string, string> = {};
  private dirty = { docs: new Set<string>(), gone: new Set<string>(), groups: new Set<string>(), facts: false };
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private saving: ReturnType<typeof setTimeout> | null = null;
  private sharing: ReturnType<typeof setTimeout> | null = null;
  private unwatch: (() => void) | null = null;
  private clock = 0;
  private closed = false;
  /** Everything is saved and the memory is put away. */
  private shut = false;
  /** Set while the storage can't be reached. */
  away = false;
  /** Nothing was remembered about this storage on this device. */
  private fresh = false;
  /** How many documents there are in each folder, counting the folders inside it. */
  private below = new Map<string, number>();

  private constructor(disk: Disk, o: PlaceOptions) {
    this.disk = new Bundles(disk); this.device = o.device; this.deviceId = o.deviceId ?? idOf(o.device); this.name = o.name; this.keeper = o.keeper ?? new NoKeeper(); this.most = o.most ?? MOST;
  }

  /** Opens a storage with what is remembered about it. `scan` then finds out what is really there. */
  static async open(disk: Disk, o: PlaceOptions): Promise<Place> {
    const p = new Place(disk, o), was = await p.keeper.load();
    if (was) {
      p.id = was.facts.id; p.name = was.facts.name; p.tombs = was.facts.tombs; p.link = was.facts.link; p.heard = was.facts.heard ?? {}; p.untold = !!was.facts.untold; p.depth = was.facts.depth;
      for (const g of was.groups) if (isId(g.id)) p.groups.set(g.id, soundGroup(g));
      for (const d of was.docs) p.add(soundRow(d));
    }
    if (was) { p.dirty.docs.clear(); p.unshared.clear(); p.unsharedGroups = false; } else await p.fromBefore();
    if (o.wall) { p.id = o.wall.id; p.name = o.wall.name; await p.tag(); }
    if (!p.id) await p.identity();
    p.fresh = !was;
    p.factsChanged();
    if (o.watch !== false) p.startWatching();
    if (p.untold) p.shareSoon();
    return p;
  }

  /** The storage carries its own name tag, so every device that opens it knows it is the same one. */
  private async identity(): Promise<void> {
    const tag = await this.disk.notes.read("place.json").catch(() => null);
    if (tag) try { const id = (JSON.parse(dec.decode(tag)) as { id?: string }).id; if (id && /^[a-z0-9]{8,40}$/.test(id)) { this.id = id; return; } } catch { /* write a new one */ }
    this.id = randomId();
    await this.tag();
  }
  private async tag(): Promise<void> { await this.disk.notes.write("place.json", enc.encode(JSON.stringify({ id: this.id }))).catch(() => {}); } // a storage that can't be written to still gets a wall

  /** Takes over what version 0.1 had written down beside the documents. */
  private async fromBefore(): Promise<void> {
    const old = await this.disk.notes.read("wall.json").catch(() => null);
    if (!old) return;
    try {
      const s = JSON.parse(dec.decode(old)) as { id: string; link: Place["link"]; tombs: Tomb[]; docs: (Row & { gone: boolean })[]; groups: GroupRow[] };
      // It lies in the folder, so anyone could have written it. Nothing in it is taken at its word.
      if (!/^[a-z0-9]{8,40}$/.test(s.id)) return;
      this.id = s.id; this.link = s.link && typeof s.link.url === "string" ? { url: s.link.url, cursor: Number(s.link.cursor) || 0 } : null; this.tombs = (s.tombs ?? []).filter((t) => isId(t.id));
      for (const g of s.groups) if (isId(g.id)) this.setGroup(soundGroup(g));
      for (const { lost: _, ...d } of s.docs) {
        if (d.gone || !isPath(d.path)) continue;
        const stamp = `${d.size.toString(36)}-${Math.round(d.mtime).toString(36)}`;
        this.add({ ...soundRow(d), stamp, key: undefined, ...(d.cloud ? { cloud: { ...d.cloud, stamp: d.cloud.hash === d.hash ? stamp : "" } } : {}) });
      }
      await this.tag();
    } catch { /* unreadable: start afresh, the documents are what matters */ }
  }

  on(fn: (e: PlaceEvent) => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }
  emit(e: PlaceEvent): void { for (const fn of [...this.listeners]) fn(e); }
  live(): Row[] { return [...this.docs.values()]; }
  /** The document of that name. `loose` doesn't mind capital letters, like most file systems. */
  at(path: string, loose = false): Row | undefined {
    const id = this.byPath.get(path);
    if (id || !loose || !this.lower.has(path.toLowerCase())) return id ? this.docs.get(id) : undefined;
    const low = path.toLowerCase();
    for (const d of this.docs.values()) if (d.path.toLowerCase() === low) return d;
    return undefined;
  }
  /** Whether there is such a folder. */
  knows(dir: string): boolean { return this.below.has(dir); }
  /** It was here once, and what it was called is still known. */
  remembers(id: string): boolean { return this.names.has(id); }

  /** One thing at a time, so that a save, a look around and a sync can't trip over each other. */
  run<T>(job: () => Promise<T>): Promise<T> {
    const next = this.tail.then(job, job);
    this.tail = next.catch(() => {});
    return next;
  }
  /** The time of a change. `after` is the change it replaces: on a computer whose clock is slow, the new one still counts as newer. */
  now(after = 0): number { return Math.max((this.clock = Math.max(Date.now(), this.clock + 1)), after + 1); }

  async close(): Promise<void> {
    this.closed = true;
    this.unwatch?.();
    for (const t of this.timers) clearTimeout(t);
    await this.tail;
    if (this.sharing) { clearTimeout(this.sharing); if (this.untold || (this.depth !== undefined && this.unshared.size < 50)) await this.share().catch(() => {}); } // a server that is away must not keep this device from remembering
    try { for (let n = 0; ; n++) try { await this.flush(); break; } catch (e) { if (n > 2) throw e; await new Promise((ok) => setTimeout(ok, 200)); } }
    finally { this.shut = true; this.keeper.close?.(); }
  }

  // ── Rows ──────────────────────────────────────────────────────────────────

  /** Names of documents become names of folders in the drawer, and paths lead to files, so neither may lead out of here. */
  add(d: Row): void { if (!isId(d.id) || !staysIn(d.path)) return; this.docs.set(d.id, d); this.index(d, 1); this.mark(d.id); this.stale(d.id); }
  /** Every change to a row goes through here, so the lookups stay right. */
  set(d: Row, to: Partial<Row>): void { this.index(d, -1); Object.assign(d, to); this.index(d, 1); this.mark(d.id); if (to.path !== undefined || to.lt !== undefined || to.grp !== undefined) this.stale(d.id); }
  private dropRow(d: Row): void { this.docs.delete(d.id); this.index(d, -1); this.dirty.docs.delete(d.id); this.dirty.gone.add(d.id); this.stale(d.id); this.saveSoon(); }
  private index(d: Row, by: 1 | -1): void {
    const low = d.path.toLowerCase(), dir = dirOf(d.path);
    count(this.lower, low, by);
    for (let k = dir; ; k = dirOf(k)) { count(this.below, k, by); if (!k) break; }
    if (by > 0) { this.byPath.set(d.path, d.id); addTo(this.inDir, dir, d.id); addTo(this.inGrp, d.grp, d.id); }
    else { if (this.byPath.get(d.path) === d.id) this.byPath.delete(d.path); takeFrom(this.inDir, dir, d.id); takeFrom(this.inGrp, d.grp, d.id); }
  }
  private mark(id: string): void { this.dirty.docs.add(id); this.dirty.gone.delete(id); this.saveSoon(); }
  setGroup(g: GroupRow): void { const was = this.groups.get(g.id); if (!was || was.x !== g.x || was.y !== g.y || was.lt !== g.lt || was.gone !== g.gone || was.name !== g.name) this.stale(null); this.groups.set(g.id, g); this.dirty.groups.add(g.id); this.saveSoon(); }
  private mates(grp: string): Row[] { return [...(this.inGrp.get(grp) ?? [])].map((id) => this.docs.get(id)!); }
  /**
   * An id for a file that is new here. If another device knows the file already, it is the id it has there: earlier
   * versions and suggestions are filed under it. An id another device uses for a different file is never taken.
   */
  private newId(path: string): string {
    const told = this.claims.get(path)?.id;
    if (told && !this.docs.has(told) && !this.names.has(told)) return told;
    let id = idOf(`${this.id}/${path}`);
    for (let n = 2; this.docs.has(id) || this.names.has(id) || (this.claimed.get(id) ?? path) !== path; n++) id = idOf(`${this.id}/${path}/${n}`);
    return id;
  }
  /** What other devices call the files that aren't here yet, or that have another id here. */
  private claims = new Map<string, { id: string; lt: number }>();
  private claimed = new Map<string, string>();
  /** The files that was read from, with their stamps. */
  private heeded = new Map<string, string>();
  /** Before new files get their ids. Costs one listing if nothing was written since the last time. */
  private async heed(): Promise<void> {
    for (const n of await this.disk.notes.list("layout").catch(() => [])) {
      if ((deviceOf(n.name) === this.deviceId && !this.fresh) || !n.name.endsWith(".json") || this.heeded.get(n.name) === n.stamp) continue;
      const s = await this.layoutIn(n);
      if (s) this.claim(s);
    }
  }
  private claim(s: Layout): void {
    for (const [id, path, , , , , , , at] of s.docs) {
      if (!isId(id) || !isPath(path) || !staysIn(path) || this.byPath.get(path) === id) continue;
      const lt = inTime(at), was = this.claims.get(path);
      if (was && (was.lt > lt || (was.lt === lt && was.id <= id))) continue;
      // Two devices that know one document by different names: the later name is the one it has.
      const other = this.claimed.get(id), o = other !== undefined && other !== path ? this.claims.get(other) : undefined;
      if (o?.id === id) { if (o.lt > lt || (o.lt === lt && other! < path)) continue; this.claims.delete(other!); }
      if (was) this.claimed.delete(was.id);
      this.claims.set(path, { id, lt }); this.claimed.set(id, path);
    }
  }
  /**
   * A file that was renamed on another device while something new took its old name looks from here like one that was
   * edited and one that is new. Once the other device says so, each gets the id it has there.
   */
  private async agree(ids: Set<string>): Promise<void> {
    for (const [path, c] of [...this.claims]) {
      const there = this.docs.get(this.byPath.get(path) ?? "");
      if (!there) continue; // hasn't arrived yet
      this.claims.delete(path); this.claimed.delete(c.id);
      const here = this.docs.get(c.id);
      // What somebody placed here, what the cloud knows by its id, and what has versions of its own keeps its id.
      if (there === here || (c.lt ? there.lt > 0 : there.lt > 0 || c.id > there.id) || there.cloud || here?.cloud || (here ? here.lt >= c.lt : this.names.has(c.id)) || (await this.disk.notes.list(`versions/${there.id}`).catch(() => [])).length) continue;
      const contents = ({ stamp, hash, size, mtime, key, away, by, at }: Row) => ({ stamp, hash, size, mtime, key, away, by, at }), was = here && { ...here };
      this.dropRow(there);
      this.led.set(there.id, c.id);
      this.emit({ type: "rows", docs: [strip({ ...there, gone: true })], groups: [] });
      if (!was) { this.add({ ...there, id: c.id }); ids.add(c.id); continue; }
      this.set(here!, { path, ...contents(there) });
      const id = this.newId(was.path);
      this.add({ ...there, id, path: was.path, ...contents(was) });
      ids.add(c.id).add(id);
    }
  }
  /** Ids that turned out to be others. Somebody could be writing in one at that moment. */
  private led = new Map<string, string>();

  // ── Noticing changes made by other programs ───────────────────────────────

  private startWatching(): void {
    let soon: ReturnType<typeof setTimeout> | null = null, dirs: Set<string> | null = new Set();
    const go = () => { soon = null; const d = dirs; dirs = new Set(); void (d && this.disk.look && d.size < 200 ? this.glance([...d]) : this.scan()); };
    try {
      this.unwatch = this.disk.watch?.((hit) => { if (!hit) dirs = null; else for (const d of hit) dirs?.add(d); if (soon) clearTimeout(soon); soon = setTimeout(go, 250); }) ?? null;
    } catch { /* some network drives can't be watched; the slow look below still finds changes */ }
    // A full look now and then as well. The longer one takes, the longer the pause before the next.
    const again = (wait: number) => { const t = setTimeout(async () => { this.timers.delete(t); const t0 = Date.now(); await this.scan(); if (!this.closed) again(Math.max(this.disk.pace * 1000 * (this.unwatch ? 6 : 1), (Date.now() - t0) * 30)); }, wait); this.timers.add(t); (t as { unref?: () => void }).unref?.(); };
    again(this.disk.pace * 1000);
  }

  /** Looks at everything. */
  scan(): Promise<void> { return this.safely(() => this.scanNow()); }
  /** Looks at a few folders. */
  private glance(dirs: string[]): Promise<void> { return this.safely(() => this.glanceNow(dirs)); }

  private safely(job: () => Promise<void>): Promise<void> {
    return this.run(job).then(
      () => { this.trouble = ""; if (this.away) { this.away = false; this.emit({ type: "looking", found: this.docs.size, done: true }); this.emit({ type: "notice", text: `${this.name} is back.` }); } },
      (e) => {
        this.looking = false;
        if (this.closed || this.away) return;
        this.trouble = message(e);
        this.away = true; // from here on it stays quiet until it is back
        this.emit({ type: "looking", found: this.docs.size, done: true });
        this.emit({ type: "notice", tone: "warn", text: `Can't reach ${this.name} right now (${message(e)}). Nothing has been removed from the wall.` });
      },
    );
  }

  private async scanNow(): Promise<void> {
    if (this.closed) return;
    const first = !this.docs.size, seen = new Set<string>(), fresh: Entry[] = [], changed = new Set<string>();
    this.looking = true; this.found = 0;
    let told = 0, over = false;
    const { blind } = await this.disk.walk((files) => {
      this.meet(files, seen, fresh, changed);
      this.found += files.length;
      if (this.found > this.most) over = true;
      if (first && Date.now() - told > 200) { told = Date.now(); this.emit({ type: "looking", found: this.found, done: false }); }
    }, () => this.closed || over);
    if (this.closed) return;
    this.blind = blind.sort();
    if (over) fresh.length = Math.min(fresh.length, Math.max(0, this.most - this.docs.size));
    if (over && !this.full) this.emit({ type: "notice", tone: "warn", text: `${this.name} holds more than ${this.most.toLocaleString()} files, which is as many as one storage can put on the wall. Pick the folders in it that matter, and all of them will be there.` });
    this.full = over;
    const unseen = blind.map((d) => (d ? `${d}/` : "")), missing: Row[] = [];
    if (!over) for (const d of this.docs.values()) if (!seen.has(d.id) && !unseen.some((b) => d.path.startsWith(b) || `${d.path}/` === b)) missing.push(d);
    await this.reckon(fresh, missing, changed);
    await this.listen();
    this.looking = false;
    this.emit({ type: "looking", found: this.docs.size, done: true });
  }

  private async glanceNow(dirs: string[]): Promise<void> {
    if (this.closed) return;
    const seen = new Set<string>(), fresh: Entry[] = [], changed = new Set<string>(), missing: Row[] = [], queue = [...new Set(dirs)], done = new Set<string>();
    if (queue.includes(".wall")) { queue.splice(queue.indexOf(".wall"), 1); await this.listen(); }
    for (let dir = queue.pop(); dir !== undefined; dir = queue.pop()) {
      if (done.has(dir)) continue;
      done.add(dir);
      if (this.blind.some((b) => b && (dir === b || dir.startsWith(`${b}/`)))) continue; // what is in there is unknown, which isn't the same as gone
      let r: Awaited<ReturnType<NonNullable<Disk["look"]>>>;
      try { r = await this.disk.look!(dir); } catch (e) { if (!dir) throw e; this.blind = [...this.blind, dir].sort(); continue; }
      const here = dir ? `${dir}/` : "";
      if (r) this.meet(r.files, seen, fresh, changed);
      const kids = new Set(r?.dirs ?? []);
      for (const id of this.inDir.get(dir) ?? []) if (!seen.has(id) && !kids.has(baseOf(this.docs.get(id)!.path))) missing.push(this.docs.get(id)!);
      // Folders that appeared are looked into; from folders that went, everything is missing.
      for (const k of kids) if (!this.below.has(here + k)) queue.push(here + k);
      for (const known of this.inDir.keys()) if (known !== dir && known.startsWith(here) && known.length > here.length && !kids.has(known.slice(here.length).split("/")[0]!)) for (const id of this.inDir.get(known)!) missing.push(this.docs.get(id)!);
    }
    if (this.full) fresh.length = Math.min(fresh.length, Math.max(0, this.most - this.docs.size));
    await this.reckon(fresh, [...new Set(missing)], changed);
    this.layouts.clear();
  }

  /** Compares files as listed with the rows. */
  private meet(files: Entry[], seen: Set<string>, fresh: Entry[], changed: Set<string>): void {
    for (const e of files) {
      const id = this.byPath.get(e.path), d = id && this.docs.get(id);
      if (!d) { fresh.push(e); continue; }
      seen.add(d.id);
      if (d.lost) { delete d.lost; this.held.delete(d.id); changed.add(d.id); }
      if (d.stamp === e.stamp && !!d.away === !!e.away) { if (e.key && d.key !== e.key) this.set(d, { key: e.key }); continue; }
      const same = d.stamp === e.stamp;
      this.set(d, { stamp: e.stamp, size: e.size, mtime: e.mtime, key: e.key, away: e.away, ...(same ? {} : { hash: this.known.get(d.id + e.stamp) ?? "", by: this.device, at: e.mtime }) });
      changed.add(d.id);
    }
  }

  /** Works out what new and missing files mean, and tells everyone. */
  private async reckon(fresh: Entry[], missing: Row[], changed: Set<string>): Promise<void> {
    const at = Date.now(), gone = new Set(missing), added: Entry[] = [];
    let told = false;
    if (missing.length && fresh.length) {
      const byKey = new Map<string, Row>(), byStamp = new Map<string, Row | null>(), bySize = new Map<number, Row[]>();
      for (const d of missing) { if (d.key) byKey.set(d.key, d); byStamp.set(d.stamp, byStamp.has(d.stamp) ? null : d); if (d.hash) (bySize.get(d.size) ?? bySize.set(d.size, []).get(d.size)!).push(d); }
      for (const e of fresh) {
        // Renamed or moved in Finder or Explorer: it is still the same document.
        let d = (e.key && byKey.get(e.key)) || byStamp.get(e.stamp) || null;
        if (d && !gone.has(d)) d = null;
        if (!d && !e.away && e.size < MAX_READ && bySize.get(e.size)?.some((q) => gone.has(q))) { const h = await this.hashAt(e.path).catch(() => ""); d = bySize.get(e.size)!.find((q) => gone.has(q) && q.hash === h) ?? null; }
        if (!d) { added.push(e); continue; }
        gone.delete(d); delete d.lost; this.held.delete(d.id);
        this.set(d, { path: e.path, mtime: e.mtime, size: e.size, key: e.key, away: e.away, lt: this.after(d), ...(d.stamp === e.stamp ? {} : { stamp: e.stamp, hash: "" }) });
        changed.add(d.id); told = true;
      }
    } else for (const f of fresh) added.push(f); // one at a time: a call can't take a hundred thousand arguments
    if (added.length) await this.heed();
    const groups = added.length ? this.hang(added, changed) : new Set<string>();
    if (this.claims.size && added.length) await this.agree(changed);
    if (told) this.shareSoon();
    // A computer that opens this for the first time shows it as the others have it, from the start.
    if (this.fresh && added.length) await this.listen();

    const overdue: Row[] = [];
    for (const d of gone) { if (!d.lost) { d.lost = at; changed.add(d.id); } else if (at - d.lost > GRACE && !this.held.has(d.id)) overdue.push(d); }
    if (gone.size && !overdue.length) this.later(GRACE + 200);
    if (overdue.length > 5 && overdue.length > this.docs.size / 2) {
      // More likely an unplugged drive than a spring clean. Ask before telling every other device.
      for (const d of overdue) this.held.add(d.id);
      this.emit({ type: "vanished", ids: overdue.map((d) => d.id) });
    } else for (const d of overdue) { this.forget(d); changed.add(d.id); }
    this.publish(changed, groups);
    this.shareLater();
    if (changed.size) this.emit({ type: "touched" }); // other devices should hear about it, whoever did it
  }
  private after(d: Row): number { return this.now(Math.max(d.lt, d.cloud?.lt ?? 0)); }
  private later(ms: number): void { if (this.closed || !this.unwatch) return; const t = setTimeout(() => { this.timers.delete(t); void this.scan(); }, ms); this.timers.add(t); }

  /** Files that vanished in bulk really were deleted on purpose. */
  confirmVanished(): Promise<void> {
    return this.run(async () => {
      const ids = [...this.held];
      this.held.clear();
      for (const id of ids) { const d = this.docs.get(id); if (d?.lost) this.forget(d); }
      this.publish(ids);
      this.emit({ type: "touched" });
    });
  }

  /** Finds a place on the wall for new files. */
  private hang(added: Entry[], changed: Set<string>): Set<string> {
    const make = (e: Entry, id: string, p: Spot): void => { this.add({ id, path: e.path, ...p, lt: 0, stamp: e.stamp, hash: "", size: e.size, rev: 0, by: this.device, at: e.mtime, gone: false, mtime: e.mtime, ...(e.key ? { key: e.key } : {}), ...(e.away ? { away: true } : {}) }); changed.add(id); };
    const groups = new Set<string>(), rest: { id: string; path: string; seq?: number }[] = [], entries = new Map<string, Entry>(), taken = new Set<string>();
    added.sort((a, b) => (a.path < b.path ? -1 : 1));
    const joining = new Map<string, { e: Entry; id: string }[]>(), homes = new Map<string, string | null>();
    for (const e of added) {
      let id = this.newId(e.path);
      while (taken.has(id)) id = randomId();
      taken.add(id);
      const dir = dirOf(e.path), grp = homes.get(dir) ?? (homes.has(dir) ? null : homes.set(dir, this.homeOf(dir)).get(dir)!);
      if (!grp) { rest.push({ id, path: e.path, seq: e.seq }); entries.set(id, e); } else (joining.get(grp) ?? joining.set(grp, []).get(grp)!).push({ e, id });
    }
    // Joining a folder that is already on the wall: stand with the others from that folder.
    for (const [grp, list] of joining) {
      const sizes = list.map(({ e }) => startSize(e.path)), spots = roomFor(this.mates(grp), grp, sizes.map((z) => z.rows));
      list.forEach(({ e, id }, i) => make(e, id, { ...spots[i]!, ...sizes[i]! }));
      this.hold(grp); groups.add(grp);
    }
    if (!rest.length) return groups;
    const groupId = (dir: string) => { const id = idOf(`${this.id}//${dir}`); return this.groups.has(id) && this.inGrp.has(id) ? randomId() : id; };
    if (!this.groups.size) {
      const plan = arrange(rest, this.name, groupId);
      for (const g of plan.groups) { this.setGroup({ id: g.id, name: g.name, x: g.x, y: g.y, lt: 0, gone: false }); groups.add(g.id); }
      for (const f of rest) make(entries.get(f.id)!, f.id, plan.places.get(f.id)!);
      return groups;
    }
    // New folders on a wall that is already hung: each branch goes as near as possible to where its parent is.
    const l = new Lattice(), branches = new Map<string, typeof rest>();
    for (const g of this.groups.values()) l.setGroup(g);
    for (const d of this.docs.values()) l.setDoc(d);
    l.update();
    const tops = new Map<string, string>();
    for (const f of rest) { const dir = dirOf(f.path), top = tops.get(dir) ?? tops.set(dir, this.newBranch(dir)).get(dir)!; (branches.get(top) ?? branches.set(top, []).get(top)!).push(f); }
    for (const [top, files] of branches) {
      const up = dirOf(top), plan = arrange(files.map((f) => ({ ...f, path: up ? f.path.slice(up.length + 1) : f.path })), top ? baseOf(top) : this.name, (dir) => groupId(join(up, dir))), [w, h] = plan.groups.reduce(([a, b], g) => [Math.max(a, g.x + g.w), Math.max(b, g.y + g.h)], [0, 0]), near = this.region(up, l);
      const at = l.openSpot(near.x, near.y, w, h);
      for (const g of plan.groups) { const row = { id: g.id, name: g.name, x: g.x + at.x, y: g.y + at.y, lt: 0, gone: false }; this.setGroup(row); l.setGroup(row); groups.add(g.id); }
      for (const f of files) { make(entries.get(f.id)!, f.id, plan.places.get(f.id)!); l.setDoc(this.docs.get(f.id)!); }
      l.update();
    }
    return groups;
  }
  /** The group that most of a folder's files are in. */
  private homeOf(dir: string): string | null {
    const count = new Map<string, number>();
    for (const id of this.inDir.get(dir) ?? []) { const g = this.docs.get(id)!.grp; count.set(g, (count.get(g) ?? 0) + 1); }
    let best: string | null = null, n = 0;
    for (const [g, c] of count) if (c > n) { best = g; n = c; }
    return best;
  }
  /** The highest folder above these files that is new. */
  private newBranch(dir: string): string { let top = dir; while (top.includes("/") && !this.below.has(dirOf(top))) top = dirOf(top); return top; }
  /** The foot of the part of the wall that belongs to a folder. */
  private region(dir: string, l: Lattice): { x: number; y: number } {
    for (let d = dir; ; d = dirOf(d)) {
      let x = Infinity, y = -Infinity;
      for (const [k, ids] of this.inDir) if (k === d || !d || k.startsWith(`${d}/`)) for (const id of ids) { const b = l.groupOf(id); if (b) { x = Math.min(x, b.x); y = Math.max(y, b.y + b.h); } break; }
      if (y > -Infinity) return { x, y: y + 2 };
      if (!d) return { x: 0, y: 0 };
    }
  }
  /** The group just gained a window. It stays put, and its neighbours make room. */
  private hold(grp: string): void { const g = this.groups.get(grp); if (g) this.setGroup({ ...g, hold: this.now(g.hold) }); }

  // ── Things the wall asks for ──────────────────────────────────────────────

  async read(id: string): Promise<{ bytes: Uint8Array; stamp: string }> {
    const d = this.need(id), { bytes, entry } = await this.disk.read(d.path);
    const hash = await sha256(bytes);
    this.learn(id, entry.stamp, hash);
    const now = this.docs.get(id);
    if (now && now.stamp === entry.stamp) { if (now.hash !== hash || now.away) { const was = now.away; this.set(now, { hash, away: undefined }); if (was) this.emit({ type: "rows", docs: [strip(now)], groups: [] }); } }
    else if (now) void this.glanceOr(dirOf(now.path));
    return { bytes, stamp: entry.stamp };
  }
  private glanceOr(dir: string): Promise<void> { return this.disk.look ? this.glance([dir]) : this.scan(); }
  private learn(id: string, stamp: string, hash: string): void { this.known.delete(id + stamp); this.known.set(id + stamp, hash); if (this.known.size > 2000) this.known.delete(this.known.keys().next().value!); }

  /** Saves over the file only if it still holds what the edit started from. Otherwise both are kept. */
  write(id: string, bytes: Uint8Array, base: string): Promise<Written> {
    return this.run(async () => {
      const d = this.docs.get(id) ?? this.docs.get(this.led.get(id) ?? ""), hash = await sha256(bytes);
      if (!d) {
        const made = await this.makeNow(this.names.get(id) ?? "Recovered.docx", bytes, null);
        return { id: made.id, stamp: made.stamp, copied: made.path };
      }
      for (let n = 0; ; n++) {
        const now = await this.disk.stat(d.path);
        if (now && now.stamp !== base) {
          // Touched since. Is it really different, or did a backup program only change the date?
          const theirs = await this.hashAt(d.path);
          if (theirs === hash) { this.follow(d, now, hash); this.publish([id]); return { id, stamp: now.stamp }; }
          if (theirs !== this.known.get(id + base)) {
            const spot = justBelow(this.mates(d.grp), id);
            const made = await this.makeNow(copyPath(d.path, "your edits", new Date()), bytes, spot && { ...spot, ...alikeOf(d) });
            if (now.stamp !== d.stamp) await this.glanceNowOr(dirOf(d.path));
            return { id: made.id, stamp: made.stamp, copied: made.path };
          }
        }
        try {
          if (now) await this.keepVersion(d);
          const e = await this.disk.write(d.path, bytes, now?.stamp ?? null);
          this.follow(d, e, hash);
          this.publish([id]);
          this.emit({ type: "touched" });
          return { id, stamp: e.stamp };
        } catch (e) { if (!(e instanceof Changed) || n > 4) throw e; }
      }
    });
  }
  /**
   * Reads a document, works out what it should be, and saves that, all in one go. If somebody saves in between, it
   * starts again from what they wrote. `turn` answers null to leave the file alone.
   */
  change(id: string, turn: (bytes: Uint8Array, hash: string) => Uint8Array | null): Promise<{ before: string; after: string } | null> {
    return this.run(async () => {
      for (let n = 0; ; n++) {
        const d = this.need(id), { bytes, entry } = await this.disk.read(d.path), before = await sha256(bytes), next = turn(bytes, before);
        if (!next) return null;
        try {
          await this.keepVersion(d);
          const e = await this.disk.write(d.path, next, entry.stamp), after = await sha256(next);
          this.follow(d, e, after); this.publish([id]); this.emit({ type: "touched" });
          return { before, after };
        } catch (e) { if (!(e instanceof Changed) || n > 4) throw e; }
      }
    });
  }
  private async glanceNowOr(dir: string): Promise<void> { if (this.disk.look) await this.glanceNow([dir]); }
  private follow(d: Row, e: Entry, hash: string, by = this.device, at = Date.now()): void { this.learn(d.id, e.stamp, hash); this.set(d, { stamp: e.stamp, size: e.size, mtime: e.mtime, key: e.key, away: undefined, hash, by, at, lost: undefined, refused: undefined }); }

  create(rel: string, bytes: Uint8Array, place: Spot | null): Promise<Row> { return this.run(async () => { const d = await this.makeNow(rel, bytes, place); this.shareSoon(); this.emit({ type: "touched" }); return d; }); }

  private async makeNow(rel: string, bytes: Uint8Array, place: Spot | null, more: Partial<Row> = {}, exact = false): Promise<Row> {
    // A Scrivener project isn't a folder to put things in. They go beside it.
    const hash = await sha256(bytes), inner = projectOf(rel), want = cleanPath(inner ? join(dirOf(inner), baseOf(rel)) : rel, exact ? () => true : this.sameDir);
    for (let n = 0; ; n++) {
      const p = await this.freeName(want);
      try {
        const e = await this.disk.write(p, bytes, null), id = more.id ?? this.newId(p), groups = new Set<string>();
        if (place) { this.hold(place.grp); groups.add(place.grp); this.add({ id, path: p, ...soundSpot(place), lt: this.now(), stamp: e.stamp, hash, size: e.size, rev: 0, by: this.device, at: Date.now(), gone: false, mtime: e.mtime, key: e.key, ...more }); }
        else { const c = new Set<string>(); for (const g of this.hang([e], c)) groups.add(g); const d = this.docs.get([...c][0]!)!; this.set(d, { hash, at: Date.now(), lt: this.now() }); this.learn(d.id, d.stamp, hash); this.publish([d.id], groups); return d; }
        this.learn(id, e.stamp, hash);
        this.publish([id], groups);
        return this.docs.get(id)!;
      } catch (e) { if (!(e instanceof Changed) || n > 4) throw e; }
    }
  }
  /** Folders that are there keep their names, whatever they are. */
  private sameDir = (dir: string): boolean => this.below.has(dir);
  /** Adds " 2", " 3"… until nothing here or on the disk has the name. */
  private async freeName(path: string, mine = ""): Promise<string> {
    const dir = dirOf(path), base = baseOf(path), ext = extOf(base), stem = ext ? base.slice(0, -ext.length - 1) : base;
    for (let n = 1; ; n++) {
      const p = n === 1 ? path : `${dir ? `${dir}/` : ""}${stem} ${n}${ext ? `.${ext}` : ""}`, low = p.toLowerCase();
      if ((this.lower.get(low) ?? 0) - (low === mine.toLowerCase() ? 1 : 0) > 0) continue;
      if (low === mine.toLowerCase() || !(await this.disk.stat(p))) return p;
    }
  }

  /** Positions, sizes, groups and names. A new `path` renames the file. */
  patch(docs: MetaPatch[], groups: GroupPatch[]): Promise<void> {
    return this.run(async () => {
      const ids = new Set<string>(), gs = new Set<string>();
      for (const g of groups) { if (!isId(g.id)) continue; const was = this.groups.get(g.id); this.setGroup(soundGroup({ name: "", x: 0, y: 0, gone: false, ...was, ...g, lt: this.now(was?.lt) })); gs.add(g.id); }
      for (const m of inTurn(docs, (id) => this.docs.get(id)?.path)) {
        const d = this.docs.get(m.id);
        if (!d) continue;
        const { path: to, shape: _, ...rest } = m;
        if (to && to !== d.path) await this.moveFile(d, to).catch((e) => this.emit({ type: "notice", tone: "warn", text: `Couldn't rename ${baseOf(d.path)}: ${message(e)}` }));
        this.set(d, { ...rest, ...shaped(m), lt: this.after(d) });
        ids.add(d.id);
      }
      this.publish(ids, gs);
      this.shareSoon();
      this.emit({ type: "touched" });
    });
  }

  remove(ids: string[]): Promise<void> {
    return this.run(async () => {
      for (const id of ids) { const d = this.docs.get(id); if (!d) continue; await this.disk.trash(d.path); this.forget(d); }
      this.publish(ids);
      this.emit({ type: "touched" });
    });
  }

  async versions(id: string): Promise<Version[]> {
    const d = this.need(id), old = (await this.disk.notes.list(`versions/${id}`).catch(() => [])).map((n) => readVersionName(n.name)).filter((v) => v !== null).sort((a, b) => b.at - a.at);
    return [{ hash: d.hash, size: d.size, by: d.by, at: d.at }, ...old.filter((v) => v.hash !== d.hash)];
  }
  async readVersion(id: string, hash: string): Promise<Uint8Array> {
    const name = isId(id) && (await this.disk.notes.list(`versions/${id}`)).find((n) => readVersionName(n.name)?.hash === hash)?.name, bytes = name && (await this.disk.notes.read(`versions/${id}/${name}`));
    if (!bytes) throw new Error("That version isn't in this storage.");
    if ((await sha256(bytes)) !== hash) throw new Error("That version is damaged, so it can't be used.");
    return bytes;
  }

  // ── Things the cloud asks for (always inside run()) ───────────────────────

  /** Puts the cloud's contents in place. Refuses if the file has been edited since the two last agreed. */
  async replaceNow(d: Row, bytes: Uint8Array, row: Doc): Promise<boolean> {
    const now = await this.disk.stat(d.path);
    if (now) {
      const disk = now.stamp === d.cloud?.stamp ? d.cloud.hash : await this.hashAt(d.path);
      if (disk === row.hash) { this.follow(d, now, row.hash, row.by, row.at); return true; }
      if (disk !== d.cloud?.hash) return false;
    }
    await this.overwriteNow(d, bytes, row);
    return true;
  }
  /** Only for contents that are already kept somewhere else. */
  async overwriteNow(d: Row, bytes: Uint8Array, row: Doc): Promise<void> {
    const now = await this.disk.stat(d.path);
    if (now) await this.keepVersion(d);
    this.follow(d, await this.disk.write(d.path, bytes, now?.stamp ?? null), row.hash, row.by, row.at);
  }
  /** `as` is the name to give it here. */
  async addFromCloudNow(row: Doc, bytes: Uint8Array, as = row.path): Promise<Row> {
    const { grp, col, ord, rows, fit, min } = row;
    const d = await this.makeNow(as, bytes, { grp, col, ord, rows, fit, min, ...shaped(row) }, { id: row.id, lt: row.lt, hash: row.hash, rev: row.rev, by: row.by, at: row.at }, true);
    if (d.path !== as) this.set(d, { lt: this.now(row.lt) });
    return d;
  }
  /** `exact` is for names that are in use on another computer already. They are taken as they are. */
  async moveFile(d: Row, to: string, exact = false): Promise<void> {
    const named = extOf(to) === extOf(d.path) ? to : `${to}.${extOf(d.path)}`, want = exact && isPath(named) ? named : cleanPath(named, this.sameDir);
    if (want === d.path) return;
    const p = await this.freeName(want, d.path), e = await this.disk.move(d.path, p), h = d.hash;
    this.set(d, { path: p, stamp: e.stamp, mtime: e.mtime, key: e.key, size: e.size, ...(d.cloud && d.cloud.stamp === d.stamp ? { cloud: { ...d.cloud, stamp: e.stamp } } : {}) });
    if (h) this.learn(d.id, e.stamp, h);
  }
  /** Splits off this device's edits as a document of its own, next to the original. */
  async keepCopyNow(d: Row): Promise<Row> {
    const spot = justBelow(this.mates(d.grp), d.id);
    return this.makeNow(copyPath(d.path, this.device, new Date()), (await this.disk.read(d.path)).bytes, spot && { ...spot, ...alikeOf(d) });
  }
  /** To the trash, unless it has gone by itself. */
  async discard(d: Row): Promise<void> { if (await this.disk.stat(d.path)) await this.disk.trash(d.path); }
  /** Whether the file still holds what the cloud and this device last agreed on. The last look may have been a while ago. */
  async agreesNow(d: Row): Promise<boolean> {
    const now = await this.disk.stat(d.path);
    return !!d.cloud && (!now || now.stamp === d.cloud.stamp || (await this.hashAt(d.path)) === d.cloud.hash);
  }
  /** Off the wall. If the cloud knows this document, it will be told. */
  forget(d: Row): void {
    this.names.set(d.id, d.path);
    this.dropRow(d);
    this.held.delete(d.id);
    if (d.cloud) { this.tombs.push({ id: d.id, rev: d.cloud.rev }); this.dirty.facts = true; }
    this.emit({ type: "rows", docs: [strip({ ...d, gone: true })], groups: [] });
  }

  publish(ids: Iterable<string>, groupIds: Iterable<string> = []): void {
    const gs = new Set(groupIds), docs: Doc[] = [];
    for (const id of new Set(ids)) { const d = this.docs.get(id); if (d) { docs.push(strip(d)); if (d.lt || d.rev) gs.add(d.grp); } }
    for (const g of this.groups.values()) if (!g.gone && !this.inGrp.has(g.id)) { this.setGroup({ ...g, gone: true, lt: this.now(g.lt) }); gs.add(g.id); }
    const groups = [...gs].map((id) => this.groups.get(id)).filter((g) => g !== undefined).map(({ cloudLt: _, ...g }) => g);
    if (docs.length || groups.length) this.emit({ type: "rows", docs, groups });
  }

  // ── Keeping other devices in step through the storage itself ──────────────
  //
  // Each device keeps an index of every document in files only it writes to (pieces.ts), and reads the others'.
  // The latest change to each window wins. So a wall in Dropbox looks the same everywhere, with no server.

  /** If it doesn't get through, because another device is writing or the line is down, it is tried again until it does. */
  private shareSoon(wait = 2500, again = 500): void {
    if (this.closed) return;
    if (!this.untold) { this.untold = true; this.factsChanged(); }
    if (this.sharing) clearTimeout(this.sharing);
    this.sharing = setTimeout(() => void this.share().catch(() => { if (!this.closed && !this.sharing) this.shareSoon(again * (1 + Math.random()), Math.min(again * 2, 60_000)); }), wait);
  }
  /** For what nobody did: files that were found, or news from another device. It can wait, and it can fail. */
  private shareLater(): void {
    if (this.closed || this.sharing || !(this.unshared.size || this.unsharedGroups || this.depth === undefined)) return;
    this.sharing = setTimeout(() => void this.share().catch(() => {}), QUIET);
    (this.sharing as { unref?: () => void }).unref?.();
  }
  /** Something was moved here that the others don't know. Kept between runs, so that it is told the next time. */
  private untold = false;
  /** What has changed since this device's part of the index was written. */
  private unshared = new Set<string>();
  private unsharedGroups = false;
  /** How finely it is cut. Not known: all of it has to be written. */
  private depth: number | undefined;
  private stale(id: string | null): void {
    if (!this.unshared.size && !this.unsharedGroups) this.dirty.facts = true;
    if (id === null) this.unsharedGroups = true; else this.unshared.add(id);
  }
  private async share(): Promise<void> {
    if (this.sharing) clearTimeout(this.sharing);
    this.sharing = null;
    const depth = Math.max(depthFor(this.docs.size), this.depth ?? 0), all = depth !== this.depth, ids = this.unshared, gs = this.unsharedGroups;
    this.unshared = new Set(); this.unsharedGroups = false;
    const pieces = new Map<number, DocLine[]>();
    for (const id of ids) pieces.set(pieceOf(id, depth), []);
    if (all || (!depth && gs)) pieces.set(0, []);
    for (const d of this.docs.values()) { const k = pieceOf(d.id, depth), at = pieces.get(k) ?? (all ? pieces.set(k, []).get(k)! : null); if (at) at.push([d.id, d.path, d.grp, d.col, d.ord, d.rows, +d.fit, +d.min, d.lt, d.shape ?? null]); }
    const groups = (): GroupLine[] => [...this.groups.values()].filter((g) => g.lt > 0 || this.inGrp.has(g.id)).map((g) => [g.id, g.name, g.x, g.y, g.lt, +g.gone, g.set ?? null, g.box ?? null]);
    const write = (piece: string, docs: DocLine[], gl: GroupLine[]) => this.disk.notes.write(`layout/${nameOfPiece(this.deviceId, piece)}`, enc.encode(JSON.stringify({ format: 1, device: this.device, docs, groups: gl })));
    try {
      if (depth && (all || gs)) await write(GROUPS, [], groups());
      await few(pieces, ([k, docs]) => write(lettersOf(k, depth), docs, depth ? [] : groups()));
      if (all) { const mine = new Set([...[...pieces.keys()].map((k) => lettersOf(k, depth)), ...(depth ? [GROUPS] : [])].map((k) => nameOfPiece(this.deviceId, k))); for (const n of await this.disk.notes.list("layout")) if (deviceOf(n.name) === this.deviceId && !mine.has(n.name)) await this.disk.notes.remove(`layout/${n.name}`); }
      this.depth = depth;
    } catch (e) { for (const id of ids) this.unshared.add(id); this.unsharedGroups ||= gs; throw e; }
    if (!this.sharing) this.untold = false;
    this.factsChanged();
  }
  /** What was read during this look, so that nothing is fetched twice. A very large index is, to spare the memory. */
  private layouts = new Map<string, Layout>();
  private async layoutIn(n: Note): Promise<Layout | null> {
    const have = this.layouts.get(n.name + n.stamp), bytes = have ? null : await this.disk.notes.read(`layout/${n.name}`).catch(() => null);
    if (have || !bytes) return have ?? null;
    try { const s = JSON.parse(dec.decode(bytes)) as Layout; if (!Array.isArray(s.docs) || !Array.isArray(s.groups)) return null; if (this.layouts.size < 40) this.layouts.set(n.name + n.stamp, s); this.heeded.set(n.name, n.stamp); return s; } catch { return null; }
  }
  /** Takes over what was moved on other devices. The first time a storage is opened here, that is everything. */
  private async listen(): Promise<void> {
    const ids = new Set<string>(), gs = new Set<string>(), given = new Set<string>(), mine = this.fresh;
    this.fresh = false;
    const notes = (await this.disk.notes.list("layout").catch(() => [])).filter((n) => n.name.endsWith(".json")).sort((a, b) => inOrder(a.name, b.name)), offered = new Map<string, Map<string, GroupRow>>();
    /** Among windows that nobody has moved, a new device takes the word of the first one that has them. */
    const counts = (lt: number, was: number, id: string) => lt > was || (mine && !lt && !was && !given.has(id));
    /** Groups that aren't here. They are hung only once a document needs them. */
    const offer = (name: string, s: Layout) => { const to = offered.get(deviceOf(name)) ?? offered.set(deviceOf(name), new Map()).get(deviceOf(name))!; for (const [id, called, x, y, at, , set, box] of s.groups) if (isId(id) && isSpot(x) && isSpot(y)) to.set(id, { id, name: String(called ?? "").slice(0, 300), x, y, lt: inTime(at), gone: false, ...dressed({ set, box }) }); return to; };
    for (const n of notes) {
      if ((deviceOf(n.name) === this.deviceId && !mine) || this.heard[n.name] === n.stamp) continue;
      const s = await this.layoutIn(n);
      if (!s) continue; // half-written; the next look reads it again
      try {
        this.claim(s);
        if (this.claims.size) await this.agree(ids);
        // Other people can write these files as well, so only what makes sense is taken over.
        for (const [id, called, x, y, at, gone, set, box] of s.groups) { const g = isId(id) ? this.groups.get(id) : undefined; if (!g || !isSpot(x) || !isSpot(y)) continue; const lt = inTime(at); if (counts(lt, g.lt, id)) { this.setGroup({ ...g, name: String(called ?? "").slice(0, 300), x, y, lt, gone: !!gone && !this.inGrp.has(id), ...dressed({ set, box }) }); gs.add(id); given.add(id); } }
        offer(n.name, s);
        let known = false, late = false;
        for (const [id, path, grp, col, ord, rows, fit, min, at, shape] of s.docs) {
          if (!isKey(col) || !isKey(ord) || !isSpot(rows)) continue;
          const lt = inTime(at), d = this.docs.get(id) ?? this.docs.get(this.byPath.get(path) ?? "");
          if (!d || !counts(lt, d.lt, d.id)) continue;
          if (!this.groups.has(grp)) {
            const from = offered.get(deviceOf(n.name))!, file = notes.find((q) => q.name === nameOfPiece(deviceOf(n.name), GROUPS));
            if (!from.has(grp) && !known && file) { known = true; const q = await this.layoutIn(file); if (q) offer(file.name, q); }
            const g = from.get(grp);
            if (!g) { late = true; continue; } // the group is still on its way
            this.setGroup(g);
          }
          this.set(d, { grp, col, ord, rows, fit: !!fit, min: !!min, ...shaped({ shape }), lt }); ids.add(d.id); gs.add(grp); given.add(d.id);
          const g = this.groups.get(grp)!; if (g.gone) this.setGroup({ ...g, gone: false });
        }
        if (!late) { this.heard[n.name] = n.stamp; this.dirty.facts = true; }
      } catch { /* not what it should be; the documents don't depend on it */ }
    }
    this.layouts.clear();
    if (ids.size || gs.size) this.publish(ids, gs);
    this.shareLater();
    this.emit({ type: "drawer" });
  }

  // ── Memory ────────────────────────────────────────────────────────────────

  private need(id: string): Row { const d = this.docs.get(id); if (!d) throw new Error("That document isn't on the wall any more."); return d; }
  private async hashAt(path: string): Promise<string> { return sha256((await this.disk.read(path)).bytes); }

  private async keepVersion(d: Row): Promise<void> {
    const dir = `versions/${d.id}`, all = (await this.disk.notes.list(dir)).map((n) => n.name), names = all.filter((n) => readVersionName(n)).sort(byAge), hash = await this.hashAt(d.path);
    const have = names.find((n) => readVersionName(n)!.hash === hash);
    if (have) {
      // Kept before. A crash in the middle could have left only a part of it, and then it is kept again.
      const bytes = await this.disk.notes.read(`${dir}/${have}`);
      if (bytes && (await sha256(bytes)) === hash) return;
      await this.disk.notes.remove(`${dir}/${have}`);
    }
    const name = have ?? versionName(d.at, hash, d.by);
    await this.disk.notes.copy(d.path, `${dir}/${name}`);
    // The first one stays for good: it is the file as it was before the wall touched it. The dates don't always say which that is.
    if (!all.includes(FIRST)) await this.disk.notes.write(`${dir}/${FIRST}`, enc.encode(names[0] ?? name));
    if (names.length < 40) return;
    const list = [...new Set([...names, name])].sort(byAge), first = dec.decode((await this.disk.notes.read(`${dir}/${FIRST}`)) ?? new Uint8Array()), keep = worthKeeping(list.map((n) => readVersionName(n)!.at), Date.now(), Math.max(0, list.indexOf(first)));
    for (const [i, old] of list.entries()) if (!keep.has(i) && old !== name) await this.disk.notes.remove(`${dir}/${old}`);
  }

  /** If it can't be written down, because the disk is full or busy, it is tried again. */
  saveSoon(wait = 400): void { if (!this.closed) this.saving ??= setTimeout(() => void this.flush().catch(() => this.saveSoon(5000)), wait); }
  /** For changes made to `tombs` and `link`. */
  factsChanged(): void { this.dirty.facts = true; this.saveSoon(); }
  async flush(): Promise<void> {
    if (this.shut) return;
    if (this.saving) clearTimeout(this.saving);
    this.saving = null;
    const was = this.dirty, { docs, gone, groups, facts } = was;
    this.dirty = { docs: new Set(), gone: new Set(), groups: new Set(), facts: false };
    if (!docs.size && !gone.size && !groups.size && !facts) return;
    try {
      await this.keeper.save({
        ...(facts ? { facts: { id: this.id, name: this.name, tombs: this.tombs, link: this.link, heard: this.heard, untold: this.untold, ...(this.depth === undefined || this.unshared.size || this.unsharedGroups ? {} : { depth: this.depth }) } } : {}),
        docs: [...docs].map((id) => this.docs.get(id)).filter((d) => d !== undefined), gone: [...gone], groups: [...groups].map((id) => this.groups.get(id)!),
      });
    } catch (e) {
      // Nothing of it was written, so all of it still has to be. What has changed since then counts.
      for (const id of docs) if (this.docs.has(id)) this.dirty.docs.add(id);
      for (const id of gone) if (!this.docs.has(id)) this.dirty.gone.add(id);
      for (const id of groups) this.dirty.groups.add(id);
      this.dirty.facts ||= facts;
      throw e;
    }
  }
}

/** New names in an order that frees each name before it is needed. A ring of them has none, and those come last. */
export function inTurn<M extends { id: string; path?: string }>(list: M[], pathOf: (id: string) => string | undefined): M[] {
  const held = new Map<string, M>(), out: M[] = [], ring = new Set<M>(), done = new Set<M>();
  for (const m of list) { const at = pathOf(m.id); if (m.path && at && m.path !== at) held.set(at.toLowerCase(), m); }
  if (held.size < 2) return list;
  for (const m of list) {
    // Follows the names from one to the next, then does them from the far end back.
    const row: M[] = [], met = new Set<M>();
    let next: M | undefined = m;
    while (next && !done.has(next) && !met.has(next)) { met.add(next); row.push(next); const q: M | undefined = next.path ? held.get(next.path.toLowerCase()) : undefined; next = q === next ? undefined : q; }
    const rings = !!next && (met.has(next) || ring.has(next));
    for (const q of row.reverse()) { done.add(q); if (rings) ring.add(q); else out.push(q); }
  }
  return [...out, ...ring];
}

/** How long an index waits that nobody is in a hurry for. */
const QUIET = 20_000;
const startSize = (path: string): Pick<Spot, "rows" | "fit" | "min"> => ({ rows: kindOf(path) === "card" ? 1 : kindOf(path) === "media" ? 2 : 4, fit: false, min: false });
/** For a copy that hangs next to the original. */
const alikeOf = (d: Row): Pick<Spot, "rows" | "fit" | "min" | "shape"> => ({ rows: d.rows, fit: d.fit, min: false, ...shaped(d) });
const soundSpot = ({ shape, ...s }: Spot): Spot => ({ ...s, ...shaped({ shape }) });
const count = (m: Map<string, number>, k: string, by: number) => { const n = (m.get(k) ?? 0) + by; if (n > 0) m.set(k, n); else m.delete(k); };
const addTo = (m: Map<string, Set<string>>, k: string, id: string) => { const s = m.get(k); if (s) s.add(id); else m.set(k, new Set([id])); };
const takeFrom = (m: Map<string, Set<string>>, k: string, id: string) => { const s = m.get(k); s?.delete(id); if (s && !s.size) m.delete(k); };
export const strip = ({ mtime: _m, key: _k, cloud: _c, lost: _l, refused: _r, ...d }: Row): Doc => d;
export const message = (e: unknown) => (e instanceof Error ? e.message.replace(/^E[A-Z]+: /, "") : String(e));

/** A change can't come from far in the future. Without this, one wrong clock would win for ever. */
const inTime = (lt: unknown): number => Math.min(Math.max(0, Math.floor(Number(lt)) || 0), Date.now() + DAY);
export const soundGroup = <G extends GroupRow>(g: G): G => ({ ...g, name: String(g.name ?? ""), x: toSpot(g.x), y: toSpot(g.y), lt: inTime(g.lt), ...(g.hold ? { hold: inTime(g.hold) } : {}), ...dressed(g) });
/** A row as it was written down, with anything that can't be right put right. */
export function soundRow<D extends Doc & Partial<Row>>(d: D): D {
  const row = { ...d, grp: isId(d.grp) ? d.grp : "loose", col: isKey(d.col) ? d.col : "a0", ord: isKey(d.ord) ? d.ord : "a0", rows: Math.max(1, toSpot(d.rows)), fit: !!d.fit, min: !!d.min, lt: inTime(d.lt), ...shaped(d) };
  if (!row.shape && row.shape !== "") delete row.shape;
  // Until version 0.2.1 a file that was too large for the cloud was noted as if the cloud had it.
  if (row.cloud && !row.cloud.rev) { row.refused = row.cloud.stamp; delete row.cloud; }
  return row;
}

/** Oldest first. */
const byAge = (a: string, b: string): number => readVersionName(a)!.at - readVersionName(b)!.at || (a < b ? -1 : 1);
function versionName(at: number, hash: string, by: string): string {
  let who = encodeURIComponent(by.toWellFormed());
  for (let n = by.length; who.length > 120; ) who = encodeURIComponent(by.slice(0, --n).toWellFormed()); // no system takes names of any length
  return `${Math.max(0, Math.round(at) || 0)}~${hash}~${who}`;
}
function readVersionName(name: string): Version | null {
  const m = /^(\d+)~([0-9a-f]{64})~([^/\\]*)$/.exec(name);
  if (!m) return null;
  let by = m[3]!;
  try { by = decodeURIComponent(by); } catch { /* shown as it is */ }
  return { at: Number(m[1]), hash: m[2]!, by, size: 0 };
}
