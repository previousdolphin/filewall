// Telling the agents on this computer where FileWall is.
import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import { homedir } from "node:os";
import * as path from "node:path";
import { swap } from "./own.ts";

interface Program { exe: string; /** The folder of the app while it is being developed. */ app: string | null; bridge: string; data(): string }
export interface Way { id: string; name: string; there: boolean; done: boolean; /** What to paste, and where. */ text?: string; how?: string }

const win32 = process.platform === "win32";
export function command(p: Program): { command: string; args: string[]; env?: Record<string, string> } {
  if (win32) return { command: p.exe, args: [p.bridge, p.data(), "1"], env: { ELECTRON_RUN_AS_NODE: "1" } };
  return { command: p.exe, args: [...(p.app ? [p.app] : []), "--mcp"], ...(process.env.WALL_DATA ? { env: { WALL_DATA: process.env.WALL_DATA } } : {}) };
}
const config = () => (win32 ? path.join(process.env.APPDATA ?? path.join(homedir(), "AppData", "Roaming"), "Claude") : process.platform === "darwin" ? path.join(homedir(), "Library", "Application Support", "Claude") : path.join(homedir(), ".config", "Claude"));
const word = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : win32 ? `"${s}"` : `'${s.replace(/'/g, "'\\''")}'`);

let told = false;
export function ways(p: Program): Way[] {
  const c = command(p), env = Object.entries(c.env ?? {});
  return [
    { id: "claude", name: "Claude", there: existsSync(config()), done: told },
    { id: "claude-code", name: "Claude Code", there: true, done: false, text: ["claude", "mcp", "add", "--scope", "user", "filewall", ...env.flatMap(([k, v]) => ["--env", `${k}=${v}`]), "--", c.command, ...c.args].map(word).join(" "), how: win32 ? "Paste this into the Command Prompt once." : "Paste this into a terminal once." },
    { id: "others", name: "Others", there: true, done: false, text: JSON.stringify({ mcpServers: { filewall: c } }, null, 2), how: "Paste this where your agent keeps its MCP servers." },
  ];
}

/** Adds FileWall to the Claude app's own settings, and leaves everything else in them as it was. */
export async function connectTo(which: string, p: Program): Promise<string> {
  if (which !== "claude") throw new Error("That one has to be done by hand.");
  const dir = config(), file = path.join(dir, "claude_desktop_config.json");
  if (!existsSync(dir)) throw new Error("The Claude app isn't on this computer, or it has never been opened.");
  const text = await fs.readFile(file, "utf8").catch((e: NodeJS.ErrnoException) => { if (e.code === "ENOENT") return ""; throw e; });
  let all: { mcpServers?: Record<string, unknown> };
  try { all = text.trim() ? (JSON.parse(text) as typeof all) : {}; if (!all || typeof all !== "object" || Array.isArray(all) || (all.mcpServers !== undefined && (typeof all.mcpServers !== "object" || !all.mcpServers))) throw new Error(); } catch { throw new Error("The settings of the Claude app can't be read, so they were left alone. Choose Others and paste it in yourself."); }
  all.mcpServers = { ...all.mcpServers, filewall: command(p) };
  if (text) await fs.writeFile(`${file}.before-filewall`, text, { mode: 0o600 });
  await swap(file, JSON.stringify(all, null, 2));
  told = true;
  return "Done. Quit the Claude app and open it again, and it can use FileWall.";
}
