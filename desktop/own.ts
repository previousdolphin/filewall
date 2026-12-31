// The files the app writes for itself. A new text goes beside the old one, reaches the disk, and only then takes its
// place, so that neither a full disk nor a power cut leaves half a file. The one before it stays as .before.
import { readFileSync, renameSync } from "node:fs";
import * as fs from "node:fs/promises";
import * as path from "node:path";

const sound = <T extends object>(text: string): T | null => { try { const v = JSON.parse(text) as unknown; return v && typeof v === "object" && !Array.isArray(v) ? (v as T) : null; } catch { return null; } };

/** Puts a text in the place of a file in one go. */
export async function swap(file: string, text: string): Promise<void> {
  const tmp = `${file}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  try { const h = await fs.open(tmp, "w", 0o600); try { await h.writeFile(text); await h.sync(); } finally { await h.close(); } await fs.rename(tmp, file); }
  catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
}
/** The same for something the app can't do without. What was there is kept, if it made sense. */
export async function keepFile(file: string, what: object): Promise<void> {
  const text = JSON.stringify(what, null, 1), was = await fs.readFile(file, "utf8").catch(() => "");
  if (was === text) return;
  if (sound(was)) await swap(`${file}.before`, was);
  await swap(file, text);
}
/** Null if there is none yet. If it is broken, it is put aside and the one before it counts. If it can't be read, that is an error: whoever took that for a first start would write over it. */
export function readKept<T extends object>(file: string): T | null {
  const read = (f: string) => { try { return readFileSync(f, "utf8"); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; } }, text = read(file);
  if (text === null) return null;
  const now = sound<T>(text);
  if (now) return now;
  renameSync(file, `${file}.damaged`);
  return sound<T>(read(`${file}.before`) ?? "");
}
