// Storages that somebody has set up in rclone: Google Drive, OneDrive, SharePoint, Dropbox, Box and some seventy more.
// rclone signs in and speaks to each of them in its own way. On this computer it stands there as a WebDAV server, and
// those the wall can read already. So there is nothing here for any one of them, and FileWall never sees the sign-in.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import type { Disk } from "../shared/disk.ts";
import { ask } from "../shared/net.ts";
import { type DavAt, DavDisk } from "../shared/webdav.ts";
import type { Spot } from "./found.ts";

const MARK = "rclone:", win32 = process.platform === "win32";
export const isRemote = (where: string): boolean => where.startsWith(MARK);
/** A name that could be taken for one of rclone's own options never reaches it. */
const nameOf = (where: string): string => { const n = where.slice(MARK.length); if (!/^[\w.+@ -]+:$/.test(n) || /^[-\s]/.test(n)) throw new Error("that isn't a storage rclone knows"); return n; };

/** An app that was opened with a click doesn't know where the Terminal finds its programs. */
function program(): string | null {
  if (process.env.WALL_RCLONE) return existsSync(process.env.WALL_RCLONE) ? process.env.WALL_RCLONE : null;
  const home = homedir(), more = win32 ? [join(home, "scoop/shims"), join(process.env.LOCALAPPDATA ?? home, "Microsoft/WinGet/Links"), join(process.env.ProgramData ?? home, "chocolatey/bin")] : ["/usr/local/bin", "/opt/homebrew/bin", "/opt/local/bin", "/usr/bin", "/snap/bin", join(home, ".local/bin"), join(home, "bin")];
  for (const d of [...(process.env.PATH ?? "").split(delimiter), ...more]) if (d) { const f = join(d, win32 ? "rclone.exe" : "rclone"); if (existsSync(f)) return f; }
  return null;
}
const say = (args: string[], ms: number): Promise<string> => new Promise((ok, no) => { const p = program(); if (!p) { no(new Error("rclone isn't on this computer any more")); return; } execFile(p, [...args, "--ask-password=false"], { timeout: ms, windowsHide: true, maxBuffer: 4e6 }, (e, out) => (e ? no(e) : ok(out))); });

const KINDS: Record<string, string> = { drive: "Google Drive", onedrive: "OneDrive or SharePoint", dropbox: "Dropbox", box: "Box", s3: "S3", b2: "Backblaze B2", azureblob: "Azure", azurefiles: "Azure Files", "google cloud storage": "Google Cloud Storage", gcs: "Google Cloud Storage", pcloud: "pCloud", protondrive: "Proton Drive", iclouddrive: "iCloud Drive", mega: "MEGA", jottacloud: "Jottacloud", koofr: "Koofr", zoho: "Zoho WorkDrive", sharefile: "Citrix ShareFile", internetarchive: "Internet Archive", sftp: "SFTP", smb: "Network share", ftp: "FTP", webdav: "WebDAV", swift: "OpenStack Swift", crypt: "Encrypted" };
/** What has been set up. Asks nobody but rclone, and it only reads its own settings for this. */
export async function remotes(): Promise<Spot[]> {
  if (!program()) return [];
  const out = await say(["listremotes", "--long"], 6000).catch(() => "");
  return out.split("\n").flatMap((l) => { const m = /^(.+?:)\s+(\S.*)$/.exec(l.trim()); if (!m) return []; const path = MARK + m[1]!; try { nameOf(path); } catch { return []; } return [{ name: m[1]!.slice(0, -1), path, note: `${KINDS[m[2]!] ?? m[2]!}, through rclone` }]; });
}

const running = new Set<ChildProcess>();
process.on("exit", () => { for (const c of running) c.kill(); });

export function remoteDisk(where: string): Disk {
  const name = nameOf(where);
  let line: { at: Promise<DavDisk>; child: ChildProcess | null } | null = null, closed = false;
  const start = () => {
    const it: { at: Promise<DavDisk>; child: ChildProcess | null } = { child: null, at: Promise.reject(new Error()) }; it.at.catch(() => {});
    it.at = (async () => {
      const bin = program(); if (!bin) throw new Error("rclone isn't on this computer any more");
      // Where the storage tells what changed, everything else can be remembered for long. Where it doesn't, it has to be asked again.
      const tells = await say(["backend", "features", name], 30_000).then((t) => (JSON.parse(t) as { Features?: { ChangeNotify?: boolean } }).Features?.ChangeNotify === true, () => false);
      if (closed) throw new Error("the wall was closed");
      const at: DavAt = { url: "", user: "wall", password: randomBytes(24).toString("base64url") };
      // Written straight through: when it says that something is saved, it is there and not in a queue on this computer.
      const child = spawn(bin, ["serve", "webdav", name, "--addr", "127.0.0.1:0", "--vfs-cache-mode", "off", "--dir-cache-time", tells ? "12h" : "5m", "--poll-interval", "1m", "--ask-password=false"], { env: { ...process.env, RCLONE_USER: at.user, RCLONE_PASS: at.password }, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
      it.child = child; running.add(child);
      child.once("exit", () => { running.delete(child); if (line === it) line = null; });
      let text = "";
      at.url = await new Promise<string>((ok, no) => {
        const late = setTimeout(() => { child.kill(); no(new Error("rclone took too long to start")); }, 30_000);
        child.stderr!.on("data", (b: Buffer) => { if (text.length < 20_000) text += String(b); const m = /http:\/\/127\.0\.0\.1:\d+\//.exec(text); if (m) { clearTimeout(late); ok(m[0]); } });
        child.once("error", (e) => { clearTimeout(late); no(e); });
        child.once("exit", () => { clearTimeout(late); no(new Error(`rclone couldn't open it${/:\s*([^:\n]{3,160})\s*$/.exec(text.trim())?.[1] ? `: ${/:\s*([^:\n]{3,160})\s*$/.exec(text.trim())![1]}` : ""}`)); });
      });
      return new DavDisk(at);
    })();
    it.at.catch(() => { if (line === it) line = null; });
    return it;
  };
  const disk = new DavDisk({ url: "http://127.0.0.1/", user: "", password: "" }, (method, path, _query, headers, body) =>
    ask(async () => { if (closed) throw new Error("the wall was closed"); return (await (line ??= start()).at).signed(method, path ?? "", headers, body); }, { wait: body ? 600_000 + body.length / 25 : 300_000 }));
  return Object.assign(disk, { close: () => { closed = true; line?.child?.kill(); line = null; } });
}
