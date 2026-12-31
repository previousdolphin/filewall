// One storage on the wall. The files in it are the documents; there is no import and no export.
// It remembers where each window hangs, notices what other programs change, and never overwrites work it
// hasn't seen. It runs the same over a folder, a bucket or a server, in the desktop app and in a browser.
import { Bundles, homeOf, projectOf } from "./bundles.ts";
import { type Disk, Changed, denied, DRAWER, type Entry, folderIs, NotAllowed, type Note, idOf, randomId, sha256 } from "./disk.ts";
import { arrange, isKey, isSpot, justBelow, Lattice, roomFor, settle, shaped, toSpot } from "./lattice.ts";
import { baseOf, cleanPath, copyPath, dirOf, extOf, folderName, isId, isNoise, isPath, join, kindOf, staysIn } from "./paths.ts";
import { deviceOf, depthFor, type DocLine, few, type GroupLine, GROUPS, inOrder, type Layout, lettersOf, nameOfPiece, pieceOf, signOf, whoOf } from "./pieces.ts";
import { dressed } from "./things.ts";
import type { Doc, Group, GroupPatch, MetaPatch, Place as Spot, Version } from "./types.ts";
import { worthKeeping } from "./versions.ts";

export interface Row extends Doc {
  mtime: number;
  key?: string;
  /** What the cloud had, and what the file here was, when the two last agreed. */
  cloud?: { rev: number; hash: string; lt: number; stamp: string; /** What the cloud calls it, and what it was called here at that time, when its name there can't be used here. */ name?: [there: string, here: string]; /** What the cloud last called it, if it has got another name here since then. */ was?: string };
  /** The contents that the cloud wouldn't take, because they are too large. */
  refused?: string;
  /** Not on this computer any more, and still in the cloud. Such a row hangs nowhere, and `cloud` is what was here last. */
  apart?: number;
  /** Such a row that nobody deleted: it never came here, because it is a text of a Scrivener project. */
  passed?: boolean;
  /** Deleted in the cloud, and kept here. It isn't sent by itself any more. */
  alone?: boolean;
  /** What the cloud had when the two were in step last, before it was deleted there or put back from a backup. With the stamp the file had then. */
  had?: { rev: number; hash: string; stamp?: string };
  /** Changed here and in the cloud, and the file can't be written to right now. What was in it lies in `to` already. */
  split?: { from: string; to: string };
  /** Somebody wants it in the cloud again. */
  again?: boolean;
  /** When the file went missing. It gets a few seconds to come back, because Word saves by swapping files. */
  lost?: number;
}
export interface GroupRow extends Group { cloudLt?: number }
/** Until version 0.3.0: deleted here, and the cloud was to delete it as well. */
export interface Tomb { id: string; rev: number }
export interface Written { id: string; stamp: string; /** Set when your edit was kept as a copy, because the file had changed underneath you. */ copied?: string }
export type PlaceEvent =
  | { type: "rows"; docs: Doc[]; groups: Group[] }
  | { type: "notice"; text: string; tone?: "calm" | "warn" }
  | { type: "vanished"; ids: string[] }
  /** These were deleted here outside the app, and the cloud still has them. `lost` are the names of those whose last contents it never got. */
  | { type: "apart"; ids: string[]; names: string[]; lost: string[]; /** Those the cloud doesn't have at all. */ none: string[]; /** Whether that is known for certain: the cloud may be out of reach, or the syncing may be off. */ cloud: "sure" | "unsure" | "off" }
  | { type: "looking"; found: number; done: boolean }
  /** Something may be new in the drawers: other devices leave things there. */
  | { type: "drawer" }
  /** Other people have arranged this storage before, and it isn't known whether one of them is the person here. Or that is known now, or it turned out whether the arrangement can be kept in the storage. */
  | { type: "people" }
  /** Another computer goes by the same id, for example because it was set up from a copy of this one. This one is called `id` now. */
  | { type: "twin"; id: string }
  /** It turned out which storage this is, and `was` is the id it had until now. */
  | { type: "settled"; was: string }
  /** Something a person did, which other devices should hear about. */
  | { type: "touched" };

export interface Facts { id: string; name: string; tombs: Tomb[]; link: Link | null; heard: Record<string, string>; /** Something was moved here that the other devices haven't been told. */ untold?: boolean; /** What this device was called when it wrote its part of the index. */ as?: string; /** How finely this device's part of the index is cut. Missing if it has to be written again. */ depth?: number; /** Whose wall this is. */ who?: string; /** Nobody has said yet. */ asks?: boolean; /** The folders that documents were in before, for their earlier versions. */ trail?: Record<string, string[]>; /** Since when it isn't known which storage this is. */ unsure?: number; /** Written by a version that knows of copies that are deleted one by one. An older one leaves it out. */ copies?: boolean }
/** Somebody whose wall is in the storage. */
/** A larger file in the drawer isn't a part of an index, whatever its name says. */
const LARGEST_PIECE = 40_000_000;
export interface Person { who: string; name: string; device: string; at: number }
/** What the cloud calls it. That can be another name than here, if this computer can't have a file with that name. */
export const there = (d: Row): string => (d.cloud?.name?.[1] === d.path ? d.cloud.name[0] : d.path);
/** Which cloud, how much of its news has been heard, and the news that couldn't be followed yet. */
export interface Link { url: string; cursor: number; /** Which cloud at that address it was. */ epoch?: string; held?: Doc[]; /** The id under which that cloud knows this computer's copies. */ as?: string; /** In neither place, as far as is known: deleted here while the cloud had none, or the other way round. If there is one after all, or somebody puts it back, it doesn't come back here. */ parted?: Record<string, Parted>; /** What is noted here has to be compared with everything the cloud has. */ check?: boolean; /** Names of files that were deleted there, and nobody here has been told yet. */ left?: string[]; /** By cloud, what was deleted here while that one was in use. */ before?: Record<string, string[]> }
/** `only` is there if the cloud never said it had such a document. Then just what has these very contents is meant, and not somebody else's new file of the same name. */
export interface Parted { at: number; only?: string }
/** There is a file of that name already, and the wall hasn't seen it yet. */
export class Unseen extends Error {}
/** The file isn't where it was, and nobody knows yet what became of it. */
export class Missing extends Error {}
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
/** Nobody has to be asked about fewer than this, and of more than that only a sample is looked at again. */
const MANY = 20, SAMPLE = 60;
const GRACE = 4000, MAX_READ = 512 * 1024 * 1024, DAY = 86_400_000;
/** In the folder of versions: the name of the first one, the file as it was before the wall touched it. */
const FIRST = "first";
const enc = new TextEncoder(), dec = new TextDecoder();
const isTag = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{8,40}$/.test(id);
const idIn = (tag: Uint8Array): string => { try { const { id } = JSON.parse(dec.decode(tag)) as { id?: string }; return isTag(id) ? id : ""; } catch { return ""; } };

export interface PlaceOptions { device: string; deviceId?: string; /** Whether another storage on the same wall has a document of that id. */ elsewhere?: (id: string) => boolean; /** Who is here. Without it, everybody shares one wall. */ who?: { id: string; name: string }; name: string; keeper?: Keeper; watch?: boolean; most?: number; /** Take on the identity of a wall in the cloud, which will fill this storage. */ wall?: { id: string; name: string } }

export class Place {
  id = "";
  name: string;
  docs = new Map<string, Row>();
  groups = new Map<string, GroupRow>();
  tombs: Tomb[] = [];
  /** What this computer has let go of while the cloud kept its copy. Each can be brought back. */
  apart = new Map<string, Row>();
  /** Those among them that somebody deleted here. The others never came. */
  get missed(): Row[] { return [...this.apart.values()].filter((d) => !d.passed); }
  /** Whether the cloud's news arrives. Whoever keeps the two in step says so. */
  follows: () => "sure" | "unsure" | "off" = () => "off";
  /** Other computers that look at the very same files, for example through Dropbox. */
  beside = new Set<string>();
  link: Link | null = null;
  /** This device's name, shown on versions and copies. */
  readonly device: string;
  readonly disk: Bundles;
  /** Files found by the look that is under way. */
  found = 0;
  looking = false;
  /** Folders that couldn't be opened the last time everything was looked at. */
  blind: string[] = [];
  /** The folders in it that have a drawer. */
  drawers = new Set<string>([""]);
  /** Whose wall this is. Only the index of the same person's other devices is followed. */
  who = "";
  /** The people whose walls are in here too, until the person here has said whether one of them is theirs. */
  others: Person[] = [];
  private asks = false;
  /** It can be read and not written to, so the wall is remembered on this device alone. */
  shutOut = false;
  /**
   * Since when it isn't known which storage this is, or 0. It has been arranged before, but its name tag can't be read,
   * or hasn't arrived yet. The id is a stopgap until then, and neither other devices nor a cloud hear about it.
   */
  unsure = 0;
  /** There is more in it than can hang on one wall. */
  full = false;
  private most: number;
  /** Why it can't be reached, while it can't. */
  trouble = "";

  deviceId: string;
  private me: { id: string; name: string } | undefined;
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
  /** How many documents are still in somebody's cloud. */
  distant = 0;
  /** How many documents there are in each folder, counting the folders inside it. */
  private below = new Map<string, number>();

  private elsewhere: (id: string) => boolean;
  /** By document, the folders it was in before. */
  private trail: Record<string, string[]> = {};
  private constructor(disk: Disk, o: PlaceOptions) {
    this.elsewhere = o.elsewhere ?? (() => false);
    this.disk = new Bundles(disk); this.device = o.device; this.deviceId = o.deviceId ?? idOf(o.device); this.me = o.who; this.who = o.who?.id ?? ""; this.name = o.name; this.keeper = o.keeper ?? new NoKeeper(); this.most = o.most ?? MOST;
  }

  /** Opens a storage with what is remembered about it. `scan` then finds out what is really there. */
  static async open(disk: Disk, o: PlaceOptions): Promise<Place> {
    const p = new Place(disk, o), was = await p.keeper.load(), mend: string[] = [];
    if (was) {
      p.id = was.facts.id; p.name = was.facts.name; p.tombs = was.facts.tombs; p.link = was.facts.link; p.heard = was.facts.heard ?? {}; p.untold = !!was.facts.untold; p.depth = was.facts.as && was.facts.as !== p.deviceId ? undefined : was.facts.depth; p.trail = was.facts.trail ?? {}; p.unsure = was.facts.unsure ?? 0;
      // Before everyone had a wall of their own, nobody was asked who they are. Then it has to be written again.
      if (was.facts.who === undefined && p.who) { p.depth = undefined; p.asks = true; } else p.who = was.facts.who ?? p.who;
      for (const g of was.groups) if (isId(g.id)) p.groups.set(g.id, soundGroup(g));
      for (const d of was.docs) if (d.apart) p.apart.set(d.id, soundRow(d));
      for (const { ...d } of was.docs) {
        if (d.apart) continue;
        // Version 0.3.0 doesn't know these notes, and left them there when it sent such a file up or got it back.
        if (d.alone && d.cloud?.rev) { delete d.alone; delete d.had; delete d.again; mend.push(d.id); }
        if (p.apart.has(d.id)) mend.push(d.id);
        p.add(soundRow(d));
      }
      // It didn't note either what it deleted. So if one like that was at work, that has to be found out.
      if (p.link && !was.facts.copies) p.link.check = true;
    }
    if (was) { p.dirty.docs.clear(); p.unshared.clear(); p.unsharedGroups = false; for (const id of mend) p.mark(id); } else await p.fromBefore();
    // Two storages with one id for two files: what is meant for one would go to the other.
    for (const d of [...p.docs.values()]) if (!d.cloud && p.elsewhere(d.id)) { p.dropRow(d); p.add({ ...d, id: randomId(), rev: 0 }); }
    if (o.wall) {
      if (!(await p.bare(o.wall.id))) throw new Error("that folder belongs to another wall already. Pick an empty one");
      p.id = o.wall.id; p.name = o.wall.name; p.unsure = 0; await p.tag(true); for (const d of p.docs.values()) p.keyed(d, 1);
    }
    if (!p.id) await p.identity();
    p.fresh = !was || !!p.unsure;
    p.factsChanged();
    if (o.watch !== false) p.startWatching();
    if (p.untold) p.shareSoon();
    return p;
  }

  /**
   * The storage carries its own name tag, so every device that opens it knows it is the same one. Everything that is kept
   * in it is filed under that id, so a new one is only made when there certainly is none, and never written over another.
   */
  private async identity(): Promise<void> {
    const id = await this.tagged();
    this.id = id || randomId();
    if (id === null) this.unsure = Date.now(); else if (!id) await this.tag();
  }
  /** What the name tag says. Empty if there certainly is none, and null if that can't be known yet. `late` gives up waiting. */
  private async tagged(late = false): Promise<string | null> {
    try {
      const tag = await this.disk.notes.read("place.json"), id = tag && idIn(tag);
      if (id) return id;
      // Each piece of the index says where it belongs. The smallest one of every device will do.
      const least = new Map<string, Note>(), said = new Map<string, number>();
      for (const n of await this.disk.notes.list("layout")) if (n.name.endsWith(".json") && n.size < (least.get(deviceOf(n.name))?.size ?? LARGEST_PIECE)) least.set(deviceOf(n.name), n);
      await few([...least.values()].slice(0, 20), async (n) => { const place = await this.disk.notes.read(`layout/${n.name}`).then((b) => (JSON.parse(dec.decode(b!)) as Layout).place, () => ""); if (isTag(place)) said.set(place, (said.get(place) ?? 0) + 1); });
      const [most] = [...said].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      if (most) return most[0];
      if (late) return "";
      const here = tag || least.size ? null : await this.disk.look?.(DRAWER);
      return tag || least.size || here?.files.some((e) => baseOf(e.path) === "place.json") || here?.dirs.some((d) => d === "layout" || d === "versions" || d === "names") ? null : "";
    } catch (e) { if (denied(e)) { this.shutOut = true; if (late) return ""; } return null; }
  }
  /** Leaves the name tag, if there is none. If somebody was faster, theirs counts. `over` replaces one that nothing is filed under. */
  private async tag(over = false): Promise<void> {
    const mine = enc.encode(JSON.stringify({ id: this.id }));
    try { await this.disk.notes.write("place.json", mine, "", !over); }
    catch (e) {
      const id = e instanceof Changed ? await this.disk.notes.read("place.json").then((b) => b && idIn(b), () => null) : null;
      if (id) this.id = id; else if (denied(e)) this.shutOut = true; else this.unsure ||= Date.now(); // a storage that can't be written to still gets a wall
    }
  }
  /** Whether nothing is arranged in here yet, or only what belongs to the wall of that id. */
  private async bare(id: string): Promise<boolean> {
    const tag = await this.disk.notes.read("place.json");
    if (!tag || idIn(tag) === id) return true;
    for (const n of await this.disk.notes.list("layout")) try { if ((JSON.parse(dec.decode((await this.disk.notes.read(`layout/${n.name}`))!)) as Layout).docs.length) return false; } catch { return false; }
    return true;
  }
  /** Looks again which storage this is. After a day without an answer, or if it is certain now that nobody has been here, it keeps the id it has. */
  private async settleId(): Promise<void> {
    const was = this.id, late = Date.now() - this.unsure > DAY, id = await this.tagged(late);
    if (id === null) { if (!this.wondered) { this.wondered = true; this.emit({ type: "notice", text: `${this.name} has been arranged on another device, but what was written down about that hasn't arrived here yet. As soon as it has, it hangs as it does there.` }); } return; }
    const since = this.unsure; this.unsure = 0;
    if (id) await this.adopt(id); else { await this.tag(late); if (this.unsure as number) { this.unsure = since; return; } if (this.id !== was) { const now = this.id; this.id = was; await this.adopt(now); } }
    this.depth = undefined; this.factsChanged();
    this.emit({ type: "settled", was });
    if (this.id !== was) this.publish(this.docs.keys(), [...this.groups.values()].filter((g) => !g.gone).map((g) => g.id));
    this.shareLater();
  }
  private wondered = false;
  /** Saved while it wasn't known which storage this is, so their earlier versions are filed under an id that nobody else has. */
  private early = new Set<string>();
  /** Everything gets the ids it has on the other devices. What was moved here in the meantime stays where it is. */
  private async adopt(id: string): Promise<void> {
    const was = this.id, docs = this.live(), groups = [...this.groups.values()], as = new Map([...this.below.keys()].map((dir) => [idOf(`${was}//${dir}`), idOf(`${id}//${dir}`)]));
    this.emit({ type: "rows", docs: docs.map((d) => strip({ ...d, gone: true })), groups: groups.map((g) => ({ ...g, gone: true })) });
    for (const d of docs) this.dropRow(d);
    for (const g of groups) this.setGroup({ ...g, lt: 0, gone: true });
    this.id = id; this.fresh = true; this.heard = {}; this.claims.clear(); this.claimed.clear(); this.heeded.clear();
    await this.heed();
    for (const g of groups) { const to = as.get(g.id) ?? g.id; if (!g.gone) this.setGroup({ ...g, id: to }); }
    for (const d of docs) {
      const to = this.newId(d.path);
      this.led.set(d.id, to); this.add({ ...d, id: to, grp: as.get(d.grp) ?? d.grp });
      if (!this.early.has(d.id)) continue;
      const at = homeOf(d.path);
      for (const n of await this.disk.notes.list(`versions/${d.id}`, at).catch(() => [])) try { const b = await this.disk.notes.read(`versions/${d.id}/${n.name}`, at); if (b) { await this.disk.notes.write(`versions/${to}/${n.name}`, b, at, true).catch((e) => { if (!(e instanceof Changed)) throw e; }); await this.disk.notes.remove(`versions/${d.id}/${n.name}`, at); } } catch { /* it stays where it is */ }
    }
    this.early.clear();
  }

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
      const id = s.id; await this.tag();
      if (this.id !== id) for (const d of this.docs.values()) this.keyed(d, 1);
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
  /** Whether the storage itself is there, whatever is wrong with single files in it. */
  answers(): Promise<boolean> { return (this.disk.flat || !this.disk.look ? this.disk.notes.read("place.json").then(() => true) : this.disk.look("").then((r) => !!r)).catch(() => false); }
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
    finally { this.shut = true; this.keeper.close?.(); this.disk.inner.close?.(); }
  }

  // ── Rows ──────────────────────────────────────────────────────────────────

  /** Names of documents become names of folders in the drawer, and paths lead to files, so neither may lead out of here. */
  add(d: Row): void { if (!isId(d.id) || !staysIn(d.path)) return; this.apart.delete(d.id); this.unpart(d.id); this.docs.set(d.id, d); this.index(d, 1); this.keyed(d, 1); this.mark(d.id); this.stale(d.id); }
  /** Every change to a row goes through here, so the lookups stay right. */
  set(d: Row, to: Partial<Row>): void {
    const moves = to.path !== undefined && to.path !== d.path, was = moves ? d.cloud?.was ?? there(d) : "";
    if (moves) this.keyed(d, -1);
    this.index(d, -1); Object.assign(d, to);
    if (moves && d.cloud) { const { was: _, ...rest } = d.cloud; d.cloud = there(d) === was ? rest : { ...rest, was }; }
    this.index(d, 1);
    if (moves) this.keyed(d, 1);
    this.mark(d.id);
    if (to.path !== undefined || to.lt !== undefined || to.grp !== undefined) this.stale(d.id);
  }
  private dropRow(d: Row): void { this.docs.delete(d.id); this.index(d, -1); this.keyed(d, -1); this.dirty.docs.delete(d.id); this.dirty.gone.add(d.id); this.stale(d.id); this.saveSoon(); }
  private index(d: Row, by: 1 | -1): void {
    const low = d.path.toLowerCase(), dir = dirOf(d.path);
    this.sizes.delete(d.grp); count(this.lower, low, by); if (d.away) this.distant += by;
    for (let k = dir; ; k = dirOf(k)) { count(this.below, k, by); if (!k) break; }
    if (by > 0) { this.byPath.set(d.path, d.id); addTo(this.inDir, dir, d.id); addTo(this.inGrp, d.grp, d.id); }
    else { if (this.byPath.get(d.path) === d.id) this.byPath.delete(d.path); takeFrom(this.inDir, dir, d.id); takeFrom(this.inGrp, d.grp, d.id); }
  }
  /** What stands for a path in the index. Most documents have it as their id. */
  private keyOf(path: string): string { return idOf(`${this.id}/${path}`); }
  /** The documents whose key isn't their id, both ways round. */
  private odd = new Map<string, string>();
  private keys = new Map<string, string>();
  private keyed(d: Row, by: 1 | -1): void {
    const k = this.keyOf(d.path);
    if (by < 0) { if (this.odd.get(k) === d.id) this.odd.delete(k); this.keys.delete(d.id); }
    else if (k !== d.id) { this.odd.set(k, d.id); this.keys.set(d.id, k); }
  }
  /** The document at the path that a key stands for. */
  private byKey(key: string): Row | undefined { const id = this.odd.get(key) ?? (this.keys.has(key) ? "" : key); return this.docs.get(id); }
  private mark(id: string): void { this.dirty.docs.add(id); this.dirty.gone.delete(id); this.saveSoon(); }
  setGroup(g: GroupRow): void { const was = this.groups.get(g.id); if (!was || was.x !== g.x || was.y !== g.y || was.lt !== g.lt || was.gone !== g.gone || was.name !== g.name) this.stale(null); this.sizes.delete(g.id); this.groups.set(g.id, g); this.dirty.groups.add(g.id); this.saveSoon(); }
  private mates(grp: string): Row[] { return [...(this.inGrp.get(grp) ?? [])].map((id) => this.docs.get(id)!); }
  /**
   * An id for a file that is new here. If another device knows the file already, it is the id it has there: earlier
   * versions and suggestions are filed under it. An id another device uses for a different file is never taken, and neither
   * is that of a file that was deleted here and in the cloud: somebody can still put that one back there.
   */
  private newId(path: string): string {
    const key = this.keyOf(path), told = this.claims.get(key)?.id;
    if (told && !this.docs.has(told) && !this.apart.has(told) && !this.names.has(told) && !this.elsewhere(told)) return told;
    let id = key;
    for (let n = 2; this.docs.has(id) || this.apart.has(id) || this.names.has(id) || this.link?.parted?.[id] || this.elsewhere(id) || (this.claimed.get(id) ?? key) !== key; n++) id = this.keyOf(`${path}/${n}`);
    return id;
  }
  /** By key, what other devices call the files that aren't here yet, or that have another id here. */
  private claims = new Map<string, { id: string; lt: number }>();
  private claimed = new Map<string, string>();
  /** The files that was read from, with their stamps. */
  private heeded = new Map<string, string>();
  /** Before new files get their ids. Costs one listing if nothing was written since the last time. */
  private async heed(): Promise<void> {
    if (this.unsure) return;
    for (const n of await this.disk.notes.list("layout").catch(() => [])) {
      if ((deviceOf(n.name) === this.deviceId && !this.fresh) || !n.name.endsWith(".json") || this.heeded.get(n.name) === n.stamp) continue;
      const s = await this.layoutIn(n);
      if (s) this.claim(s);
    }
  }
  private claim(s: Layout): void {
    for (const [id, other_, , , , , , , at] of s.docs) {
      const key = other_ || id;
      if (!isId(id) || !isId(key) || this.byKey(key)?.id === id) continue;
      const lt = inTime(at), was = this.claims.get(key);
      if (was && (was.lt > lt || (was.lt === lt && was.id <= id))) continue;
      // Two devices that know one document by different names: the later name is the one it has.
      const other = this.claimed.get(id), o = other !== undefined && other !== key ? this.claims.get(other) : undefined;
      if (o?.id === id) { if (o.lt > lt || (o.lt === lt && other! < key)) continue; this.claims.delete(other!); }
      if (was) this.claimed.delete(was.id);
      this.claims.set(key, { id, lt }); this.claimed.set(id, key);
    }
  }
  /**
   * A file that was renamed on another device while something new took its old name looks from here like one that was
   * edited and one that is new. Once the other device says so, each gets the id it has there.
   */
  private async agree(ids: Set<string>): Promise<void> {
    for (const [key, c] of [...this.claims]) {
      const there = this.byKey(key);
      if (!there) continue; // hasn't arrived yet
      this.claims.delete(key); this.claimed.delete(c.id);
      const { path } = there, here = this.docs.get(c.id);
      // What somebody placed here, what the cloud knows by its id, and what has versions of its own keeps its id.
      if (there === here || this.elsewhere(c.id) || (c.lt ? there.lt > 0 : there.lt > 0 || c.id > there.id) || there.cloud || here?.cloud || (here ? here.lt >= c.lt : this.names.has(c.id)) || (await this.disk.notes.list(`versions/${there.id}`, homeOf(path)).catch(() => [])).length) continue;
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
    if (this.unsure) await this.settleId();
    let told = 0, over = false;
    const { blind, drawers } = await this.disk.walk((files) => {
      this.meet(files, seen, fresh, changed);
      this.found += files.length;
      if (this.found > this.most) over = true;
      if (first && Date.now() - told > 200) { told = Date.now(); this.emit({ type: "looking", found: this.found, done: false }); }
    }, () => this.closed || over);
    if (this.closed) return;
    this.blind = blind.sort();
    if (!over) this.drawers = new Set(["", ...drawers]);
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
    const drawers = queue.filter((d) => baseOf(d) === DRAWER);
    if (drawers.length) { for (const d of drawers) { queue.splice(queue.indexOf(d), 1); this.drawers.add(dirOf(d)); } if (this.unsure) await this.settleId(); await this.listen(); }
    for (let dir = queue.pop(); dir !== undefined; dir = queue.pop()) {
      if (done.has(dir)) continue;
      done.add(dir);
      if (this.blind.some((b) => b && (dir === b || dir.startsWith(`${b}/`)))) continue; // what is in there is unknown, which isn't the same as gone
      let r: Awaited<ReturnType<NonNullable<Disk["look"]>>>;
      try { r = await this.disk.look!(dir); } catch (e) { if (!dir) throw e; this.blind = [...this.blind, dir].sort(); continue; }
      const here = dir ? `${dir}/` : "";
      if (r) { this.meet(r.files, seen, fresh, changed); if (r.drawer) this.drawers.add(dir); else if (dir) this.drawers.delete(dir); }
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
    // A file can turn up in one folder before the other one, which it has left, was looked into. It is the same document all the same.
    const keys = new Set(fresh.flatMap((e) => e.key ?? [])), known = new Set(missing);
    if (keys.size) for (const d of this.docs.values()) if (d.key && keys.has(d.key) && !known.has(d) && !(await this.disk.stat(d.path).catch(() => true))) missing.push(d);
    const at = Date.now(), gone = new Set(missing), added: Entry[] = [], carried: [d: Row, from: string][] = [];
    let told = false;
    if (missing.length && fresh.length) {
      const byKey = new Map<string, Row>(), byStamp = new Map<string, Row | null>(), bySize = new Map<number, Row[]>();
      for (const d of missing) { if (d.key) byKey.set(d.key, d); byStamp.set(d.stamp, byStamp.has(d.stamp) ? null : d); if (d.hash) (bySize.get(d.size) ?? bySize.set(d.size, []).get(d.size)!).push(d); }
      for (const e of fresh) {
        // Renamed or moved in Finder or Explorer: it is still the same document.
        const moved = e.key ? byKey.get(e.key) : undefined;
        // Some systems give the number of a deleted file to the next new one, so the number alone isn't enough.
        let d = (moved && (moved.stamp === e.stamp || extOf(moved.path) === extOf(e.path)) && moved) || byStamp.get(e.stamp) || null;
        if (d && !gone.has(d)) d = null;
        // Two files out of one archive can have the same size and the same date. If it isn't the file itself that has moved, what is in it decides.
        let sure = true;
        if (d && d !== moved && e.key && d.key) {
          const h = d.hash && !e.away && e.size < MAX_READ ? await this.hashAt(e.path).catch(() => "") : "";
          if (h && h !== d.hash) d = null; else sure = !!h;
        }
        if (!d && !e.away && e.size < MAX_READ && bySize.get(e.size)?.some((q) => gone.has(q))) { const h = await this.hashAt(e.path).catch(() => ""); d = bySize.get(e.size)!.find((q) => gone.has(q) && q.hash === h) ?? null; }
        if (!d) { added.push(e); continue; }
        gone.delete(d); delete d.lost; this.held.delete(d.id); carried.push([d, d.path]);
        this.set(d, { path: e.path, mtime: e.mtime, size: e.size, key: e.key, away: e.away, lt: this.after(d), ...(d.stamp === e.stamp && sure ? {} : { stamp: e.stamp, hash: "", ...(d.cloud ? { cloud: { ...d.cloud, stamp: "" } } : {}) }) });
        changed.add(d.id); told = true;
      }
    } else for (const f of fresh) added.push(f); // one at a time: a call can't take a hundred thousand arguments
    for (const [d, from] of carried) this.left(d.id, from, d.path);
    if (added.length) await this.heed();
    const groups = added.length ? await this.hang(added, changed) : new Set<string>();
    if (this.claims.size && added.length) await this.agree(changed);
    if (told) this.shareSoon();
    // A computer that opens this for the first time shows it as the others have it, from the start.
    if (this.fresh && added.length) await this.listen();

    const late: Row[] = [];
    for (const d of gone) { if (!d.lost) { d.lost = at; changed.add(d.id); } else if (at - d.lost > GRACE && !this.held.has(d.id)) late.push(d); }
    if (gone.size && !late.length) this.later(GRACE + 200);
    const overdue = await this.sure(late);
    // More likely an unplugged drive than a spring clean. Ask before telling every other device, always if it is many. And
    // a folder that went away as a whole may just not be shared with this person any more, which is no reason to delete it in the cloud.
    const ask = (overdue.length > 5 && overdue.length > this.docs.size / 2) || (this.link && overdue.length > MANY) ? new Set(overdue) : this.link ? await this.folderGone(overdue) : new Set<Row>();
    if (ask.size) { for (const d of ask) this.held.add(d.id); this.emit({ type: "vanished", ids: [...ask].map((d) => d.id) }); }
    this.letGo(overdue.filter((d) => !ask.has(d)), changed);
    this.publish(changed, groups);
    this.shareLater();
    if (changed.size) this.emit({ type: "touched" }); // other devices should hear about it, whoever did it
  }
  /**
   * Those among them that really aren't there. A list can leave out what it couldn't look at, so each one is asked for by
   * its name before anything is concluded. Of a great many only some are, and one that is still there speaks for all.
   */
  private async sure(late: Row[]): Promise<Row[]> {
    const hidden = (p: string) => isNoise(baseOf(p)) || dirOf(p).split("/").some((k) => folderIs(k) === "skip"), some = late.length > SAMPLE ? late.filter((_, i) => i % Math.ceil(late.length / SAMPLE) === 0) : late, gone = new Set<Row>();
    await few(some, async (d) => {
      // Another file can have the same name but for its capitals, and many disks don't tell the two apart.
      const e = hidden(d.path) || (this.lower.get(d.path.toLowerCase()) ?? 0) > 1 ? null : await this.disk.stat(d.path).catch(() => undefined);
      if (e === null) gone.add(d);
    });
    return some === late ? late.filter((d) => gone.has(d)) : gone.size === some.length ? late : [];
  }
  /** Files that were deleted here, by something other than the app. Whoever did it hears where there is another copy, and where there is none. */
  private letGo(list: Row[], changed: Set<string>): void {
    const kept = list.filter((d) => d.cloud), ids = kept.map((d) => d.id), names = kept.map((d) => baseOf(d.path)), name = (l: Row[]) => l.map((d) => baseOf(d.path)), lost = name(kept.filter((d) => d.cloud!.stamp !== d.stamp)), none = this.link ? name(list.filter((d) => !d.cloud)) : [];
    for (const d of list) { this.forget(d); changed.add(d.id); }
    if (ids.length || none.length) this.emit({ type: "apart", ids, names, lost, none, cloud: this.follows() });
  }
  /** Those among them whose folder isn't there any more either. */
  private async folderGone(lost: Row[]): Promise<Set<Row>> {
    const out = new Set<Row>(), dirs = new Map<string, Row[]>();
    if (this.disk.flat || !this.disk.look) return out;
    for (const d of lost) { const dir = dirOf(d.path); if (dir) (dirs.get(dir) ?? dirs.set(dir, []).get(dir)!).push(d); }
    await few(dirs, async ([dir, list]) => { if (!(await this.disk.look!(dir).catch(() => null))) for (const d of list) out.add(d); });
    return out;
  }
  private after(d: Row): number { return this.now(Math.max(d.lt, d.cloud?.lt ?? 0)); }
  private later(ms: number): void { if (this.closed || !this.unwatch) return; const t = setTimeout(() => { this.timers.delete(t); void this.scan(); }, ms); this.timers.add(t); }

  /** Files that vanished in bulk really were deleted on purpose. */
  confirmVanished(): Promise<void> {
    return this.run(async () => {
      const ids = [...this.held];
      this.held.clear();
      this.letGo(ids.map((id) => this.docs.get(id)).filter((d) => !!d?.lost) as Row[], new Set());
      this.publish(ids);
      this.emit({ type: "touched" });
    });
  }

  /** The very first files are being hung. Until all of them are, nobody is shown a part of them, and nothing is written down. */
  filling = false;
  /** Finds a place on the wall for new files. Of a great many it does some at a time, so that everything else goes on. */
  private async hang(added: Entry[], changed: Set<string>): Promise<Set<string>> {
    this.filling = !this.groups.size;
    try { return await this.hangAll(added, changed); } finally { this.filling = false; this.saveSoon(); }
  }
  private async hangAll(added: Entry[], changed: Set<string>): Promise<Set<string>> {
    const turns = new Turns();
    const make = (e: Entry, id: string, p: Spot): void => { this.add({ id, path: e.path, ...p, lt: 0, stamp: e.stamp, hash: "", size: e.size, rev: 0, by: this.device, at: e.mtime, gone: false, mtime: e.mtime, ...(e.key ? { key: e.key } : {}), ...(e.away ? { away: true } : {}) }); changed.add(id); };
    const groups = new Set<string>(), rest: { id: string; path: string; seq?: number }[] = [], entries = new Map<string, Entry>(), taken = new Set<string>();
    added.sort((a, b) => (a.path < b.path ? -1 : 1));
    const back = this.apart.size ? new Map([...this.apart.values()].map((d) => [d.path.toLowerCase(), d])) : null;
    const joining = new Map<string, { e: Entry; id: string }[]>(), homes = new Map<string, string | null>();
    for (const e of added) {
      if (turns.over) await turns.give();
      const known = back?.get(e.path.toLowerCase());
      if (known && this.apart.has(known.id)) { this.comeBack(known, e); changed.add(known.id); groups.add(known.grp); continue; }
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
      for (const f of rest) { if (turns.over) await turns.give(); make(entries.get(f.id)!, f.id, plan.places.get(f.id)!); }
      for (const g of plan.groups) this.sizes.set(g.id, { w: g.w, h: g.h });
      return groups;
    }
    // New folders on a wall that is already hung: each branch goes as near as possible to where its parent is.
    const blocks = await this.blocks(this.inGrp.keys(), turns), branches = new Map<string, typeof rest>(), laid = new Map(blocks.map((b) => [b.id, b]));
    for (const [id, at] of settle(blocks)) Object.assign(laid.get(id)!, at);
    const tops = new Map<string, string>();
    for (const f of rest) { const dir = dirOf(f.path), top = tops.get(dir) ?? tops.set(dir, this.newBranch(dir)).get(dir)!; (branches.get(top) ?? branches.set(top, []).get(top)!).push(f); }
    for (const [top, files] of branches) {
      if (turns.over) await turns.give();
      const up = dirOf(top), plan = arrange(files.map((f) => ({ ...f, path: up ? f.path.slice(up.length + 1) : f.path })), top ? baseOf(top) : this.name, (dir) => groupId(join(up, dir))), [w, h] = plan.groups.reduce(([a, b], g) => [Math.max(a, g.x + g.w), Math.max(b, g.y + g.h)], [0, 0]), near = this.region(up, laid);
      // What is put down last goes to the nearest spot that is free.
      const at = settle([...laid.values(), { id: "", ...near, w, h, lt: -1 }]).get("")!;
      for (const g of plan.groups) { const row = { id: g.id, name: g.name, x: g.x + at.x, y: g.y + at.y, lt: 0, gone: false }; this.setGroup(row); groups.add(g.id); }
      for (const f of files) { if (turns.over) await turns.give(); make(entries.get(f.id)!, f.id, plan.places.get(f.id)!); }
      for (const b of await this.blocks(plan.groups.map((g) => g.id), turns)) laid.set(b.id, b);
    }
    return groups;
  }
  /**
   * A file is there again under the name of one that is only in the cloud by now: put back from the trash, or written
   * anew. It is the same document and hangs where it did, and what is in it now comes after what the two last agreed on.
   */
  private comeBack(was: Row, e: Entry, more: Partial<Row> = {}): Row {
    const { apart: _, passed: _p, away: _a, key: _k, ...d } = was, g = this.groups.get(d.grp), row: Row = { ...d, stamp: e.stamp, hash: "", size: e.size, mtime: e.mtime, at: e.mtime, by: this.device, ...(e.key ? { key: e.key } : {}), ...(e.away ? { away: true } : {}), cloud: d.cloud?.rev ? { ...d.cloud, stamp: "" } : undefined, ...more };
    this.names.delete(d.id); this.add(row);
    if (e.path !== d.path) this.set(row, { path: e.path, lt: this.after(row) });
    if (g?.gone) this.setGroup({ ...g, gone: false, lt: this.now(g.lt) }); else this.hold(d.grp);
    return row;
  }
  /** How much room each group takes. Only the ones in which something has changed since are measured again. */
  private sizes = new Map<string, { w: number; h: number }>();
  /** These groups as the wall lays them out. */
  private async blocks(ids: Iterable<string>, turns: Turns): Promise<{ id: string; x: number; y: number; w: number; h: number; lt: number }[]> {
    const out = [];
    for (const id of [...ids]) {
      if (turns.over) await turns.give();
      const g = this.groups.get(id), docs = this.inGrp.get(id);
      if (!docs) continue;
      let s = this.sizes.get(id);
      if (!s) { const l = new Lattice(); if (g) l.setGroup(g); for (const q of docs) l.setDoc(this.docs.get(q)!); const { w, h } = l.update().bodies[0]!; this.sizes.set(id, (s = { w, h })); }
      out.push({ id, x: toSpot(g?.x ?? 0), y: toSpot(g?.y ?? 0), ...s, lt: Math.max(g?.lt ?? 0, g?.hold ?? 0) });
    }
    return out;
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
  private region(dir: string, laid: Map<string, { x: number; y: number; h: number }>): { x: number; y: number } {
    for (let d = dir; ; d = dirOf(d)) {
      let x = Infinity, y = -Infinity;
      for (const [k, ids] of this.inDir) if (k === d || !d || k.startsWith(`${d}/`)) for (const id of ids) { const b = laid.get(this.docs.get(id)!.grp); if (b) { x = Math.min(x, b.x); y = Math.max(y, b.y + b.h); } break; }
      if (y > -Infinity) return { x, y: y + 2 };
      if (!d) return { x: 0, y: 0 };
    }
  }
  /** The group just gained a window. It stays put, and its neighbours make room. */
  private hold(grp: string): void { const g = this.groups.get(grp); if (g) this.setGroup({ ...g, hold: this.now(g.hold) }); }

  // ── Things the wall asks for ──────────────────────────────────────────────

  async read(id: string): Promise<{ bytes: Uint8Array; stamp: string }> {
    const from = this.need(id).path, { bytes, entry } = await this.disk.read(from).catch(async (e: unknown) => {
      // It may be getting another name at this very moment. Then it is read under that one.
      await this.moving.get(id);
      const now = this.docs.get(id); if (!now || now.path === from) throw e;
      return this.disk.read(now.path);
    });
    const hash = await sha256(bytes);
    this.learn(id, entry.stamp, hash);
    const now = this.docs.get(id);
    if (now && now.stamp === entry.stamp) { if (now.hash !== hash || now.away) { const was = now.away; this.set(now, { hash, away: undefined }); if (was) this.emit({ type: "rows", docs: [strip(now)], groups: [] }); } }
    else if (now) void this.glanceOr(dirOf(now.path));
    return { bytes, stamp: entry.stamp };
  }
  private glanceOr(dir: string): Promise<void> { return this.lookIn([dir]); }
  /** Looks at a few folders right now, if this storage can do that, and otherwise at everything. */
  lookIn(dirs: string[]): Promise<void> { return this.disk.look ? this.glance(dirs) : this.scan(); }
  /** Whether these files are still the way they were when somebody looked last. If not, their folders are looked at. */
  async recheck(ids: string[]): Promise<void> {
    const dirs = new Set<string>();
    await few(ids.map((id) => this.docs.get(id)).filter((d) => !!d), async (d) => { const e = await this.disk.stat(d.path).catch(() => undefined); if (e !== undefined && e?.stamp !== d.stamp) dirs.add(dirOf(d.path)); });
    if (dirs.size) await this.lookIn([...dirs]);
  }
  /** Whether there is a file of that name that the wall doesn't know yet. */
  async unseen(path: string): Promise<boolean> { return !this.at(path, true) && !!(await this.disk.stat(path).catch(() => null)); }
  /**
   * What a path from elsewhere is called on this disk. Many disks don't tell capitals apart, and a folder keeps the ones it
   * had first. Without this, two computers would go on renaming a folder for each other.
   */
  async asHere(path: string): Promise<string> {
    const { look, flat } = this.disk, dirs = dirOf(path).split("/").filter(Boolean);
    if (!look || flat || !dirs.length || this.below.has(dirOf(path))) return path;
    let at = "";
    for (const [i, name] of dirs.entries()) {
      const want = join(at, name);
      if (this.below.has(want)) { at = want; continue; }
      // It isn't there, so it is made the way it is written.
      if (!(await look.call(this.disk, want).catch(() => null))) return [want, ...dirs.slice(i + 1), baseOf(path)].join("/");
      const names = (await look.call(this.disk, at).catch(() => null))?.dirs ?? [];
      at = join(at, names.includes(name) ? name : names.find((n) => n.toLowerCase() === name.toLowerCase()) ?? name);
    }
    return join(at, baseOf(path));
  }
  private learn(id: string, stamp: string, hash: string): void { this.known.delete(id + stamp); this.known.set(id + stamp, hash); if (this.known.size > 2000) this.known.delete(this.known.keys().next().value!); }

  /** Does something to the files, and says it in plain words if this person isn't allowed to. */
  private async asked<T>(job: () => Promise<T>, say: string): Promise<T> { try { return await job(); } catch (e) { throw denied(e) && !(e instanceof NotAllowed) ? new NotAllowed(say) : e; } }
  /** A new folder of the same name could be read by other people than the old one. So the window keeps the text as a draft. */
  private async stillIn(dir: string): Promise<void> {
    if (dir && !this.disk.flat && this.disk.look && !(await this.disk.look(dir).catch(() => null))) throw new NotAllowed(`The folder ${folderName(dir)} isn't there any more, or you can't open it any more.`);
  }
  private locked(d: Row): string { return `${baseOf(d.path)} can be read, and changing it isn't allowed for you.`; }
  /** Whether this person may change a document. Where that can't be known, the first try tells. */
  async mayChange(id: string): Promise<boolean> { const d = this.need(id); return this.disk.may ? this.disk.may(d.path) : true; }

  /** Saves over the file only if it still holds what the edit started from. Otherwise both are kept. */
  write(id: string, bytes: Uint8Array, base: string): Promise<Written> {
    return this.run(async () => {
      const d = this.docs.get(id) ?? this.docs.get(this.led.get(id) ?? ""), hash = await sha256(bytes);
      if (!d) {
        await this.stillIn(dirOf(this.names.get(id) ?? ""));
        const made = await this.makeNow(this.names.get(id) ?? "Recovered.docx", bytes, null);
        return { id: made.id, stamp: made.stamp, copied: made.path };
      }
      for (let n = 0; ; n++) {
        const now = await this.disk.stat(d.path);
        if (now && now.stamp !== base) {
          // Touched since. Is it really different, or did a backup program only change the date?
          const theirs = await this.hashAt(d.path);
          if (theirs === hash) { this.follow(d, now, hash); this.publish([d.id]); return { id, stamp: now.stamp }; }
          if (theirs !== (this.known.get(d.id + base) ?? this.known.get(id + base))) {
            const spot = justBelow(this.mates(d.grp), d.id);
            const made = await this.makeNow(copyPath(d.path, "your edits", new Date()), bytes, spot && { ...spot, ...alikeOf(d) });
            if (now.stamp !== d.stamp) await this.glanceNowOr(dirOf(d.path));
            return { id: made.id, stamp: made.stamp, copied: made.path };
          }
        }
        if (!now) await this.stillIn(dirOf(d.path));
        try {
          const e = await this.asked(async () => { if (now) await this.keepVersion(d, now.stamp); return this.disk.write(d.path, bytes, now?.stamp ?? null); }, this.locked(d));
          this.follow(d, e, hash);
          this.publish([d.id]);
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
          const e = await this.asked(async () => { await this.keepVersion(d, entry.stamp, before); return this.disk.write(d.path, next, entry.stamp); }, this.locked(d)), after = await sha256(next);
          this.follow(d, e, after); this.publish([id]); this.emit({ type: "touched" });
          return { before, after };
        } catch (e) { if (!(e instanceof Changed) || n > 4) throw e; }
      }
    });
  }
  private async glanceNowOr(dir: string): Promise<void> { if (this.disk.look) await this.glanceNow([dir]); }
  private follow(d: Row, e: Entry, hash: string, by = this.device, at = Date.now()): void { this.learn(d.id, e.stamp, hash); this.set(d, { stamp: e.stamp, size: e.size, mtime: e.mtime, key: e.key, away: undefined, hash, by, at, lost: undefined, refused: undefined }); }

  create(rel: string, bytes: Uint8Array, place: Spot | null): Promise<Row> { return this.run(async () => { const d = await this.makeNow(rel, bytes, place); this.shareSoon(); this.emit({ type: "touched" }); return d; }); }

  private async makeNow(rel: string, bytes: Uint8Array, place: Spot | null, more: Partial<Row> = {}, exact = false, beside = false): Promise<Row> {
    // A Scrivener project isn't a folder to put things in. They go beside it.
    const hash = await sha256(bytes), inner = projectOf(rel), want = cleanPath(inner ? join(dirOf(inner), baseOf(rel)) : rel, exact ? () => true : this.sameDir);
    for (let n = 0; ; n++) {
      const p = await this.freeName(want);
      // What comes from the cloud may be here already, brought by something else a moment ago. Then it isn't put beside that under another name.
      if (exact && !beside && p !== want && !this.at(want, true)) throw new Unseen();
      try {
        const e = await this.asked(() => this.disk.write(p, bytes, null), `Adding files to ${folderName(dirOf(p)) || this.name} isn't allowed for you.`), known = more.id ? undefined : [...this.apart.values()].find((d) => d.path.toLowerCase() === p.toLowerCase()), id = more.id ?? known?.id ?? this.newId(p), groups = new Set<string>();
        if (known) { this.comeBack(known, e, { hash, at: Date.now() }); if (place) this.set(this.docs.get(id)!, { ...soundSpot(place), lt: this.now(known.lt) }); groups.add(this.docs.get(id)!.grp); }
        else if (place) { this.hold(place.grp); groups.add(place.grp); this.add({ id, path: p, ...soundSpot(place), lt: this.now(), stamp: e.stamp, hash, size: e.size, rev: 0, by: this.device, at: Date.now(), gone: false, mtime: e.mtime, key: e.key, ...more }); }
        else { const c = new Set<string>(); for (const g of await this.hang([e], c)) groups.add(g); const d = this.docs.get([...c][0]!)!; this.set(d, { hash, at: Date.now(), lt: this.now() }); this.learn(d.id, d.stamp, hash); this.publish([d.id], groups); return d; }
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
      for (const id of ids) { const d = this.docs.get(id); if (!d) continue; await this.asked(() => this.disk.trash(d.path), `${baseOf(d.path)} can be read, and deleting it isn't allowed for you.`); this.forget(d); }
      this.publish(ids);
      this.emit({ type: "touched" });
    });
  }

  async versions(id: string): Promise<Version[]> {
    const d = this.need(id), old = new Map<string, Version>();
    await few(await this.kept(d), async ([, list]) => { for (const n of list) { const v = readVersionName(n.name); if (v && v.hash !== d.hash && !old.has(v.hash)) old.set(v.hash, v); } });
    return [{ hash: d.hash, size: d.size, by: d.by, at: d.at }, ...[...old.values()].sort((a, b) => b.at - a.at)];
  }
  async readVersion(id: string, hash: string): Promise<Uint8Array> {
    const d = this.need(id);
    let bytes: Uint8Array | null = null;
    for (const [at, list] of await this.kept(d)) { const name = list.find((n) => readVersionName(n.name)?.hash === hash)?.name; if (name && (bytes = await this.disk.notes.read(`versions/${id}/${name}`, at).catch(() => null))) break; }
    if (!bytes) throw new Error("That version isn't in this storage.");
    if ((await sha256(bytes)) !== hash) throw new Error("That version is damaged, so it can't be used.");
    return bytes;
  }

  // ── Things the cloud asks for (always inside run()) ───────────────────────

  /**
   * Puts the cloud's contents in place. Refuses if the file has been edited since the two last agreed.
   * `safe` is what the cloud has as an earlier version, apart from what was agreed on last.
   */
  async replaceNow(d: Row, bytes: Uint8Array, row: Doc, safe = ""): Promise<boolean> {
    const now = await this.disk.stat(d.path);
    if (!now) throw new Missing(); // perhaps it was deleted a moment ago, and then it mustn't come back
    {
      const disk = now.stamp === d.cloud?.stamp ? d.cloud.hash : await this.hashAt(d.path);
      if (disk === row.hash) { this.follow(d, now, row.hash, row.by, now.stamp === d.stamp ? d.at : now.mtime); return true; } // the same already, so it keeps the date it has here
      if (disk !== d.cloud?.hash && disk !== safe) return false;
    }
    await this.overwriteNow(d, bytes, row);
    return true;
  }
  /** Only for contents that are already kept somewhere else. */
  async overwriteNow(d: Row, bytes: Uint8Array, row: Doc): Promise<void> {
    const now = await this.disk.stat(d.path);
    if (now) await this.keepVersion(d, now.stamp);
    this.follow(d, await this.disk.write(d.path, bytes, now?.stamp ?? null), row.hash, row.by, row.at);
  }
  /** `as` is the name to give it here. If a file nobody has seen yet has that name, it throws, unless it may go `beside` that. */
  async addFromCloudNow(row: Doc, bytes: Uint8Array, as = row.path, beside = false): Promise<Row> {
    const { grp, col, ord, rows, fit, min } = row;
    const d = await this.makeNow(as, bytes, { grp, col, ord, rows, fit, min, ...shaped(row) }, { id: row.id, lt: row.lt, hash: row.hash, rev: row.rev, by: row.by, at: row.at }, true, beside);
    if (d.path !== as) this.set(d, { lt: this.now(row.lt) });
    return d;
  }
  /** Two documents want one name. Every computer has to come to the same answer, or they would go on renaming for each other. So the lower id gets it. */
  async makeWay(path: string, id: string): Promise<void> { const q = this.at(path, true); if (!q || q.id === id || id > q.id || q.lost) return; await this.moveFile(q, await this.freeName(q.path), true); this.set(q, { lt: this.after(q) }); }
  /** `exact` is for names that are in use on another computer already. They are taken as they are. */
  async moveFile(d: Row, to: string, exact = false): Promise<void> {
    const job = this.moveNow(d, to, exact), over = job.catch(() => {});
    this.moving.set(d.id, over);
    try { await job; } finally { if (this.moving.get(d.id) === over) this.moving.delete(d.id); }
  }
  /** The files that are getting another name right now. */
  private moving = new Map<string, Promise<void>>();
  private async moveNow(d: Row, to: string, exact: boolean): Promise<void> {
    const named = extOf(to) === extOf(d.path) ? to : `${to}.${extOf(d.path)}`, want = exact && isPath(named) ? named : cleanPath(named, this.sameDir);
    if (want === d.path) return;
    // If another program has written in it since, what is known about it isn't true any more, whatever name it gets.
    const from = d.path, p = await this.freeName(want, from), was = await this.disk.stat(from), same = was?.stamp === d.stamp, e = await this.asked(() => this.disk.move(from, p), dirOf(from) === dirOf(p) ? "changing its name isn't allowed for you" : "moving it there isn't allowed for you"), h = same ? d.hash : "";
    this.set(d, { path: p, stamp: e.stamp, mtime: e.mtime, key: e.key, size: e.size, ...(same ? {} : { hash: "", by: this.device, at: e.mtime }), ...(same && d.cloud && d.cloud.stamp === d.stamp ? { cloud: { ...d.cloud, stamp: e.stamp } } : {}), ...(same && d.had?.stamp === d.stamp ? { had: { ...d.had, stamp: e.stamp } } : {}) });
    if (h) this.learn(d.id, e.stamp, h);
    this.left(d.id, from, p);
  }
  /** Splits off this device's edits as a document of its own, next to the original. */
  async keepCopyNow(d: Row): Promise<Row> {
    const spot = justBelow(this.mates(d.grp), d.id);
    return this.makeNow(copyPath(d.path, this.device, new Date()), (await this.disk.read(d.path)).bytes, spot && { ...spot, ...alikeOf(d) });
  }
  /** Off the wall. If the cloud has this document, it keeps it, and it can come back from there. */
  forget(d: Row): void {
    this.names.set(d.id, d.path);
    this.dropRow(d);
    this.held.delete(d.id);
    if (d.cloud) { const { lost: _, ...row } = d; this.keepApart({ ...row, apart: Date.now() }); }
    else this.part(d.id, d.alone || d.again || d.had ? undefined : d.hash); // the cloud may have one all the same, and that is no reason for it to come back here
    this.emit({ type: "rows", docs: [strip({ ...d, gone: true })], groups: [] });
  }

  keepApart(d: Row): void { this.unpart(d.id); this.apart.set(d.id, d); this.mark(d.id); }
  /** It is in neither place any more, as far as anybody here knows. */
  part(id: string, only?: string): void { if (this.link && !this.docs.has(id)) { (this.link.parted ??= {})[id] = { at: Date.now(), ...(only === undefined ? {} : { only }) }; this.factsChanged(); } }
  /** It is in one of them again. */
  private unpart(id: string): void { if (this.link?.parted?.[id]) { delete this.link.parted[id]; this.factsChanged(); } }
  dropApart(id: string): void { if (!this.apart.delete(id)) return; this.dirty.docs.delete(id); this.dirty.gone.add(id); this.saveSoon(); }

  publish(ids: Iterable<string>, groupIds: Iterable<string> = []): void {
    const gs = new Set(groupIds), docs: Doc[] = [];
    for (const id of new Set(ids)) { const d = this.docs.get(id); if (d) { docs.push(strip(d)); if (d.lt || d.rev) gs.add(d.grp); } }
    const empty = [...this.groups.values()].filter((g) => !g.gone && !this.inGrp.has(g.id));
    // A group whose last file is only in the cloud by now is still a group there.
    if (empty.length) { const kept = new Set([...this.apart.values()].map((d) => d.grp)); for (const g of empty) if (!kept.has(g.id)) { this.setGroup({ ...g, gone: true, lt: this.now(g.lt) }); gs.add(g.id); } }
    const groups = [...gs].map((id) => this.groups.get(id)).filter((g) => g !== undefined).map(({ cloudLt: _, ...g }) => g);
    if (docs.length || groups.length) this.emit({ type: "rows", docs, groups });
  }

  // ── Keeping other devices in step through the storage itself ──────────────
  //
  // Each device keeps an index of every document in files only it writes to (pieces.ts), and follows those of the same
  // person's other devices. The latest change to each window wins. So a wall in Dropbox looks the same on all of
  // somebody's computers, with no server, and nobody else's wall changes with it.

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
  private get sign(): string { return `${this.who ? `${this.who}.` : ""}${this.deviceId}`; }
  /** Whether a group has a name of its own, or the one of the folder its documents are in. */
  private typed(g: GroupRow): boolean {
    if (!g.name || !g.lt || g.name === this.name) return false;
    for (const id of this.inGrp.get(g.id) ?? []) { const dir = folderName(dirOf(this.docs.get(id)!.path)); if (dir && (g.name === dir || g.name.endsWith(` / ${dir}`))) return false; }
    return true;
  }
  private calledLike(g: GroupRow): string { for (const id of this.inGrp.get(g.id) ?? []) return folderName(dirOf(this.docs.get(id)!.path)) || this.name; return g.name; }
  /** The deepest folder that has all of a group's documents in it. */
  private over(grp: string): string {
    let at: string[] | null = null;
    for (const id of this.inGrp.get(grp) ?? []) { const dir = homeOf(this.docs.get(id)!.path).split("/").filter(Boolean); if (!at) at = dir; else { let n = 0; while (n < at.length && at[n] === dir[n]) n++; at.length = n; } if (!at.length) break; }
    return (at ?? []).join("/");
  }
  /** The names people gave to groups, as they were last written down, by the folder whose drawer they are in. */
  private told = new Map<string, string>();
  private async tellNames(names: Map<string, Record<string, string>>): Promise<void> {
    for (const at of this.told.keys()) if (!names.has(at)) { await this.disk.notes.remove(`names/${this.sign}.json`, at).catch(() => {}); this.told.delete(at); }
    for (const [at, list] of names) { const json = JSON.stringify({ format: 1, names: list }); if (this.told.get(at) === json) continue; await this.disk.notes.write(`names/${this.sign}.json`, enc.encode(json), at); this.told.set(at, json); this.drawers.add(at); }
  }
  /** The folders in whose drawers there may be suggestions. Where that isn't known, it is every folder with a drawer. */
  get asking(): Iterable<string> { const homes = this.disk.notes.homes?.("proposals"); return homes ? new Set(["", ...homes]) : this.drawers; }
  /** What the same person's other devices call their groups. */
  private async heardNames(who: string): Promise<Map<string, string>> {
    const all = new Map<string, string>();
    await few(this.disk.notes.homes?.("names") ?? this.drawers, async (at) => {
      if (at) for (const n of await this.disk.notes.list("names", at).catch(() => [])) if (whoOf(n.name) === who && (signOf(n.name) !== this.sign || this.fresh)) try { const { names } = JSON.parse(dec.decode((await this.disk.notes.read(`names/${n.name}`, at))!)) as { names: Record<string, unknown> }; for (const [id, name] of Object.entries(names)) if (isId(id) && typeof name === "string") all.set(id, name.slice(0, 300)); } catch { /* half-written; read again the next time */ }
    });
    return all;
  }

  private async share(): Promise<void> {
    if (this.sharing) clearTimeout(this.sharing);
    this.sharing = null;
    if (this.others.length || this.unsure) return; // first it has to be known whose wall this is
    const depth = Math.max(depthFor(this.docs.size), this.depth ?? 0), all = depth !== this.depth, ids = this.unshared, gs = this.unsharedGroups;
    this.unshared = new Set(); this.unsharedGroups = false;
    const pieces = new Map<number, DocLine[]>();
    for (const id of ids) pieces.set(pieceOf(id, depth), []);
    if (all || (!depth && gs)) pieces.set(0, []);
    for (const d of this.docs.values()) { const k = pieceOf(d.id, depth), at = pieces.get(k) ?? (all ? pieces.set(k, []).get(k)! : null); if (at) at.push([d.id, this.keys.get(d.id) ?? "", d.grp, d.col, d.ord, d.rows, +d.fit, +d.min, d.lt, d.shape ?? null]); }
    const names = new Map<string, Record<string, string>>(), called = (g: GroupRow): string | 0 | 1 => {
      if (!g.name) return "";
      if (!this.typed(g)) return 0;
      const at = this.over(g.id);
      if (!at) return g.name;
      (names.get(at) ?? names.set(at, {}).get(at)!)[g.id] = g.name;
      return 1;
    };
    const groups = (): GroupLine[] => [...this.groups.values()].filter((g) => g.lt > 0 || this.inGrp.has(g.id)).map((g) => [g.id, called(g), g.x, g.y, g.lt, +g.gone, g.set ?? null, g.box ?? null]);
    const write = async (piece: string, docs: DocLine[], gl: GroupLine[]) => { const name = nameOfPiece(this.sign, piece), stamp = await this.disk.notes.write(`layout/${name}`, enc.encode(JSON.stringify({ format: 2, place: this.id, device: this.device, ...(this.who && this.me?.id === this.who ? { by: this.me.name } : {}), docs, groups: gl }))); if (stamp) this.heard[name] = stamp; };
    try {
      if (depth && (all || gs)) await write(GROUPS, [], groups());
      await few(pieces, ([k, docs]) => write(lettersOf(k, depth), docs, depth ? [] : groups()));
      if (all || gs) await this.tellNames(names);
      if (all) { const mine = new Set([...[...pieces.keys()].map((k) => lettersOf(k, depth)), ...(depth ? [GROUPS] : [])].map((k) => nameOfPiece(this.sign, k))); for (const n of await this.disk.notes.list("layout")) if (deviceOf(n.name) === this.deviceId && !mine.has(n.name)) await this.disk.notes.remove(`layout/${n.name}`); }
      this.depth = depth; if (this.shutOut) { this.shutOut = false; this.emit({ type: "people" }); }
    } catch (e) {
      for (const id of ids) this.unshared.add(id); this.unsharedGroups ||= gs;
      if (!denied(e)) throw e;
      if (!this.shutOut) { this.shutOut = true; this.emit({ type: "people" }); }
      return; // asking again and again wouldn't change that
    }
    if (!this.sharing) this.untold = false;
    this.factsChanged();
  }
  /** This device goes by another id from now on. Everything is written once more under that. */
  rename(id: string): void { if (id === this.deviceId) return; this.deviceId = id; this.depth = undefined; this.told.clear(); this.factsChanged(); this.shareSoon(); }
  /** Whether a part of the index that this device should have written says something later than this device knows. */
  private strange(s: Layout): boolean { return s.docs.some(([id, , , , , , , , at]) => { const d = isId(id) ? this.docs.get(id) : undefined; return !!d && inTime(at) > d.lt; }) || s.groups.some(([id, , , , at]) => { const g = isId(id) ? this.groups.get(id) : undefined; return !!g && inTime(at) > g.lt; }); }
  /** What was read during this look, so that nothing is fetched twice. A very large index is, to spare the memory. */
  private layouts = new Map<string, Layout>();
  private async layoutIn(n: Note): Promise<Layout | null> {
    const have = this.layouts.get(n.name + n.stamp), bytes = have || n.size > LARGEST_PIECE ? null : await this.disk.notes.read(`layout/${n.name}`).catch(() => null);
    if (have || !bytes) return have ?? null;
    try { const s = JSON.parse(dec.decode(bytes)) as Layout; if (!Array.isArray(s.docs) || !Array.isArray(s.groups)) return null;
      // Until version 0.3 the index had the paths themselves.
      if (s.format !== 2) for (const l of s.docs) { const k = isPath(l[1]) && staysIn(l[1]) ? this.keyOf(l[1]) : "/"; l[1] = k === l[0] ? "" : k; }
      if (this.layouts.size < 40) this.layouts.set(n.name + n.stamp, s); this.heeded.set(n.name, n.stamp); return s; } catch { return null; }
  }
  /** Whose walls are in here, apart from the one of the person here. */
  private async people(notes: Note[]): Promise<Person[]> {
    const last = new Map<string, Note>(), out: Person[] = [];
    for (const n of notes) { const who = whoOf(n.name), was = last.get(who); if (who !== this.who && deviceOf(n.name) !== this.deviceId && (!was || n.stamp.length > was.stamp.length)) last.set(who, n); }
    for (const [who, n] of last) { const s = await this.layoutIn(n); if (s) out.push({ who, name: String(s.by ?? "").slice(0, 60), device: String(s.device ?? "").slice(0, 60), at: s.docs.reduce((m, l) => Math.max(m, inTime(l[8])), 0) }); }
    return out.sort((a, b) => b.at - a.at);
  }
  /** Says whether one of the others is the person here, on another computer. If not, this wall is a new one that starts out like theirs. */
  settle(who: string | null): Promise<void> {
    return this.run(async () => {
      if (who !== null && !this.others.some((p) => p.who === who)) throw new Error("There is nobody of that name in this folder.");
      if (who !== null) this.who = who;
      this.others = []; this.asks = false; this.depth = undefined; this.heard = {};
      this.factsChanged();
      await this.listen();
      this.shareSoon();
      this.emit({ type: "people" });
    });
  }

  /** Takes over what was moved on the same person's other devices. The first time a storage is opened here, that is everything anybody has arranged. */
  private async listen(): Promise<void> {
    if (this.unsure) { this.emit({ type: "drawer" }); return; }
    const ids = new Set<string>(), gs = new Set<string>(), given = new Set<string>(), mine = this.fresh;
    const all = (await this.disk.notes.list("layout").catch(() => [])).filter((n) => n.name.endsWith(".json")).sort((a, b) => inOrder(a.name, b.name));
    this.beside = new Set(all.map((n) => deviceOf(n.name)).filter((d) => d && d !== this.deviceId));
    if (mine || this.asks) {
      this.others = this.who && !all.some((n) => whoOf(n.name) === this.who && deviceOf(n.name) !== this.deviceId) ? await this.people(all) : [];
      if (this.asks !== this.others.length > 0) { this.asks = !this.asks; this.factsChanged(); }
      if (this.others.length) this.emit({ type: "people" });
    }
    // A new wall starts out like the one that was arranged last.
    const like = this.others[0]?.who ?? this.who, from = mine ? like : this.who, notes = all.filter((n) => whoOf(n.name) === from), news = notes.some((n) => (deviceOf(n.name) !== this.deviceId || mine) && this.heard[n.name] !== n.stamp), none = new Map<string, string>(); let names = news ? await this.heardNames(from) : none;
    this.fresh = false;
    const offered = new Map<string, Map<string, GroupRow>>();
    /** Among windows that nobody has moved, a new device takes the word of the first one that has them. */
    const counts = (lt: number, was: number, id: string) => lt > was || (mine && !lt && !was && !given.has(id));
    /** Groups that aren't here. They are hung only once a document needs them. */
    const nameIn = (id: string, called: string | 0 | 1, was = "") => (typeof called === "string" ? called.slice(0, 300) : called === 1 ? (names.get(id) ?? was) : was);
    const offer = (name: string, s: Layout) => { const to = offered.get(deviceOf(name)) ?? offered.set(deviceOf(name), new Map()).get(deviceOf(name))!; for (const [id, called, x, y, at, , set, box] of s.groups) if (isId(id) && isSpot(x) && isSpot(y)) to.set(id, { id, name: nameIn(id, called), x, y, lt: inTime(at), gone: false, ...dressed({ set, box }) }); return to; };
    for (const n of notes) {
      if (this.heard[n.name] === n.stamp) continue;
      const s = await this.layoutIn(n);
      if (!s) continue; // half-written; the next look reads it again
      // What stands under this device's own name is what it wrote itself. If not, somebody else writes there too.
      if (deviceOf(n.name) === this.deviceId && !mine) {
        if (!this.strange(s)) { this.heard[n.name] = n.stamp; this.dirty.facts = true; continue; }
        this.rename(randomId()); this.emit({ type: "twin", id: this.deviceId }); names = await this.heardNames(from);
      }
      try {
        this.claim(s);
        if (this.claims.size) await this.agree(ids);
        // Other people can write these files as well, so only what makes sense is taken over.
        for (const [id, called, x, y, at, gone, set, box] of s.groups) { const g = isId(id) ? this.groups.get(id) : undefined; if (!g || !isSpot(x) || !isSpot(y)) continue; const lt = inTime(at); if (counts(lt, g.lt, id)) { this.setGroup({ ...g, name: called === 0 && this.typed(g) ? this.calledLike(g) : nameIn(id, called, g.name), x, y, lt, gone: !!gone && !this.inGrp.has(id), ...dressed({ set, box }) }); gs.add(id); given.add(id); } }
        offer(n.name, s);
        let known = false, late = false;
        for (const [id, key, grp, col, ord, rows, fit, min, at, shape] of s.docs) {
          if (!isKey(col) || !isKey(ord) || !isSpot(rows)) continue;
          const lt = inTime(at), d = this.docs.get(id) ?? this.byKey(key || id);
          if (!d || !counts(lt, d.lt, d.id)) continue;
          if (!this.groups.has(grp)) {
            const from = offered.get(deviceOf(n.name))!, file = notes.find((q) => q.name === nameOfPiece(signOf(n.name), GROUPS));
            if (!from.has(grp) && !known && file) { known = true; const q = await this.layoutIn(file); if (q) offer(file.name, q); }
            const g = from.get(grp);
            if (!g) { late = true; continue; } // the group is still on its way
            this.setGroup(g.name || !s.groups.some((l) => l[0] === grp && l[1] === 0) ? g : { ...g, name: folderName(dirOf(d.path)) || this.name });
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

  /**
   * The earlier versions of a document, by the folders whose drawers they are in. Versions never go along when it moves:
   * whoever cleans a file and then puts it where more people can read it doesn't mean the uncleaned text. So its own
   * folder is asked, the ones it is known to have been in, and the top, where all of them were until version 0.3. Only if
   * nothing is there can it have been moved without this device noticing, and then the other drawers are asked as well.
   */
  private async kept(d: Row): Promise<[at: string, list: Note[]][]> {
    const near = [...new Set([homeOf(d.path), ...(this.trail[d.id] ?? []), ""])].filter((at) => this.drawers.has(at)), found = new Map<string, Note[]>();
    const ask = (homes: string[]) => few(homes, async (at) => { const list = await this.disk.notes.list(`versions/${d.id}`, at).catch(() => []); if (list.length) found.set(at, list); });
    await ask(near);
    if (!found.size) await ask((this.disk.notes.homes?.(`versions/${d.id}`) ?? (this.drawers.size <= 500 ? [...this.drawers] : [])).filter((at) => !near.includes(at)));
    return [...near, ...this.drawers].filter((at, i, all) => found.has(at) && all.indexOf(at) === i).map((at) => [at, found.get(at)!]);
  }
  private left(id: string, from: string, to: string): void {
    const was = homeOf(from);
    if (was === homeOf(to) || !this.drawers.has(was)) return;
    this.trail[id] = [...new Set([was, ...(this.trail[id] ?? [])])].slice(0, 20); this.factsChanged();
  }
  /** Keeps what the file holds now, before something else takes its place. `stamp` is the one it has at this moment, and `hash` what is in it, if that is known. */
  private async keepVersion(d: Row, stamp: string, hash = this.known.get(d.id + stamp) || (d.stamp === stamp && d.hash) || ""): Promise<void> {
    const told = !!hash;
    if (this.unsure) this.early.add(d.id);
    hash ||= await this.hashAt(d.path);
    const dir = `versions/${d.id}`, at = homeOf(d.path), listed = await this.disk.notes.list(dir, at).catch(() => null), all = (listed ?? []).map((n) => n.name), names = all.filter((n) => readVersionName(n)).sort(byAge);
    const have = names.find((n) => readVersionName(n)!.hash === hash);
    if (have) {
      // Kept before. A crash in the middle could have left only a part of it, and then it is kept again.
      const bytes = await this.disk.notes.read(`${dir}/${have}`, at).catch(() => null);
      if (bytes && (await sha256(bytes)) === hash) return;
      await this.disk.notes.remove(`${dir}/${have}`, at);
    }
    const name = have ?? versionName(d.at, hash, d.by);
    await this.disk.notes.copy(d.path, `${dir}/${name}`, at); this.drawers.add(at);
    // Nothing was read just now, so somebody could have saved something else between the last look and the copy.
    if (told && (await this.disk.stat(d.path))?.stamp !== stamp) { if (!have) await this.disk.notes.remove(`${dir}/${name}`, at); throw new Changed(); }
    // The first one stays for good: it is the file as it was before the wall touched it. The dates don't always say which that is.
    if (listed && !all.includes(FIRST)) await this.disk.notes.write(`${dir}/${FIRST}`, enc.encode(names[0] ?? name), at);
    if (names.length < 40) return;
    const list = [...new Set([...names, name])].sort(byAge), first = dec.decode((await this.disk.notes.read(`${dir}/${FIRST}`, at).catch(() => null)) ?? new Uint8Array()), keep = worthKeeping(list.map((n) => readVersionName(n)!.at), Date.now(), Math.max(0, list.indexOf(first)));
    for (const [i, old] of list.entries()) if (!keep.has(i) && old !== name) await this.disk.notes.remove(`${dir}/${old}`, at);
  }

  /** If it can't be written down, because the disk is full or busy, it is tried again. */
  saveSoon(wait = 400): void { if (!this.closed) this.saving ??= setTimeout(() => void this.flush().catch(() => this.saveSoon(5000)), wait); }
  /** For changes made to `tombs` and `link`. */
  factsChanged(): void { this.dirty.facts = true; this.saveSoon(); }
  async flush(): Promise<void> {
    if (this.shut) return;
    if (this.saving) clearTimeout(this.saving);
    this.saving = null;
    if (this.filling) return;
    const was = this.dirty, { docs, gone, groups, facts } = was;
    this.dirty = { docs: new Set(), gone: new Set(), groups: new Set(), facts: false };
    if (!docs.size && !gone.size && !groups.size && !facts) return;
    try {
      await this.keeper.save({
        ...(facts ? { facts: { id: this.id, name: this.name, tombs: this.tombs, link: this.link, heard: this.heard, as: this.deviceId, untold: this.untold, trail: this.trail, copies: true, ...(this.unsure ? { unsure: this.unsure } : {}), ...(this.asks ? { asks: true } : { who: this.who }), ...(this.depth === undefined || this.unshared.size || this.unsharedGroups ? {} : { depth: this.depth }) } } : {}),
        docs: [...docs].map((id) => this.docs.get(id) ?? this.apart.get(id)).filter((d) => d !== undefined), gone: [...gone], groups: [...groups].map((id) => this.groups.get(id)!),
      });
    } catch (e) {
      // Nothing of it was written, so all of it still has to be. What has changed since then counts.
      const has = (id: string) => this.docs.has(id) || this.apart.has(id);
      for (const id of docs) if (has(id)) this.dirty.docs.add(id);
      for (const id of gone) if (!has(id)) this.dirty.gone.add(id);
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
/** Lets everything else have its turn during long work. Most of the time there is nothing to wait for. */
class Turns {
  private since = performance.now();
  get over(): boolean { return performance.now() - this.since > 10; }
  async give(): Promise<void> { await new Promise((ok) => setTimeout(ok)); this.since = performance.now(); }
}
const takeFrom = (m: Map<string, Set<string>>, k: string, id: string) => { const s = m.get(k); s?.delete(id); if (s && !s.size) m.delete(k); };
export const strip = ({ mtime: _m, key: _k, cloud: _c, lost: _l, refused: _r, apart: _a, passed: _p, alone: _o, again: _g, had: _d, split: _s, ...d }: Row): Doc => d;
export const message = (e: unknown) => (e instanceof Error ? e.message.replace(/^E[A-Z]+: /, "") : String(e));

/** A change can't come from far in the future. Without this, one wrong clock would win for ever. */
const inTime = (lt: unknown): number => Math.min(Math.max(0, Math.floor(Number(lt)) || 0), Date.now() + DAY);
export const soundGroup = <G extends GroupRow>(g: G): G => ({ ...g, name: String(g.name ?? ""), x: toSpot(g.x), y: toSpot(g.y), lt: inTime(g.lt), ...(g.hold ? { hold: inTime(g.hold) } : {}), ...dressed(g) });
/** A row as it was written down, with anything that can't be right put right. */
export function soundRow<D extends Doc & Partial<Row>>(d: D): D {
  const row = { ...d, grp: isId(d.grp) ? d.grp : "loose", col: isKey(d.col) ? d.col : "a0", ord: isKey(d.ord) ? d.ord : "a0", rows: Math.max(1, toSpot(d.rows)), fit: !!d.fit, min: !!d.min, lt: inTime(d.lt), ...shaped(d) };
  if (!row.shape && row.shape !== "") delete row.shape;
  // Until version 0.2.1 a file that was too large for the cloud was noted as if the cloud had it.
  if (row.cloud && !row.cloud.rev && row.cloud.stamp) { row.refused = row.cloud.stamp; delete row.cloud; }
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
