// Saves what is being written, soon after each change, one save at a time.
import { refusal, sha256 } from "../../shared/disk.ts";
import { baseOf, dirOf, extOf, join, titleOf } from "../../shared/paths.ts";
import type { Doc } from "../../shared/types.ts";
import type { Draft, Drafts } from "./drafts.ts";
import type { Store } from "./store.ts";

/** What this needs from the wall. */
export interface Desk {
  store: Pick<Store, "read" | "write" | "create">;
  docs: ReadonlyMap<string, Doc>;
  drafts: Drafts;
  id: string;
  typedAt: number;
  written: Set<string>;
  setSaving(v: "saved" | "typing" | "saving" | "failed"): void;
  arrived(id: string): Promise<void>;
  follow(key: number, id: string): void;
  say(text: string, tone?: "calm" | "warn", act?: { label: string; run: () => void }): void;
}
const said = (e: unknown) => (e instanceof Error ? e.message : String(e)), or = <T>(p: Promise<T>, ms: number) => Promise.race([p.catch(() => undefined), new Promise<undefined>((ok) => setTimeout(() => ok(undefined), ms))]);

export class Writing {
  base = "";
  dirty = false;
  changed = false;
  last: Uint8Array | null = null;
  private wall: Desk;
  private sheet: { key: number; id: string };
  private take: () => Promise<Uint8Array>;
  /** Hands over anything typed so fast that the editor hasn't reported it yet. */
  private settle: () => void;
  private busy: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** How long to wait after a key, how long at most while someone keeps typing, and how long after a save that failed. */
  private pace: { rest: number; most: number; again: number };
  private strokes = 0;
  /** When the first change was made that isn't saved yet. */
  private since = 0;
  private path = "";
  private ended = false;
  /** This person can only read the document. What they wrote is kept as a draft, and can become a file of its own. */
  private shut = false;
  constructor(wall: Desk, sheet: { key: number; id: string }, take: () => Promise<Uint8Array>, settle: () => void, pace = { rest: 900, most: 15_000, again: 5000 }) { this.wall = wall; this.sheet = sheet; this.take = take; this.settle = settle; this.pace = pace; }

  /** Everything typed is in its document. */
  get safe(): boolean { return !this.dirty && !this.busy; }

  touch = (): void => {
    if (!this.dirty) this.since = performance.now();
    this.dirty = this.changed = true; this.strokes++;
    this.wall.typedAt = performance.now(); this.wall.written.add(this.sheet.id);
    if (!this.busy) this.wall.setSaving("typing");
    clearTimeout(this.timer);
    // Someone who never pauses gets saved too.
    this.timer = setTimeout(() => {
      // The last save is still on its way, perhaps because the line is down. What came after it is at least kept here.
      if (this.busy) void this.draft().catch(() => {});
      void this.save();
    }, Math.max(0, Math.min(this.pace.rest, this.since + this.pace.most - performance.now())));
  };
  save = async (): Promise<void> => {
    this.settle();
    clearTimeout(this.timer);
    while (this.busy) await this.busy;
    if (this.dirty && this.shut) { await this.draft().catch(() => {}); return; }
    if (this.dirty) await (this.busy = this.put().finally(() => { this.busy = null; }));
  };
  private async draft(): Promise<Uint8Array> {
    const { wall, sheet } = this, bytes = await this.take();
    this.path = wall.docs.get(sheet.id)?.path ?? this.path;
    await or(wall.drafts.keep({ id: sheet.id, wall: wall.id, path: this.path, base: this.base, at: Date.now(), bytes }), 3000);
    return bytes;
  }
  private async put(): Promise<void> {
    const { wall, sheet } = this, { id } = sheet;
    wall.setSaving("saving");
    this.dirty = false;
    try {
      const bytes = await this.draft(), r = await wall.store.write(id, bytes, this.base);
      this.base = r.stamp; this.last = bytes;
      if (!this.dirty) await or(wall.drafts.drop(id), 3000);
      if (r.copied) {
        const still = wall.docs.has(id);
        await wall.arrived(r.id);
        wall.follow(sheet.key, r.id);
        sheet.id = r.id;
        if (this.dirty) await this.draft().catch(() => {});
        await or(wall.drafts.drop(id), 3000);
        wall.say(still ? `This document changed somewhere else while you were writing. Both are on the wall, and your edits are now in ${baseOf(r.copied)}.` : `This document was deleted somewhere else while you were writing, so your text is saved as ${baseOf(r.copied)}.`, "warn");
      }
      wall.setSaving(this.dirty ? "typing" : "saved");
    } catch (e) {
      if (!this.dirty) this.since = performance.now();
      this.dirty = true;
      wall.setSaving("failed");
      if (refusal(e)) {
        // Asking again and again wouldn't change that.
        this.shut = true;
        wall.say(`You can’t change ${baseOf(this.path)}, so what you wrote isn’t in it. Your words are still here.`, "warn", { label: "Save as a new file", run: () => void this.asNew() });
        return;
      }
      if (this.ended) return;
      wall.say(`Not saved yet: ${said(e)} Your words are still here, and the wall keeps trying.`, "warn");
      clearTimeout(this.timer);
      this.timer = setTimeout(() => void this.save(), this.pace.again);
    }
  }

  /** What was written goes into a file of its own, and the writing goes on in there. */
  async asNew(): Promise<void> {
    const { wall, sheet } = this, was = sheet.id;
    try {
      const bytes = await this.draft(), d = await beside(wall, this.path, bytes, wall.docs.get(was)?.part);
      await wall.arrived(d.id);
      if (!this.ended) wall.follow(sheet.key, d.id);
      sheet.id = d.id; this.path = d.path; this.base = d.stamp; this.last = bytes; this.shut = this.dirty = false;
      await or(wall.drafts.drop(was), 3000);
      wall.setSaving("saved"); wall.say(`Your words are in ${baseOf(d.path)} now.`);
    } catch (e) { wall.say(`That didn’t work either: ${said(e)} What you wrote is still kept.`, "warn", { label: "Try again", run: () => void this.asNew() }); }
  }

  /** Reads the document. Null if someone has begun to write in the meantime: what they see must not be swapped under their hands, and the next save finds out that the file has changed. */
  async load(): Promise<Uint8Array | null> {
    const { strokes, base } = this;
    if (!this.safe) return null;
    const { bytes, stamp } = await this.wall.store.read(this.sheet.id);
    if (!this.safe || this.strokes !== strokes || this.base !== base) return null;
    this.base = stamp; this.last = bytes;
    return bytes;
  }

  begin(): void { this.ended = false; }
  /** The editor is about to go. What isn't saved gets one more try, and stays as a draft if that fails. */
  end(): void { this.ended = true; clearTimeout(this.timer); if (this.dirty) void this.save(); }
}

/** A file with what somebody wrote in a document that they can only read. It lies next to it, or at the top of the storage if nothing can be added there. */
async function beside(wall: Desk, path: string, bytes: Uint8Array, part?: string): Promise<Doc> {
  const name = `${titleOf(path)}, my version${extOf(path) ? `.${extOf(path)}` : ""}`;
  try { return await wall.store.create(join(dirOf(path), name), bytes, null, part); } catch (e) { if (!refusal(e) || !dirOf(path)) throw e; return wall.store.create(name, bytes, null, part); }
}

/** What an editor should hold: the text of the document when it has just been read, and otherwise what is in it already. */
export const textFor = (shown: Uint8Array | null, bytes: Uint8Array, text: string, held: string): string => (shown === bytes ? held : text);

/** Offers what was written the last time and never reached its document. */
export async function offerDrafts(wall: Desk): Promise<void> {
  const left: Draft[] = [];
  for (const d of await wall.drafts.all().catch(() => [])) {
    if (d.wall !== wall.id && !wall.docs.has(d.id)) continue;
    // It did arrive, and only the news of that was lost.
    if (wall.docs.has(d.id)) { const now = await wall.store.read(d.id).catch(() => null); if (now && (await sha256(now.bytes)) === (await sha256(d.bytes))) { await wall.drafts.drop(d.id).catch(() => {}); continue; } }
    left.push(d);
  }
  if (!left.length) return;
  const one = left.length === 1, what = one ? `What you last wrote in ${baseOf(left[0]!.path)} (${new Date(left[0]!.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })})` : `What you last wrote in ${left.length} documents`;
  wall.say(`${what} was never saved to ${one ? "its file" : "their files"}. It is still here.`, "warn", { label: "Put it back", run: () => void putBack(wall, left) });
}
/** Into the document, if that is still as it was. If it has changed, both are kept; if it is gone, it comes back. */
async function putBack(wall: Desk, left: Draft[]): Promise<void> {
  let copied = 0;
  const failed: Draft[] = [];
  let why = "";
  for (const d of left) {
    try {
      if (wall.docs.has(d.id)) {
        try { if ((await wall.store.write(d.id, d.bytes, d.base)).copied) copied++; }
        catch (e) { if (!refusal(e)) throw e; await beside(wall, d.path, d.bytes, wall.docs.get(d.id)!.part); copied++; }
      }
      else await wall.store.create(d.path || "Recovered.txt", d.bytes, null);
      await wall.drafts.drop(d.id).catch(() => {});
    } catch (e) { failed.push(d); why = said(e); }
  }
  if (failed.length) wall.say(`That didn't work: ${why} What you wrote is still kept.`, "warn", { label: "Try again", run: () => void putBack(wall, failed) });
  else wall.say(copied ? "What you wrote is back, as a document of its own next to the other one. That had changed since then, or it can’t be changed by you." : "What you wrote is back.");
}
