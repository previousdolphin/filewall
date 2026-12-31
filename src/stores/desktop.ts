import type { Doc, GroupPatch, MetaPatch, Place, Version } from "../../shared/types.ts";
import type { Answer, Apart, ApartDesk, Left, Look, Others, PickSpot, StorageDesk, Store, StoreEvent, WallInfo, Written } from "./store.ts";

/** What the desktop app hands to the window. Everything else about the computer stays out of reach. */
export interface Bridge {
  platform: string;
  call(name: string, ...args: unknown[]): Promise<unknown>;
  on(fn: (e: StoreEvent) => void): () => void;
  pathOf(file: File): string;
}
declare global { interface Window { wallDesktop?: Bridge } }

/** With `add`, storage joins the wall that is open. Without it, it gets a wall of its own. */
export const deskOf = (b: Bridge, add: boolean): StorageDesk => ({
  picks: true,
  spots: () => b.call("spots") as Promise<PickSpot[]>,
  openSpot: async (path, name) => { await b.call("openSpot", path, name, add); },
  ...(add ? {} : { openMany: async (list: PickSpot[]) => { await b.call("openMany", list); } }),
  chooseFolder: () => b.call("chooseFolder", add) as Promise<boolean>,
  connect: (kind, fields) => b.call("connect", kind, fields, add) as Promise<{ error?: string }>,
  drop: async (id) => { await b.call("dropStorage", id); },
  show: (id) => void b.call("showInFolder", id),
});

export class DesktopStore implements Store {
  readonly kind = "desktop";
  readonly bridge: Bridge;
  readonly desk: StorageDesk;
  leaving?: () => Promise<boolean>;
  private fns = new Set<(e: StoreEvent) => void>();
  private sync: StoreEvent | null = null;
  constructor(bridge: Bridge) {
    this.bridge = bridge;
    this.desk = deskOf(bridge, true);
    bridge.on((e) => { if (e.type === "sync") this.sync = e; for (const fn of [...this.fns]) fn(e); });
  }
  load() { return this.bridge.call("load") as Promise<WallInfo | null>; }
  read(id: string) { return this.bridge.call("read", id) as Promise<{ bytes: Uint8Array; stamp: string }>; }
  write(id: string, bytes: Uint8Array, base: string) { return this.bridge.call("write", id, bytes, base) as Promise<Written>; }
  create(path: string, bytes: Uint8Array, place: Place | null, part?: string) { return this.bridge.call("create", path, bytes, place, part) as Promise<Doc>; }
  async patch(docs: MetaPatch[], groups: GroupPatch[]) { await this.bridge.call("patch", docs, groups); }
  async remove(ids: string[]) { await this.bridge.call("remove", ids); }
  others(ids: string[]) { return this.bridge.call("others", ids) as Promise<Others>; }
  readonly apart: ApartDesk = {
    list: () => this.bridge.call("apart") as Promise<Apart[]>,
    bringBack: (part, ids) => this.bridge.call("bringBack", part, ids) as Promise<string[]>,
    sendUp: async (part, ids) => { await this.bridge.call("sendUp", part, ids); },
    deleteThere: (part, ids, sure = false) => this.bridge.call("deleteThere", part, ids, sure) as Promise<string[]>,
  };
  versions(id: string) { return this.bridge.call("versions", id) as Promise<Version[]>; }
  readVersion(id: string, hash: string) { return this.bridge.call("readVersion", id, hash) as Promise<Uint8Array>; }
  async find(q: string, parts: Left[], stop?: AbortSignal) { stop?.addEventListener("abort", () => void this.bridge.call("stopFind"), { once: true }); return (await this.bridge.call("find", q, parts)) as Answer[]; }
  same() { return this.bridge.call("same") as Promise<string[][]>; }
  themes() { return this.bridge.call("themes") as Promise<{ word: string; docs: number }[]>; }
  looks(ids: string[]) { return this.bridge.call("looks", ids) as Promise<Look[]>; }
  keepLook(id: string, stamp: string, look: Omit<Look, "id">) { void this.bridge.call("keepLook", id, stamp, look).catch(() => {}); }
  picture(id: string, large = false) { return this.bridge.call("picture", id, large) as Promise<string>; }
  confirmVanished(part: string) { void this.bridge.call("confirmVanished", part); }
  async settle(part: string, who: string | null) { await this.bridge.call("settle", part, who); }
  mayChange(id: string) { return this.bridge.call("mayChange", id) as Promise<boolean>; }
  syncNow() { void this.bridge.call("syncNow"); }
  on(fn: (e: StoreEvent) => void) { this.fns.add(fn); if (this.sync) fn(this.sync); return () => { this.fns.delete(fn); }; }
}
