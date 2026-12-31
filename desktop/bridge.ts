// "FileWall --mcp" is what an agent on this computer starts. It speaks MCP on standard input and output, through the
// gate, and hands each call to the FileWall that is open. There is no network in between: the two meet at a private
// socket that only this user can open.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { createInterface } from "node:readline";
import { Gate, type Said } from "../shared/gate.ts";
import { setup } from "../shared/tools.ts";

export type FromBridge = { hello: string; key: string } | { by: string } | { call: number; tool: string; args: Record<string, unknown> } | { cancel: number };
export type ToBridge = { level: number } | { call: number; good: boolean; text: string } | { no: string };

/** Where the two meet. Windows has names for this and not files, and other systems don't take long ones. */
export function meeting(data: string): string {
  const short = createHash("sha256").update(data).digest("hex").slice(0, 16), file = path.join(data, "agents.sock");
  return process.platform === "win32" ? `\\\\.\\pipe\\filewall-${short}` : Buffer.byteLength(file) < 100 ? file : path.join(tmpdir(), `filewall-${short}.sock`);
}
export const keyFile = (data: string) => path.join(data, "agents.key");

const CLOSED = "FileWall isn't open on this computer, or doesn't let agents in. Ask the person to open it and to look under Agents, then try again.";

export function bridge(data: string, wasm: string, version: string, input: NodeJS.ReadableStream = process.stdin, output: NodeJS.WritableStream = process.stdout): Promise<void> {
  const module = new WebAssembly.Module(readFileSync(wasm)), open = () => Gate.open(module, setup(version), level), waiting = new Set<number>();
  let level = 0, app: Socket | null = null, by = "An agent", why = CLOSED, trying: Promise<void> | null = null, gate = open();

  const pass = (list: Said[]): void => {
    for (const s of list) {
      if ("say" in s) output.write(`${s.say}\n`);
      else if ("cancel" in s) { waiting.delete(s.cancel); tell({ cancel: s.cancel }); }
      else { waiting.add(s.call); void meet().then(() => { if (!app) answer(s.call, false, why); else tell(s); }); }
    }
  };
  const answer = (call: number, good: boolean, text: string) => { if (waiting.delete(call)) pass(gate.answer(call, good, text)); };
  const tell = (m: FromBridge) => { app?.write(`${JSON.stringify(m)}\n`); };
  /** FileWall may be opened after the agent, closed, and opened again. */
  const meet = (): Promise<void> => {
    if (app) return Promise.resolve();
    if (!trying) { const t: Promise<void> = (trying = knock().finally(() => { if (trying === t) trying = null; })); }
    return trying;
  };
  const knock = () => new Promise<void>((done) => {
    let key = "", said = false;
    const end = done;
    try { key = readFileSync(keyFile(data), "utf8"); } catch { why = CLOSED; end(); return; }
    const s = connect(meeting(data));
    s.setEncoding("utf8");
    s.once("connect", () => s.write(`${JSON.stringify({ hello: by, key })}\n`));
    s.on("error", () => { if (!said) { why = CLOSED; end(); } });
    s.on("close", () => { if (app === s) app = null; for (const c of [...waiting]) answer(c, false, said ? "FileWall was closed before this was done." : why); if (!said) end(); });
    createInterface({ input: s }).on("error", () => {}).on("line", (l) => {
      const m = JSON.parse(l) as ToBridge;
      if ("no" in m) { why = m.no; said = false; s.destroy(); return; }
      if ("level" in m) { if (!said) { said = true; app = s; end(); } if (level !== m.level) { level = m.level; pass(gate.allow(level)); } }
      else answer(m.call, m.good, m.text);
    });
  });
  /** The gate knows what the agent calls itself, but the person would like to know too. */
  const named = (line: string) => {
    if (!line.includes("lientInfo")) return;
    try { const m = JSON.parse(line) as { params?: { clientInfo?: Client; _meta?: Record<string, Client> } }, c = m.params?.clientInfo ?? m.params?._meta?.["io.modelcontextprotocol/clientInfo"], n = nameOf(c); if (n && n !== by) { by = n; tell({ by }); } } catch { /* the gate will say what is wrong with it */ }
  };

  void meet();
  const often = setInterval(() => { if (!app) void meet(); }, 5000);
  return new Promise((over) => {
    const done = () => { clearInterval(often); app?.destroy(); over(); };
    // The agent is gone, and what was still to be said to it has nowhere to go.
    output.on("error", done);
    // One after the other, and after FileWall has said what is allowed, if it is open.
    let turn: Promise<void> = Promise.resolve();
    createInterface({ input, crlfDelay: Infinity }).on("line", (line) => { if (line.trim()) turn = turn.then(() => (app ? undefined : meet())).then(() => hear(line)); }).on("close", () => { void turn.then(done); });
    const hear = (line: string) => {
      named(line);
      try { pass(gate.hear(line)); }
      catch (e) { process.stderr.write(`${e instanceof Error ? e.message : e}\n`); gate = open(); waiting.clear(); let id: unknown = null; try { id = (JSON.parse(line) as { id?: unknown }).id ?? null; } catch { /* no number to answer to */ } output.write(`${JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32603, message: "That couldn't be read." } })}\n`); }
    };
  });
}

interface Client { name?: unknown; title?: unknown }
/** "claude-code" is Claude Code. */
export function nameOf(c: Client | undefined): string {
  const n = String(c?.title || c?.name || "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 40);
  return /^[a-z0-9]+([-_][a-z0-9]+)*$/.test(n) ? n.split(/[-_]/).map((w) => (w === "ai" || w === "mcp" ? w.toUpperCase() : w[0]!.toUpperCase() + w.slice(1))).join(" ") : n;
}
