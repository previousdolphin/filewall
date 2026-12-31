// The storages of the wall that is open: connecting them, remembering how, and keeping them in step.
import { existsSync, realpathSync } from "node:fs";
import * as path from "node:path";
import { type Disk, idOf } from "../shared/disk.ts";
import { Hub, type HubEvent, type Part, type PartKind } from "../shared/hub.ts";
import { plain } from "../shared/net.ts";
import { message, Place } from "../shared/place.ts";
import { type S3At, S3Disk } from "../shared/s3.ts";
import { type DavAt, DavDisk } from "../shared/webdav.ts";
import { LocalDisk } from "./disk.ts";
import { SqliteKeeper } from "./keep.ts";
import { Skimmer } from "../shared/skimmer.ts";
import { Proposals } from "../shared/proposals.ts";
import { Readers } from "./readers.ts";
import { Sync, type SyncStatus } from "./sync.ts";

/** How to get to a storage again. Passwords and secret keys are locked before they come here. */
export interface StoreAt { kind: PartKind; name: string; /** The folder, or the address as people would read it. */ where: string; x: number | null; y: number | null; s3?: Omit<S3At, "secret">; dav?: Omit<DavAt, "password">; secret?: string }
export interface WallAt { id: string; name: string; stores: StoreAt[]; used: number }

export interface Outside {
  device: string; deviceId: string; data: string; reader: string;
  trash(file: string): Promise<void>;
  unlock(secret: string): string;
  /** The cloud a storage is kept in as well, if any. */
  cloud(place: Place, at: StoreAt): { url: string; key: string } | null;
  changed(): void;
  tell(e: HubEvent | { type: "parts" } | { type: "suggestions" } | { type: "read"; ids: string[] } | { type: "sync"; part: string; sync: SyncStatus & { url?: string } }): void;
}
interface Open { at: StoreAt; place: Place; keeper: SqliteKeeper; skimmer: Skimmer | null; sync: Sync | null }

const real = (p: string) => { try { return realpathSync(p); } catch { return path.resolve(p); } };
/** Whether one folder is inside another, whatever links lead there. */
export function within(a: string, b: string): "in" | "around" | null {
  const x = real(a) + path.sep, y = real(b) + path.sep;
  return x.startsWith(y) ? "in" : y.startsWith(x) ? "around" : null;
}

export class Storages {
  wall: WallAt;
  hub: Hub;
  open = new Map<string, Open>();
  /** Storages that belong to this wall but couldn't be opened, and why. */
  missing = new Map<StoreAt, string>();
  readers: Readers;
  /** Changes that agents and people suggested, until somebody says yes or no. */
  proposals: Proposals;
  private o: Outside;
  private closed = false;

  constructor(wall: WallAt, o: Outside) {
    this.wall = wall; this.o = o;
    this.hub = new Hub((e) => o.tell(e));
    this.readers = new Readers(o.reader);
    this.proposals = new Proposals(this.hub, { device: o.device, deviceId: o.deviceId, changed: () => o.tell({ type: "suggestions" }) });
    this.hub.drawer = (id) => void this.proposals.look(id).catch(() => {});
    this.hub.placed = (id, at) => { const s = this.open.get(id)?.at; if (s && (s.x !== at.x || s.y !== at.y)) { s.x = at.x; s.y = at.y; o.changed(); } };
  }

  disk(at: StoreAt): Disk {
    const secret = at.kind === "folder" ? "" : this.o.unlock(at.secret ?? "");
    if (at.kind !== "folder" && !secret) throw new Error("its key isn't saved on this computer any more. Add the storage again with its key, and everything will be where it was.");
    if (at.kind === "bucket") return new S3Disk({ ...at.s3!, secret });
    if (at.kind === "server") return new DavDisk({ ...at.dav!, password: secret });
    return new LocalDisk(at.where, (f) => this.o.trash(f), () => this.wall.stores.filter((s) => s !== at && s.kind === "folder" && s.where !== at.where).map((s) => real(s.where)));
  }

  /** Opens everything this wall is made of. What is remembered shows at once; looking for changes comes after. */
  async start(): Promise<void> {
    for (const at of [...this.wall.stores]) await this.add(at).catch((e) => { this.missing.set(at, plain(e)); });
  }

  /** `from` is a wall in the cloud that is being brought down into this storage. */
  async add(at: StoreAt, from?: { id: string; name: string }): Promise<Place> {
    const file = path.join(this.o.data, "storages", `${idOf(`${at.kind}:${at.where}`)}.db`), known = existsSync(file);
    if (at.kind === "folder" && !known && !existsSync(at.where)) throw new Error("that folder isn't there any more");
    // Connected before, but not open now: this one takes over, in the same corner of the wall.
    const old = this.wall.stores.find((s) => s !== at && s.kind === at.kind && s.where === at.where && ![...this.open.values()].some((o) => o.at === s));
    if (old) { at.x ??= old.x; at.y ??= old.y; this.missing.delete(old); this.wall.stores = this.wall.stores.filter((s) => s !== old); }
    if (at.kind === "folder") for (const o of this.open.values()) if (o.at.kind === "folder" && o.at !== at) { const which = within(at.where, o.at.where) ?? (o.place.disk.inner as LocalDisk).elsewhere.map((dir) => within(at.where, dir)).find(Boolean); if (which) throw new Error(which === "in" ? `it is already on this wall, inside ${o.at.name}` : `a part of it is already on this wall, as ${o.at.name}. Take that off first`); }
    const disk = this.disk(at), keeper = new SqliteKeeper(file), place = await Place.open(disk, { device: this.o.device, deviceId: this.o.deviceId, name: at.name, keeper, wall: from });
    if (this.closed || this.open.has(place.id)) { const same = this.open.get(place.id)?.place.name; await place.close(); throw new Error(same ? `it is already on this wall, as ${same}` : "the wall was closed"); }
    if (!this.wall.stores.includes(at)) this.wall.stores.push(at);
    this.missing.delete(at);
    const o: Open = { at, place, keeper, skimmer: null, sync: null };
    this.open.set(place.id, o);
    this.hub.add(place, at.kind, at.where, at.x === null || at.y === null ? null : { x: at.x, y: at.y });
    this.o.tell({ type: "parts" });
    void this.proposals.look(place.id).catch(() => {});
    void place.scan().then(async () => {
      if (this.open.get(place.id) !== o) return;
      let last = 0;
      const { readers } = this, here = disk instanceof LocalDisk ? disk : null;
      o.skimmer = await Skimmer.start(place, keeper, { get most() { return readers.most; }, near: !!here, read: async (d) => { const one = here && (await place.disk.plain(d.path)); return readers.read(one ? { path: d.path, file: await here.here(one) } : { path: d.path, bytes: (await place.disk.read(d.path)).bytes }); } }, (ids) => { const { count } = o.skimmer ?? { count: [0, 0] as [number, number] }, now = Date.now(); if (ids.length) { this.o.tell({ type: "read", ids }); o.sync?.learned(ids); } if (now - last > 700 || count[0] === count[1]) { last = now; this.hub.tell(place.id, { read: [count[0], count[1]] }); } });
      this.startSync(place.id);
    });
    return place;
  }

  startSync(id: string, key?: string): void {
    const o = this.open.get(id);
    if (!o) return;
    o.sync?.stop(); o.sync = null;
    const c = this.o.cloud(o.place, o.at), k = key ?? c?.key ?? "", tell = (sync: SyncStatus) => this.o.tell({ type: "sync", part: id, sync: { ...sync, url: c?.url } });
    if (!c) { tell({ state: "off", pending: 0, at: 0 }); return; }
    if (!k) { tell({ state: "refused", pending: 0, at: 0, error: "The key for this cloud isn't saved on this computer any more. Stop syncing, then start again with the key." }); return; }
    o.sync = new Sync(o.place, c.url, k, (q) => o.keeper.skimOf(q));
    o.sync.onStatus = tell;
    void o.sync.start();
  }

  /** Takes a storage off the wall. Its files stay where they are, and so does what was remembered. */
  async remove(id: string): Promise<void> {
    const o = this.open.get(id);
    if (!o) { for (const at of this.missing.keys()) if (`shut:${at.where}` === id) { this.missing.delete(at); this.wall.stores = this.wall.stores.filter((s) => s !== at); } this.o.tell({ type: "parts" }); return; }
    this.open.delete(id); this.hub.drop(id);
    this.wall.stores = this.wall.stores.filter((s) => s !== o.at);
    this.o.tell({ type: "parts" });
    await this.shut(o);
  }
  private async shut(o: Open): Promise<void> { o.sync?.stop(); o.skimmer?.stop(); await o.place.close().catch((e) => this.o.tell({ type: "notice", tone: "warn", text: `${o.at.name}: ${message(e)}` })); }
  async close(): Promise<void> { this.closed = true; this.readers.stop(); await Promise.all([...this.open.values()].map((o) => this.shut(o))); this.open.clear(); }

  parts(): Part[] { return [...this.hub.parts(), ...[...this.missing].map(([at, why]): Part => ({ id: `shut:${at.where}`, name: at.name, kind: at.kind, where: at.where, count: 0, state: "shut", found: 0, read: [0, 0], why }))]; }
  find(q: string) { return [...this.open.values()].flatMap((o) => o.keeper.find(q)); }
  looks(ids: string[]) { return [...this.open.values()].flatMap((o) => o.keeper.looks(ids.filter((id) => o.place.docs.has(id)))); }
}
