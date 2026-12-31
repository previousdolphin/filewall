// Finds the places on this computer where people keep their files. It only checks that they are there; nothing
// is read until someone picks one.
import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";

export interface Spot { name: string; path: string; note: string }
const isDir = (p: string) => stat(p).then((s) => s.isDirectory(), () => false), list = (p: string) => readdir(p).catch(() => [] as string[]);

export async function spots(known: { documents: string; desktop: string; downloads: string; pictures: string }): Promise<Spot[]> {
  const home = homedir(), out: Spot[] = [], add = async (name: string, path: string, note: string) => { if (!out.some((s) => s.path === path) && (await isDir(path))) out.push({ name, path, note }); };
  if (process.platform === "darwin") {
    await add("iCloud Drive", join(home, "Library/Mobile Documents/com~apple~CloudDocs"), "Cloud drive");
    // Dropbox, Google Drive, OneDrive, Box and others all put their folder here.
    const at = join(home, "Library/CloudStorage");
    for (const n of (await list(at)).filter((q) => !q.startsWith("."))) { const [kind = n, ...who] = n.split("-"); await add(NAMES[kind] ?? kind, join(at, n), who.join("-") || "Cloud drive"); }
  }
  if (process.platform === "win32") {
    for (const [name, v] of [["OneDrive", "OneDriveConsumer"], ["OneDrive for work", "OneDriveCommercial"], ["OneDrive", "OneDrive"]] as const) if (process.env[v]) await add(name, process.env[v]!, "Cloud drive");
    await add("iCloud Drive", join(home, "iCloudDrive"), "Cloud drive");
    // "My Drive" has another name in every language. The folder for shortcuts doesn't.
    for (const l of "GHIJKLMNOPQRSTUVWXYZ") { await add("Google Drive", `${l}:\\My Drive`, "Cloud drive"); if (!out.some((s) => s.path.startsWith(`${l}:`)) && (await isDir(`${l}:\\.shortcut-targets-by-id`))) await add("Google Drive", `${l}:\\`, "Cloud drive"); }
    await add("Google Drive", join(home, "My Drive"), "Cloud drive");
  }
  for (const n of await list(home)) if (/^(Dropbox|Google ?Drive|OneDrive|Nextcloud|ownCloud|MEGA|Box|pCloud ?Drive|Proton ?Drive|Sync|Syncthing)( ?[-(].*)?$/i.test(n)) await add(n, join(home, n), "Cloud drive");
  await add("Documents", known.documents, "On this computer");
  await add("Desktop", known.desktop, "On this computer");
  await add("Downloads", known.downloads, "On this computer");
  await add("Pictures", known.pictures, "On this computer");
  if (process.platform === "darwin") for (const n of await list("/Volumes")) if (!/^(Macintosh HD|\.)/.test(n) && (await stat(join("/Volumes", n)).then((s) => s.dev !== 0, () => false)) && !(await isBoot(join("/Volumes", n)))) await add(n, join("/Volumes", n), "Drive");
  if (process.platform === "win32") for (const l of "DEFGHIJKLMNOPQRSTUVWXYZ") if (!out.some((s) => s.path.startsWith(`${l}:`))) await add(`Drive ${l}`, `${l}:\\`, "Drive");
  if (process.platform === "linux") for (const at of [`/media/${basename(home)}`, `/run/media/${basename(home)}`]) for (const n of await list(at)) await add(n, join(at, n), "Drive");
  return out;
}
const NAMES: Record<string, string> = { GoogleDrive: "Google Drive", ProtonDrive: "Proton Drive" };
/** The disk the computer starts from is listed there too, and it is mostly not documents. */
const isBoot = async (p: string) => { const [a, b] = await Promise.all([stat(p).catch(() => null), stat("/").catch(() => null)]); return !!a && !!b && a.dev === b.dev; };
