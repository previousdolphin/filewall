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
  /** Null for a file that can't be read, undefined when nobody could try. */
  read(d: Row): Promise<Skim | null | undefined>;
}

/** What is being read is written down first, all of it in one note beside the skims. If the note is still there at the
 *  next start, one of those files may have brought everything down. Each is then tried once more, last and on its own,
 *  and one that does it again is left alone until it changes. */
const NOTE = "reading", TRYING = -1, NOTHING: Skim = { text: "", pages: 1, look: "" };
interface Try { stamp: string; times: number }

export class Skimmer {
  /** Read so far, and how many there are to read. */
  count: [number, number] = [0, 0];
  private place: Place;
  private keeper: SkimKeeper;
  private room: ReadingRoom;
  private told: (ids: string[]) => void;
  private have: Map<string, string>;
  private todo: string[] | null = null;
  private queued = new Set<string>();
  /** Files that were being read when everything stopped. */
  private odd: Map<string, Try>;
  private reading = new Map<string, Try>();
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
    this.off = place.on((e) => { if (e.type === "rows") { for (const d of e.docs) if (d.gone) this.have.delete(d.id); this.again(); } });
    this.again();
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
  private keep(id: string, stamp: string, skim: Skim): void { this.batch.push({ id, stamp, skim }); this.have.set(id, stamp); if (this.batch.length >= 200) this.save(); else this.timer ??= setTimeout(() => this.save(), 400); }

  /** Servers are read more sparingly: every file has to travel first. */
  private wants(d: Row): boolean { return !d.away && !d.lost && skims(d.path, d.size) && (this.room.near || d.size < 8 * 1024 * 1024); }
  private again(): void { if (this.stopped) return; this.todo = null; setTimeout(() => this.next()); }

  private next(): void {
    if (this.stopped) return;
    if (!this.todo) {
      const all = this.place.live().filter((d) => this.wants(d)), left = all.filter((d) => this.have.get(d.id) !== d.stamp && !this.queued.has(d.id));
      this.count = [all.length - left.length, all.length];
      for (const d of left) if (this.odd.has(d.id) && this.odd.get(d.id)!.stamp !== d.stamp) this.odd.delete(d.id);
      this.todo = left.filter((d) => !this.odd.has(d.id)).sort((a, b) => a.mtime - b.mtime).map((d) => d.id);
      this.told([]);
    }
    const most = this.room.near ? this.room.most * 3 : 3, now: Row[] = [], take = (id: string): void => {
      const d = this.place.docs.get(id);
      if (!d || this.have.get(id) === d.stamp || !this.wants(d) || this.queued.has(id)) return;
      this.busy++; this.queued.add(id); this.reading.set(id, { stamp: d.stamp, times: (this.odd.get(id)?.times ?? 0) + 1 }); now.push(d);
    };
    while (!this.alone && this.busy < most && this.todo.length) take(this.todo.pop()!);
    if (!this.busy) for (const id of this.odd.keys()) { take(id); if (now.length) { this.alone = true; break; } }
    if (now.length || !this.busy) { const noted = this.note(); for (const d of now) void noted.then(() => this.read(d, d.stamp)); }
  }
  private async read(d: Row, stamp: string): Promise<void> {
    const skim = this.stopped ? undefined : await this.room.read(d).catch(() => null);
    this.busy--; this.queued.delete(d.id); this.reading.delete(d.id); this.alone = false;
    if (this.stopped) return;
    // Nobody could try, so it is as odd as it was before, and waits for the next change.
    if (skim === undefined) { void this.note(); return; }
    this.odd.delete(d.id);
    // What can't be read is noted as well, so nobody tries it again until it changes.
    this.keep(d.id, stamp, skim ?? NOTHING); this.count[0]++;
    this.next();
  }
  private save(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const list = this.batch.splice(0).filter((b) => this.place.docs.has(b.id));
    if (!list.length) return;
    void Promise.resolve(this.keeper.keepSkims(list, HOW)).then(() => this.told(list.map((b) => b.id)));
  }
}
