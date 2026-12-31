import { named } from "../../shared/merge.ts";
import { arrange, justBelow, Lattice, roomFor, ROWS_PER_PAGE, shaped } from "../../shared/lattice.ts";
import { randomId as newId, sha256 } from "../../shared/disk.ts";
import { cleanPath, copyPath, dirOf, freePath } from "../../shared/paths.ts";
import { skims } from "../../shared/skim.ts";
import { copiesIn } from "../../shared/copies.ts";
import type { Changes, Doc, Group, GroupPatch, Lent, Meta, MetaPatch, Place, Version, Where } from "../../shared/types.ts";
import { Reading } from "./reading.ts";
import type { Answer, Left, Look, Others, Part, Store, StoreEvent, SyncState, WallInfo, Written } from "./store.ts";

export class SignInNeeded extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const device = () => {
  const ua = navigator.userAgent;
  const where = /iPad|Macintosh.*Mobile/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "the web";
  return where === "the web" ? where : `the web, on ${where}`;
};

export class WebStore implements Store {
  readonly kind = "web";
  readonly wall: string;
  private docs = new Map<string, Doc>();
  private groups = new Map<string, Group>();
  private name = "";
  private cursor = 0;
  /** Which cloud this is. If it is another one than before, it was emptied or put back from a backup, and what it says now is all there is. */
  private epoch = "";
  private lost = false;
  private listeners = new Set<(e: StoreEvent) => void>();
  /** What the cloud hasn't heard yet. For a document it is the name the cloud has for it. */
  private unsent = { docs: new Map<string, string>(), groups: new Set<string>() };
  private saves = 0;
  private sync: SyncState = { state: "busy", pending: 0, at: 0 };
  private clock = 0;
  private metaTimer = 0;
  private pulling: Promise<void> | null = null;

  constructor(wall: string) {
    this.wall = wall;
    addEventListener("online", () => void this.pull());
    addEventListener("focus", () => void this.pull());
    document.addEventListener("visibilitychange", () => { if (!document.hidden) void this.pull(); }); // a phone that was put away and is taken out again
    addEventListener("beforeunload", (e) => { if (this.saves || this.unsent.docs.size) e.preventDefault(); });
  }

  static async signedIn(): Promise<boolean> { const r = await fetch("/api/session"); if (r.status === 503) throw new Error(((await r.json()) as { error: string }).error); return r.ok; }
  static async signIn(key: string): Promise<void> {
    const r = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
    if (!r.ok) throw new Error(((await r.json()) as { error: string }).error);
  }
  static async signOut(): Promise<void> { await fetch("/api/session", { method: "DELETE" }); }
  static async walls(): Promise<{ id: string; name: string }[]> { const r = await fetch("/api/walls"); if (r.status === 401) throw new SignInNeeded(); return (await r.json()) as { id: string; name: string }[]; }
  static async start(name: string): Promise<string> { const id = newId(); await fetch(`/api/w/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ name }) }); return id; }

  on(fn: (e: StoreEvent) => void) { this.listeners.add(fn); fn({ type: "sync", sync: this.sync }); return () => { this.listeners.delete(fn); }; }
  private emit(e: StoreEvent) { for (const fn of this.listeners) fn(e); }
  private set(s: Partial<SyncState>) { this.sync = { ...this.sync, error: undefined, ...s }; this.emit({ type: "sync", sync: this.sync }); }
  /** The time of a change. `after` is the change it replaces: on a phone whose clock is slow, the new one still counts as newer. */
  private now(after = 0) { return Math.max((this.clock = Math.max(Date.now(), this.clock + 1)), after + 1); }
  /** Folders that are there keep their names, even ones that another system wouldn't take. */
  private known = (dir: string): boolean => this.live().some((d) => d.path.startsWith(`${dir}/`));

  async load(): Promise<WallInfo> {
    await this.pull(true);
    this.listen();
    return { id: this.wall, name: this.name, parts: [this.part()], docs: this.live(), groups: [...this.groups.values()] };
  }

  private live(): Doc[] { return [...this.docs.values()].filter((d) => !d.gone); }
  private part(): Part { return { id: "", name: this.name, kind: "cloud", where: location.host, count: this.live().length, state: "ok", found: 0, read: [0, 0] }; }

  async read(id: string): Promise<{ bytes: Uint8Array; stamp: string }> { const { hash } = this.docs.get(id)!; return { bytes: await this.file(hash), stamp: hash }; }
  // The desktop app leaves what it has read in the cloud. So does this one, for what is written or shown here.
  // Every tab counts its questions, so that a newer one stops the one before it in the cloud too.
  private asker = newId();
  private asked = 0;
  async find(q: string, parts: Left[], stop?: AbortSignal): Promise<Answer[]> {
    const r = await this.call("POST", "/find", { json: { q, parts, by: this.asker, n: ++this.asked }, first: true, stop, ok: [409] });
    if (r.status === 409) throw new DOMException("A newer question took the place of this one.", "AbortError");
    return [(await r.json()) as Answer];
  }
  async looks(ids: string[]): Promise<Look[]> { const out: Look[] = []; for (let i = 0; i < ids.length; i += 1000) out.push(...((await (await this.call("POST", "/looks", { json: ids.slice(i, i + 1000) })).json()) as Look[])); return out; }
  keepLook(id: string, stamp: string, look: Omit<Look, "id">): void { void this.lend([{ id, hash: stamp, ...look, text: "" }]).catch(() => {}); }
  private async lend(list: Lent[]): Promise<void> { await this.call("POST", "/skims", { json: list }); }
  private reading = new Reading();
  private learn(id: string, path: string, bytes: Uint8Array, hash: string): void { if (skims(path, bytes.length)) void this.reading.read(path, bytes.slice()).then(async (s) => { if (s) { await this.lend([{ id, hash, ...s }]); this.emit({ type: "read", ids: [id] }); } }).catch(() => {}); }
  picture(): Promise<string> { return Promise.resolve(""); }
  private async file(hash: string): Promise<Uint8Array> { return new Uint8Array(await (await this.call("GET", `/files/${hash}`)).arrayBuffer()); }

  /** Keeps trying until the cloud has it. The tab warns before closing while anything is still on its way. */
  async write(id: string, bytes: Uint8Array, base: string): Promise<Written> {
    const hash = await sha256(bytes), at = Date.now(); // it may take a while until it gets through
    this.saves++;
    this.set({ state: "busy", pending: this.saves });
    try {
      for (let n = 0; ; n++) {
        const d = this.docs.get(id);
        if (d && !d.gone && d.hash === hash) return { id, stamp: hash };
        if (!d || d.gone || d.hash !== base) return await this.keepCopy(id, bytes, hash);
        try {
          const r = await this.call("PUT", `/docs/${id}?base=${d.rev}&hash=${hash}&at=${at}`, { body: bytes, ok: [409, 410] });
          // The cloud doesn't know this document any more. Once it has been asked what it does know, this is saved as a new one.
          if (r.status === 410) { this.lost = true; await this.pull(); if (this.lost) throw new HttpError(503, "It can't be asked right now."); continue; }
          const row = { ...((await r.json()) as Doc) };
          row.stamp = row.hash;
          this.take([row], []);
          if (r.status === 409) return await this.keepCopy(id, bytes, hash);
          this.learn(id, row.path, bytes, hash);
          return { id, stamp: hash };
        } catch (e) {
          if (e instanceof SignInNeeded || (e instanceof HttpError && e.status < 500 && e.status !== 425)) throw e; // 425: just now it can't take exactly this, but it will in a moment
          this.set({ state: "offline", pending: this.saves, error: "Can't reach the cloud. Keep this tab open: your edits are here and will be saved when it's back." });
          await sleep(Math.min(20_000, 1500 * 2 ** Math.min(n, 4)));
        }
      }
    } finally {
      this.saves--;
      if (!this.saves) this.set({ state: "ok", pending: 0, at: Date.now() });
    }
  }

  private async keepCopy(id: string, bytes: Uint8Array, hash: string): Promise<Written> {
    const d = this.docs.get(id), spot = d && this.groups.has(d.grp) && justBelow(this.live().filter((q) => q.grp === d.grp), id);
    const made = await this.create(copyPath(d?.path ?? "Recovered.docx", "your edits", new Date()), bytes, spot ? { ...spot, rows: d!.rows, fit: d!.fit, min: false, ...shaped(d!) } : null);
    return { id: made.id, stamp: hash, copied: made.path };
  }

  /** `at` is the date the file has where it comes from. */
  async create(path: string, bytes: Uint8Array, place: Place | null, _part?: string, at = Date.now()): Promise<Doc> {
    const live = this.live(), p = freePath(cleanPath(path, this.known), new Set(live.map((d) => d.path.toLowerCase())));
    const id = newId(), hash = await sha256(bytes), groups: Group[] = [];
    if (!place) {
      const mate = live.find((d) => dirOf(d.path) === dirOf(p));
      if (mate) place = { ...roomFor(live.filter((d) => d.grp === mate.grp), mate.grp, [ROWS_PER_PAGE])[0]!, rows: ROWS_PER_PAGE, fit: false, min: false };
      else {
        const l = new Lattice(), plan = arrange([{ id, path: p }], this.name || "Wall", newId), g = plan.groups[0]!;
        for (const q of this.groups.values()) l.setGroup(q);
        for (const d of live) l.setDoc(d);
        const b = l.update().bodies, at = l.openSpot(Math.min(0, ...b.map((q) => q.x)), Math.max(0, ...b.map((q) => q.y + q.h + 2)), g.w, g.h);
        place = plan.places.get(id)!;
        groups.push({ id: g.id, name: g.name, ...at, lt: this.now(), gone: false });
      }
    }
    // The group that gains a window stays put, and its neighbours make room.
    const home = this.groups.get(place.grp);
    if (home) groups.push({ ...home, gone: false, lt: this.now(home.lt) });
    if (groups.length) await this.call("POST", "/meta", { json: { docs: [], groups } });
    const meta: Omit<Meta, "id"> = { path: p, ...place, lt: this.now() };
    const row = (await (await this.call("PUT", `/docs/${id}?base=0&hash=${hash}&at=${Math.floor(at)}`, { body: bytes, headers: { "x-wall-meta": encodeURIComponent(JSON.stringify(meta)) } })).json()) as Doc;
    this.take([{ ...shaped(place), ...row }], groups);
    this.learn(row.id, row.path, bytes, hash);
    return row;
  }

  async patch(docs: MetaPatch[], groups: GroupPatch[]): Promise<void> {
    const ds: Doc[] = [], gs: Group[] = [];
    for (const g of groups) { gs.push({ name: "", x: 0, y: 0, gone: false, ...this.groups.get(g.id), ...g, lt: this.now(this.groups.get(g.id)?.lt) }); this.unsent.groups.add(g.id); }
    const taken = new Set([...this.docs.values()].filter((d) => !d.gone).map((d) => d.path.toLowerCase()));
    for (const m of docs) {
      const d = this.docs.get(m.id);
      if (!d) continue;
      let path = d.path;
      if (m.path && m.path !== d.path) { taken.delete(d.path.toLowerCase()); path = freePath(cleanPath(m.path, this.known), taken); taken.add(path.toLowerCase()); }
      ds.push({ ...d, ...m, shape: d.shape, ...shaped(m), path, lt: this.now(d.lt) }); if (!this.unsent.docs.has(m.id)) this.unsent.docs.set(m.id, d.path);
    }
    for (const g of gs) this.groups.set(g.id, g);
    for (const d of ds) this.docs.set(d.id, d);
    const used = new Set([...this.docs.values()].filter((d) => !d.gone).map((d) => d.grp));
    for (const g of this.groups.values()) if (!g.gone && !used.has(g.id)) { const e = { ...g, gone: true, lt: this.now(g.lt) }; this.groups.set(g.id, e); gs.push(e); this.unsent.groups.add(g.id); }
    this.emit({ type: "rows", docs: ds, groups: gs });
    clearTimeout(this.metaTimer);
    this.metaTimer = window.setTimeout(() => void this.sendMeta(), 250);
  }

  private async sendMeta(): Promise<void> {
    const ids = [...this.unsent.docs.keys()], gids = [...this.unsent.groups];
    if (!ids.length && !gids.length) return;
    try {
      const docs = ids.map((i) => this.docs.get(i)!).map(({ id, path, grp, col, ord, rows, fit, min, lt, shape }): Meta => ({ id, path, grp, col, ord, rows, fit, min, lt, ...shaped({ shape }), was: this.unsent.docs.get(id) })), groups = gids.map((i) => this.groups.get(i)!);
      await this.call("POST", "/meta", { json: { docs, groups } });
      for (const d of docs) { const now = this.docs.get(d.id); if (!now || now.lt === d.lt) this.unsent.docs.delete(d.id); else if (this.unsent.docs.has(d.id)) this.unsent.docs.set(d.id, d.path); }
      for (const g of groups) { const now = this.groups.get(g.id); if (!now || now.lt === g.lt) this.unsent.groups.delete(g.id); }
      if (!this.saves) this.set({ state: "ok", at: Date.now() });
      // Moved again meanwhile.
      if (this.unsent.docs.size || this.unsent.groups.size) { clearTimeout(this.metaTimer); this.metaTimer = window.setTimeout(() => void this.sendMeta(), 250); }
    } catch {
      this.set({ state: "offline", error: "Can't reach the cloud. Moves you make will be saved when it's back." });
      clearTimeout(this.metaTimer);
      this.metaTimer = window.setTimeout(() => void this.sendMeta(), 5000);
    }
  }

  async remove(ids: string[]): Promise<void> {
    for (const id of ids) {
      const d = this.docs.get(id);
      if (!d) continue;
      const row = (await (await this.call("DELETE", `/docs/${id}?base=${d.rev}`, { ok: [409] })).json()) as Doc;
      this.take([row], []);
      if (!row.gone) this.emit({ type: "notice", text: "That document was just edited on another device, so it wasn't removed." });
    }
  }

  /** The computers that keep this wall as well. Nobody has to be asked if one of them has it. */
  async others(ids: string[]): Promise<Others> {
    const w: Where = { docs: [], holders: [] };
    try {
      for (let i = 0; i < ids.length; i += 1000) { const r = await this.call("POST", "/where", { json: { ids: ids.slice(i, i + 1000) } }), one = (await r.json()) as Where; w.docs.push(...one.docs); w.holders = one.holders; }
    } catch (e) { if (e instanceof SignInNeeded) throw e; return { only: [], unsure: ids, on: [] }; }
    const of = copiesIn(w), at = ids.map((id) => of(id));
    return { only: ids.filter((_, i) => !at[i]!.length), unsure: [], on: (at[0] ?? []).filter((n) => at.every((q) => q.includes(n))) };
  }

  /** Their contents are still in the cloud. Each is the same document again, also for the computers that kept it. */
  async putBack(docs: Doc[]): Promise<void> {
    for (const d of docs) {
      const bytes = await this.file(d.hash), r = await this.call("PUT", `/docs/${d.id}?base=${d.rev}&hash=${d.hash}&at=${Math.floor(d.at)}&back=1`, { body: bytes, ok: [409, 410] }), row = r.ok ? ((await r.json()) as Doc) : null;
      if (row && !row.gone) { this.take([row], []); this.learn(row.id, row.path, bytes, d.hash); void this.pull(); continue; }
      await this.create(d.path, await this.file(d.hash), this.groups.has(d.grp) ? { grp: d.grp, col: d.col, ord: d.ord, rows: d.rows, fit: d.fit, min: d.min, ...shaped(d) } : null, undefined, d.at);
    }
  }

  async versions(id: string): Promise<Version[]> { return (await (await this.call("GET", `/docs/${id}/versions`)).json()) as Version[]; }
  readVersion(_id: string, hash: string) { return this.file(hash); }
  syncNow() { void this.pull(); }

  private take(docs: Doc[], groups: Group[]): void {
    const ds = docs.filter((d) => { const m = this.docs.get(d.id), was = this.unsent.docs.get(d.id); return !m || d.rev > m.rev || d.gone !== m.gone || d.lt > m.lt || (was === undefined ? d.lt !== m.lt || d.path !== m.path : d.path !== was); })
      .map((d) => {
        const m = this.docs.get(d.id), was = this.unsent.docs.get(d.id), all = { ...(m ? shaped(m) : {}), ...d }; // an older cloud says nothing about shapes, and that takes none away
        if (!m || was === undefined) return all;
        // What was done here a moment ago stands until the cloud has heard about it. The name and the place are two questions.
        const later = m.lt > d.lt, path = named(was, m.path, d.path, later);
        if (!later && path === d.path) { this.unsent.docs.delete(d.id); return all; }
        this.unsent.docs.set(d.id, d.path);
        return later ? { ...shaped(d), ...d, path, grp: m.grp, col: m.col, ord: m.ord, rows: m.rows, fit: m.fit, min: m.min, lt: m.lt, ...shaped(m) } : { ...all, path, lt: this.now(d.lt) };
      });
    const gs = groups.filter((g) => { const m = this.groups.get(g.id); return !m || g.lt > m.lt || (g.lt !== m.lt && !this.unsent.groups.has(g.id)); });
    for (const g of gs) this.groups.set(g.id, g);
    for (const d of ds) this.docs.set(d.id, d);
    if (ds.length || gs.length) this.emit({ type: "rows", docs: ds, groups: gs });
  }

  private pull(first = false): Promise<void> {
    return (this.pulling ??= (async () => {
      try {
        for (let more = true; more;) {
          if (this.lost) { await this.anew(); break; }
          const c = await this.news(this.cursor, this.epoch);
          if (c.seq < this.cursor || (this.epoch && c.epoch && c.epoch !== this.epoch)) { this.lost = true; continue; }
          this.epoch = c.epoch || this.epoch;
          this.name = c.name;
          this.take(c.docs, c.groups);
          this.cursor = c.seq; more = !!c.more;
        }
        if (!this.saves && !this.unsent.docs.size) this.set({ state: "ok", pending: 0, at: Date.now() });
      } catch (e) {
        if (first || e instanceof SignInNeeded) throw e;
        this.set({ state: "offline", error: "Can't reach the cloud." });
      }
    })().finally(() => { this.pulling = null; }));
  }

  private async news(since: number, epoch: string): Promise<Changes> { const c = (await (await this.call("GET", `/changes?since=${since}&most=5000&epoch=${epoch}`)).json()) as Changes; for (const d of c.docs) d.stamp = d.hash; return c; }
  /** Loads everything again. Only when all of it is here does it take the place of what was shown, so that nothing being saved meanwhile finds an empty wall. */
  private async anew(): Promise<void> {
    const docs = new Map<string, Doc>(), groups = new Map<string, Group>();
    let cursor = 0, epoch = "", name = "";
    for (let more = true; more;) {
      const c = await this.news(cursor, epoch);
      if (c.seq < cursor || (epoch && c.epoch !== epoch)) throw new HttpError(503, "It changed in the middle."); // the next pull starts over
      for (const d of c.docs) docs.set(d.id, d);
      for (const g of c.groups) groups.set(g.id, g);
      cursor = c.seq; epoch = c.epoch ?? ""; name = c.name; more = !!c.more;
    }
    for (const d of this.docs.values()) if (!docs.has(d.id)) docs.set(d.id, { ...d, gone: true });
    for (const g of this.groups.values()) if (!groups.has(g.id)) groups.set(g.id, { ...g, gone: true });
    this.docs = docs; this.groups = groups; this.cursor = cursor; this.epoch = epoch; this.name = name; this.lost = false;
    this.unsent.docs.clear(); this.unsent.groups.clear();
    this.emit({ type: "rows", docs: [...docs.values()], groups: [...groups.values()] });
    this.emit({ type: "notice", tone: "warn", text: "The cloud was emptied or put back from a backup, so this is what it has now. Your computers bring back what they have the next time they sync." });
  }

  private listen(): void {
    const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/w/${this.wall}/ws`);
    let heard = Date.now(), first = true;
    // A phone that slept can hold on to a line that has long been dead.
    const beat = setInterval(() => { if (ws.readyState !== 1) return; if (Date.now() - heard > 100_000) ws.close(); else ws.send("ping"); }, 40_000);
    ws.onmessage = (e) => { heard = Date.now(); if (e.data === "pong") return; const { seq } = JSON.parse(String(e.data)) as { seq: number }; if (first ? seq !== this.cursor : seq > this.cursor) void this.pull(); first = false; };
    ws.onclose = () => { clearInterval(beat); setTimeout(() => { this.listen(); void this.pull(); }, 4000); };
  }

  private async call(method: string, at: string, o: { json?: unknown; body?: Uint8Array; headers?: Record<string, string>; ok?: number[]; /** Someone is waiting for exactly this. */ first?: boolean; stop?: AbortSignal | undefined } = {}): Promise<Response> {
    const r = await fetch(`/api/w/${this.wall}${at}`, {
      method, ...(o.stop ? { signal: o.stop } : {}), ...(o.first ? { priority: "high" as const } : {}),
      headers: { "x-wall-by": encodeURIComponent(device()), ...(o.json ? { "content-type": "application/json" } : {}), ...o.headers },
      body: o.json ? JSON.stringify(o.json) : (o.body as BodyInit | undefined),
    });
    if (r.status === 401) throw new SignInNeeded("Your sign-in has run out.");
    if (!r.ok && !o.ok?.includes(r.status)) throw new HttpError(r.status, await r.json().then((j) => (j as { error?: string }).error ?? r.statusText, () => r.statusText));
    return r;
  }
}
class HttpError extends Error { readonly status: number; constructor(status: number, text: string) { super(text); this.status = status; } }
