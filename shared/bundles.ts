// Folders that pretend to be one file. Most of them only get a card on the wall, but some hold writing:
// a Scrivener project is opened up into its texts, in the order of its binder, and a Pages document or an RTF
// with pictures that is really a folder is handed over as a zip, so that it reads like any other file.
import type { Disk, Entry, Note } from "./disk.ts";
import { folderIs } from "./disk.ts";
import { together, unescape } from "./net.ts";
import { baseOf, dirOf, extOf, join } from "./paths.ts";
import { zipUp } from "./zip.ts";

/** What is worth reading in each kind of folder. */
const INSIDE: Record<string, RegExp> = {
  pages: /^(preview\.jpe?g|preview-web\.jpe?g|\.iwp\w*|QuickLook\/(Preview\.pdf|Thumbnail\.jpe?g)|Index\.zip|Index\/.+\.iwa|index\.(xml|apxl))$/i,
  rtfd: /^[^/]+\.(rtf|png|jpe?g|gif|webp)$/i,
  textbundle: /^(text\.\w+|assets\/[^/]+\.(png|jpe?g|gif|webp))$/i,
};
INSIDE.numbers = INSIDE.key = INSIDE.pages!;
const MOST = 80 * 1024 * 1024;
/** No novel needs a binder larger than this, with more in it, or with folders deeper inside each other. */
const MOST_BINDER = 30 * 1024 * 1024, MOST_ITEMS = 50_000, DEEPEST = 40;

const isProject = (name: string) => /\.scriv$/i.test(name);
/** The Scrivener project that a path is in, or is. */
export function projectOf(path: string): string | null { const m = /^(.*?\.scriv)(?:\/|$)/i.exec(path); return m ? m[1]! : null; }
/** The folder on the wall whose drawer has what is written about a document. Nothing is ever left inside a project. */
export const homeOf = (path: string): string => dirOf(projectOf(path) ?? path);
/** The outermost folder on the way that acts as one file. */
const bundleOf = (dir: string): string | null => { const parts = dir.split("/"), i = parts.findIndex((p) => folderIs(p) === "one"); return i < 0 ? null : parts.slice(0, i + 1).join("/"); };

interface Project { at: number; /** What each folder of the binder has in it. */ dirs: Map<string, { files: Entry[]; dirs: string[] }>; /** Where the contents of each text really are. */ real: Map<string, string> }
const THEIRS = "It is part of a Scrivener project. Change it in Scrivener, and the wall follows.";

export class Bundles implements Disk {
  readonly inner: Disk;
  readonly pace: number;
  readonly look?: Disk["look"];
  readonly watch?: Disk["watch"];
  readonly may?: Disk["may"];
  readonly flat?: boolean;
  readonly notes: Disk["notes"];
  private projects = new Map<string, Promise<Project | null>>();

  constructor(inner: Disk) {
    this.inner = inner; this.pace = inner.pace;
    this.notes = { ...inner.notes, list: (d: string, at?: string): Promise<Note[]> => inner.notes.list(d, at), copy: async (path, name, at) => inner.notes.copy(projectOf(path) ? await this.fileOf(path) : path, name, at) };
    this.flat = inner.flat;
    if (inner.may) this.may = async (path) => !projectOf(path) && inner.may!(path);
    if (inner.look) this.look = (dir) => this.lookIn(dir);
    if (inner.watch) this.watch = (changed) => inner.watch!((dirs) => { if (!dirs) { this.projects.clear(); changed(null); } else changed([...new Set(dirs.flatMap((d) => this.mind(d)))]); });
  }

  // ── Looking ───────────────────────────────────────────────────────────────

  async walk(found: (files: Entry[]) => void, stop: () => boolean): Promise<{ blind: string[]; drawers: string[] }> {
    const kept: Entry[] = [], blind: string[] = [];
    this.projects.clear();
    const r = await this.inner.walk((files) => { const now: Entry[] = []; for (const e of files) (e.folder && this.opens(e.path) ? kept : now).push(e); if (now.length) found(now); }, stop);
    for (const e of kept) {
      if (stop()) break;
      try {
        if (!isProject(e.path)) { found([await this.summed(e)]); continue; }
        const p = await this.project(e.path);
        if (p) found([...p.dirs.values()].flatMap((d) => d.files)); else found([e]);
      } catch { blind.push(e.path); }
    }
    return { blind: [...r.blind, ...blind], drawers: r.drawers };
  }
  private opens(path: string): boolean { return isProject(path) || extOf(path) in INSIDE; }

  private async lookIn(dir: string): Promise<{ files: Entry[]; dirs: string[]; drawer?: boolean } | null> {
    const at = projectOf(dir);
    if (at) return (await this.project(at))?.dirs.get(dir) ?? null;
    const r = await this.inner.look!(dir);
    if (!r) return null;
    const files: Entry[] = [], dirs = [...r.dirs];
    for (const e of r.files) {
      if (!e.folder || !this.opens(e.path)) files.push(e);
      else if (!isProject(e.path)) files.push(await this.summed(e));
      else if (await this.project(e.path)) dirs.push(baseOf(e.path)); else files.push(e);
    }
    return { files, dirs, drawer: r.drawer };
  }
  /** Something changed in this folder. Which folders on the wall is that? */
  private mind(dir: string): string[] {
    const b = bundleOf(dir);
    if (!b) return [dir];
    if (!isProject(b)) return [dirOf(b)];
    const known = this.shown.get(b);
    this.projects.delete(b);
    return known ? [b, ...known] : [dirOf(b)];
  }
  private shown = new Map<string, string[]>();

  /** Everything in one of these folders, however deep. */
  private async within(path: string): Promise<Entry[]> {
    if (this.inner.inside) return this.inner.inside(path);
    const out: Entry[] = [], queue = [path];
    await together(queue, 12, async (d) => { const r = await this.inner.look!(d); if (r) { for (const f of r.files) out.push(f); for (const k of r.dirs) queue.push(join(d, k)); } }, () => false);
    return out.sort((a, b) => (a.path < b.path ? -1 : 1));
  }
  private async worth(path: string): Promise<Entry[]> { const re = INSIDE[extOf(path)]!; return (await this.within(path)).filter((e) => re.test(e.path.slice(path.length + 1))); }
  /** A folder's own date says little about what is in it. */
  private async summed(e: Entry): Promise<Entry> {
    const all = await this.worth(e.path), size = all.reduce((s, f) => s + f.size, 0), mtime = all.reduce((m, f) => Math.max(m, f.mtime), 0) || e.mtime;
    return { ...e, size, mtime, stamp: `${all.length}-${size.toString(36)}-${mtime.toString(36)}`, ...(all.some((f) => f.away) ? { away: true } : {}) };
  }

  // ── Scrivener ─────────────────────────────────────────────────────────────

  private project(path: string): Promise<Project | null> {
    const have = this.projects.get(path);
    if (have) return have;
    const p = this.open(path);
    this.projects.set(path, p);
    p.catch(() => this.projects.delete(path));
    // Good for a moment only: looking at every folder of the binder one by one shouldn't read it every time.
    p.then(() => { const t = setTimeout(() => { if (this.projects.get(path) === p) this.projects.delete(path); }, 3000); (t as { unref?: () => void }).unref?.(); }, () => {});
    return p;
  }
  private async open(path: string): Promise<Project | null> {
    const all = await this.within(path), map = all.find((e) => /\.scrivx$/i.test(e.path) && dirOf(e.path) === path);
    if (!map || map.size > MOST_BINDER) return null;
    const items = binder(new TextDecoder().decode((await this.inner.read(map.path)).bytes)), files = new Map<string, Entry>();
    for (const e of all) {
      // Version 3 keeps each text in a folder of its own; the ones before number them.
      const rel = e.path.slice(path.length + 1), m = /^Files\/Data\/([^/]+)\/content\.(?!styles$|comments$)\w+$/i.exec(rel) ?? /^Files\/Docs\/(\d+)\.\w+$/i.exec(rel);
      if (m) files.set(m[1]!.toUpperCase(), e);
    }
    const p: Project = { at: Date.now(), dirs: new Map(), real: new Map() };
    let seq = 0;
    const put = (list: Item[], dir: string, own?: { item: Item; e: Entry }) => {
      const here: { files: Entry[]; dirs: string[] } = { files: [], dirs: [] }, taken = new Set<string>(), tried = new Map<string, number>();
      const free = (name: string, ext: string) => { const key = `${name}/${ext}`; for (let n = tried.get(key) ?? 1; ; n++) { const tail = n > 1 ? ` ${n}` : "", s = `${named(name).slice(0, 180 - tail.length)}${tail}${ext}`, low = s.toLowerCase(); if (!taken.has(low)) { taken.add(low); tried.set(key, n + 1); return s; } } };
      const text = (item: Item, e: Entry) => { const ext = extOf(e.path), title = item.title || "Untitled", name = free(extOf(title) === ext ? title.slice(0, -ext.length - 1) : title, `.${ext}`); here.files.push({ ...e, path: join(dir, name), seq: ++seq }); p.real.set(join(dir, name), e.path); };
      p.dirs.set(dir, here);
      if (own) text(own.item, own.e);
      for (const i of list) {
        if (i.type === "TrashFolder") continue;
        const e = files.get(i.id.toUpperCase());
        if (!i.kids.length) { if (e) text(i, e); continue; }
        const name = free(i.title || "Untitled", "");
        here.dirs.push(name);
        put(i.kids, join(dir, name), e ? { item: i, e } : undefined);
      }
    };
    put(items, path);
    // A project that can't be made sense of is still worth a card.
    if (!p.real.size) return null;
    this.shown.set(path, [...p.dirs.keys()].filter((d) => d !== path));
    return p;
  }
  /** The file that really holds one of a project's texts. */
  async fileOf(path: string): Promise<string> { const at = projectOf(path), real = at && ((await this.project(at))?.real.get(path) ?? (this.projects.delete(at), (await this.project(at))?.real.get(path))); if (!real) throw new Error("It isn't in the project any more."); return real; }

  // ── Reading and changing ──────────────────────────────────────────────────

  /** The one file that holds a document, or null when it has to be put together from several. */
  async plain(path: string): Promise<string | null> { if (projectOf(path)) return this.fileOf(path); return extOf(path) in INSIDE && (await this.inner.stat(path))?.folder ? null : path; }

  async stat(path: string): Promise<Entry | null> {
    const at = projectOf(path);
    if (at && at !== path) return (await this.project(at))?.dirs.get(dirOf(path))?.files.find((e) => e.path === path) ?? null;
    const e = await this.inner.stat(path);
    if (extOf(path) in INSIDE && (e?.folder || (!e && this.inner.inside))) { const all = await this.worth(path); if (e || all.length) return this.summed(e ?? { path, size: 0, mtime: 0, stamp: "", folder: true }); }
    return e;
  }
  async read(path: string): Promise<{ bytes: Uint8Array; entry: Entry }> {
    if (projectOf(path)) { const r = await this.inner.read(await this.fileOf(path)), e = await this.stat(path); return { bytes: r.bytes, entry: { ...r.entry, path, ...(e?.seq ? { seq: e.seq } : {}) } }; }
    if (extOf(path) in INSIDE) {
      const e = await this.stat(path);
      if (e?.folder) {
        if (e.size > MOST) throw new Error("It is too big to show.");
        const files: [string, Uint8Array][] = [];
        for (const f of await this.worth(path)) files.push([f.path.slice(path.length + 1), (await this.inner.read(f.path)).bytes]);
        return { bytes: zipUp(files), entry: { ...e, away: undefined } };
      }
    }
    return this.inner.read(path);
  }
  write(path: string, bytes: Uint8Array, was: string | null): Promise<Entry> { return projectOf(path) ? Promise.reject(new Error(THEIRS)) : this.inner.write(path, bytes, was); }
  move(from: string, to: string): Promise<Entry> { return projectOf(from) ? Promise.reject(new Error(THEIRS)) : this.inner.move(from, to); }
  trash(path: string): Promise<void> { return projectOf(path) ? Promise.reject(new Error(THEIRS)) : this.inner.trash(path); }
}

/** Titles only ever become names on the wall, so all they can't have is the sign that divides folders. */
const named = (title: string) => title.replace(/\//g, "\u2215").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 180) || "Untitled";
interface Item { id: string; type: string; title: string; named: boolean; kids: Item[] }
/** The binder: every text and folder of the project, in order. Empty when it makes no sense. */
export function binder(xml: string): Item[] {
  const top: Item[] = [], open: Item[] = [], from = xml.indexOf("<Binder>"), to = xml.lastIndexOf("</Binder>"), inside = from < 0 || to < from ? "" : xml.slice(from + 8, to);
  let many = 0;
  // Behind the last ">" there is no tag to look for, and looking would take very long.
  for (const m of inside.slice(0, inside.lastIndexOf(">") + 1).matchAll(/<BinderItem\b([^>]*?)(\/?)>|<\/BinderItem>|<Title>([^<]*)<\/Title>/g)) {
    if (m[3] !== undefined) { const i = open.at(-1); if (i && !i.named) { i.title = unescape(m[3]).trim(); i.named = true; } continue; }
    if (m[1] === undefined) { open.pop(); continue; }
    const item: Item = { id: /\b(?:UUID|ID)="([^"]*)"/.exec(m[1])?.[1] ?? "", type: /\bType="([^"]*)"/.exec(m[1])?.[1] ?? "", title: "", named: false, kids: [] };
    (open.at(-1)?.kids ?? top).push(item);
    if (!m[2]) open.push(item);
    if (++many > MOST_ITEMS || open.length > DEEPEST) return [];
  }
  return top;
}
