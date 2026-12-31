// A folder on this computer, opened in the browser. Chrome and Edge let a page read and write a folder that
// someone has picked for it; the page never learns where on the disk it is.
import { Changed, type Disk, DRAWER, drawerOf, type Entry, folderIs, inDrawer, NEWS, type Note } from "../../shared/disk.ts";
import { together } from "../../shared/net.ts";
import { baseOf, dirOf, isNoise, join } from "../../shared/paths.ts";

type Dir = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> };
interface Observer { observe(h: FileSystemHandle, o: { recursive: boolean }): Promise<void>; disconnect(): void }
declare const FileSystemObserver: (new (fn: (records: { type: string; relativePathComponents: string[] }[]) => void) => Observer) | undefined;

const missing = (e: unknown) => e instanceof DOMException && (e.name === "NotFoundError" || e.name === "TypeMismatchError");

export class PickedDisk implements Disk {
  readonly pace: number;
  private root: Dir;
  constructor(root: FileSystemDirectoryHandle) { this.root = root as Dir; this.pace = typeof FileSystemObserver === "function" ? 60 : 12; }

  private async dir(path: string, make = false): Promise<Dir> { let d: Dir = this.root; for (const p of path.split("/").filter(Boolean)) d = (await d.getDirectoryHandle(p, { create: make })) as Dir; return d; }
  private async file(path: string, make = false): Promise<FileSystemFileHandle> { return (await this.dir(dirOf(path), make)).getFileHandle(baseOf(path), { create: make }); }
  private entry(path: string, f: File): Entry { return { path, size: f.size, mtime: f.lastModified, stamp: `${f.size.toString(36)}-${f.lastModified.toString(36)}` }; }

  async walk(found: (files: Entry[]) => void, stop: () => boolean): Promise<{ blind: string[]; drawers: string[] }> {
    const blind: string[] = [], drawers: string[] = [], queue = [""];
    await together(queue, 12, async (dir) => {
      try { const r = await this.list(dir); if (!r) { if (!dir) throw new Error("the folder isn't there any more"); return; } if (r.drawer) drawers.push(dir); for (const d of r.dirs) queue.push(join(dir, d)); if (r.shut.length > 20) blind.push(dir); else for (const n of r.shut) blind.push(join(dir, n)); if (r.files.length) found(r.files); }
      catch (e) { if (!dir) throw e; blind.push(dir); }
    }, stop);
    return { blind, drawers };
  }
  async look(dir: string): Promise<{ files: Entry[]; dirs: string[]; drawer: boolean } | null> { const r = await this.list(dir); return r && { files: r.files, dirs: [...r.dirs, ...r.shut], drawer: r.drawer }; }
  /** Files that are there and can't be looked at right now come back in `shut`. */
  private async list(dir: string): Promise<{ files: Entry[]; dirs: string[]; shut: string[]; drawer: boolean } | null> {
    const files: Entry[] = [], dirs: string[] = [], shut: string[] = [], wait: Promise<void>[] = [];
    let drawer = false;
    try {
      const d = await this.dir(dir);
      for await (const h of d.values()) {
        const name = h.name.normalize("NFC");
        if (h.kind === "directory") { const is = folderIs(name); if (name === DRAWER) drawer = true; if (is === "open") dirs.push(name); else if (is === "one") files.push({ path: join(dir, name), size: 0, mtime: 0, stamp: "folder", folder: true }); }
        else if (!isNoise(name)) wait.push((h as FileSystemFileHandle).getFile().then((f) => { files.push(this.entry(join(dir, name), f)); }, (e) => { if (!missing(e)) shut.push(name); }));
      }
      await Promise.all(wait);
    } catch (e) { if (missing(e)) return null; throw e; }
    return { files, dirs, shut, drawer };
  }
  watch(changed: (dirs: string[] | null) => void): () => void {
    if (typeof FileSystemObserver !== "function") throw new Error("This browser can't watch folders.");
    const o = new FileSystemObserver((records) => { const dirs = records.map((r) => r.relativePathComponents).filter((p) => { const d = drawerOf(p); return !d || NEWS.has(d.part); }); if (records.some((r) => r.type === "errored" || r.type === "unknown")) changed(null); else if (dirs.length) changed(dirs.map((p) => { const d = drawerOf(p); return d ? join(d.at, DRAWER) : p.slice(0, -1).join("/"); })); });
    void o.observe(this.root, { recursive: true }).catch(() => {});
    return () => o.disconnect();
  }
  async stat(path: string): Promise<Entry | null> {
    try { return this.entry(path, await (await this.file(path)).getFile()); }
    catch (e) { if (!missing(e)) throw e; if ((e as DOMException).name !== "TypeMismatchError") return null; return { path, size: 0, mtime: 0, stamp: "folder", folder: true }; }
  }
  async read(path: string): Promise<{ bytes: Uint8Array; entry: Entry }> { const f = await (await this.file(path)).getFile(); return { bytes: new Uint8Array(await f.arrayBuffer()), entry: this.entry(path, f) }; }

  private async put(path: string, data: Uint8Array | File): Promise<void> {
    const there = await this.stat(path), dir = await this.dir(dirOf(path), true);
    try {
      // The browser writes beside the file and swaps it in when everything has arrived.
      const w = await (await this.file(path, true)).createWritable();
      try { await w.write(data as FileSystemWriteChunkType); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; }
    } catch (e) {
      // To write to a new file, it has to be made first. An empty one must not stay behind.
      if (!there && (await this.stat(path).catch(() => null))?.size === 0) await dir.removeEntry(baseOf(path)).catch(() => {});
      throw e;
    }
  }
  async write(path: string, bytes: Uint8Array, was: string | null): Promise<Entry> { if (((await this.stat(path))?.stamp ?? null) !== was) throw new Changed(); await this.put(path, bytes); return (await this.stat(path))!; }
  async move(from: string, to: string): Promise<Entry> {
    const h = (await this.file(from)) as FileSystemFileHandle & { move?(to: Dir, name: string): Promise<void> };
    let done = false;
    if (h.move && from.toLowerCase() !== to.toLowerCase()) try { await h.move(await this.dir(dirOf(to), true), baseOf(to)); done = true; } catch { /* not for real folders in every version; copy instead */ }
    if (!done) {
      const copy = new Uint8Array(await (await h.getFile()).arrayBuffer()), old = await this.dir(dirOf(from));
      if (from.toLowerCase() !== to.toLowerCase()) { await this.put(to, copy); await old.removeEntry(baseOf(from)); }
      else {
        // Only its capitals change, and the browser takes both names for the same file. So there is a second copy until the new name is written.
        const aside = join(dirOf(from), `.${baseOf(from)}.${Date.now().toString(36)}.tmp`);
        await this.put(aside, copy); await old.removeEntry(baseOf(from));
        try { await this.put(to, copy); } catch (e) { await this.put(from, copy).catch(() => { throw new Error(`the file is safe, but it is called ${baseOf(aside)} now`); }); await old.removeEntry(baseOf(aside)).catch(() => {}); throw e; }
        await old.removeEntry(baseOf(aside)).catch(() => {});
      }
    }
    return (await this.stat(to))!;
  }
  async trash(path: string): Promise<void> { const f = await (await this.file(path)).getFile(); await this.put(inDrawer(dirOf(path), `trash/${Date.now()} ${baseOf(path)}`), f); await (await this.dir(dirOf(path))).removeEntry(baseOf(path)); }

  notes = {
    list: async (dir: string, at = ""): Promise<Note[]> => { const out: Note[] = []; try { for await (const h of (await this.dir(inDrawer(at, dir))).values()) if (h.kind === "file") { const f = await (h as FileSystemFileHandle).getFile(); out.push({ name: h.name, stamp: `${f.size}-${f.lastModified}`, size: f.size }); } } catch (e) { if (!missing(e)) throw e; /* nothing there yet */ } return out; },
    read: async (name: string, at = ""): Promise<Uint8Array | null> => { try { return new Uint8Array(await (await (await this.file(inDrawer(at, name))).getFile()).arrayBuffer()); } catch (e) { if (missing(e)) return null; throw e; } },
    write: async (name: string, bytes: Uint8Array, at = "", fresh = false): Promise<void> => { if (fresh) await this.write(inDrawer(at, name), bytes, null); else await this.put(inDrawer(at, name), bytes); },
    remove: async (name: string, at = ""): Promise<void> => { await (await this.dir(dirOf(inDrawer(at, name)))).removeEntry(baseOf(name)).catch(() => {}); },
    copy: async (path: string, name: string, at = ""): Promise<void> => this.put(inDrawer(at, name), await (await this.file(path)).getFile()),
  };
}
