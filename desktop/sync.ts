// Keeps a storage and its wall in the cloud the same. Works out what differs; it never merges text.
// If a document changed in both places, both versions are kept, side by side.
// What is written travels, and what is deleted doesn't: a file that is deleted here stays in the cloud, and one that is
// deleted there stays here. Each of the two is let go of by itself, and before the last copy goes, somebody is asked.
import { ask } from "../shared/net.ts";
import { projectOf } from "../shared/bundles.ts";
import { baseOf, cleanPath, dirOf, isId, isPath } from "../shared/paths.ts";
import { dressed } from "../shared/things.ts";
import { copiesIn, type Others } from "../shared/copies.ts";
import type { Changes, Doc, Group, Holding, Lent, Meta, Version, Where } from "../shared/types.ts";
import { randomId, sha256 } from "../shared/disk.ts";
import { shaped } from "../shared/lattice.ts";
import { named } from "../shared/merge.ts";
import { inTurn, message, Missing, type Place, Unseen, type Row, soundGroup, soundRow, there } from "../shared/place.ts";

export interface SyncStatus { state: "off" | "ok" | "busy" | "offline" | "refused"; pending: number; at: number; error?: string }

class HttpError extends Error { readonly status: number; readonly body: unknown; constructor(status: number, text: string, body: unknown) { super(text); this.status = status; this.body = body; } }

/** Nothing came back at all. Everything else can wait for the line as well. */
class NoLine extends Error {}
/** For what somebody has just clicked: says that it was the line, and not in the words of a program. */
const plainly = async <T>(job: () => Promise<T>): Promise<T> => { try { return await job(); } catch (e) { throw e instanceof NoLine ? new Error("the cloud can't be reached right now") : e; } };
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
/** How long somebody who is about to delete something waits for the cloud, and how often it hears that this computer is still there. */
const PATIENCE = 8000, HALF_A_DAY = 43_200_000;
const some = (names: string[]): string => `${names[0]}${names.length > 1 ? ` and ${(names.length - 1).toLocaleString()} more` : ""}`, were = (names: string[]) => (names.length > 1 ? "were" : "was");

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
  /** What the cloud was told last about the copies on this computer. */
  private told: { as: string; says: Set<string>; beside: string; sum: string; seq: number; at: number } | null = null;
  private telling: Promise<void> = Promise.resolve();
  /** Everything an older cloud has, for questions about single documents, which it doesn't know. */
  private whole: Promise<Map<string, Doc>> | null = null;
  /** A cloud from before version 0.3.1, which can't be asked about copies. */
  private older = false;
  /** Deleted here before, and now in the cloud as well. */
  private both: string[] = [];
  /** On their way back from the cloud, because somebody asked for them. */
  private wanted = new Set<string>();
  /** Being deleted in the cloud from here, so that is no news. */
  private ending = new Set<string>();
  /** Ends whatever is on its way when the syncing stops. */
  private line = new AbortController();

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
    this.stopped = false; this.line = new AbortController();
    const f = this.place, long = Date.now() - 32 * 86_400_000;
    for (const [id, p] of Object.entries(f.link?.parted ?? {})) if (!(p.at > long)) delete f.link!.parted![id];
    if (!f.link) this.afresh();
    f.follows = () => (this.stopped ? "off" : this.status.state === "ok" || this.status.state === "busy" ? "sure" : "unsure");
    this.off = f.on((e) => { if (e.type === "touched") this.kick(900); });
    this.listen();
    await this.go();
  }

  private moving: Promise<void> | null = null;
  /** Before anything is asked at another address than the last time. It can be the same cloud under a new name, and then nothing has changed. */
  private arrive(): Promise<void> { return this.place.link!.url === this.url ? Promise.resolve() : (this.moving ??= this.moveIn().finally(() => { this.moving = null; })); }
  private async moveIn(): Promise<void> {
    const f = this.place, was = f.link!, { epoch = "" } = await this.news(was.cursor, 1);
    if (epoch && epoch === was.epoch) { was.url = this.url; f.factsChanged(); return; }
    const only = f.missed.map((d) => baseOf(d.path)), gone = [...f.missed.map((d) => d.id), ...Object.entries(was.parted ?? {}).filter(([, p]) => p.only === undefined).map(([id]) => id)];
    for (const id of [...f.apart.keys()]) f.dropApart(id);
    for (const d of f.docs.values()) if (d.alone) f.set(d, { alone: undefined, had: undefined });
    if (only.length) f.emit({ type: "notice", tone: "warn", text: `${some(only)} ${only.length > 1 ? "are" : "is"} only in the cloud you used before, at ${was.url.replace(/^https?:\/\//, "")}, and not on this computer.` });
    // Somebody may go back to the old one. What was deleted here while it was in use doesn't come down from there again.
    const before = Object.fromEntries(Object.entries({ ...was.before, ...(was.epoch && gone.length ? { [was.epoch]: gone } : {}) }).slice(-5)), at = Date.now();
    this.afresh();
    f.link!.before = before; f.link!.parted = Object.fromEntries((before[epoch] ?? []).map((id) => [id, { at }]));
    f.factsChanged();
  }
  /** What is new in the cloud since then. */
  private async news(since: number, most = 0, wait = 30_000, epoch = ""): Promise<Changes> { return (await (await this.call("GET", `/changes?since=${since}${most ? `&most=${most}` : ""}&copies=1${epoch ? `&epoch=${epoch}` : ""}`, { wait })).json()) as Changes; }

  /**
   * A different cloud knows nothing about what the last one had, and neither does one that was emptied or put back from
   * a backup. Everything is compared again then: what is the same agrees without being sent, what differs is kept twice,
   * and what is missing there goes up.
   */
  private afresh(): void {
    const f = this.place, was = f.link, nothing = { rev: 0, hash: "", lt: 0, stamp: "" };
    f.link = { url: this.url, cursor: 0, ...(f.apart.size ? { check: true } : {}), ...(was?.url === this.url ? { as: was.as, parted: was.parted, before: was.before, left: was.left } : {}) };
    f.tombs = []; this.asked = false; this.told = null;
    for (const d of f.docs.values()) if (d.cloud || d.rev || d.had) f.set(d, { cloud: d.cloud && d.lost ? { ...nothing } : undefined, had: d.cloud?.rev ? { rev: 0, hash: d.cloud.hash, stamp: d.cloud.stamp } : d.had && { ...d.had, rev: 0 }, rev: 0 }); // one that is missing right now may have been deleted
    for (const d of [...f.apart.values()]) f.keepApart({ ...d, rev: 0, cloud: { ...nothing } });
    for (const g of f.groups.values()) if (g.cloudLt !== undefined) f.setGroup({ ...g, cloudLt: undefined });
    f.factsChanged();
  }

  /** Resolves when nothing of it is running any more. */
  stop(): Promise<void> {
    this.stopped = true;
    this.line.abort();
    this.off();
    if (this.timer) clearTimeout(this.timer);
    if (this.beat) clearInterval(this.beat);
    this.socket?.close();
    this.set({ state: "off", pending: 0 });
    return Promise.all([this.running, this.telling]).then(() => {}, () => {});
  }
  /** Stops for good, and tells the cloud that the copies here don't count any more. False if it can't be told. */
  async leave(): Promise<boolean> {
    await this.stop();
    if (this.older || this.status.state === "refused") return true;
    this.line = new AbortController();
    try { await this.call("POST", "/holds", { json: { id: this.place.deviceId, name: this.place.device, seq: 0, sum: "-", leaves: true } satisfies Holding, ok: [404], wait: PATIENCE }); return true; } catch { return false; }
  }
  /** One step on the files. It doesn't begin any more once the syncing has stopped, because the next one may have started. */
  private step<T>(job: () => Promise<T>): Promise<T> { return this.place.run(() => { if (this.stopped) throw new NoLine("stopped"); return job(); }); }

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
          await this.exchange().catch((e: unknown) => { if (!(e instanceof Forgotten)) throw e; this.afresh(); this.place.emit({ type: "notice", text: "The cloud was emptied or put back from a backup, so everything is compared with it once more. Nothing on this computer is lost." }); return this.exchange(); });
          if (this.stopped) return;
          const [one, ...more] = this.stuck, large = this.place.live().filter((d) => d.refused === d.stamp), alone = this.place.live().filter((d) => d.alone).map((d) => baseOf(d.path));
          if (one) { this.fails++; this.set({ state: "offline", pending: Math.max(this.waiting().length, this.stuck.size), at: Date.now(), error: `${one[0]} couldn't be synced: ${one[1].replace(/\.$/, "")}.${more.length ? ` The same goes for ${more.length} more.` : ""} Everything else is in step, and it is tried again.` }); this.kick(Math.min(60_000, 2000 * 2 ** Math.min(this.fails, 5))); }
          else { this.fails = 0; this.set({ state: "ok", pending: this.waiting().length, at: Date.now(), ...(large.length || alone.length ? { error: `${large.length ? `${some(large.map((d) => baseOf(d.path)))} ${large.length > 1 ? "are" : "is"} too large for the cloud. ` : ""}${alone.length ? `${some(alone)} ${alone.length > 1 ? "aren't" : "isn't"} in the cloud any more, and ${alone.length > 1 ? "stay" : "stays"} on this computer. ` : ""}Everything else is in the cloud.` } : {}) }); }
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
  private waiting(): Row[] { return this.place.live().filter((d) => !d.lost && !d.away && !d.alone && d.stamp !== d.cloud?.stamp && d.stamp !== d.refused); }

  private async exchange(): Promise<void> {
    const f = this.place;
    this.stuck.clear(); this.whole = null;
    await this.arrive();
    if (f.link!.cursor === 0) await this.call("PUT", "", { json: { name: f.name } });
    if (this.waiting().length) this.set({ state: "busy", pending: this.waiting().length });
    if (f.tombs.length) await this.fromBefore();
    await this.pull();

    // Names, places and groups go first, so a new document always has a group to land in.
    const used = new Set(f.live().map((d) => d.grp)), groups = [...f.groups.values()].filter((g) => g.lt > (g.cloudLt ?? -1) && (used.has(g.id) || g.cloudLt !== undefined)), metas = f.live().filter((d) => d.cloud?.rev && d.lt > d.cloud.lt);
    // In lots, so that rearranging a very large wall doesn't have to arrive all at once or not at all.
    for (let g = 0, m = 0; g < groups.length || m < metas.length; ) {
      const some = groups.slice(g, g + LOT), sent = g + LOT < groups.length ? [] : metas.slice(m, m + LOT).map(metaOf);
      g += some.length; m += sent.length;
      await this.call("POST", "/meta", { json: { docs: sent, groups: some.map(({ cloudLt: _, hold: _h, ...q }) => q) } });
      for (const g of some) { const now = f.groups.get(g.id); if (now) f.setGroup({ ...now, cloudLt: Math.max(now.cloudLt ?? 0, g.lt) }); }
      for (const m of sent) { const d = f.docs.get(m.id); if (d?.cloud) { const { was: _, ...rest } = d.cloud; f.set(d, { cloud: { ...rest, lt: Math.max(rest.lt, m.lt), ...(there(d) === m.path ? {} : { was: m.path }) } }); } }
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
    await this.tellCopies();
  }

  /** Until version 0.3.0 a delete went on to the cloud. The ones it hasn't heard of any more are only deleted here now. */
  private async fromBefore(): Promise<void> {
    const f = this.place;
    for (const t of f.tombs) {
      const row = f.docs.has(t.id) ? null : await this.one(t.id);
      if (row?.gone) f.part(t.id);
      if (row && !row.gone && isPath(row.path)) this.note(soundRow(row), { rev: t.rev, hash: t.rev === row.rev ? row.hash : "" });
    }
    f.tombs = []; f.factsChanged();
  }
  private async one(id: string): Promise<Doc | null> {
    const r = await this.call("GET", `/docs/${id}`, { ok: [404] });
    if (r.ok) return (await r.json()) as Doc;
    if ((await errorText(r)) !== "Not found.") return null;
    // A cloud from before version 0.3.1 can't be asked about one document, only about all of them.
    this.whole ??= this.news(0, 0, 60_000).then((all) => new Map(all.docs.map((d) => [d.id, d])));
    return (await this.whole.catch((e) => { this.whole = null; throw e; })).get(id) ?? null;
  }

  /** Which files are on this computer. Without it the cloud couldn't say that a copy is the last one. */
  private tellCopies(): Promise<void> { const last = this.telling.catch(() => {}).then(() => this.tellNow()); this.telling = last.catch(() => {}); return last; }
  private async tellNow(): Promise<void> {
    const f = this.place, link = f.link;
    // While the folder can't be reached, nobody knows whether its files are still there. The cloud goes by when that was last certain.
    if (this.older || this.stopped || f.away || !link || link.url !== this.url) return;
    // What isn't here, or not the way it is there. Files that have vanished from the folder don't count, even if nobody has said yet whether they should leave the wall.
    const says = new Set([...f.apart.keys(), ...(link.held ?? []).filter((r) => !r.gone).map((r) => r.id)].map((id) => `-${id}`));
    for (const d of f.docs.values()) {
      if (d.cloud ? d.lost || d.stamp !== d.cloud.stamp : false) says.add(`-${d.id}`);
      // Nobody else can know what became of a file after the cloud's copy was deleted.
      if (d.alone && !d.lost) { const h = await this.contents(d); if (h) says.add(`+${d.id} ${h}`); }
    }
    const was = this.told?.as === f.deviceId ? this.told : null, seq = link.cursor, beside = [...f.beside].sort().join();
    const adds = was ? [...says].filter((s) => !was.says.has(s)) : [], drops = was ? [...was.says].filter((s) => !says.has(s)) : [], same = !!was && !adds.length && !drops.length && was.beside === beside;
    if (same && was.seq === seq && Date.now() - was.at < HALF_A_DAY) return;
    const sum = same ? was.sum : await sha256(new TextEncoder().encode([...says].sort().join())), say = async (more: Partial<Holding>): Promise<{ ok: boolean; other?: boolean }> => {
      const r = await this.call("POST", "/holds", { json: { id: f.deviceId, name: f.device, seq, sum, ...(link.as && link.as !== f.deviceId ? { was: link.as } : {}), ...(beside ? { same: beside.split(",") } : {}), ...more } satisfies Holding, ok: [404] });
      if (r.status === 404) { this.older = true; return { ok: true }; }
      return (await r.json()) as { ok: boolean; other?: boolean };
    };
    // If this fails on the way, nobody knows whether the cloud has heard it.
    this.told = null;
    const r = await say(was && !same ? { from: was.sum, adds, drops } : {});
    // The cloud took this computer's last word, and now it has another one: a second computer was set up as a copy of this one and speaks under its id.
    if (!r.ok && r.other && was) { delete link.as; f.factsChanged(); f.emit({ type: "twin", id: randomId() }); this.kick(); return; }
    if (!r.ok) await say({ all: [...says] });
    if (this.older) return;
    this.told = { as: f.deviceId, says, beside, sum, seq, at: Date.now() };
    if (link.as !== f.deviceId) { link.as = f.deviceId; f.factsChanged(); }
  }

  /** What is in a file, as the cloud would call it. Empty if that can't be found out. */
  private async contents(d: Row): Promise<string> { return d.hash || (d.had?.stamp === d.stamp ? d.had.hash : "") || this.hashHere(d); }

  // ── One copy without the other ────────────────────────────────────────────

  /** Where there are copies. Null if this cloud is from before anybody could ask that. */
  private async where(ids: string[], wait = PATIENCE): Promise<Where | null> {
    const all: Where = { docs: [], holders: [] };
    for (let i = 0; i < ids.length; i += LOT) {
      const r = await this.call("POST", "/where", { json: { ids: ids.slice(i, i + LOT) }, ok: [404], wait });
      if (r.status === 404) return null;
      const w = (await r.json()) as Where;
      all.docs.push(...w.docs); all.holders = w.holders;
    }
    return all;
  }
  /** Before these are deleted here: which of them are nowhere else the way they are now, and which nobody can tell about. `on` are computers that have one the cloud doesn't have any more. */
  async others(ids: string[]): Promise<Others> {
    const until = Date.now() + PATIENCE, f = this.place, mine = ids.filter((id) => f.docs.has(id)), patiently = (job: Promise<void>) => Promise.race([job, new Promise<void>((ok) => setTimeout(ok, Math.max(0, until - Date.now())))]);
    // Another program may have saved something a moment ago. That and what was just written here goes up first.
    await patiently(f.recheck(mine));
    const wait = new Set(this.waiting().map((d) => d.id));
    if (mine.some((id) => wait.has(id))) await patiently(this.go());
    let w: Where | null;
    try { w = await this.where(mine, Math.max(1000, until - Date.now())); } catch { return { only: [], unsure: mine, on: [] }; }
    // One that can't be asked about single documents: then what counts is its news, up to this moment.
    if (!w) { await patiently(this.go()); if (this.status.state !== "ok") return { only: [], unsure: mine, on: [] }; }
    const has = new Set(w?.docs.filter((d) => !d.gone).map((d) => d.id));
    const only = mine.filter((id) => { const d = f.docs.get(id); return !!d && !(d.cloud && d.cloud.stamp === d.stamp && (!w || has.has(id))); });
    if (!w || !only.length) return { only, unsure: [], on: [] };
    // Deleted in the cloud, and still on another computer the way it is here.
    const of = copiesIn(w, [f.deviceId, ...f.beside]), last: string[] = [], on = new Set<string>(), gone = new Set(w.docs.filter((d) => d.gone).map((d) => d.id));
    for (const id of only) { const d = f.docs.get(id), h = d && gone.has(id) ? await this.contents(d) : "", at = h ? of(id, h) : []; if (at.length) at.forEach((n) => on.add(n)); else last.push(id); }
    return { only: last, unsure: [], on: last.length ? [] : [...(only.length < mine.length ? ["the cloud"] : []), ...on] };
  }
  /** Gets files that are only in the cloud onto this computer again. Answers with the names of those that aren't there any more. */
  bring(ids: string[]): Promise<string[]> { return plainly(() => this.fetchBack(ids)); }
  private async fetchBack(ids: string[]): Promise<string[]> {
    const f = this.place, queue = ids.filter((id) => f.apart.has(id)), gone: string[] = [];
    await this.arrive();
    this.whole = null;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let id = queue.shift(); id; id = queue.shift()) {
        const row = await this.one(id), name = baseOf(f.apart.get(id)?.path ?? "");
        if (!row || row.gone) { f.dropApart(id); f.part(id); gone.push(name); continue; }
        this.wanted.add(id);
        try { await this.take(row); } finally { this.wanted.delete(id); }
        if (!f.docs.has(id) && f.apart.has(id)) throw new Error(`${name} couldn't be put here`);
      }
    }));
    this.kick();
    return gone;
  }
  /** Copies files to the cloud again that were deleted there. */
  async sendUp(ids: string[]): Promise<void> {
    const f = this.place;
    for (const id of ids) { const d = f.docs.get(id); if (d?.alone) f.set(d, { alone: undefined, again: true }); }
    await this.go();
  }
  /** Deletes the cloud's copy of files that aren't on this computer any more. Those that no other computer has stay, and come back as the answer, unless somebody is `sure`. */
  deleteThere(ids: string[], sure = false): Promise<string[]> { return plainly(() => this.dropThere(ids, sure)); }
  private async dropThere(ids: string[], sure: boolean): Promise<string[]> {
    const f = this.place, last: string[] = [];
    await this.arrive();
    // The cloud has to know first what isn't on this computer any more, because others that share its folder lose it as well.
    await this.tellCopies();
    const w = await this.where(ids);
    if (!w) throw new Error("Your cloud runs an older version of FileWall. Bring it up to date first.");
    const of = copiesIn(w, [f.deviceId, ...f.beside]), docs = new Map(w.docs.map((d) => [d.id, d]));
    for (const id of ids) {
      const d = docs.get(id);
      if (d && !d.gone) {
        if (!sure && !of(id).length) { last.push(id); continue; }
        this.ending.add(id);
        const r = await this.call("DELETE", `/docs/${id}?base=${d.rev}&there=1`, { ok: [404, 409] }).catch((e) => { this.ending.delete(id); throw e; });
        if (r.status === 409) this.ending.delete(id);
        if (r.status === 409) throw new Error(`${baseOf(f.apart.get(id)?.path ?? "It")} was changed on another device a moment ago, so it stays.`);
      }
      f.dropApart(id); f.part(id);
    }
    this.kick();
    return last;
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
      const c = await this.news(f.link!.cursor, PAGE, undefined, f.link!.epoch), touched = new Set<string>(), link = f.link!;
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
    if (this.stopped) return;
    if (f.link!.check) await this.review();
    const left = f.link!.left ?? [], both = this.both;
    delete f.link!.left; this.both = [];
    if (left.length) { f.factsChanged(); f.emit({ type: "notice", text: `${some(left)} ${were(left)} deleted in the cloud. This computer keeps its ${left.length > 1 ? "copies" : "copy"}.` }); }
    if (both.length) f.emit({ type: "notice", text: `${some(both)} ${were(both)} deleted on this computer before, and now in the cloud as well. If you want ${both.length > 1 ? "them" : "it"} back, look in the trash of this computer.` });
  }

  /**
   * Compares what is noted here with everything the cloud has, after it was emptied or put back, or after a version was at
   * work here that noted nothing. The news alone wouldn't tell: something that isn't there isn't mentioned.
   */
  private async review(): Promise<void> {
    const f = this.place, link = f.link!, live = new Map<string, Doc>(), gone: Doc[] = [];
    for (let at = 0, more = true; more; ) { const c = await this.news(at, PAGE); if (c.epoch && link.epoch && c.epoch !== link.epoch) throw new Forgotten(); for (const d of c.docs) if (d.gone) { gone.push(d); live.delete(d.id); } else live.set(d.id, d); at = c.seq; more = !!c.more && !this.stopped; }
    // What happened since the last news is still to come, and isn't judged yet.
    const later = new Set((await this.news(link.cursor)).docs.map((d) => d.id)), held = new Set((link.held ?? []).map((r) => r.id));
    if (this.stopped) return;
    for (const d of live.values()) if (isId(d.id) && isPath(d.path) && !later.has(d.id) && !held.has(d.id) && !f.docs.has(d.id) && !f.apart.has(d.id)) this.note(soundRow(d));
    for (const d of gone) if (!later.has(d.id) && f.docs.get(d.id)?.cloud?.rev) await this.land(d);
    const lost = [...f.apart.values()].filter((d) => !live.has(d.id) && !later.has(d.id)), names = lost.filter((d) => !d.passed).map((d) => baseOf(d.path));
    for (const d of lost) f.dropApart(d.id);
    if (names.length) f.emit({ type: "notice", tone: "warn", text: `${some(names)} ${were(names)} only in the cloud, and ${names.length > 1 ? "aren't" : "isn't"} there any more.` });
    delete link.check; f.factsChanged();
  }
  /** Something the cloud has and this computer doesn't. The texts of a Scrivener project come with the project, not one by one, so nobody has deleted those. `was` is what was here last, if that is known. */
  private note(row: Doc, was = { rev: 0, hash: "" }): void {
    const as = nameHere(row.path);
    this.place.keepApart({ ...row, path: as, mtime: 0, apart: Date.now(), ...(projectOf(row.path) ? { passed: true } : {}), cloud: { ...was, lt: row.lt, stamp: "", ...(as === row.path ? {} : { name: [row.path, as] }) } });
  }

  /** Takes one row, or keeps it for later if this computer can't follow it right now, for example because a folder can't be written to. */
  private async land(row: Doc): Promise<void> {
    const link = this.place.link!, off = () => { if (link.held?.some((r) => r.id === row.id)) { link.held = link.held.filter((r) => r.id !== row.id); this.place.factsChanged(); } };
    try { await this.take(row); off(); }
    catch (e) { if (allOver(e)) throw e; off(); link.held = [...(link.held ?? []), row]; if (!(e instanceof Missing)) this.stuck.set(baseOf(row.path), message(e)); this.place.factsChanged(); }
  }

  private takeGroup(sent: Group, touched: Set<string>): void {
    if (!isId(sent.id)) return;
    const g = soundGroup(sent), mine = this.place.groups.get(g.id);
    // If the cloud has heard everything from here, it is right, even if its time is earlier: it doesn't believe clocks that run ahead.
    if (!mine || g.lt > mine.lt || (g.lt !== mine.lt && mine.lt <= (mine.cloudLt ?? -1))) { this.place.setGroup({ ...(mine ? dressed(mine) : {}), ...g, cloudLt: g.lt }); touched.add(g.id); }
    else this.place.setGroup({ ...mine, cloudLt: Math.max(mine.cloudLt ?? 0, g.lt) });
  }

  /** Brings one document in line with the cloud's row. */
  private async take(sent: Doc & { again?: boolean }, tries = 0): Promise<void> {
    if (!isId(sent.id) || !isPath(sent.path)) return; // no wall writes such a row
    const row = soundRow(sent), f = this.place, agreed = { rev: row.rev, hash: row.hash, lt: row.lt }, wanted = this.wanted.has(row.id);
    const known = f.docs.get(row.id);
    // Most of the news is about what this computer sent itself.
    if (known?.cloud && !row.gone && row.rev === known.cloud.rev && row.hash === known.cloud.hash && row.lt === known.cloud.lt && row.lt === known.lt && !known.cloud.was && row.path === there(known)) return;
    if (!known) {
      const apart = f.apart.get(row.id), parted = f.link!.parted?.[row.id], began = Date.now();
      // Deleted there too. If somebody puts it back, that is no reason for it to come back here.
      if (apart && row.gone) { f.dropApart(row.id); if (!apart.passed) { f.part(row.id); if (!this.ending.has(row.id)) this.both.push(baseOf(apart.path)); } return; }
      if (row.gone) return;
      if (!apart && !wanted && ((parted && (parted.only ?? row.hash) === row.hash) || projectOf(row.path))) return this.note(row);
      // Deleted here. It is only noted what has become of it, so that it can be found and brought back. A text that was taken out of its project is a file like any other, though.
      if (apart && !wanted && !(apart.passed && !projectOf(row.path))) {
        const as = nameHere(row.path), { name: _n, was: _w, ...cloud } = apart.cloud ?? { rev: 0, hash: "", lt: 0, stamp: "" };
        f.keepApart({ ...apart, path: as, grp: row.grp, col: row.col, ord: row.ord, rows: row.rows, fit: row.fit, min: row.min, ...shaped(row), lt: row.lt, rev: row.rev, size: row.size, at: row.at, cloud: { ...cloud, lt: row.lt, ...(as === row.path ? {} : { name: [row.path, as] }) } });
        return;
      }
      const as = await f.asHere(nameHere(row.path));
      // Another program has brought it already, for example Dropbox, and nobody has looked yet.
      if (tries < 3 && !f.disk.flat && (await f.unseen(as))) { await f.lookIn([dirOf(as)]); return this.take(sent, tries + 1); }
      // It is here under another id: deleted there once and kept here, or put into the folder by something else. It is still one file.
      const twin = f.at(as);
      if (twin && !twin.lost && (twin.alone || !(twin.cloud || twin.had)) && (await this.contents(twin)) === row.hash) {
        await this.step(async () => {
          const d = f.docs.get(twin.id);
          if (!d || d.cloud || d.stamp !== twin.stamp || d.path !== as || f.docs.has(row.id)) return;
          const { alone: _o, again: _g, had: _h, ...rest } = d;
          f.forget(d); f.add({ ...rest, id: row.id, grp: row.grp, col: row.col, ord: row.ord, rows: row.rows, fit: row.fit, min: row.min, ...shaped(row), rev: row.rev, lt: row.lt, hash: row.hash, cloud: { ...agreed, stamp: d.stamp, ...(as === row.path ? {} : { name: [row.path, as] }) } }); f.publish([row.id]);
        });
        if (f.docs.has(row.id)) return;
      }
      const bytes = await this.fetchFile(row.hash);
      let late = false, unseen = false;
      await this.step(async () => {
        // It has come some other way in the meantime, perhaps as an earlier version.
        if (f.docs.has(row.id)) { late = f.docs.get(row.id)!.cloud?.rev !== row.rev; return; }
        // While it was on its way, somebody deleted the one in the cloud. So this is the only copy now.
        const only = (f.link?.parted?.[row.id]?.at ?? 0) >= began;
        await f.makeWay(as, row.id); const d = await f.addFromCloudNow(row, bytes, as, tries >= 3).catch((e: unknown) => { if (e instanceof Unseen) return null; throw e; });
        if (!d) { unseen = true; return; }
        if (only) f.set(d, { alone: true, had: { rev: row.rev, hash: row.hash, stamp: d.stamp } });
        else f.set(d, { cloud: { ...agreed, stamp: d.stamp, ...(d.path !== as ? { was: row.path } : as === row.path ? {} : { name: [row.path, as] }) } });
        f.publish([d.id]);
      });
      if (unseen) return this.take(sent, tries + 1);
      if (late) { const now = await this.one(row.id); if (now) return this.take(now); }
      return;
    }
    if (row.gone) {
      // After the cloud was put back from a backup nothing is agreed, but the same contents under the same id are the same document.
      const same = !known.cloud && !sent.again && !known.alone && row.hash === (known.hash || (await this.hashHere(known)));
      let left = false;
      await this.step(async () => {
        const d = f.docs.get(row.id);
        if (!d) { left = true; return; }
        if (d.alone || (d.again && !sent.again)) return;
        // The copy there is gone, and the one here has nothing to do with that. If it has vanished from the folder as well, there is nothing to say about a copy.
        if (d.cloud || (same && d.stamp === known.stamp)) { f.set(d, { cloud: undefined, alone: true, had: d.cloud?.rev ? { rev: d.cloud.rev, hash: d.cloud.hash, stamp: d.cloud.stamp } : { rev: row.rev, hash: row.hash, stamp: d.stamp }, rev: row.rev }); if (!d.lost) { (f.link!.left ??= []).push(baseOf(d.path)); f.factsChanged(); } return; }
        // A new file that would go by the id of a document the cloud once had. It gets one of its own. So does one that an older cloud won't take back under the old one.
        const { again: _, had: _h, ...rest } = d, id = randomId();
        f.forget(d); f.add({ ...rest, id, rev: 0, lt: f.now() }); f.publish([id]);
      });
      // It was deleted here at the same time, so it is in neither place any more.
      if (left) return this.take(sent);
      return;
    }
    // The file isn't where it was. Until it is certain what became of it, nothing is written under its name.
    if (known.lost) throw new Missing();
    // What it is called there may be here already, because the folder is shared in some other way as well. Then the wall has to see that first.
    const as = await f.asHere(nameHere(row.path));
    if (as !== known.path && tries < 3 && (await f.unseen(as))) { await f.lookIn([...new Set([dirOf(as), dirOf(known.path)])]); return this.take(sent, tries + 1); }
    // Without anything agreed: if the cloud has what this document was here once, the one here came after it, and goes up. After it was deleted there, that is only so for what it had when it was: somebody could have gone back to an earlier version since.
    const here = known.cloud ? "" : known.hash || (await this.hashHere(known)), unlike = !!here && row.hash !== here, older = unlike && (known.had?.hash === row.hash || (!known.alone && !known.again) && await f.versions(known.id).then((all) => all.some((v) => v.hash === row.hash), () => false));
    // Or the other way round: what is here is an earlier version there, so nothing is lost if the later one takes its place.
    const safe = unlike && !older && ((await (await this.call("GET", `/docs/${row.id}/versions`)).json()) as Version[]).some((v) => v.hash === here) ? here : "";
    const bytes = !older && row.hash !== known.cloud?.hash && row.hash !== (known.hash || (await this.hashHere(known))) ? await this.fetchFile(row.hash) : null;
    let left = false;
    await this.step(async () => {
      const d = f.docs.get(row.id);
      if (!d) { left = true; return; }
      let changed = false;
      if (bytes) {
        if (!(await f.replaceNow(d, bytes, row, safe))) {
          // The last time the file may have been locked, and then its copy is here already.
          const from = await this.hashHere(d), before = d.split?.from === from ? f.docs.get(d.split.to) : undefined, copy = before ?? (await f.keepCopyNow(d));
          if (!before) f.set(d, { split: { from, to: copy.id } });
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
        try { await f.makeWay(as, row.id); await f.moveFile(d, as, true); changed = true; } catch (e) { wrong = (await f.disk.stat(d.path).catch(() => true)) ? e : new Missing(); }
        if (d.path === as) name = as === row.path ? undefined : [row.path, as];
      }
      if (later) { f.set(d, { grp: row.grp, col: row.col, ord: row.ord, rows: row.rows, fit: row.fit, min: row.min, ...shaped(row) }); changed = true; }
      const cloud = { ...agreed, lt: wrong ? heard : row.lt, stamp: d.cloud?.hash === row.hash ? d.cloud.stamp : d.hash === row.hash ? d.stamp : "", ...(name ? { name } : {}) }, agree = there({ ...d, cloud }) === row.path;
      // If the name here is another one, the cloud has to hear about it, and that takes a later time than its own.
      f.set(d, { rev: row.rev, alone: undefined, again: undefined, had: undefined, split: undefined, lt: wrong ? lt : agree ? Math.max(row.lt, later ? 0 : lt) : f.now(Math.max(row.lt, lt)), cloud: { ...cloud, ...(wrong ? (was ? { was } : {}) : agree ? {} : { was: row.path }) } });
      if (changed) f.publish([d.id]);
      if (wrong) throw wrong;
    });
    // It was deleted here while the news was on its way. That is only noted.
    if (left) return this.take(sent);
  }

  private async push(d: Row): Promise<void> {
    const f = this.place;
    if (!f.docs.has(d.id)) return;
    const got = await f.read(d.id).catch(() => null);
    if (!got) return; // moved or deleted a moment ago; the next scan will say which
    const { bytes, stamp } = got, hash = await sha256(bytes), meta = metaOf(d);
    // Only its date changed.
    if (d.cloud && hash === d.cloud.hash) {
      // Or it is back from the trash, and somebody worked on it elsewhere while it wasn't here.
      const row = d.rev > d.cloud.rev ? await this.one(d.id) : null;
      if (row) return this.land(row);
      f.set(d, { cloud: { ...d.cloud, stamp } }); return;
    }
    const r = await this.call("PUT", `/docs/${d.id}?base=${d.cloud?.rev ?? d.had?.rev ?? 0}&hash=${hash}&at=${Math.floor(d.at)}${d.again ? `&back=1${d.had ? `&was=${d.had.hash}` : ""}` : ""}`, {
      body: bytes, ok: [409, 410, 413], headers: d.cloud?.rev ? {} : { "x-wall-meta": encodeURIComponent(JSON.stringify(meta)) },
    });
    if (r.status === 413) { f.emit({ type: "notice", tone: "warn", text: `${baseOf(d.path)} stays on this computer: ${await errorText(r)}` }); f.set(d, { refused: stamp }); return; }
    if (r.status === 410) throw new Forgotten();
    const row = (await r.json()) as Doc;
    if (r.status === 409) { if (row.gone && d.again) this.again = true; return this.land(row.gone && d.again ? { ...row, again: true } as Doc : row); }
    await this.step(async () => {
      const now = f.docs.get(d.id);
      // Deleted here while it was still going up. Now it is only in the cloud.
      if (!now) { const { lost: _, again: _g, had: _h, split: _s, ...rest } = d; if (!f.apart.has(d.id)) f.keepApart({ ...rest, apart: Date.now(), rev: row.rev, cloud: { rev: row.rev, hash: row.hash, lt: meta.lt, stamp } }); return; }
      f.set(now, { rev: row.rev, again: undefined, had: undefined, cloud: { rev: row.rev, hash: row.hash, lt: now.cloud?.lt ?? meta.lt, stamp, ...(now.cloud?.name ? { name: now.cloud.name } : {}), ...(now.cloud ? (now.cloud.was ? { was: now.cloud.was } : {}) : there(now) !== meta.path ? { was: meta.path } : {}) } });
      this.learnt.add(d.id);
    });
  }

  private async hashHere(d: Row): Promise<string> { return d.away ? "" : this.place.read(d.id).then(({ bytes }) => sha256(bytes), () => ""); }

  private async fetchFile(hash: string): Promise<Uint8Array> {
    // Large files may take their time on a slow line, as long as something keeps coming.
    const r = await ask(() => [`${this.url}/api/w/${this.place.id}/files/${hash}`, { headers: { authorization: `Bearer ${this.key}` } }], { tries: 2, stop: this.line.signal }).catch((e) => { throw new NoLine(message(e)); });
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
      signal: AbortSignal.any([this.line.signal, AbortSignal.timeout(Math.round(o.wait ?? (o.body ? 120_000 + o.body.length / 25 : 30_000)))]),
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
        // A cloud that was brought up to date ends its lines. Perhaps it can be asked more now.
        if (first && this.older) { this.older = false; this.kick(50); }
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
