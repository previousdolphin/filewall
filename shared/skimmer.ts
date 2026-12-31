// Goes through a storage in the background and reads what can be read, newest files first, so that Find
// knows every document and the wall can show a rough picture of each.
import type { Place, Row } from "./place.ts";
import { HOW, type Skim, skims } from "./skim.ts";

export interface SkimKeeper {
  /** Which documents have been read, and which contents were read. */
  skimmed(how: number): Map<string, string> | Promise<Map<string, string>>;
  keepSkims(list: { id: string; stamp: string; skim: Skim }[], how: number): void | Promise<void>;
}
export interface ReadingRoom {
  /** How many files can be read at once. */
  readonly most: number;
  /** The files are close by, so reading them costs nothing. */
  readonly near: boolean;
  /** Null for a file that can't be read. Undefined, or an error, when its contents couldn't be had. */
  read(d: Row): Promise<Skim | null | undefined>;
}

/** What is being read is written down first, all of it in one note beside the skims. If the note is still there at the
 *  next start, one of those files may have brought everything down. Each is then tried once more, last and on its own,
 *  and one that does it again is left alone until it changes. */
const NOTE = "reading", TRYING = -1, NOTHING: Skim = { text: "", pages: 1, look: "" };
interface Try { stamp: string; times: number }
/** A file that so often didn't get here is given up, after so many in a row nothing more is asked for, and this long after it couldn't be written down it is tried again. */
const OFTEN = 5, DRY = 6, AGAIN = 5000;

export class Skimmer {
  /** Read so far, and how many there are to read. */
  count: [number, number] = [0, 0];
  private place: Place;
  private keeper: SkimKeeper;
  private room: ReadingRoom;
  private told: (ids: string[]) => void;
  private have: Map<string, string>;
  /** Every document that is worth reading, and whether it has been. `count` is always the sum of it. */
  private seen = new Map<string, boolean>();
  /** The ones that still have to be read, the next one last. */
  private todo: string[] = [];
  private lined = new Set<string>();
  /** Several came at once, so they may not be in order. */
  private mixed = false;
  private queued = new Set<string>();
  /** Files that were being read when everything stopped. */
  private odd: Map<string, Try>;
  private reading = new Map<string, Try>();
  /** Files whose contents didn't get here, with how often that was tried. They wait for the next look at the storage. */
  private missed = new Map<string, Try>();
  private wait = new Set<string>();
  /** How many in a row didn't get here. After a few, the storage itself is asked whether it is still there. If not, nothing more is asked for until it is back. */
  private dry = 0;
  private away = false;
  /** What was read can't be written down right now. Reading on would only fill the memory. */
  private full = false;
  private alone = false;
  private noted: string;
  private busy = 0;
  private batch: { id: string; stamp: string; skim: Skim }[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private off: () => void;

  private constructor(place: Place, keeper: SkimKeeper, room: ReadingRoom, have: Map<string, string>, odd: Map<string, Try>, told: (ids: string[]) => void) {
    this.place = place; this.keeper = keeper; this.room = room; this.told = told; this.have = have; this.odd = odd; this.noted = JSON.stringify([...odd]);
    for (const [id, { stamp, times }] of odd) if (have.get(id) === stamp) odd.delete(id); else if (times > 1) { odd.delete(id); if (place.docs.get(id)?.stamp === stamp) this.keep(id, stamp, NOTHING); }
    for (const d of place.live()) this.see(d.id, d);
    this.off = place.on((e) => {
      if (e.type === "rows") { const [done, all] = this.count; for (const d of e.docs) { if (d.gone) this.have.delete(d.id); this.see(d.id, place.docs.get(d.id)); } if (this.count[0] !== done || this.count[1] !== all) told([]); if (this.todo.length) this.soon(); }
      else if (e.type === "looking" && e.done) this.back();
    });
    this.soon(() => told([]));
  }
  static async start(place: Place, keeper: SkimKeeper, room: ReadingRoom, told: (ids: string[]) => void): Promise<Skimmer> {
    let odd: [string, Try][] = [];
    try { odd = JSON.parse((await keeper.skimmed(TRYING)).get(NOTE) ?? "[]") as [string, Try][]; } catch { /* a note that can't be read says nothing */ }
    return new Skimmer(place, keeper, room, await keeper.skimmed(HOW), new Map(odd), told);
  }
  stop(): void { this.stopped = true; this.off(); if (this.timer) clearTimeout(this.timer); this.save(); this.reading.clear(); void this.note(); }

  private async note(): Promise<void> {
    const stamp = JSON.stringify([...new Map([...this.odd, ...this.reading])]);
    if (stamp === this.noted) return;
    this.noted = stamp;
    try { await this.keeper.keepSkims([{ id: NOTE, stamp, skim: NOTHING }], TRYING); } catch { /* then a bad file is only found out later */ }
  }
  private keep(id: string, stamp: string, skim: Skim): void { this.batch.push({ id, stamp, skim }); this.have.set(id, stamp); if (this.batch.length >= 200 && !this.full) this.save(); else this.timer ??= setTimeout(() => this.save(), 400); }

  /** Servers are read more sparingly: every file has to travel first. One that never got here is left alone until it changes. */
  private wants(d: Row): boolean { const m = this.missed.get(d.id); return !d.away && !d.lost && skims(d.path, d.size) && (this.room.near || d.size < 8 * 1024 * 1024) && !(m && m.stamp === d.stamp && m.times >= OFTEN); }
  /** Counts a document again, and puts it in line if it has to be read. */
  private see(id: string, d = this.place.docs.get(id)): void {
    const was = this.seen.get(id), now = d && this.wants(d) ? this.have.get(id) === d.stamp : undefined;
    if (was !== now) {
      if (was !== undefined) { this.count[1]--; if (was) this.count[0]--; }
      if (now !== undefined) { this.count[1]++; if (now) this.count[0]++; this.seen.set(id, now); } else this.seen.delete(id);
    }
    if (d && this.odd.has(id) && this.odd.get(id)!.stamp !== d.stamp) this.odd.delete(id);
    if (now !== false || this.lined.has(id) || this.odd.has(id) || this.wait.has(id)) return;
    this.lined.add(id);
    // One that didn't get here before comes last.
    if (this.missed.has(id)) this.todo.unshift(id); else if (this.todo.push(id) > 1) this.mixed = true;
  }
  /** The storage has just been looked at. If it can be reached, what didn't get here before is tried again. */
  private back(): void {
    if (this.place.away) { this.away = true; return; }
    if (this.away) { this.away = false; this.missed.clear(); }
    this.dry = 0;
    const ids = [...this.wait]; this.wait.clear();
    for (const id of ids) this.see(id);
    if (this.todo.length) this.soon();
  }
  private soon(first?: () => void): void { setTimeout(() => { if (this.stopped) return; first?.(); this.next(); }); }

  private next(): void {
    if (this.stopped || this.full || this.place.away || this.dry >= DRY) return;
    // The newest ones come first.
    if (this.mixed) { this.mixed = false; const at = new Map(this.todo.map((id) => [id, this.missed.has(id) ? -1 : this.place.docs.get(id)?.mtime ?? 0])); this.todo.sort((a, b) => at.get(a)! - at.get(b)!); }
    const most = this.room.near ? this.room.most * 3 : 3, now: Row[] = [], take = (id: string): void => {
      const d = this.place.docs.get(id);
      if (!d || this.have.get(id) === d.stamp || !this.wants(d) || this.queued.has(id) || this.wait.has(id)) return;
      this.busy++; this.queued.add(id); this.reading.set(id, { stamp: d.stamp, times: (this.odd.get(id)?.times ?? 0) + 1 }); now.push(d);
    };
    while (!this.alone && this.busy < most && this.todo.length) { const id = this.todo.pop()!; this.lined.delete(id); take(id); }
    if (!this.busy) for (const id of this.odd.keys()) { take(id); if (now.length) { this.alone = true; break; } }
    if (now.length || !this.busy) { const noted = this.note(); for (const d of now) void noted.then(() => this.read(d, d.stamp)); }
  }
  private async read(d: Row, stamp: string): Promise<void> {
    // An error is about getting the contents here, not about the contents. Those answer null themselves.
    const skim = this.stopped ? undefined : await this.room.read(d).catch(() => undefined);
    this.busy--; this.queued.delete(d.id); this.reading.delete(d.id); this.alone = false;
    if (this.stopped) return;
    if (skim === undefined) {
      // Nobody could try, so it is as odd as it was before.
      const m = this.missed.get(d.id); this.missed.set(d.id, { stamp, times: m?.stamp === stamp ? m.times + 1 : 1 });
      this.wait.add(d.id); this.see(d.id);
      if (++this.dry === DRY) void this.place.answers().then((yes) => { if (yes) { this.dry = 0; this.next(); } });
      void this.note(); this.told([]);
    } else {
      this.odd.delete(d.id); this.missed.delete(d.id); this.dry = 0;
      // What can't be read is noted as well, so nobody tries it again until it changes.
      this.keep(d.id, stamp, skim ?? NOTHING); this.see(d.id);
    }
    this.next();
  }
  private save(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const list = this.batch.splice(0).filter((b) => this.place.docs.has(b.id));
    if (!list.length) { this.full = false; return; }
    void (async () => this.keeper.keepSkims(list, HOW))().then(() => { this.told(list.map((b) => b.id)); if (this.full) { this.full = false; this.next(); } }, () => {
      // The disk is full or busy. Nothing of it is lost while the app runs, and after that it is read again.
      if (this.stopped) return;
      this.full = true; this.batch = [...list, ...this.batch];
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.save(), AGAIN);
    });
  }
}
