import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { homedir, hostname } from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { app, BrowserWindow, dialog, ipcMain, Menu, type MenuItemConstructorOptions, nativeImage, nativeTheme, net, powerMonitor, protocol, safeStorage, session, shell } from "electron";
import { projectOf } from "../shared/bundles.ts";
import { randomId, sha256 } from "../shared/disk.ts";
import type { Left } from "../shared/find.ts";
import { sameFiles, themes } from "../shared/insights.ts";
import { plain } from "../shared/net.ts";
import { message, type Place } from "../shared/place.ts";
import { S3Disk, s3From } from "../shared/s3.ts";
import { HOW } from "../shared/skim.ts";
import type { GroupPatch, MetaPatch, Place as Spot } from "../shared/types.ts";
import { davFrom } from "../shared/webdav.ts";
import { readWord } from "../shared/blood.ts";
import { type Allowed, Agents } from "./agents.ts";
import { bridge } from "./bridge.ts";
import { connectTo, ways } from "./connect.ts";
import { LocalDisk } from "./disk.ts";
import { glimpse, stopGlimpses } from "./glimpse.ts";
import { spots } from "./found.ts";
import { isRemote, remotes } from "./rclone.ts";
import { HandOff, openHere } from "./handoff.ts";
import { keepFile, readKept } from "./own.ts";
import { mayLeave } from "./leave.ts";
import { type StoreAt, Storages, stillThat, type Synced, type WallAt, within } from "./storages.ts";
import { Sync } from "./sync.ts";

const mac = process.platform === "darwin", win32 = process.platform === "win32";
const UI = path.join(import.meta.dirname, "wall"), HOME = "app://wall/";
const CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' blob: data:; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";
const TYPES: Record<string, string> = { html: "text/html", js: "text/javascript", mjs: "text/javascript", css: "text/css", wasm: "application/wasm", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", svg: "image/svg+xml", png: "image/png", json: "application/json" };

app.setName("FileWall");
// Until version 0.2.0 it was called Wall. What it remembers from then stays in use.
const earlier = path.join(app.getPath("appData"), "Wall");
if (!existsSync(app.getPath("userData")) && existsSync(path.join(earlier, "settings.json"))) app.setPath("userData", earlier);
if (process.env.WALL_DATA) app.setPath("userData", process.env.WALL_DATA);
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

// ── What the app remembers ──────────────────────────────────────────────────

interface Settings { device: string; /** Who is at this computer, as other people in the same folders see it. */ person?: { id: string; name: string }; walls: WallAt[]; open: string | null; /** By storage. */ cloud: Record<string, Synced>; lastCloud: string | null; bounds: Electron.Rectangle | null; /** The ground of the look that is on, so the window opens in it. */ tone?: { board: string; dark: boolean }; agents?: Allowed; folder?: string | null; recent?: string[] }
const settingsFile = () => path.join(app.getPath("userData"), "settings.json");
let settings: Settings = { device: "", walls: [], open: null, cloud: {}, lastCloud: null, bounds: null };
/** Version 0.1 knew only folders. */
function upgrade(): void {
  settings.device ||= randomId(); settings.person ??= { id: randomId(), name: "" };
  for (const root of [...(settings.recent ?? [])].reverse()) if (!settings.walls.some((w) => w.stores[0]?.where === root)) settings.walls.unshift({ id: randomId(), name: path.basename(root) || root, used: 0, stores: [{ kind: "folder", name: path.basename(root) || root, where: root, x: 0, y: 0 }] });
  if (settings.folder) settings.open ??= settings.walls.find((w) => w.stores[0]?.where === settings.folder)?.id ?? null;
  delete settings.recent; delete settings.folder;
}
let saving: Promise<void> = Promise.resolve();
const remember = (): Promise<void> => (saving = saving.catch(() => {}).then(() => keepFile(settingsFile(), settings)));
/** Keys are locked with the keychain of this computer. Without one they last until you quit. */
const untilQuit = new Map<string, string>();
const lock = (key: string) => { if (safeStorage.isEncryptionAvailable()) return safeStorage.encryptString(key).toString("base64"); const name = `until-quit:${randomId()}`; untilQuit.set(name, key); return name; };
const unlock = (s: string) => { try { return !s ? "" : s.startsWith("until-quit:") ? (untilQuit.get(s) ?? "") : safeStorage.decryptString(Buffer.from(s, "base64")); } catch { return ""; } };

// ── The open wall ───────────────────────────────────────────────────────────

let win: BrowserWindow | null = null, now: Storages | null = null, lent: HandOff | null = null, quitting = false, flushed: ((saved: boolean) => void) | null = null, /** The window has a wall in it that can be written on. */ writable = false;
const device = hostname().replace(/\.(local|lan|home)$/i, "").replace(/-/g, " ") || "This computer";
const send = (e: unknown) => { if (win && !win.isDestroyed()) win.webContents.send("wall", e); };
const nameOf = (w: WallAt) => (w.stores.length > 1 && w.name === w.stores[0]?.name ? `${w.name} and ${w.stores.length - 1} more` : w.name);
const info = () => now && { id: now.wall.id, name: nameOf(now.wall), parts: now.parts(), ...now.hub.rows() };
const cloudOf = (place: Place, at: StoreAt): Synced | undefined => {
  const c = settings.cloud[place.id] ?? settings.cloud[at.where];
  if (!c || !stillThat(c, at.where, existsSync)) return undefined;
  if (c.where !== at.where) { c.where = at.where; void remember(); }
  return c;
};

// ── Agents ──────────────────────────────────────────────────────────────────

/** An agent starts this same program with --mcp. That one has no window, and only passes things on. */
const passing = process.argv.includes("--mcp");
let seeking: AbortController | null = null;
let agents: Agents | null = null, askSeq = 0, words: WebAssembly.Module | null = null;
const asks = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
/** Asks the window something on behalf of an agent. */
function askWindow(what: string, by: string, data: unknown, ms = 15_000): Promise<unknown> {
  if (!win || win.isDestroyed()) return Promise.reject(new Error("FileWall has no window open."));
  const ask = ++askSeq;
  if (what === "allow") { win.flashFrame?.(true); if (mac && !win.isFocused()) app.dock?.bounce("informational"); }
  return new Promise<unknown>((ok, no) => {
    const late = setTimeout(() => { asks.delete(ask); send({ type: "ask", ask, what: "never mind", by, data: null }); no(new Error("FileWall didn't answer in time.")); }, ms), done = () => { clearTimeout(late); asks.delete(ask); };
    asks.set(ask, { ok: (v) => { done(); ok(v); }, no: (e) => { done(); no(e); } });
    send({ type: "ask", ask, what, by, data });
  });
}
function startAgents(): void {
  agents = new Agents({
    data: app.getPath("userData"), hub: () => now?.hub ?? null, proposals: () => now?.proposals ?? null, find: (q, parts) => now?.find(q, parts) ?? [], ask: askWindow, changed: () => send({ type: "agents" }), did: (by, say, n, can) => send({ type: "did", by, say, n, can }),
    words: (id) => { for (const o of now?.open.values() ?? []) if (o.place.docs.has(id)) return o.keeper.skimOf(id)?.text; return undefined; },
    word: (bytes) => { words ??= new WebAssembly.Module(readFileSync(path.join(import.meta.dirname, "read.wasm"))); return readWord(words, bytes); },
  }, settings.agents);
  void agents.start().catch((e) => send({ type: "notice", tone: "warn", text: `Agents can't connect: ${message(e)}` }));
}
const program = { exe: process.execPath, app: app.isPackaged ? null : app.getAppPath(), bridge: path.join(import.meta.dirname, "bridge.cjs"), data: () => app.getPath("userData") };

/** The window saves what is being written. If it can't, only the person decides whether to go on. */
const saveWindow = (go: string): Promise<boolean> => !writable || !win || win.isDestroyed() || win.webContents.isCrashed() ? Promise.resolve(true) : mayLeave(
  () => new Promise<boolean>((ok) => { flushed = ok; send({ type: "command", name: "flush" }); }),
  async () => (await dialog.showMessageBox(win!, { type: "warning", message: "Something you wrote isn't saved yet", detail: "It couldn't be put in its file. The wall keeps a draft of it and offers it to you the next time you open this wall. If you stay, it keeps trying to save.", buttons: ["Keep Writing", go], defaultId: 0, cancelId: 0, noLink: true })).response === 1,
);
const orStay = async (): Promise<void> => { if (!(await saveWindow("Leave Anyway"))) throw new Error("This wall stays open, because something you wrote isn't saved yet."); };

async function openWall(wall: WallAt, quiet = false): Promise<void> {
  await orStay();
  await shut();
  if (!settings.walls.includes(wall)) settings.walls.unshift(wall);
  wall.used = Date.now();
  settings.open = wall.id;
  settings.walls = settings.walls.sort((a, b) => b.used - a.used).slice(0, 30);
  const next: Storages = (now = new Storages(wall, {
    device, deviceId: settings.device, who: () => settings.person!, twin: (id) => { settings.device = id; void remember(); }, data: app.getPath("userData"), reader: path.join(import.meta.dirname, "reader.mjs"), looker: path.join(import.meta.dirname, "looker.mjs"), trash: (f) => shell.trashItem(f), unlock,
    cloud: (place, at) => { const c = cloudOf(place, at); return c ? { url: c.url, key: unlock(c.key) } : null; }, changed: () => void remember(),
    // What an older wall still has to say doesn't concern the one that is open now.
    tell: (e) => { if (now === next) send(e.type === "parts" ? { type: "parts", parts: next.parts(), name: nameOf(wall) } : e); },
  }));
  next.readers.careful = powerMonitor.isOnBatteryPower();
  lent = new HandOff(path.join(app.getPath("userData"), "handed out"), next.hub, (text) => send({ type: "notice", tone: "warn", text }));
  const mine = lent;
  await next.start();
  // Copies of files that another program changed, and that never got back the last time.
  setTimeout(() => { if (lent === mine) void mine.recover().catch(() => {}); }, 3000);
  await remember();
  menu();
  win?.setTitle(nameOf(wall));
  if (!quiet) { send({ type: "wall", wall: info() }); writable = true; }
}
const folderAt = (root: string): StoreAt => ({ kind: "folder", name: path.basename(root) || root, where: path.resolve(root), x: null, y: null });
/** The wall that is made of just this folder, or a new one. */
async function openFolder(root: string, quiet = false): Promise<void> {
  const at = folderAt(root), old = settings.walls.find((w) => w.stores.length === 1 && w.stores[0]!.kind === "folder" && w.stores[0]!.where === at.where);
  await openWall(old ?? { id: randomId(), name: at.name, stores: [at], used: 0 }, quiet);
}
/** Puts a storage on the wall that is open, or on a new one of its own. */
async function put(at: StoreAt, add: boolean): Promise<void> {
  if (!add || !now) { const old = settings.walls.find((w) => w.stores.length === 1 && w.stores[0]!.kind === at.kind && w.stores[0]!.where === at.where); if (old) old.stores[0] = { ...at, x: old.stores[0]!.x, y: old.stores[0]!.y }; await openWall(old ?? { id: randomId(), name: at.name, stores: [at], used: 0 }); return; }
  await now.add(at);
  await remember();
  win?.setTitle(nameOf(now.wall));
}
async function shut(): Promise<void> { const was = now; writable = false; await lent?.close(); lent = null; now = null; await was?.close(); }

/** "wall.example.com" and "https://wall.example.com/#abc" both work. Keys never travel unencrypted. */
function cloudUrl(typed: string): string {
  const u = new URL(/^https?:\/\//i.test(typed.trim()) ? typed.trim() : `https://${typed.trim()}`), here = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
  if (u.protocol !== "https:" && !here) throw new Error("The address has to start with https, or your key would travel in the open.");
  return u.origin;
}

// ── What the window may ask for ─────────────────────────────────────────────

const need = () => { if (!now) throw new Error("No wall is open."); return now; };
const hub = () => need().hub;
/** Only files that are really on this computer have a path to show. */
const fileOf = (id: string) => { const p = hub().of(id), d = p?.docs.get(id); if (!p || !d) throw new Error("That document isn't on the wall any more."); const disk = p.disk.inner; if (!(disk instanceof LocalDisk)) throw new Error("That file isn't on this computer."); return disk.abs(projectOf(d.path) ?? d.path); };
/** Folders the window was told about. It can't ask for any others without the person picking them. */
let offered = new Set<string>();
const spotAt = (at: string, name: string): StoreAt => ({ ...(isRemote(at) ? { kind: "server", where: at, x: null, y: null } : folderAt(at)), name: String(name).slice(0, 80) }) as StoreAt;
/** The cloud that was last listed, so that a wall can be brought down from it. */
let asked: { url: string; key: string } | null = null;
const listRecent = () => settings.walls.filter((w) => w.id !== now?.wall.id && w.stores.length).map((w) => ({ id: w.id, name: nameOf(w), where: w.stores.map((s) => (s.kind === "folder" ? s.where.replace(homedir(), "~") : s.where)).join(", "), there: w.stores.some((s) => s.kind !== "folder" || existsSync(s.where)) }));
const pickFolder = async (title: string, buttonLabel: string, defaultPath?: string) => (await dialog.showOpenDialog(win!, { title, buttonLabel, defaultPath, properties: ["openDirectory", "createDirectory"] })).filePaths[0];

const calls: Record<string, (...a: never[]) => unknown> = {
  load: async () => {
    if (!now) {
      // "Wall /some/folder" opens that folder. While developing, the first word is the app itself.
      const words = process.argv.slice(1).filter((a) => !a.startsWith("-")).slice(app.isPackaged ? 0 : 1), root = words.find((a) => existsSync(a) && statSync(a).isDirectory()), wall = settings.walls.find((w) => w.id === settings.open);
      const wrong = (e: unknown) => setTimeout(() => send({ type: "notice", tone: "warn", text: message(e) }), 500);
      if (root) await openFolder(root, true).catch(wrong); else if (wall) await openWall(wall, true).catch(wrong);
      for (const [at, why] of (now as Storages | null)?.missing ?? []) wrong(new Error(`${at.name} isn't on the wall right now: ${why}`));
    } else for (const [id, o] of now.open) if (o.sync) send({ type: "sync", part: id, sync: { ...o.sync.status, url: cloudOf(o.place, o.at)?.url } });
    writable = !!now?.wall.stores.length;
    return writable ? info() : null;
  },
  read: (id: string) => hub().read(id),
  write: (id: string, bytes: Uint8Array, base: string) => hub().write(id, bytes, base),
  create: (rel: string, bytes: Uint8Array, spot: Spot | null, part?: string) => hub().create(rel, bytes, spot, part),
  patch: (docs: MetaPatch[], groups: GroupPatch[]) => hub().patch(docs, groups),
  remove: (ids: string[]) => hub().remove(ids),
  others: (ids: string[]) => need().others(ids),
  apart: () => now?.apart() ?? [],
  bringBack: (part: string, ids: string[]) => need().syncOf(String(part)).bring(ids),
  sendUp: (part: string, ids: string[]) => need().syncOf(String(part)).sendUp(ids),
  deleteThere: (part: string, ids: string[], sure?: boolean) => need().syncOf(String(part)).deleteThere(ids, sure === true),
  versions: (id: string) => hub().versions(id),
  readVersion: (id: string, hash: string) => hub().readVersion(id, hash),
  confirmVanished: (part: string) => need().open.get(part)?.place.confirmVanished(),
  // The window asks one thing at a time. A new question takes the place of the last one.
  find: (q: string, parts: Left[]) => { seeking?.abort(); seeking = new AbortController(); return need().find(q, parts, seeking.signal); },
  stopFind: () => seeking?.abort(),
  same: async () => (await sameFiles(hub().places.flatMap((p) => p.live()), async (d) => sha256((await hub().read(d.id)).bytes), 300e6)).sets,
  themes: () => { const w = need(); return themes([...w.open.values()].flatMap((o) => o.keeper.terms()), hub().places.reduce((n, p) => n + p.docs.size, 0)); },
  looks: (ids: string[]) => need().looks(ids),
  keepLook: (id: string, stamp: string, look: { pages: number; look: string }) => { const o = [...need().open.values()].find((q) => q.place.docs.has(id)); if (o && String(look.look).length < 200_000) o.keeper.keepSkims([{ id, stamp, skim: { text: "", pages: Number(look.pages) || 1, look: String(look.look) } }], HOW); o?.sync?.learned([id]); },
  /** The preview that Finder or Explorer would show, for files the wall can't draw itself. */
  picture: async (id: string, large = false) => {
    // Only Macs and Windows can do this.
    if (!nativeImage.createThumbnailFromPath || !(hub().of(id)?.disk.inner instanceof LocalDisk)) return "";
    const size = large ? 1800 : 480, png = mac ? await glimpse(fileOf(id), size) : null, m = mac ? png && nativeImage.createFromBuffer(png) : await nativeImage.createThumbnailFromPath(fileOf(id), { width: size, height: size }).catch(() => null);
    return m && !m.isEmpty() ? `data:image/jpeg;base64,${m.toJPEG(78).toString("base64")}` : "";
  },
  syncNow: () => { for (const o of now?.open.values() ?? []) o.sync?.kick(); },

  recent: listRecent,
  spots: async () => { const list = (await Promise.all([spots({ documents: app.getPath("documents"), desktop: app.getPath("desktop"), downloads: app.getPath("downloads"), pictures: app.getPath("pictures") }), remotes()])).flat(); offered = new Set(list.map((s) => s.path)); return list; },
  chooseFolder: async (add = false) => { const root = await pickFolder(add ? "Pick a folder to put on this wall as well" : "Pick a folder for the wall", add ? "Add" : "Open"); if (root) await put(folderAt(root), add); return !!root; },
  openSpot: async (root: string, name: string, add: boolean) => { if (!offered.has(root) || (!isRemote(root) && (!existsSync(root) || !statSync(root).isDirectory()))) throw new Error("That folder isn't there any more."); await put(spotAt(root, name), add); },
  openMany: async (list: { path: string; name: string }[]) => {
    // A folder inside another one that was ticked is there already.
    const real = list.filter((s) => offered.has(s.path) && (isRemote(s.path) || existsSync(s.path))), at = real.filter((s, i) => !real.some((o, j) => i !== j && within(s.path, o.path) === "in" && (within(o.path, s.path) !== "in" || j < i))).map((s) => spotAt(s.path, s.name));
    if (!at.length) throw new Error("Those folders aren't there any more.");
    if (at.length === 1) await put(at[0]!, false); else await openWall({ id: randomId(), name: at[0]!.name, stores: at, used: 0 });
  },
  /** Buckets and servers are tried first, so a typing mistake is caught here and not on the wall. */
  connect: async (kind: "bucket" | "server", f: Record<string, string>, add: boolean) => {
    try {
      if (kind === "bucket") {
        const { secret, ...s3 } = s3From({ address: f.address ?? "", bucket: f.bucket ?? "", region: f.region, id: f.id ?? "", secret: f.secret ?? "" });
        if (!s3.bucket) return { error: "Which bucket? Its name is missing." };
        await new S3Disk({ ...s3, secret }).look("");
        await put({ kind, name: f.name?.trim() || s3.prefix.split("/").at(-1) || s3.bucket, where: `${new URL(s3.endpoint).host}/${s3.bucket}${s3.prefix ? `/${s3.prefix}` : ""}`, x: null, y: null, s3, secret: lock(secret) }, add);
      } else {
        const { password, ...dav } = await davFrom({ address: f.address ?? "", user: f.user ?? "", password: f.password ?? "" });
        await put({ kind, name: f.name?.trim() || new URL(dav.url).hostname, where: decodeURI(dav.url).replace(/^https?:\/\//, ""), x: null, y: null, dav, secret: lock(password) }, add);
      }
      return {};
    } catch (e) { const m = /Invalid URL/.test(message(e)) ? "that isn't an address" : plain(e); return { error: `That didn't work: ${m}.` }; }
  },
  dropStorage: async (id: string) => { await orStay(); await need().remove(id); await remember(); if (!need().wall.stores.length) { settings.open = null; await shut(); await remember(); send({ type: "wall", wall: null }); } },
  openRecent: async (id: string) => { const w = settings.walls.find((q) => q.id === id); if (w) await openWall(w); },
  openSample: async () => {
    const from = path.join(app.getAppPath(), "sample"), to = path.join(app.getPath("documents"), "Sample wall");
    if (!existsSync(to)) await copyTree(from, to);
    await openFolder(to);
  },
  showInFolder: (id?: string) => { if (id && need().open.has(id)) void shell.openPath(need().open.get(id)!.at.where); else if (id) shell.showItemInFolder(fileOf(id)); else { const at = need().wall.stores.find((s) => s.kind === "folder"); if (at) void shell.openPath(at.where); } },
  openOutside: async (id: string) => {
    const p = hub().of(id), d = p?.docs.get(id), inner = p?.disk.inner;
    if (d && inner instanceof LocalDisk) await inner.here(projectOf(d.path) ?? d.path); // a link could lead to something else than what the wall shows
    await openHere(inner instanceof LocalDisk ? fileOf(id) : await lent!.open(id), {
      ask: async (message, detail) => (await dialog.showMessageBox(win!, { type: "question", message, detail, buttons: ["Show It", "Open It"], defaultId: 0, cancelId: 0, noLink: true })).response === 1,
      open: (f) => shell.openPath(f), show: (f) => shell.showItemInFolder(f),
    });
  },

  cloudKnown: () => (settings.lastCloud ? { url: settings.lastCloud } : null),
  cloudWalls: async (typed: string, key: string) => {
    asked = null;
    try { const url = cloudUrl(typed), walls = await Sync.walls(url, key.trim()); asked = { url, key: key.trim() }; return { walls }; } catch (e) { return { error: cloudWrong(e) }; }
  },
  /** Every storage on the wall that is only on this computer goes up; without `part`, all of them do. */
  cloudOn: async (typed: string, key: string, part?: string) => {
    const w = need();
    let url: string;
    try { url = cloudUrl(typed); await Sync.walls(url, key.trim()); } catch (e) { return { error: cloudWrong(e) }; }
    settings.lastCloud = url;
    for (const id of part ? [part] : w.open.keys()) { const o = w.open.get(id), where = o?.at.where; settings.cloud[o?.place.unsure && where ? where : id] = { url, key: lock(key.trim()), where }; w.startSync(id, key.trim()); }
    await remember();
    return {};
  },
  cloudOff: async (part?: string) => { const w = need(); for (const id of part ? [part] : [...w.open.keys()]) { delete settings.cloud[id]; const at = w.open.get(id)?.at.where; if (at) delete settings.cloud[at]; const told = await w.leave(id); w.startSync(id); if (!told) send({ type: "notice", text: "Syncing has stopped. The cloud couldn't be told, so for up to 30 days it still counts the copies on this computer." }); } await remember(); },
  openCloud: (part?: string) => { const w = need(), [id, o] = [...w.open].find(([k]) => !part || k === part) ?? [], c = id && o && cloudOf(o.place, o.at); if (c) void shell.openExternal(`${c.url}/#${id}`); },
  bringDown: async (id: string, name: string) => {
    if (!/^[a-z0-9]{8,40}$/.test(id) || !asked) return { error: "Ask for the list of walls first." };
    const root = await pickFolder(`Pick an empty folder for ${name}`, "Bring it here", path.join(app.getPath("documents"), name.replace(/[^\p{L}\p{N} ._-]/gu, "")));
    if (!root) return {};
    if ((await fs.readdir(root)).some((n) => !n.startsWith("."))) return { error: "That folder already has files in it. Pick an empty one, or make a new one." };
    const { url, key } = asked, at: StoreAt = { ...folderAt(root), name: String(name).slice(0, 200), x: 0, y: 0 };
    asked = null;
    settings.cloud[id] = { url, key: lock(key), where: at.where }; settings.lastCloud = url;
    await openWall({ id: randomId(), name: at.name, stores: [], used: 0 }, true);
    await now!.add(at, { id, name: at.name }); writable = true;
    now!.startSync(id, key);
    await remember();
    send({ type: "wall", wall: info() });
    return {};
  },
  agents: () => ({ ...agents!.now(), ways: ways(program) }),
  setAgents: async (to: Partial<Allowed>) => { await agents!.set(to); settings.agents = agents!.allowed; await remember(); },
  connectAgent: (which: string) => connectTo(String(which), program),
  undoAgent: (n: number) => agents!.undo(Number(n)),
  me: () => settings.person?.name ?? "",
  callMe: async (name: string) => { settings.person!.name = String(name).trim().slice(0, 60); await remember(); },
  settle: (part: string, who: string | null) => need().open.get(String(part))?.place.settle(who === null ? null : String(who)),
  mayChange: (id: string) => need().hub.of(String(id))?.mayChange(String(id)) ?? true,
  suggestions: () => ({ list: now?.proposals.list() ?? [], late: now?.proposals.late() ?? 0 }),
  suggestion: (id: string) => now!.proposals.show(String(id)),
  answeredSuggestions: (doc?: string) => now?.proposals.settled(doc === undefined ? undefined : String(doc)).slice(0, 500) ?? [],
  answerSuggestion: (id: string, yes: boolean, which?: number[], sure?: boolean) => agents!.answer(String(id), yes === true, Array.isArray(which) ? which.map(Number) : undefined, sure === true),
  answered: (ask: number, value: unknown, wrong?: string) => { const a = asks.get(ask); if (wrong) a?.no(new Error(String(wrong))); else a?.ok(value); },
  flushed: (saved: boolean) => { flushed?.(saved === true); },
  tone: (board: string, dark: boolean) => { if (!/^#[0-9a-f]{6}$/.test(board)) return; const was = settings.tone; settings.tone = { board, dark: !!dark }; win?.setBackgroundColor(board); if (was?.board !== board || was.dark !== !!dark) void remember(); },
};
const cloudWrong = (e: unknown) => { const m = message(e); return /fetch failed|ENOTFOUND|timed? ?out|Invalid URL|aborted/i.test(m) ? "There's no wall at that address. Check it, and check that you're online." : m; };

async function copyTree(from: string, to: string): Promise<void> {
  await fs.mkdir(to, { recursive: true });
  for (const e of await fs.readdir(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) await copyTree(a, b); else await fs.writeFile(b, await fs.readFile(a));
  }
}

// ── Menu ────────────────────────────────────────────────────────────────────

function menu(): void {
  const say = (label: string, name: string, accelerator?: string): MenuItemConstructorOptions => ({ label, accelerator, click: () => send({ type: "command", name }) }), line: MenuItemConstructorOptions = { type: "separator" };
  const recent = listRecent();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: "appMenu" as const }] : []),
    { label: "File", submenu: [
      say("New Document", "new", "CmdOrCtrl+N"), say("Add Files…", "add"), line,
      { label: "Open Folder…", accelerator: "CmdOrCtrl+O", click: () => void run("chooseFolder", []) },
      { label: "Open Recent", enabled: recent.length > 0, submenu: recent.slice(0, 12).map((r) => ({ label: r.name, click: () => void run("openRecent", [r.id]) })) },
      say("Storage…", "storage"),
      { label: mac ? "Show Folder in Finder" : "Show Folder", click: () => void run("showInFolder", []) }, line,
      say("Cloud…", "cloud"), line, { role: mac ? "close" : "quit" },
    ] },
    { label: "Edit", submenu: [say("Undo", "undo", "CmdOrCtrl+Z"), say("Redo", "redo", mac ? "Shift+Cmd+Z" : "Ctrl+Y"), line, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }, line, say("Find on Every Page", "find", "CmdOrCtrl+F"), say("Group", "group", "CmdOrCtrl+G")] },
    { label: "View", submenu: [say("Wall or List", "list", "CmdOrCtrl+L"), line, say("Whole Wall", "whole", "CmdOrCtrl+0"), say("Actual Size", "actual", "CmdOrCtrl+1"), say("Zoom In", "in", "CmdOrCtrl+="), say("Zoom Out", "out", "CmdOrCtrl+-"), say("Zoom to an Area", "area"), line, say("Look…", "look"), say("Agents…", "agents"), say("Suggestions…", "suggestions"), line, { role: "togglefullscreen" }, ...(app.isPackaged ? [] : [{ role: "toggleDevTools" as const }, { role: "reload" as const }])] },
    ...(mac ? [{ role: "windowMenu" as const }] : []),
    { role: "help", submenu: [say("Shortcuts", "help")] },
  ]));
}

// ── Window ──────────────────────────────────────────────────────────────────

async function run(name: string, args: unknown[]): Promise<{ value?: unknown; error?: string }> {
  const fn = Object.hasOwn(calls, name) ? calls[name] : undefined;
  if (!fn) return { error: "The wall doesn't do that." };
  try { return { value: await (fn as (...a: unknown[]) => unknown)(...args) }; } catch (e) { return { error: message(e) }; }
}

let crashes: number[] = [];
function makeWindow(): void {
  const b = settings.bounds;
  win = new BrowserWindow({
    width: b?.width ?? 1440, height: b?.height ?? 900, x: b?.x, y: b?.y, minWidth: 420, minHeight: 360, show: false, title: "FileWall", backgroundColor: settings.tone?.board ?? (nativeTheme.shouldUseDarkColors ? "#1d2c33" : "#dce3e6"),
    ...(mac ? { titleBarStyle: "hidden" as const, titleBarOverlay: true, trafficLightPosition: { x: 16, y: 15 } } : {}),
    webPreferences: { preload: path.join(import.meta.dirname, "preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  });
  win.once("ready-to-show", () => win?.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https?|mailto):/.test(url)) void shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e) => { if (!e.url.startsWith(HOME)) e.preventDefault(); });
  // Right-click on a misspelled word while writing.
  win.webContents.on("context-menu", (_e, p) => {
    if (!p.isEditable || !p.misspelledWord) return;
    Menu.buildFromTemplate([...p.dictionarySuggestions.slice(0, 6).map((s): MenuItemConstructorOptions => ({ label: s, click: () => win?.webContents.replaceMisspelling(s) })), { type: "separator" }, { label: "Add to Dictionary", click: () => win?.webContents.session.addWordToSpellCheckerDictionary(p.misspelledWord) }]).popup();
  });
  // If the window itself gives up, it comes back where it was. Everything that was saved is in the files.
  win.webContents.on("render-process-gone", (_e, d) => {
    if (quitting || d.reason === "clean-exit") return;
    const at = Date.now();
    crashes = [...crashes.filter((t) => at - t < 60_000), at];
    if (crashes.length > 3) { dialog.showErrorBox("The wall keeps stopping", "It has stopped several times in a row. Your files are safe. Start the app again, and take off the storage that was added last if it happens again."); quitting = true; app.quit(); return; }
    setTimeout(() => { win?.webContents.reload(); win?.webContents.once("did-finish-load", () => setTimeout(() => send({ type: "notice", tone: "warn", text: "The window had stopped and was started again. Everything that was saved is here." }), 1500)); }, 300);
  });
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault();
    settings.bounds = win!.getNormalBounds();
    void finish();
  });
  void win.loadURL(HOME);
}

let finishing = false;
/** Nothing typed is lost: the window saves first, then the folder and the cloud are given a moment. */
async function finish(): Promise<void> {
  if (quitting || finishing) return;
  finishing = true;
  if (!(await saveWindow("Quit Anyway").catch(() => true))) { finishing = false; return; }
  await Promise.race([Promise.all([...(now?.open.values() ?? [])].map((o) => (o.sync && (o.sync.status.pending || o.sync.status.state === "ok") ? o.sync.go() : undefined))), wait(3000)]);
  await shut().catch(() => {});
  await remember().catch(() => {});
  await agents?.saved();
  quitting = true;
  app.quit();
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

if (passing) {
  if (mac) app.setActivationPolicy("prohibited");
  // Without a window there is nobody to show a mistake to, and waiting for a click would go on forever.
  process.on("uncaughtException", (e) => { try { process.stderr.write(`${message(e)}\n`); } finally { app.exit(1); } });
  void bridge(app.getPath("userData"), path.join(import.meta.dirname, "gate.wasm"), app.getVersion()).catch((e) => { process.stderr.write(`${message(e)}\n`); }).finally(() => app.exit(0));
} else if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (e) => { if (!quitting && win) { e.preventDefault(); void finish(); } });
  void app.whenReady().then(() => {
    try { settings = { ...settings, ...readKept<Settings>(settingsFile()) }; }
    catch (e) { dialog.showErrorBox("FileWall can't read what it remembers", `${message(e)}\n\nNothing was changed. The file is ${settingsFile()}`); quitting = true; app.exit(1); return; }
    upgrade();
    powerMonitor.on("on-battery", () => { if (now) now.readers.careful = true; }); powerMonitor.on("on-ac", () => { if (now) now.readers.careful = false; });
    protocol.handle("app", async (req) => {
      const u = new URL(req.url), rel = decodeURIComponent(u.pathname).replace(/^\/+/, "") || "index.html", file = path.join(UI, rel);
      if (u.host !== "wall" || !(file + path.sep).startsWith(UI + path.sep)) return new Response("Not found", { status: 404 });
      try {
        const r = await net.fetch(pathToFileURL(file).href);
        return new Response(r.body, { headers: { "content-type": TYPES[path.extname(file).slice(1)] ?? "application/octet-stream", "content-security-policy": CSP, "x-content-type-options": "nosniff" } });
      } catch { return new Response("Not found", { status: 404 }); }
    });
    session.defaultSession.setPermissionRequestHandler((_w, what, ok) => ok(what === "clipboard-sanitized-write" || what === "fullscreen"));
    session.defaultSession.setPermissionCheckHandler((_w, what) => what === "clipboard-sanitized-write" || what === "fullscreen");
    ipcMain.handle("wall", (e, name: string, ...args: unknown[]) => (e.senderFrame?.url.startsWith(HOME) ? run(name, args) : { error: "Not allowed." }));
    startAgents();
    menu();
    makeWindow();
  });
  app.on("will-quit", () => { agents?.stop(); stopGlimpses(); });
}
