// Keeps a storage and its wall in the cloud the same. Works out what differs; it never merges text.
// If a document changed in both places, both versions are kept, side by side.
import { ask } from "../shared/net.ts";
import { projectOf } from "../shared/bundles.ts";
import { baseOf, cleanPath, isId, isPath } from "../shared/paths.ts";
import { dressed } from "../shared/things.ts";
import type { Changes, Doc, Group, Lent, Meta, Version } from "../shared/types.ts";
import { randomId, sha256 } from "../shared/disk.ts";
import { shaped } from "../shared/lattice.ts";
import { named } from "../shared/merge.ts";
import { inTurn, message, type Place, type Row, soundGroup, soundRow, there } from "../shared/place.ts";

export interface SyncStatus { state: "off" | "ok" | "busy" | "offline" | "refused"; pending: number; at: number; error?: string }

class HttpError extends Error { readonly status: number; readonly body: unknown; constructor(status: number, text: string, body: unknown) { super(text); this.status = status; this.body = body; } }

/** Nothing came back at all. Everything else can wait for the line as well. */
class NoLine extends Error {}
/** The cloud doesn't remember what was agreed with it. */
class Forgotten extends Error {}
/** Whether it is the cloud that can't be used, and not just one document. */
const allOver = (e: unknown) => e instanceof NoLine || e instanceof Forgotten || (e instanceof HttpError && (e.status === 401 || e.status === 503));

const BAD_KEY = "That key doesn't match this cloud.";
/** Whether a name from the cloud is the one this file has. Until version 0.2.1 the cloud changed signs in names that some computers can't take. */
const sameName = (path: string, d: Row): boolean => path === d.path || path === there(d) || path === cleanPath(d.path);
/** What a file from the cloud is called on this computer. */
const nameHere = (path: string): string => (process.platform === "win32" ? cleanPath(path) : path);
const metaOf = (d: Row): Meta => ({ id: d.id, path: there(d), grp: d.grp, col: d.col, ord: d.ord, rows: d.rows, fit: d.fit, min: d.min, lt: d.lt, ...shaped(d), ...(d.cloud ? { was: d.cloud.was ?? there(d) } : {}) });
/** How many documents' news is asked for at once, and how many moves are sent at once. */
const PAGE = 5000, LOT = 1000;

export class Sync {
  status: SyncStatus = { state: "off", pending: 0, at: 0 };
  onStatus: (s: SyncStatus) => void = () => {};
  private place: Place;
  private url: string;
  private key: string;
  private socket: WebSocket | null = null;
  private timer: NodeJS.Timeout | null = null;
  private beat: NodeJS.Timeout | null = null;
  private running: Promise<void> | null = null;
  private again = false;
  private fails = 0;
  private stopped = true;
  private off: () => void = () => {};

  /** What was read from a document here, if it was. */
  private known: (id: string) => { stamp: string; pages: number; look: string; text: string } | undefined;
  /** Read since the cloud last heard about it. */
  private learnt = new Set<string>();
  /** Documents that couldn't be brought in line this time, and why. The others go on without them. */
  private stuck = new Map<string, string>();
  /** The cloud has said which documents nobody has read for it yet. */
  private asked = false;

  constructor(place: Place, url: string, key: string, known: (id: string) => { stamp: string; pages: number; look: string; text: string } | undefined = () => undefined) {
    this.place = place; this.known = known;
    this.url = new URL(url).origin;
    this.key = key;
  }

  static async walls(url: string, key: string): Promise<{ id: string; name: string }[]> {
    const r = await fetch(`${new URL(url).origin}/api/walls`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) });
    if (!r.ok) throw new HttpError(r.status, r.status === 401 ? BAD_KEY : await errorText(r), null);
    if (!r.headers.get("content-type")?.includes("json")) throw new Error("There is something at that address, but it isn't a wall.");
    return (await r.json()) as { id: string; name: string }[];
  }

  async start(): Promise<void> {
    this.stopped = false;
    const f = this.place;
    if (f.link?.url !== this.url) this.afresh();
    this.off = f.on((e) => { if (e.type === "touched") this.kick(900); });
    this.listen();
    await this.go();
  }

  /**
   * A different cloud knows nothing about what the last one had, and neither does one that was emptied or put back from
   * a backup. Everything is compared again then: what is the same agrees without being sent, what differs is kept twice,
   * and what is missing there goes up.
   */
  private afresh(): void {
    const f = this.place;
    f.link = { url: this.url, cursor: 0 };
    f.tombs = []; this.asked = false;
    for (const d of f.docs.values()) if (d.cloud || d.rev) f.set(d, { cloud: undefined, rev: 0 });
    for (const g of f.groups.values()) if (g.cloudLt !== undefined) f.setGroup({ ...g, cloudLt: undefined });
    f.factsChanged();
  }

  stop(): void {
    this.stopped = true;
    this.off();
    if (this.timer) clearTimeout(this.timer);
    if (this.beat) clearInterval(this.beat);
    this.socket?.close();
    this.set({ state: "off", pending: 0 });
  }

  /** Syncs soon. Several calls close together become one. */
  kick(ms = 0): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.go(), ms);
  }

  /** These have just been read, so the cloud can hear what is in them. */
  learned(ids: string[]): void { if (this.stopped) return; const some = this.learnt.size > 0; for (const id of ids) this.learnt.add(id); if (!some && ids.length) this.kick(3000); }

  /** Resolves when everything up to this moment has been exchanged, or has failed. */
  async go(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          await this.exchange().catch((e: unknown) => { if (!(e instanceof Forgotten)) throw e; this.afresh(); this.place.emit({ type: "notice", text: "The cloud was emptied or put back from a backup, so everything is compared with it once more. Nothing here is lost." }); return this.exchange(); });
          const [one, ...more] = this.stuck, large = this.place.live().filter((d) => d.refused === d.stamp);
          if (one) { this.fails++; this.set({ state: "offline", pending: Math.max(this.waiting().length, this.stuck.size), at: Date.now(), error: `${one[0]} couldn't be synced: ${one[1].replace(/\.$/, "")}.${more.length ? ` The same goes for ${more.length} more.` : ""} Everything else is in step, and it is tried again.` }); this.kick(Math.min(60_000, 2000 * 2 ** Math.min(this.fails, 5))); }
          else { this.fails = 0; this.set({ state: "ok", pending: this.waiting().length, at: Date.now(), ...(large.length ? { error: `${baseOf(large[0]!.path)}${large.length > 1 ? ` and ${large.length - 1} more are` : " is"} too large for the cloud, and only on this computer. Everything else is synced.` } : {}) }); }
        }
        catch (e) {
          if (this.stopped) return;
          this.fails++;
          const refused = e instanceof HttpError && (e.status === 401 || e.status === 503);
          this.set({ state: refused ? "refused" : "offline", pending: this.waiting().length, error: refused && (e as HttpError).status === 401 ? BAD_KEY : e instanceof HttpError ? message(e) : "Can't reach the cloud. Changes are safe here and will sync later." });
          this.again = false;
          this.kick(Math.min(60_000, 2000 * 2 ** Math.min(this.fails, 5)));
        }
      } while (this.again && !this.stopped);
      this.place.factsChanged();
    })().finally(() => { this.running = null; });
    return this.running;
  }

  /** Documents whose contents the cloud hasn't seen. Ones that are still in someone else's cloud can wait. */
  private waiting(): Row[] { return this.place.live().filter((d) => !d.lost && !d.away && d.stamp !== d.cloud?.stamp && d.stamp !== d.refused); }

  private async exchange(): Promise<void> {
    const f = this.place;
    this.stuck.clear();
    if (f.link!.cursor === 0) await this.call("PUT", "", { json: { name: f.name } });
    if (this.waiting().length || f.tombs.length) this.set({ state: "busy", pending: this.waiting().length });
    await this.pull();

    // Names, places and groups go first, so a new document always has a group to land in.
    const used = new Set(f.live().map((d) => d.grp)), groups = [...f.groups.values()].filter((g) => g.lt > (g.cloudLt ?? -1) && (used.has(g.id) || g.cloudLt !== undefined)), metas = f.live().filter((d) => d.cloud && d.lt > d.cloud.lt);
    // In lots, so that rearranging a very large wall doesn't have to arrive all at once or not at all.
    for (let g = 0, m = 0; g < groups.length || m < metas.length; ) {
      const some = groups.slice(g, g + LOT), sent = g + LOT < groups.length ? [] : metas.slice(m, m + LOT).map(metaOf);
      g += some.length; m += sent.length;
      await this.call("POST", "/meta", { json: { docs: sent, groups: some.map(({ cloudLt: _, hold: _h, ...q }) => q) } });
      for (const g of some) { const now = f.groups.get(g.id); if (now) f.setGroup({ ...now, cloudLt: Math.max(now.cloudLt ?? 0, g.lt) }); }
      for (const m of sent) { const d = f.docs.get(m.id); if (d?.cloud) { const { was: _, ...rest } = d.cloud; f.set(d, { cloud: { ...rest, lt: Math.max(rest.lt, m.lt), ...(there(d) === m.path ? {} : { was: m.path }) } }); } }
    }

    for (const t of [...f.tombs]) {
      const r = await this.call("DELETE", `/docs/${t.id}?base=${t.rev}`, { ok: [404, 409] });
      f.tombs = f.tombs.filter((q) => q !== t);
      // Someone edited it after we last saw it. Their edit outlives our delete.
      if (r.status === 409) await this.land((await r.json()) as Doc);
    }

    const queue = this.waiting();
    let left = queue.length, sick = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let d = queue.shift(); d && sick < 20 && !this.stopped; d = queue.shift()) {
        // One file the cloud can't take must not hold up all the others.
        try { await this.push(d); sick = 0; } catch (e) { if (allOver(e)) throw e; this.stuck.set(baseOf(d.path), message(e)); sick++; }
        this.set({ state: "busy", pending: --left });
      }
    }));
    await this.lend();
  }

  /** Hands on the words and the rough pictures, so that Find works in the web app without fetching every file. */
  private async lend(): Promise<void> {
    const ids = new Set(this.learnt);
    this.learnt.clear();
    if (!this.asked) { for (const id of (await (await this.call("GET", "/skims")).json()) as string[]) ids.add(id); this.asked = true; }
    let list: Lent[] = [], size = 0;
    const send = async () => { if (list.length) { const now = list; list = []; size = 0; await this.call("POST", "/skims", { json: now, wait: 60_000 }); } };
    for (const id of ids) {
      const d = this.place.docs.get(id), k = d?.cloud && d.stamp === d.cloud.stamp ? this.known(id) : undefined;
      if (!d?.cloud || k?.stamp !== d.stamp) continue;
      list.push({ id, hash: d.cloud.hash, pages: k.pages, look: k.look, text: k.text });
      size += k.text.length + k.look.length;
      if (size > 700_000 || list.length >= 200) await send();
    }
    await send();
  }

  private async pull(): Promise<void> {
    const f = this.place;
    // What couldn't land the last time is tried again, once.
    for (let more = true, held = f.link!.held ?? []; more && !this.stopped; held = []) {
      const c = (await (await this.call("GET", `/changes?since=${f.link!.cursor}&most=${PAGE}&epoch=${f.link!.epoch ?? ""}`)).json()) as Changes, touched = new Set<string>(), link = f.link!;
      if (c.seq < link.cursor || (c.epoch && link.epoch && c.epoch !== link.epoch)) throw new Forgotten();
      if (c.epoch) link.epoch = c.epoch;
      for (const g of c.groups) this.takeGroup(g, touched);
      // Fetch several files at once, but let them land one at a time.
      const all = [...new Map([...held, ...c.docs].map((r) => [r.id, r])).values()], moves = (r: Doc) => { const d = f.docs.get(r.id); return !r.gone && !!d && nameHere(r.path) !== d.path; }, byId = new Map(all.map((r) => [r.id, r])), queue = all.filter((r) => !moves(r));
      // New names go one after the other, so that each finds the one it wants free.
      for (const m of inTurn(all.filter(moves).map((r) => ({ id: r.id, path: nameHere(r.path) })), (id) => f.docs.get(id)?.path)) await this.land(byId.get(m.id)!);
      let next = 0;
      await Promise.all(Array.from({ length: 4 }, async () => { while (next < queue.length) await this.land(queue[next++]!); }));
      if (touched.size) await f.run(async () => f.publish([], touched));
      // Only now has everything up to here been heard. If the app ends before this, it asks again.
      f.link!.cursor = c.seq; more = !!c.more;
      f.factsChanged();
    }
  }

  /** Takes one row, or keeps it for later if this computer can't follow it right now, for example because a folder can't be written to. */
  private async land(row: Doc): Promise<void> {
    const link = this.place.link!, off = () => { if (link.held?.some((r) => r.id === row.id)) { link.held = link.held.filter((r) => r.id !== row.id); this.place.factsChanged(); } };
    try { await this.take(row); off(); }
    catch (e) { if (allOver(e)) throw e; off(); link.held = [...(link.held ?? []), row]; this.stuck.set(baseOf(row.path), message(e)); this.place.factsChanged(); }
  }

  private takeGroup(sent: Group, touched: Set<string>): void {
    if (!isId(sent.id)) return;
    const g = soundGroup(sent), mine = this.place.groups.get(g.id);
    // If the cloud has heard everything from here, it is right, even if its time is earlier: it doesn't believe clocks that run ahead.
    if (!mine || g.lt > mine.lt || (g.lt !== mine.lt && mine.lt <= (mine.cloudLt ?? -1))) { this.place.setGroup({ ...(mine ? dressed(mine) : {}), ...g, cloudLt: g.lt }); touched.add(g.id); }
    else this.place.setGroup({ ...mine, cloudLt: Math.max(mine.cloudLt ?? 0, g.lt) });
  }

  /** Brings one document in line with the cloud's row. */
  private async take(sent: Doc): Promise<void> {
    if (!isId(sent.id) || !isPath(sent.path)) return; // no wall writes such a row
    const row = soundRow(sent), f = this.place, agreed = { rev: row.rev, hash: row.hash, lt: row.lt };
    const known = f.docs.get(row.id);
    // Most of the news is about what this computer sent itself.
    if (known?.cloud && !row.gone && row.rev === known.cloud.rev && row.hash === known.cloud.hash && row.lt === known.cloud.lt && row.lt === known.lt && !known.cloud.was && row.path === there(known)) return;
    if (!known) {
      const tomb = f.tombs.find((t) => t.id === row.id);
      // The texts of a Scrivener project come with the project, not one by one.
      if (row.gone || (tomb && tomb.rev >= row.rev) || projectOf(row.path)) return;
      const bytes = await this.fetchFile(row.hash);
      await f.run(async () => {
        if (f.docs.has(row.id)) return;
        f.tombs = f.tombs.filter((t) => t.id !== row.id);
        const as = nameHere(row.path); await f.makeWay(as, row.id); const d = await f.addFromCloudNow(row, bytes, as);
        f.set(d, { cloud: { ...agreed, stamp: d.stamp, ...(as !== row.path && d.path === as ? { name: [row.path, as] } : {}) } });
        f.publish([d.id]);
      });
      return;
    }
    if (row.gone) {
      await f.run(async () => {
        const d = f.docs.get(row.id);
        if (!d) return;
        if (await f.agreesNow(d)) { await f.discard(d); f.set(d, { cloud: undefined }); f.forget(d); f.publish([]); return; }
        // Deleted elsewhere, but edited here. The edit wins and goes up as a new document.
        const { cloud: known, ...rest } = d, id = randomId();
        f.set(d, { cloud: undefined }); f.forget(d);
        f.add({ ...rest, id, rev: 0, lt: f.now() });
        f.publish([id]);
        if (known) f.emit({ type: "notice", text: `${baseOf(d.path)} was deleted on another device, but you had edited it here, so it stays.` });
      });
      return;
    }
    // Without anything agreed: if the cloud has what this document was here once, the one here came after it, and goes up.
    const here = known.cloud ? "" : known.hash || (await this.hashHere(known)), unlike = !!here && row.hash !== here, older = unlike && (await f.versions(known.id).then((all) => all.some((v) => v.hash === row.hash), () => false));
    // Or the other way round: what is here is an earlier version there, so nothing is lost if the later one takes its place.
    const safe = unlike && !older && ((await (await this.call("GET", `/docs/${row.id}/versions`)).json()) as Version[]).some((v) => v.hash === here) ? here : "";
    const bytes = !older && row.hash !== known.cloud?.hash && row.hash !== (known.hash || (await this.hashHere(known))) ? await this.fetchFile(row.hash) : null;
    await f.run(async () => {
      const d = f.docs.get(row.id);
      if (!d) return;
      let changed = false;
      if (bytes) {
        if (!(await f.replaceNow(d, bytes, row, safe))) {
          const copy = await f.keepCopyNow(d);
          await f.overwriteNow(d, bytes, row);
          f.emit({ type: "notice", tone: "warn", text: `${baseOf(d.path)} was changed here and on ${row.by}. Both are on the wall: this computer's version is now ${baseOf(copy.path)}.` });
        }
        changed = true;
      }
      let wrong: unknown = null, name = d.cloud?.name;
      const heard = d.cloud?.lt ?? 0, lt = d.lt, was = d.cloud?.was, mine = there(d), later = row.lt > lt || (!!d.cloud && lt <= heard && row.lt !== lt);
      // The name and the place are two questions: somebody may have moved the window here while somebody else gave the file a new name there.
      if (sameName(row.path, d)) name = row.path === d.path ? undefined : [row.path, d.path];
      else if (named(d.cloud && (was ?? mine), mine, row.path, !later) === row.path) {
        const as = nameHere(row.path);
        try { await f.makeWay(as, row.id); await f.moveFile(d, as, true); changed = true; } catch (e) { wrong = e; }
        if (d.path === as) name = as === row.path ? undefined : [row.path, as];
      }
      if (later) { f.set(d, { grp: row.grp, col: row.col, ord: row.ord, rows: row.rows, fit: row.fit, min: row.min, ...shaped(row) }); changed = true; }
      const cloud = { ...agreed, lt: wrong ? heard : row.lt, stamp: d.cloud?.hash === row.hash ? d.cloud.stamp : d.hash === row.hash ? d.stamp : "", ...(name ? { name } : {}) }, agree = there({ ...d, cloud }) === row.path;
      // If the name here is another one, the cloud has to hear about it, and that takes a later time than its own.
      f.set(d, { rev: row.rev, lt: wrong ? lt : agree ? Math.max(row.lt, later ? 0 : lt) : f.now(Math.max(row.lt, lt)), cloud: { ...cloud, ...(wrong ? (was ? { was } : {}) : agree ? {} : { was: row.path }) } });
      if (changed) f.publish([d.id]);
      if (wrong) throw wrong;
    });
  }

  private async push(d: Row): Promise<void> {
    const f = this.place;
    if (!f.docs.has(d.id)) return;
    const got = await f.read(d.id).catch(() => null);
    if (!got) return; // moved or deleted a moment ago; the next scan will say which
    const { bytes, stamp } = got, hash = await sha256(bytes), meta = metaOf(d);
    // Only its date changed.
    if (d.cloud && hash === d.cloud.hash) { f.set(d, { cloud: { ...d.cloud, stamp } }); return; }
    const r = await this.call("PUT", `/docs/${d.id}?base=${d.cloud?.rev ?? 0}&hash=${hash}&at=${Math.floor(d.at)}`, {
      body: bytes, ok: [409, 410, 413], headers: d.cloud?.rev ? {} : { "x-wall-meta": encodeURIComponent(JSON.stringify(meta)) },
    });
    if (r.status === 413) { f.emit({ type: "notice", tone: "warn", text: `${baseOf(d.path)} stays on this computer: ${await errorText(r)}` }); f.set(d, { refused: stamp }); return; }
    if (r.status === 410) throw new Forgotten();
    const row = (await r.json()) as Doc;
    if (r.status === 409) return this.land(row);
    await f.run(async () => {
      const now = f.docs.get(d.id);
      if (!now) return;
      f.set(now, { rev: row.rev, cloud: { rev: row.rev, hash: row.hash, lt: now.cloud?.lt ?? meta.lt, stamp, ...(now.cloud?.name ? { name: now.cloud.name } : {}), ...(now.cloud ? (now.cloud.was ? { was: now.cloud.was } : {}) : there(now) !== meta.path ? { was: meta.path } : {}) } });
      this.learnt.add(d.id);
    });
  }

  private async hashHere(d: Row): Promise<string> { return d.away ? "" : this.place.read(d.id).then(({ bytes }) => sha256(bytes), () => ""); }

  private async fetchFile(hash: string): Promise<Uint8Array> {
    // Large files may take their time on a slow line, as long as something keeps coming.
    const r = await ask(() => [`${this.url}/api/w/${this.place.id}/files/${hash}`, { headers: { authorization: `Bearer ${this.key}` } }], { tries: 2 }).catch((e) => { throw new NoLine(message(e)); });
    if (!r.ok) throw new HttpError(r.status, await errorText(r), null);
    const bytes = new Uint8Array(await r.arrayBuffer().catch((e) => { throw new NoLine(message(e)); }));
    if ((await sha256(bytes)) !== hash) throw new Error("A download arrived damaged.");
    return bytes;
  }

  private async call(method: string, at: string, o: { json?: unknown; body?: Uint8Array; headers?: Record<string, string>; ok?: number[]; wait?: number } = {}): Promise<Response> {
    const r = await fetch(`${this.url}/api/w/${this.place.id}${at}`, {
      method,
      headers: { authorization: `Bearer ${this.key}`, "x-wall-by": encodeURIComponent(this.place.device), ...(o.json ? { "content-type": "application/json" } : {}), ...o.headers },
      body: o.json ? JSON.stringify(o.json) : (o.body as BodyInit | undefined),
      signal: AbortSignal.timeout(Math.round(o.wait ?? (o.body ? 120_000 + o.body.length / 25 : 30_000))),
    }).catch((e) => { throw new NoLine(message(e)); });
    if (!r.ok && !o.ok?.includes(r.status)) throw new HttpError(r.status, await errorText(r), null);
    return r;
  }

  /** The cloud rings when something changes. If the line drops, the slow check still catches up. */
  private listen(): void {
    if (this.stopped) return;
    let alive = true, first = true;
    try {
      const ws = new WebSocket(`${this.url.replace(/^http/, "ws")}/api/w/${this.place.id}/ws`, { headers: { authorization: `Bearer ${this.key}` } } as unknown as string[]);
      this.socket = ws;
      ws.onmessage = (e) => {
        alive = true;
        if (e.data === "pong") return;
        // The first thing it says is where it is now. If that is before what was heard already, it has forgotten something.
        const { seq } = JSON.parse(String(e.data)) as { seq: number }, cursor = this.place.link?.cursor ?? 0;
        if (first ? seq !== cursor : seq > cursor) this.kick(50);
        first = false;
      };
      ws.onclose = () => { if (this.socket === ws && !this.stopped) setTimeout(() => this.listen(), 5000); };
      ws.onerror = () => {};
    } catch { setTimeout(() => this.listen(), 15_000); }
    if (this.beat) clearInterval(this.beat);
    this.beat = setInterval(() => {
      if (!alive) { this.socket?.close(); alive = true; this.kick(); return; }
      if (this.socket?.readyState === 1) { alive = false; this.socket.send("ping"); }
      this.kick();
    }, 45_000);
  }

  private set(s: Partial<SyncStatus>): void {
    this.status = { ...this.status, error: undefined, ...s };
    this.onStatus(this.status);
  }
}

async function errorText(r: Response): Promise<string> {
  try { return ((await r.json()) as { error?: string }).error ?? r.statusText; } catch { return r.statusText || `HTTP ${r.status}`; }
}
