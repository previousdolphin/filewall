// The gate that agents come in through, written in Blood and run as WebAssembly. It imports nothing, so all it can
// do is turn lines into other lines. This is the small part around it.

import { type Blood, get, give, start } from "./blood.ts";

interface Exports extends Blood { gate_open(p: number, n: number, level: number): bigint; gate_hear(h: bigint, p: number, n: number): number; gate_answer(h: bigint, id: number, good: number, p: number, n: number): number; gate_allow(h: bigint, level: number): number; gate_take(h: bigint, p: number, n: number): number; gate_close(h: bigint): number }
const utf8 = (s: string) => new TextEncoder().encode(s);
export type Said = { say: string } | { call: number; tool: string; args: Record<string, unknown> } | { cancel: number };

export class Gate {
  private x: Exports;
  private h: bigint;
  private constructor(x: Exports, h: bigint) { this.x = x; this.h = h; }

  static open(module: WebAssembly.Module, setup: string, level: number): Gate {
    const x = start<Exports>(module), h = give(x, utf8(setup), (p, n) => x.gate_open(p, n, level));
    if (!h) throw new Error("The gate didn't open.");
    return new Gate(x, h);
  }
  hear(line: string): Said[] { return this.take(give(this.x, utf8(line), (p, n) => this.x.gate_hear(this.h, p, n))); }
  answer(call: number, good: boolean, text: string): Said[] { return this.take(give(this.x, utf8(text), (p, n) => this.x.gate_answer(this.h, call, good ? 1 : 0, p, n))); }
  allow(level: number): Said[] { return this.take(this.x.gate_allow(this.h, level)); }
  close(): void { this.x.gate_close(this.h); }

  private take(size: number): Said[] {
    const n = size >>> 0, { x } = this;
    if (n >= 4_000_000_000) throw new Error("The gate is closed.");
    if (!n) return [];
    const text = get(x, n, (p) => x.gate_take(this.h, p, n) >>> 0)!;
    return text.split("\n").filter(Boolean).map((l): Said => {
      if (l[0] === "S") return { say: l.slice(1) };
      if (l[0] === "X") return { cancel: Number(l.slice(1)) };
      const [call, tool, ...args] = l.slice(1).split("\t");
      return { call: Number(call), tool: tool!, args: JSON.parse(args.join("\t")) as Record<string, unknown> };
    });
  }
}
