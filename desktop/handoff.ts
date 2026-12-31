// Files in a bucket or on a server can be opened in the programs of this computer too. A program gets a copy to
// work on, and whatever it saves goes back to where the file came from. The version before is kept, as always.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { type FSWatcher, watch } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { sha256 } from "../shared/disk.ts";
import type { Hub } from "../shared/hub.ts";
import { baseOf, cleanName, couldBe, isId, mayOpen } from "../shared/paths.ts";
import { message } from "../shared/place.ts";
import { swap } from "./own.ts";

/** What is written down beside a copy, so that it finds its way back even after a crash. */
interface Note { id: string; name: string; /** The stamp of what the copy was made from. */ base: string; /** The contents that are known to be safe. */ hash: string }
interface Out extends Note { /** Its own folder, which nobody else could have made. */ dir: string; file: string; eye: FSWatcher | null; soon: ReturnType<typeof setTimeout> | null; work: Promise<void>; failed: boolean }

const run = promisify(execFile);
/** Tells the system that this came from somewhere else, so that Word and the others are as careful with it as with a download. */
async function mark(file: string): Promise<void> {
  if (process.platform === "darwin") await run("/usr/bin/xattr", ["-w", "com.apple.quarantine", `0081;${Math.floor(Date.now() / 1000).toString(16)};FileWall;`, file]);
  else if (process.platform === "win32") await fs.writeFile(`${file}:Zone.Identifier`, "[ZoneTransfer]\r\nZoneId=3\r\n");
}

/** A file of this computer in its own program. One that could be a program itself is only shown, unless somebody says otherwise. They are asked by the app and not by the window, because it is the window that can't be trusted with this. */
export async function openHere(file: string, o: { ask(message: string, detail: string): Promise<boolean>; open(file: string): Promise<string>; show(file: string): void }): Promise<void> {
  const name = path.basename(file).replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "");
  if (mayOpen(file, true) !== "yes" && !(await o.ask(`Open ${name}?`, `It is ${couldBe(name)}, and in a shared folder somebody else may have put it there. Open it only if you know what it does.`))) { o.show(file); return; }
  const wrong = await o.open(file);
  if (wrong) throw new Error(wrong);
}

export class HandOff {
  /** By document. A copy from before the document was renamed is still listened to. */
  private out = new Map<string, Out>();
  private older: Out[] = [];
  private dir: string;
  private hub: Hub;
  private say: (text: string) => void;
  /** `dir` has to last: what couldn't be sent back is kept there until it can. */
  constructor(dir: string, hub: Hub, say: (text: string) => void) { this.dir = dir; this.hub = hub; this.say = say; }

  /** Makes a copy, or finds the one that was made before, and tells where it is. */
  async open(id: string): Promise<string> {
    const d = this.hub.of(id)?.docs.get(id), was = this.out.get(id);
    if (!d) throw new Error("That document isn't on the wall any more.");
    const name = cleanName(baseOf(d.path));
    if (mayOpen(name) !== "yes") throw new Error(`${couldBe(name)}, and this one comes from a storage that others may write to. So the wall doesn't open it on this computer.`);
    if (was) { await this.back(was); if (was.failed) return was.file; }
    const { bytes, stamp } = await this.hub.read(id), hash = await sha256(bytes);
    if (was && was.id === id && was.name === name) {
      const now = await hashOf(was.file);
      if (now === hash) return was.file;
      // Only a copy whose contents are known to be safe is replaced.
      if (now === was.hash) { await this.fill(was.file, bytes); Object.assign(was, { base: stamp, hash }); await this.note(was); return was.file; }
    }
    if (was) this.older.push(was);
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    const dir = await fs.mkdtemp(path.join(this.dir, "out-")), o = this.make({ id, name, base: stamp, hash }, dir);
    try { await this.note(o); await this.fill(o.file, bytes); } catch (e) { await this.clear(o); throw e; }
    this.listen(o);
    return o.file;
  }
  private make(n: Note, dir: string): Out { return { ...n, dir, file: path.join(dir, n.name), eye: null, soon: null, work: Promise.resolve(), failed: false }; }
  private listen(o: Out): void { o.eye = watch(o.dir, () => this.later(o, 700)); this.out.set(o.id, o); }
  /** Marked before it has its name, so nothing can open it unmarked. */
  private async fill(file: string, bytes: Uint8Array): Promise<void> {
    const tmp = path.join(path.dirname(file), `.${randomBytes(6).toString("hex")}`);
    try { await fs.writeFile(tmp, bytes, { flag: "wx", mode: 0o600 }); await mark(tmp); await fs.rename(tmp, file); } catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
  }
  private async note({ id, name, base, hash, dir }: Out): Promise<void> { await swap(`${dir}.json`, JSON.stringify({ id, name, base, hash })); }
  /** Only ever a folder that was made in here. */
  private async clear(o: Out): Promise<void> { await fs.rm(o.dir, { recursive: true, force: true }).catch(() => {}); await fs.rm(`${o.dir}.json`, { force: true }).catch(() => {}); }
  private later(o: Out, ms: number): void { if (o.soon) clearTimeout(o.soon); o.soon = setTimeout(() => { o.soon = null; void this.back(o); }, ms); }
  private let(o: Out): void { if (o.soon) clearTimeout(o.soon); o.soon = null; o.eye?.close(); o.eye = null; }

  /** Brings back what was saved in the copy, if anything was. */
  private back(o: Out): Promise<void> {
    return (o.work = o.work.then(async () => {
      const b = await fs.readFile(o.file).catch(() => null), bytes = b && new Uint8Array(b), hash = bytes && (await sha256(bytes));
      if (!bytes?.length || !hash) return; // in the middle of a save
      if (hash === o.hash) { o.failed = false; return; }
      try {
        const r = await this.hub.write(o.id, bytes, o.base), was = o.id;
        Object.assign(o, { id: r.id, base: r.stamp, hash, failed: false });
        if (r.id !== was && this.out.get(was) === o) { this.out.delete(was); this.out.set(r.id, o); }
        await this.note(o).catch(() => {});
        if (r.copied) this.say(`${baseOf(o.file)} was also changed somewhere else in the meantime. Both are on the wall, and what you saved in the other program is ${baseOf(r.copied)}.`);
      } catch (e) {
        if (!o.failed) this.say(`${baseOf(o.file)} was changed in another program, but can't be saved back yet: ${message(e)}. It is tried again every few seconds.`);
        o.failed = true;
        if (o.eye) this.later(o, 15_000);
      }
    }));
  }

  /** Copies that were changed but never got back, because the line was down or the app stopped. They are sent now, and listened to again. */
  async recover(): Promise<void> {
    for (const n of await fs.readdir(this.dir).catch(() => [] as string[])) {
      const dir = path.join(this.dir, n.slice(0, -5));
      if (!/^out-\w+\.json$/.test(n) || [...this.out.values(), ...this.older].some((o) => o.dir === dir)) continue;
      const note = await fs.readFile(path.join(this.dir, n), "utf8").then((t) => JSON.parse(t) as Note, () => null).catch(() => null);
      if (!note || !isId(note.id) || typeof note.name !== "string" || note.name !== cleanName(baseOf(note.name))) continue;
      const o = this.make({ id: note.id, name: note.name, base: String(note.base), hash: String(note.hash) }, dir), now = await hashOf(o.file);
      if (now === o.hash) { await this.clear(o); continue; }
      // It belongs to another wall, or its storage can't be reached. Its time will come.
      if (!now || !this.hub.of(o.id) || this.out.has(o.id)) continue;
      this.listen(o);
      await this.back(o);
      if (!o.failed) this.say(`What you had saved in ${o.name} in another program hadn't been sent back yet. It is on the wall now.`);
    }
  }

  /** The last changes go back, and the copies are cleared away. One that couldn't be saved is kept, and goes back the next time. */
  async close(): Promise<void> {
    for (const o of [...this.out.values(), ...this.older]) {
      this.let(o); await this.back(o); this.let(o);
      if ((await hashOf(o.file)) === o.hash) await this.clear(o);
      else if (o.failed) this.say(`The changed copy of ${o.name} is kept, and goes back the next time you open this wall. It is at ${o.file}`);
    }
    this.out.clear(); this.older = [];
  }
}
const hashOf = (file: string): Promise<string> => fs.readFile(file).then((b) => (b.length ? sha256(new Uint8Array(b)) : ""), () => "");
