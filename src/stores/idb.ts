// What the browser remembers about a storage between visits. The same things the desktop app keeps in its database.
import { type Answer, lookThrough, parse, type Left, Stopped, Tally } from "../../shared/find.ts";
import type { Facts, GroupRow, Keeper, Row } from "../../shared/place.ts";
import type { Skim } from "../../shared/skim.ts";
import type { SkimKeeper } from "../../shared/skimmer.ts";
import type { Look } from "./store.ts";

interface Read { id: string; stamp: string; how: number; pages: number; look: string }
/** Texts up to this much in all are kept at hand, so that Find answers at once. */
const AT_HAND = 160_000_000;

export class IdbKeeper implements Keeper, SkimKeeper {
  private db: IDBDatabase;
  private texts: Map<string, string> | null = null;
  private size = 0;
  private constructor(db: IDBDatabase) { this.db = db; }
  static open(name: string): Promise<IdbKeeper> {
    return new Promise((ok, no) => {
      const r = indexedDB.open(`wall-storage-${name}`, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore("facts"); for (const n of ["docs", "groups", "reads", "texts"]) r.result.createObjectStore(n, { keyPath: "id" }); };
      r.onsuccess = () => ok(new IdbKeeper(r.result)); r.onerror = () => no(r.error); r.onblocked = () => no(new Error("This storage is open in another tab."));
    });
  }
  private all<T>(store: string): Promise<T[]> { return new Promise((ok, no) => { const r = this.db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result as T[]); r.onerror = () => no(r.error); }); }
  private change(stores: string[], fn: (t: IDBTransaction) => void): Promise<void> { return new Promise((ok, no) => { const t = this.db.transaction(stores, "readwrite", { durability: "relaxed" }); fn(t); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error); }); }

  async load(): Promise<{ facts: Facts; docs: Row[]; groups: GroupRow[] } | null> {
    const facts = await new Promise<Facts | undefined>((ok) => { const r = this.db.transaction("facts").objectStore("facts").get("place"); r.onsuccess = () => ok(r.result as Facts); r.onerror = () => ok(undefined); });
    if (!facts) return null;
    const [docs, groups] = await Promise.all([this.all<Row>("docs"), this.all<GroupRow>("groups")]);
    return { facts, docs, groups };
  }
  async save({ facts, docs, gone, groups }: { facts?: Facts; docs: Row[]; gone: string[]; groups: GroupRow[] }): Promise<void> {
    await this.change(["facts", "docs", "groups", "reads", "texts"], (t) => {
      if (facts) t.objectStore("facts").put(facts, "place");
      for (const d of docs) t.objectStore("docs").put(d);
      for (const g of groups) t.objectStore("groups").put(g);
      for (const id of gone) for (const s of ["docs", "reads", "texts"]) t.objectStore(s).delete(id);
    });
    for (const id of gone) this.texts?.delete(id);
  }
  close(): void { this.db.close(); }

  async skimmed(how: number): Promise<Map<string, string>> { return new Map((await this.all<Read>("reads")).filter((r) => r.how === how).map((r) => [r.id, r.stamp])); }
  async keepSkims(list: { id: string; stamp: string; skim: Skim }[], how: number): Promise<void> {
    await this.change(["reads", "texts"], (t) => { for (const { id, stamp, skim } of list) { t.objectStore("reads").put({ id, stamp, how, pages: skim.pages, look: skim.look } satisfies Read); if (skim.text) t.objectStore("texts").put({ id, text: skim.text }); else t.objectStore("texts").delete(id); } });
    if (this.texts) for (const { id, skim } of list) if (skim.text) this.texts.set(id, skim.text); else this.texts.delete(id);
  }
  looks(ids: string[]): Promise<Look[]> {
    return new Promise((ok) => { const t = this.db.transaction("reads"), out: Look[] = []; for (const id of ids) { const r = t.objectStore("reads").get(id); r.onsuccess = () => { const v = r.result as Read | undefined; if (v) out.push({ id, pages: v.pages, look: v.look }); }; } t.oncomplete = () => ok(out); t.onerror = () => ok(out); });
  }
  async find(q: string, parts: Left[] = [], stop?: AbortSignal): Promise<Answer> {
    this.texts ??= await this.atHand();
    if (this.texts) return lookThrough(q, parts, this.texts, { stop: () => !!stop?.aborted });
    // Too much to keep at hand. One after the other then, as they come from the disk.
    const t = new Tally(parse(q), parts);
    await this.each((id, text) => { t.take(id, text); return !stop?.aborted; });
    if (stop?.aborted) throw new Stopped();
    return t.done();
  }
  /** Goes through all texts, for as long as `fn` says to go on. */
  private each(fn: (id: string, text: string) => boolean): Promise<void> {
    return new Promise((ok, no) => { const r = this.db.transaction("texts").objectStore("texts").openCursor(); r.onsuccess = () => { const c = r.result, v = c?.value as { id: string; text: string } | undefined; if (!c || !v || !fn(v.id, v.text)) { ok(); return; } c.continue(); }; r.onerror = () => no(r.error); });
  }
  private async atHand(): Promise<Map<string, string> | null> {
    if (this.size >= AT_HAND) return null;
    const kept = new Map<string, string>(); this.size = 0;
    await this.each((id, text) => { this.size += text.length; kept.set(id, text); return this.size < AT_HAND; });
    return this.size < AT_HAND ? kept : null;
  }
}
