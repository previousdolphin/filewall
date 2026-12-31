// The web app over storage people already have: a folder on this computer, a bucket, or a server. Everything
// happens here in the browser, with the same engine the desktop app uses.
import type { Disk } from "../../shared/disk.ts";
import { randomId } from "../../shared/disk.ts";
import { Hub, type Kept, type Part, type PartKind } from "../../shared/hub.ts";
import { message, Place } from "../../shared/place.ts";
import { S3Disk } from "../../shared/s3.ts";
import { HOW } from "../../shared/skim.ts";
import { Skimmer } from "../../shared/skimmer.ts";
import type { Doc, GroupPatch, MetaPatch, Place as Spot, Version } from "../../shared/types.ts";
import { DavDisk } from "../../shared/webdav.ts";
import { IdbKeeper } from "./idb.ts";
import { PickedDisk } from "./picked.ts";
import { Reading } from "./reading.ts";
import { sendBy } from "./remote.ts";
import type { Answer, Left, Look, StorageDesk, Store, StoreEvent, WallInfo, Written } from "./store.ts";
import { device } from "./web.ts";

interface At { key: string; kind: PartKind; name: string; where: string; x: number | null; y: number | null; folder?: FileSystemDirectoryHandle; kept?: Kept }
export interface OwnWall { id: string; name: string; stores: At[]; used: number }

// ── The walls this browser knows ────────────────────────────────────────────

let shelf: Promise<IDBDatabase> | null = null;
const open = () => (shelf ??= new Promise((ok, no) => { const r = indexedDB.open("wall-own", 1); r.onupgradeneeded = () => { r.result.createObjectStore("walls", { keyPath: "id" }); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> { const d = await open(); return new Promise((ok, no) => { const r = fn(d.transaction("walls", mode).objectStore("walls")); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
export const ownWalls = async (): Promise<OwnWall[]> => ((await tx("readonly", (s) => s.getAll()).catch(() => [])) as OwnWall[]).sort((a, b) => b.used - a.used);
const keep = (w: OwnWall) => tx("readwrite", (s) => s.put(w));
export const nameOf = (w: OwnWall) => (w.stores.length > 1 && w.name === w.stores[0]?.name ? `${w.name} and ${w.stores.length - 1} more` : w.name);

// ── Bringing storage in ─────────────────────────────────────────────────────

export const canPick = typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function";
async function pick(): Promise<At | null> {
  try { const folder = await (globalThis as unknown as { showDirectoryPicker(o: object): Promise<FileSystemDirectoryHandle> }).showDirectoryPicker({ mode: "readwrite", id: "wall" }); return { key: randomId(), kind: "folder", name: folder.name, where: "A folder on this computer", x: null, y: null, folder }; }
  catch (e) { if (e instanceof DOMException && e.name === "AbortError") return null; throw e; }
}
async function connect(kind: "bucket" | "server", fields: Record<string, string>): Promise<At> {
  const r = await fetch("/api/storages", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...fields, kind }) }), k = (await r.json()) as Kept & { error?: string };
  if (!r.ok) throw new Error(k.error);
  return { key: k.id, kind, name: k.name, where: k.where, x: null, y: null, kept: k };
}
/** Buckets and servers that were connected before, from any device. */
export const connected = async (): Promise<Kept[]> => fetch("/api/storages").then((r) => (r.ok ? (r.json() as Promise<Kept[]>) : []), () => []);

/** For the screen where no wall is open yet. */
export class OwnDesk implements StorageDesk {
  readonly picks = canPick;
  private go: (w: OwnWall) => void;
  constructor(go: (w: OwnWall) => void) { this.go = go; }
  private async start(at: At | null): Promise<boolean> { if (!at) return false; const old = (await ownWalls()).find((w) => w.stores.length === 1 && w.stores[0]!.key === at.key), w = old ?? { id: randomId(), name: at.name, stores: [at], used: 0 }; await keep({ ...w, used: Date.now() }); this.go(w); return true; }
  async spots() { return (await connected()).map((k) => ({ name: k.name, path: k.id, note: k.where })); }
  async openSpot(id: string): Promise<void> { const k = (await connected()).find((q) => q.id === id); if (k) await this.start({ key: k.id, kind: k.kind, name: k.name, where: k.where, x: null, y: null, kept: k }); }
  async chooseFolder(): Promise<boolean> { return this.start(await pick()); }
  async connect(kind: "bucket" | "server", fields: Record<string, string>): Promise<{ error?: string }> { try { await this.start(await connect(kind, fields)); return {}; } catch (e) { return { error: message(e) }; } }
}

// ── A wall over them ────────────────────────────────────────────────────────

interface Held { at: At; place: Place; keeper: IdbKeeper; skimmer: Skimmer | null }

export class OwnStore implements Store {
  readonly kind = "web";
  readonly wall: OwnWall;
  leaving?: () => Promise<boolean>;
  private hub = new Hub((e) => this.emit(e));
  private held = new Map<string, Held>();
  private missing = new Map<At, string>();
  private reading = new Reading();
  private fns = new Set<(e: StoreEvent) => void>();
  constructor(wall: OwnWall) {
    this.wall = wall;
    this.hub.settled = (was, id) => { if (was !== id) this.held = new Map([...this.held].map(([k, v]) => [k === was ? id : k, v])); this.tellParts(); };
    this.hub.placed = (id, at) => { const s = this.held.get(id)?.at; if (s && (s.x !== at.x || s.y !== at.y)) { s.x = at.x; s.y = at.y; void keep(wall); } };
  }
  on(fn: (e: StoreEvent) => void) { this.fns.add(fn); return () => { this.fns.delete(fn); }; }
  private emit(e: StoreEvent) { for (const fn of [...this.fns]) fn(e); }

  /** Browsers ask again before a page may touch a folder, and only right after a click. */
  static async needsClick(w: OwnWall): Promise<boolean> { for (const s of w.stores) if (s.folder && (await asks(s.folder)) !== "granted") return true; return false; }
  static async allow(w: OwnWall): Promise<void> { for (const s of w.stores) if (s.folder) await (s.folder as Asking).requestPermission({ mode: "readwrite" }); }

  async load(): Promise<WallInfo> {
    for (const at of [...this.wall.stores]) await this.add(at).catch((e) => { this.missing.set(at, message(e)); });
    await keep({ ...this.wall, used: Date.now() });
    return { id: this.wall.id, name: nameOf(this.wall), parts: this.parts(), ...this.hub.rows() };
  }
  private disk(at: At): Disk {
    if (at.folder) return new PickedDisk(at.folder);
    if (at.kept?.s3) return new S3Disk({ ...at.kept.s3, id: "", secret: "" }, sendBy(at.kept.id));
    if (at.kept?.dav) return new DavDisk({ ...at.kept.dav, user: "", password: "" }, sendBy(at.kept.id));
    throw new Error("it isn't known any more");
  }
  private async add(at: At): Promise<void> {
    if (at.folder && (await asks(at.folder)) !== "granted") throw new Error("the browser needs your permission for this folder again");
    const disk = this.disk(at), keeper = await IdbKeeper.open(at.key), place = await Place.open(disk, { device: device(), deviceId: deviceId(), who: person(), name: at.name, keeper, elsewhere: (id) => [...this.held.values()].some((q) => q.at !== at && q.place.docs.has(id)) }), h: Held = { at, place, keeper, skimmer: null };
    if (this.held.has(place.id)) { await place.close(); throw new Error(`it is already on this wall, as ${this.held.get(place.id)!.place.name}`); }
    if (!this.wall.stores.includes(at)) this.wall.stores.push(at);
    this.held.set(place.id, h); this.missing.delete(at);
    place.on((e) => { if (e.type === "twin") { newDevice(e.id); for (const q of this.held.values()) q.place.rename(e.id); } });
    this.hub.add(place, at.kind, at.where, at.x === null || at.y === null ? null : { x: at.x, y: at.y });
    this.tellParts();
    void place.scan().then(async () => {
      if (!this.held.has(place.id)) return;
      let last = 0;
      h.skimmer = await Skimmer.start(place, keeper, { most: 1, near: !!at.folder, read: async (d) => { const { bytes } = await place.disk.read(d.path); return this.reading.read(d.path, bytes); } }, (ids) => { const [done, all] = h.skimmer?.count ?? [0, 0], now = Date.now(); if (ids.length) this.emit({ type: "read", ids }); if (now - last > 700 || done === all) { last = now; this.hub.tell(place.id, { read: [done, all] }); } });
    });
  }
  parts(): Part[] { return [...this.hub.parts(), ...[...this.missing].map(([at, why]): Part => ({ id: `shut:${at.key}`, name: at.name, kind: at.kind, where: at.where, count: 0, state: "shut", found: 0, read: [0, 0], why }))]; }
  private tellParts(): void { this.emit({ type: "parts", parts: this.parts(), name: nameOf(this.wall) }); }

  read(id: string) { return this.hub.read(id); }
  write(id: string, bytes: Uint8Array, base: string): Promise<Written> { return this.hub.write(id, bytes, base); }
  create(path: string, bytes: Uint8Array, place: Spot | null, part?: string): Promise<Doc> { return this.hub.create(path, bytes, place, part); }
  patch(docs: MetaPatch[], groups: GroupPatch[]) { return this.hub.patch(docs, groups); }
  remove(ids: string[]) { return this.hub.remove(ids); }
  versions(id: string): Promise<Version[]> { return this.hub.versions(id); }
  readVersion(id: string, hash: string) { return this.hub.readVersion(id, hash); }
  find(q: string, parts: Left[], stop?: AbortSignal): Promise<Answer[]> { return Promise.all([...this.held.values()].map((h) => h.keeper.find(q, parts, stop))); }
  async looks(ids: string[]): Promise<Look[]> { return (await Promise.all([...this.held.values()].map((h) => h.keeper.looks(ids.filter((id) => h.place.docs.has(id)))))).flat(); }
  keepLook(id: string, stamp: string, look: Omit<Look, "id">): void { const h = [...this.held.values()].find((q) => q.place.docs.has(id)); if (h) void h.keeper.keepSkims([{ id, stamp, skim: { text: "", ...look } }], HOW).catch(() => {}); }
  picture(): Promise<string> { return Promise.resolve(""); }
  syncNow(): void { for (const h of this.held.values()) void h.place.scan(); }
  async settle(part: string, who: string | null): Promise<void> { await this.held.get(part)?.place.settle(who); }
  mayChange(id: string): Promise<boolean> { return this.hub.of(id)?.mayChange(id) ?? Promise.resolve(true); }
  confirmVanished(part: string): void { void this.held.get(part)?.place.confirmVanished(); }

  /** More storage for the wall that is open. */
  readonly desk: StorageDesk = {
    picks: canPick,
    spots: async () => (await connected()).filter((k) => !this.wall.stores.some((s) => s.key === k.id)).map((k) => ({ name: k.name, path: k.id, note: k.where })),
    openSpot: async (id) => { const k = (await connected()).find((q) => q.id === id); if (k) await this.more({ key: k.id, kind: k.kind, name: k.name, where: k.where, x: null, y: null, kept: k }); },
    chooseFolder: async () => { const at = await pick(); if (at) await this.more(at); return !!at; },
    connect: async (kind, fields) => { try { await this.more(await connect(kind, fields)); return {}; } catch (e) { return { error: message(e) }; } },
    drop: async (id) => {
      if (this.leaving && !(await this.leaving())) throw new Error("Something you wrote isn't saved yet, so nothing was taken off the wall.");
      const h = this.held.get(id), at = h?.at ?? [...this.missing.keys()].find((s) => `shut:${s.key}` === id);
      this.held.delete(id); this.hub.drop(id); if (at) { this.missing.delete(at); this.wall.stores = this.wall.stores.filter((s) => s !== at); }
      await keep(this.wall); this.tellParts();
      h?.skimmer?.stop(); await h?.place.close();
    },
  };
  private async more(at: At): Promise<void> { await this.add(at); await keep(this.wall); }
}

type Asking = FileSystemDirectoryHandle & { queryPermission(o: object): Promise<PermissionState>; requestPermission(o: object): Promise<PermissionState> };
const asks = (h: FileSystemDirectoryHandle): Promise<PermissionState> => (h as Asking).queryPermission?.({ mode: "readwrite" }) ?? Promise.resolve("granted");
/** Who is at this browser. The name is what they gave when they shared something, and empty until then. */
function person(): { id: string; name: string } { let id = "", name = ""; try { id = localStorage.getItem("wall-person") ?? ""; name = localStorage.getItem("wall-me") ?? ""; if (!id) localStorage.setItem("wall-person", (id = randomId())); } catch { /* private window */ } return { id: id || deviceId(), name }; }
const newDevice = (id: string): string => { try { localStorage.setItem("wall-device", id); } catch { /* it lasts as long as this page */ } return id; };
function deviceId(): string { try { const have = localStorage.getItem("wall-device"); if (have) return have; return newDevice(randomId()); } catch { return randomId(); } }
