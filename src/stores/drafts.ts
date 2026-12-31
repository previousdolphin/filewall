// What someone has written, from the moment it is about to be saved until it has arrived in its document. If the
// app is closed, stops, or never gets a line in between, the words are still here and are offered the next time.
export interface Draft {
  /** The document. */
  id: string;
  wall: string;
  path: string;
  /** The stamp of the contents that the writing started from. */
  base: string;
  at: number;
  bytes: Uint8Array;
}
export interface Drafts { keep(d: Draft): Promise<void>; drop(id: string): Promise<void>; all(): Promise<Draft[]> }

/** In the browser's own database. The desktop app's window has one too, among the app's own files. */
export class IdbDrafts implements Drafts {
  private db: Promise<IDBDatabase> | null = null;
  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open("wall-drafts", 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("drafts", { keyPath: "id" }); };
      r.onsuccess = () => { r.result.onclose = () => { this.db = null; }; ok(r.result); };
      r.onerror = () => no(r.error);
    }).catch((e) => { this.db = null; throw e; }));
  }
  private async change(fn: (s: IDBObjectStore) => void): Promise<void> {
    const db = await this.open();
    return new Promise((ok, no) => { const t = db.transaction("drafts", "readwrite", { durability: "strict" }); fn(t.objectStore("drafts")); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); });
  }
  keep(d: Draft): Promise<void> { return this.change((s) => s.put(d)); }
  drop(id: string): Promise<void> { return this.change((s) => s.delete(id)); }
  async all(): Promise<Draft[]> { const db = await this.open(); return new Promise((ok, no) => { const r = db.transaction("drafts").objectStore("drafts").getAll(); r.onsuccess = () => ok(r.result as Draft[]); r.onerror = () => no(r.error); }); }
}

/** For places without a database, and for tests. */
export class MemoryDrafts implements Drafts {
  private list = new Map<string, Draft>();
  async keep(d: Draft): Promise<void> { this.list.set(d.id, d); }
  async drop(id: string): Promise<void> { this.list.delete(id); }
  async all(): Promise<Draft[]> { return [...this.list.values()]; }
}
export const drafts: Drafts = typeof indexedDB === "undefined" ? new MemoryDrafts() : new IdbDrafts();
