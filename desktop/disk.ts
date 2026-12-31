// A folder on this computer. Also iCloud Drive, Dropbox, OneDrive and Google Drive, which all look like folders.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants, type FSWatcher, watch, type Stats } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { Changed, type Disk, DRAWER, drawerOf, type Entry, folderIs, isSystem, NEWS, type Note } from "../shared/disk.ts";
import { baseOf, dirOf, extOf, isNoise, join, kindOf, staysIn } from "../shared/paths.ts";

const AT_ONCE = 24;
/** Apps whose folder in iCloud Drive has another name than its address. */
const APPS: Record<string, string> = { writer: "iA Writer", obsidian: "Obsidian", textedit: "TextEdit", scripteditor2: "Script Editor", workflows: "Shortcuts" };
const run = promisify(execFile);
/** A Mac writes the same name in more than one way. */
const alike = (a: string, b: string) => a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();
const inside = (a: string, b: string) => a === b || a.startsWith(b.endsWith(path.sep) ? b : b + path.sep);
/** Only this means that something isn't there. Any other error means that nobody could look, and then nothing is concluded. */
const absent = (e: unknown): boolean => ["ENOENT", "ENOTDIR"].includes((e as NodeJS.ErrnoException)?.code ?? "");
const orNull = (e: unknown): null => { if (absent(e)) return null; throw e; };
/** With more than this many files in it that can't be looked at, a folder counts as closed. */
const CLOSED = 20;

export class LocalDisk implements Disk {
  readonly pace = 10;
  readonly root: string;
  private bin: (file: string) => Promise<void>;
  /** Folders that hang on the same wall by themselves. */
  private taken: () => string[];
  /** Finder shows the folders of Pages, Obsidian and other apps inside iCloud Drive. On the disk they lie beside it. */
  private apps = new Map<string, string>();
  /** The Desktop and Documents folders, which iCloud Drive holds as links. All other links that lead out of here aren't followed. */
  private ways = new Map<string, string>();
  private real = "";
  private ready: Promise<void> | null = null;

  constructor(root: string, bin: (file: string) => Promise<void> = () => Promise.reject(new Error("no trash here")), taken: () => string[] = () => []) {
    this.root = path.resolve(root);
    this.bin = bin; this.taken = taken;
  }

  /** Where a file is, by its name alone. Whatever is really there, `here` finds out. */
  abs(rel: string): string {
    if (rel && (!staysIn(rel) || (path.sep !== "/" && /[\\:]/.test(rel)))) throw new Error("that name leads out of the folder");
    const parts = rel.split("/"), app = this.apps.get(parts[0]!);
    return app ? path.join(app, ...parts.slice(1)) : path.join(this.root, ...parts);
  }
  /** What is known before anything is looked at: where this folder really is, and what else belongs to it. */
  private know(): Promise<void> { return (this.ready ??= (async () => { this.real = await fs.realpath(this.root); await this.findApps(); })().catch((e) => { this.ready = null; throw plainly(e); })); }
  /** The real file, once every link on the way to it has been followed. Refuses one that lies outside of this folder, or in a hidden part of it. */
  async here(rel: string): Promise<string> {
    await this.know();
    const file = this.abs(rel);
    let at = file, rest = "", real = "";
    while (!real) {
      real = await fs.realpath(at).catch((e: NodeJS.ErrnoException) => { if (absent(e) || e.code === "ELOOP") return ""; throw e; });
      if (real) break;
      if (await fs.lstat(at).catch(() => null)) throw new Error("there is a link that leads nowhere right now");
      if (at === path.dirname(at)) throw new Error("it isn't there");
      rest = path.join(path.basename(at), rest); at = path.dirname(at);
    }
    const full = rest ? path.join(real, rest) : real;
    if (!alike(full, path.join(this.real, ...rel.split("/"))) && !this.has(full)) throw new Error("it lies behind a link that leads out of this folder. Put the folder it is really in on the wall instead");
    return full;
  }
  /** The folders outside this one that are shown in here as well. */
  get elsewhere(): string[] { return [...this.apps.values(), ...this.ways.values()]; }
  /** A file in the drawer of a folder, once it is certain that no part of the drawer is a link. It would lead to files that aren't the wall's to change. */
  private async drawer(name: string, at = ""): Promise<string> {
    if (!staysIn(name) || (at && !staysIn(at))) throw new Error("that name leads out of the folder");
    if (at) await this.here(at);
    const home = this.abs(at), parts = [DRAWER, ...name.split("/")];
    for (let n = 1; n <= parts.length; n++) { const st = await fs.lstat(path.join(home, ...parts.slice(0, n))).catch(() => null); if (!st) break; if (st.isSymbolicLink()) throw new Error(`${join(at, parts.slice(0, n).join("/"))} is a link, and that isn't safe. Delete it, and the wall makes a folder of its own there`); }
    return path.join(home, ...parts);
  }
  /** Makes the folder for a file, but never the storage itself: a drive that isn't plugged in has to stay missing. */
  private async room(file: string): Promise<void> {
    await fs.access(this.root);
    const made = await fs.mkdir(path.dirname(file), { recursive: true }), parts = file.split(path.sep), i = parts.lastIndexOf(DRAWER);
    // Whoever may write in a folder may write in its drawer. Left alone, a new folder is only for the one who made it.
    if (made && process.platform !== "win32" && i > 0) { const { mode } = await fs.stat(parts.slice(0, i).join(path.sep)); for (let n = i + 1; n < parts.length; n++) { const dir = parts.slice(0, n).join(path.sep); if (dir.length >= made.length) await fs.chmod(dir, mode & 0o7777).catch(() => {}); } }
    // A name with a dot in front is enough to hide a folder, except on Windows.
    if (made && process.platform === "win32" && i > 0) await run("attrib", ["+h", parts.slice(0, i + 1).join(path.sep)]).catch(() => {});
  }

  async walk(found: (files: Entry[]) => void, stop: () => boolean): Promise<{ blind: string[]; drawers: string[] }> {
    const blind: string[] = [], drawers: string[] = [];
    let batch: Entry[] = [];
    await fs.readdir(this.root).catch((e) => { throw plainly(e); }); // if even this fails, the storage is away and nothing should be concluded
    this.ready = null;
    await this.know();
    this.keepWatch();
    const queue = ["", ...this.apps.keys()];
    await new Promise<void>((done) => {
      let busy = 0;
      const next = () => {
        while (busy < AT_ONCE && queue.length && !stop()) {
          const dir = queue.pop()!;
          busy++;
          this.list(dir).then((r) => {
            if (!r) return;
            if (r.drawer) drawers.push(dir);
            for (const d of r.dirs) queue.push(join(dir, d));
            for (const f of r.files) batch.push(f);
            if (r.shut.length > CLOSED) blind.push(dir); else for (const n of r.shut) blind.push(join(dir, n));
            if (batch.length >= 500) { found(batch); batch = []; }
          }, () => { blind.push(dir); }).finally(() => { busy--; next(); });
        }
        if (!busy && (!queue.length || stop())) done();
      };
      next();
    });
    if (batch.length) found(batch);
    return { blind, drawers };
  }

  async look(dir: string): Promise<{ files: Entry[]; dirs: string[]; drawer: boolean } | null> {
    const r = await this.list(dir);
    return r && { drawer: r.drawer, files: r.files, dirs: [...r.dirs, ...r.shut, ...(dir ? [] : this.apps.keys())] };
  }

  /** What is in one folder. Links that lead out of here come back in `shut`, and so do files that can't be looked at right now: they aren't shown, but nobody should think that there is nothing. */
  private async list(dir: string): Promise<{ files: Entry[]; dirs: string[]; shut: string[]; drawer: boolean } | null> {
    await this.know();
    const list = await fs.readdir(this.abs(dir), { withFileTypes: true }).catch(orNull);
    if (!list) return null;
    const real = await this.here(dir), files: Entry[] = [], dirs: string[] = [], names: string[] = [], shut: string[] = [], linked: string[] = [], stubs: string[] = [], taken = this.taken();
    for (const e of list) {
      if (e.isDirectory()) { const is = (!inside(real, this.real) && taken.includes(path.join(real, e.name))) || (!isSystem(real) && isSystem(path.join(real, e.name))) ? "skip" : folderIs(e.name); if (is === "open") dirs.push(e.name.normalize("NFC")); else if (is === "one") names.push(e.name); }
      else if (e.isFile()) { if (!isNoise(e.name)) names.push(e.name); else if (STUB.test(e.name)) stubs.push(e.name); }
      else if (e.isSymbolicLink() && !isNoise(e.name) && folderIs(e.name) !== "skip" && !/^My (Music|Pictures|Videos)$/.test(e.name)) linked.push(e.name);
    }
    for (const name of linked) {
      if (!dir && this.ways.has(name)) { dirs.push(name); continue; }
      const to = await fs.realpath(path.join(this.abs(dir), name)).catch(() => null);
      // It leads nowhere right now. If it was a folder, perhaps on a drive that isn't plugged in, what was in it isn't gone.
      if (!to) { if (!extOf(name)) shut.push(name.normalize("NFC")); continue; }
      if (!this.has(to) && !taken.some((w) => inside(to, w))) shut.push(name.normalize("NFC")); // anything else is on the wall already, where it really is
    }
    const seen = (file: string, name: string) => fs.stat(path.join(this.abs(dir), file)).catch((e) => { if (!absent(e)) shut.push(name.normalize("NFC")); return null; });
    for (let i = 0; i < names.length; i += 64) {
      await Promise.all(names.slice(i, i + 64).map(async (name) => {
        const st = await seen(name, name);
        if (st) files.push(entry(join(dir, name.normalize("NFC")), st));
      }));
    }
    for (const stub of stubs) { const name = STUB.exec(stub)![1]!, st = names.includes(name) || isNoise(name) ? null : await seen(stub, name); if (st) files.push(inCloud(join(dir, name.normalize("NFC")), st)); }
    return { files, dirs, shut, drawer: list.some((e) => e.name === DRAWER && e.isDirectory()) };
  }
  /** Whether a real file or folder belongs here, and isn't in a part that is passed by. */
  private has(to: string): boolean { return [this.real, ...this.elsewhere].some((home) => inside(to, home) && (isSystem(home) || !isSystem(to)) && !path.relative(home, to).split(path.sep).some((p) => folderIs(p) === "skip")); }

  private async findApps(): Promise<void> {
    if (path.basename(this.root) !== "com~apple~CloudDocs") return;
    const ways = new Map<string, string>();
    for (const n of ["Desktop", "Documents"]) {
      const to = await fs.realpath(path.join(this.root, n)).catch(() => ""), linked = await fs.lstat(path.join(this.root, n)).then((st) => st.isSymbolicLink(), () => false);
      if (linked && to === path.join(path.resolve(this.real, "../../.."), n) && !this.taken().some((w) => inside(to, w))) ways.set(n, to);
    }
    this.ways = ways;
    const up = path.dirname(this.root), all = await fs.readdir(up).catch(() => null), here = new Set((await fs.readdir(this.root)).map((n) => n.toLowerCase())), apps = new Map<string, string>();
    if (!all) return;
    for (const n of all.sort()) {
      const dir = path.join(up, n, "Documents"), last = n.split("~").at(-1)!;
      if (n === path.basename(this.root) || !n.includes("~") || !(await anyDocument(dir, 3))) continue;
      let name = APPS[last.toLowerCase()] ?? last[0]!.toUpperCase() + last.slice(1);
      while (here.has(name.toLowerCase()) || apps.has(name)) name += " app";
      apps.set(name, await fs.realpath(dir));
    }
    this.apps = apps;
  }

  private tell: ((dirs: string[] | null) => void) | null = null;
  private eyes = new Map<string, FSWatcher>();
  watch(changed: (dirs: string[] | null) => void): () => void {
    this.tell = changed;
    this.eye("", this.root);
    return () => { this.tell = null; for (const w of this.eyes.values()) w.close(); this.eyes.clear(); };
  }
  /** Every folder that lies elsewhere is watched as well. */
  private keepWatch(): void {
    if (!this.tell) return;
    const all = new Map([...this.apps, ...this.ways]);
    for (const [at, w] of this.eyes) if (at && !all.has(at)) { w.close(); this.eyes.delete(at); }
    for (const [at, dir] of all) if (!this.eyes.has(at)) try { this.eye(at, dir); } catch { /* the slow look finds its changes */ }
  }
  private eye(at: string, dir: string): void {
    const hit = (file: string | null) => {
      if (!file) { this.tell?.(null); return; }
      const parts = file.split(/[/\\]/).map((p) => p.normalize("NFC"));
      const d = drawerOf(parts), way = d ? d.at.split("/").filter(Boolean) : parts.slice(0, -1);
      if ((d && !NEWS.has(d.part)) || way.some((p) => folderIs(p) === "skip") || (!isSystem(dir) && isSystem(path.join(dir, file)))) return;
      this.tell?.([[...(at ? [at] : []), ...way, ...(d ? [DRAWER] : [])].join("/")]);
    };
    const w = watch(dir, { recursive: true }, (_e, file) => hit(file === null ? null : String(file)));
    w.on("error", () => { w.close(); this.eyes.delete(at); });
    this.eyes.set(at, w);
  }

  /** Null means that it certainly isn't there, or doesn't belong to this storage. Not being able to look is an error. */
  async stat(rel: string): Promise<Entry | null> {
    let full = "";
    try { full = await this.here(rel); } catch (e) { if ((e as NodeJS.ErrnoException).code) throw plainly(e); return null; }
    if (!inside(full, this.real) && this.taken().some((w) => inside(full, w))) return null;
    try {
      const st = await fs.stat(this.abs(rel)).catch(orNull);
      if (st) return entry(rel, st);
      const stub = await fs.stat(this.stub(rel)).catch(orNull);
      return stub && inCloud(rel, stub);
    } catch (e) { throw plainly(e); }
  }
  /** A file is changed by putting a new one in its place, and the old one is kept beside it. So the folder has to allow it too. */
  async may(rel: string): Promise<boolean> {
    const file = await this.here(rel).catch(() => ""), can = (p: string) => fs.access(p, constants.W_OK).then(() => true, () => false);
    return !!file && (await can(file)) && (await can(path.dirname(file)));
  }
  private stub(rel: string): string { const f = this.abs(rel); return path.join(path.dirname(f), `.${path.basename(f)}.icloud`); }

  async read(rel: string): Promise<{ bytes: Uint8Array; entry: Entry }> {
    await this.here(rel);
    if (!(await fs.stat(this.abs(rel)).catch(() => null)) && (await fs.stat(this.stub(rel)).catch(() => null))) {
      // Older Macs put a small stand-in where the file was. Asking for it brings the real one back.
      await run("brctl", ["download", this.stub(rel)]).catch(() => { throw new Error("it is still in iCloud. Open it once in Finder"); });
      for (let n = 0; n < 240 && !(await fs.stat(this.abs(rel)).catch(() => null)); n++) await new Promise((r) => setTimeout(r, 250));
    }
    // Read again if someone was saving at that very moment.
    for (let n = 0; ; n++) {
      const a = await fs.stat(this.abs(rel)), bytes = new Uint8Array(await fs.readFile(this.abs(rel))), b = await fs.stat(this.abs(rel));
      if (n > 3 || (a.mtimeMs === b.mtimeMs && a.size === b.size)) return { bytes, entry: { ...entry(rel, b), away: false } };
    }
  }

  async write(rel: string, bytes: Uint8Array, was: string | null): Promise<Entry> {
    const same = async () => { if (((await this.stat(rel))?.stamp ?? null) !== was) throw new Changed(); };
    // A link stays a link: what changes is the file it leads to.
    const file = await this.here(rel);
    await same();
    await this.room(this.abs(rel));
    return entry(rel, await writeSafely(file, bytes, was === null, same));
  }

  async move(from: string, to: string): Promise<Entry> {
    await this.here(dirOf(from)); await this.here(dirOf(to));
    const a = this.abs(from), b = this.abs(to);
    await this.room(b);
    // Something may have appeared there a moment ago. Only the file itself may be in the way, when just its capitals change.
    const there = await fs.lstat(b).catch(() => null), mine = await fs.lstat(a);
    if (there && !(there.ino === mine.ino && there.dev === mine.dev && alike(a, b))) throw new Error("there is another file with that name now");
    await fs.rename(a, b);
    return (await this.stat(to))!;
  }

  async trash(rel: string): Promise<void> {
    await this.here(dirOf(rel));
    try { await this.bin(this.abs(rel)); }
    catch {
      const to = await this.drawer(`trash/${Date.now()} ${baseOf(rel)}`, dirOf(rel));
      await this.room(to); await fs.rename(this.abs(rel), to);
    }
  }

  notes = {
    list: async (dir: string, at = ""): Promise<Note[]> => {
      const from = await this.drawer(dir, at), names = (await fs.readdir(from).catch(orNull)) ?? [], out: Note[] = [];
      for (const name of names) { const st = await fs.lstat(path.join(from, name)).catch(orNull); if (st?.isFile()) out.push({ name, stamp: `${st.size}-${st.mtimeMs}`, size: st.size }); }
      return out;
    },
    read: async (name: string, at = ""): Promise<Uint8Array | null> => fs.readFile(await this.drawer(name, at)).then((b) => new Uint8Array(b), orNull),
    write: async (name: string, bytes: Uint8Array, at = "", fresh = false): Promise<string> => {
      const file = await this.drawer(name, at); await this.room(file);
      // What another device left may still be on its way, with only a stand-in for it here.
      if (fresh && (await fs.lstat(path.join(path.dirname(file), `.${path.basename(file)}.icloud`)).catch(orNull))) throw new Changed();
      const st = await writeSafely(file, bytes, fresh); return `${st.size}-${st.mtimeMs}`;
    },
    remove: async (name: string, at = ""): Promise<void> => { await fs.rm(await this.drawer(name, at), { force: true }); },
    /** Under another name first, so that half a copy never looks like a whole one. */
    copy: async (rel: string, name: string, at = ""): Promise<void> => {
      const from = await this.here(rel), file = await this.drawer(name, at), tmp = tmpFor(file);
      await this.room(file);
      try { await fs.copyFile(from, tmp, constants.COPYFILE_FICLONE); const h = await fs.open(tmp, "r"); try { await h.sync(); } catch { /* some systems only sync what is open for writing */ } finally { await h.close(); } await fs.rename(tmp, file); } catch (e) { await fs.rm(tmp, { force: true }); throw e; }
    },
  };
}

/** What to do about a folder that the system keeps closed. */
function plainly(e: unknown): unknown {
  const { code } = e as NodeJS.ErrnoException, say = (text: string) => Object.assign(new Error(text), { code });
  if (code === "EPERM" && process.platform === "darwin") return say("the Mac keeps it closed to this app. Allow it in System Settings, under Privacy & Security, Files and Folders");
  return code === "EPERM" || code === "EACCES" ? say("you aren't allowed to open it") : code === "ENOENT" ? say("it isn't there") : e;
}

/** What an older Mac leaves behind when a file is only in iCloud: ".Letter.docx.icloud". */
const STUB = /^\.(.+)\.icloud$/i;
const inCloud = (rel: string, st: Stats): Entry => ({ path: rel, size: 0, mtime: Math.round(st.mtimeMs), stamp: `icloud-${Math.round(st.mtimeMs).toString(36)}`, away: true });
/** Whether there is anything in a folder that people would call a document. */
async function anyDocument(dir: string, deep: number): Promise<boolean> {
  const list = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of list) { const n = STUB.exec(e.name)?.[1] ?? e.name; if (!isNoise(n) && kindOf(n) !== "card" && !/^(json|xml|log|cfg|conf|ini|yaml|yml|toml)$/.test(extOf(n))) return true; }
  if (deep > 1) for (const e of list) if (e.isDirectory() && folderIs(e.name) === "open" && (isSystem(dir) || !isSystem(path.join(dir, e.name))) && (await anyDocument(path.join(dir, e.name), deep - 1))) return true;
  return false;
}

/** Cloud drives leave placeholders: full size, but nothing on the disk. Reading one downloads it. */
const isAway = (st: Stats) => st.isFile() && st.blocks === 0 && st.size > 4096;
const entry = (rel: string, st: Stats): Entry => ({ path: rel, size: st.isFile() ? st.size : 0, mtime: Math.round(st.mtimeMs), stamp: `${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}`, key: st.ino ? `${st.ino}-${Math.round(st.birthtimeMs)}` : undefined, ...(isAway(st) ? { away: true } : {}), ...(st.isDirectory() ? { folder: true } : {}) });

const tmpFor = (file: string) => path.join(path.dirname(file), `.${path.basename(file).slice(0, 60)}.${randomBytes(4).toString("hex")}.tmp`);
/**
 * Writes beside the target and swaps it in, so a crash or a full disk can't leave half a document. `fresh` means that
 * there must be no such file yet, and `same` throws if someone else has saved in the meantime. What it gives back
 * describes the file as written here, even if someone else saves right after.
 *
 * A file that this person may only read stays as it is, although its folder would let another one take its place. And one
 * that belongs to somebody else, or that has more than one name, is written into: another one in its place would have
 * another owner, and the rights that come with that.
 */
async function writeSafely(file: string, bytes: Uint8Array, fresh = false, same: () => Promise<void> = async () => {}): Promise<Stats> {
  const tmp = tmpFor(file), was = await fs.stat(file).catch(() => null), mode = was?.mode ?? 0o666, into = !!was && !fresh && (was.nlink > 1 || (!!process.getuid && was.uid !== process.getuid()));
  if (was) try { await fs.access(file, constants.W_OK); } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EPERM" && process.platform === "darwin" && /chg/.test((await run("/usr/bin/stat", ["-f", "%Sf", file]).catch(() => ({ stdout: "" }))).stdout)) throw new Error("it is locked. Unlock it in Finder, under Get Info");
    throw e;
  }
  let st: Stats;
  try {
    // On a Mac, a copy takes along what isn't in the contents: tags, comments, and the day it was made.
    const like = !!was && process.platform === "darwin" && (await run("/bin/cp", ["-cp", file, tmp]).then(() => fs.chmod(tmp, mode | 0o600)).then(() => true, () => false));
    if (was && !like) await fs.rm(tmp, { force: true });
    const h = await fs.open(tmp, like ? "r+" : "wx", mode);
    try { if (like) await h.truncate(0); await h.writeFile(bytes); if (was && process.platform !== "win32") await h.chmod(mode); await h.sync(); st = await h.stat(); } finally { await h.close(); }
    if (into) {
      // The whole text lies beside it until this is done.
      await same();
      const g = await fs.open(file, "r+");
      try { await g.truncate(0); await g.writeFile(bytes); await g.sync(); st = await g.stat(); } finally { await g.close(); }
      await fs.rm(tmp, { force: true }); return st;
    }
    for (let n = 0; ; n++) {
      await same();
      if (fresh) {
        // Unlike a rename, this can't replace a file that has just appeared.
        const wrong = await fs.link(tmp, file).then(() => "", (e: NodeJS.ErrnoException) => e.code ?? "?");
        if (!wrong) { await fs.rm(tmp, { force: true }); return st; }
        if (wrong === "EEXIST" || (await fs.lstat(file).catch(() => null))) throw new Changed();
      }
      try { await fs.rename(tmp, file); return st; }
      catch (e) {
        // On Windows the file can be briefly locked by a virus scanner or by Word itself.
        if (n >= 8 || !["EPERM", "EBUSY", "EACCES"].includes((e as NodeJS.ErrnoException).code ?? "")) throw e;
        await new Promise((r) => setTimeout(r, 60 * (n + 1)));
      }
    }
  } catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
}
