// The preview Finder would show, made by a process of its own. Asking for it from inside the app (Electron's
// createThumbnailFromPath) can take the whole app down on a Mac: Quick Look crashes while it makes an icon.
import { type ChildProcess, execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

const HANDS = 2, PATIENCE = 6000;
let busy = 0;
const queue: (() => void)[] = [];
/** Quick Look never answers for kinds it can't draw. After two in a row, that kind isn't asked for again. */
const silent = new Map<string, number>();

type Run = (file: string, size: number, into: string) => Promise<void>;
const running = new Set<ChildProcess>();
/** A program that is given a file and has to end in time. */
export const inTime = (program: string, args: string[], ms = PATIENCE): Promise<void> => new Promise((done, fail) => {
  const p = execFile(program, args, { timeout: ms, killSignal: "SIGKILL" }, (e) => { running.delete(p); if (e) fail(e); else done(); });
  running.add(p);
});
/** For when FileWall closes: nobody is left to stop one that hangs, and it would stay for days. */
export const stopGlimpses = (): void => { for (const p of running) p.kill("SIGKILL"); running.clear(); };
process.on("exit", stopGlimpses);
const quickLook: Run = (file, size, into) => inTime("/usr/bin/qlmanage", ["-t", "-s", String(size), "-o", into, file]);

/** A PNG, or null when there is no preview. It never throws. */
export async function glimpse(file: string, size: number, run: Run = quickLook): Promise<Buffer | null> {
  const kind = path.extname(file).toLowerCase(), hopeless = () => (silent.get(kind) ?? 0) >= 2;
  if (hopeless()) return null;
  if (busy >= HANDS) await new Promise<void>((go) => queue.push(go)); else busy++;
  let dir = "";
  try {
    if (hopeless()) return null;
    dir = await fs.mkdtemp(path.join(tmpdir(), "filewall-look-"));
    await run(file, size, dir);
    const made = (await fs.readdir(dir)).find((n) => n.endsWith(".png"));
    if (made) { silent.delete(kind); return await fs.readFile(path.join(dir, made)); }
    return null;
  } catch (e) { if ((e as { killed?: boolean }).killed) silent.set(kind, (silent.get(kind) ?? 0) + 1); return null; }
  finally {
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    const next = queue.shift(); if (next) next(); else busy--;
  }
}
