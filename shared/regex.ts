// Regular expressions that can't freeze anything. The ones in the browser try one way after another, and a pattern
// like (a+)+$ keeps them busy for years. This one follows all ways at once, so it takes as long as the text is and no
// longer. What that rules out is looking back at an earlier group, and looking ahead. Everything else is as in JavaScript,
// except that \w and \b know the letters of every alphabet, and ^ and $ mean the start and end of a line.

type Test = (c: string) => boolean;
type Node =
  | { t: "char"; test: Test; lit?: string } | { t: "seq"; of: Node[] } | { t: "or"; of: Node[] }
  | { t: "times"; of: Node; min: number; max: number; lazy: boolean } | { t: "at"; what: "^" | "$" | "b" | "B" };
const CHAR = 0, SPLIT = 1, JUMP = 2, AT = 3, DONE = 4;
interface Op { op: number; test: number; a: number; b: number; at: "^" | "$" | "b" | "B" | "" }
const MOST_OPS = 4000, MOST_STATES = 3000;

const isWord: Test = (c) => /[\p{L}\p{N}\p{M}_]/u.test(c), isDigit: Test = (c) => c >= "0" && c <= "9", isSpace: Test = (c) => /\s/.test(c), isLine: Test = (c) => c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029";
export class WrongPattern extends Error {}

class Reader {
  private i = 0;
  private s: string;
  private any: boolean;
  constructor(s: string, anyCase: boolean) { this.s = s; this.any = anyCase; }
  read(): Node { const n = this.either(0); if (this.i < this.s.length) throw new WrongPattern("There is a ) without its (."); return n; }
  private either(deep: number): Node {
    if (deep > 60) throw new WrongPattern("Those brackets go too deep.");
    const of = [this.row(deep)];
    while (this.s[this.i] === "|") { this.i++; of.push(this.row(deep)); }
    return of.length > 1 ? { t: "or", of } : of[0]!;
  }
  private row(deep: number): Node {
    const of: Node[] = [];
    while (this.i < this.s.length && this.s[this.i] !== "|" && this.s[this.i] !== ")") of.push(this.many(this.one(deep)));
    return { t: "seq", of };
  }
  private many(of: Node): Node {
    const c = this.s[this.i], n = c === "{" ? /^\{(\d{1,4})(?:(,)(\d{0,4}))?\}/.exec(this.s.slice(this.i)) : null;
    let min = 0, max = Infinity;
    if (c === "*") this.i++; else if (c === "+") { this.i++; min = 1; } else if (c === "?") { this.i++; max = 1; }
    else if (n) { this.i += n[0].length; min = Number(n[1]); max = n[2] ? (n[3] ? Number(n[3]) : Infinity) : min; if (max < min) throw new WrongPattern(`${n[0]} counts down.`); }
    else return of;
    if (of.t === "at") throw new WrongPattern("There is nothing to repeat there.");
    const lazy = this.s[this.i] === "?"; if (lazy) this.i++;
    if (/[*+?]/.test(this.s[this.i] ?? "")) throw new WrongPattern("There is nothing to repeat there.");
    return { t: "times", of, min, max, lazy };
  }
  private char(test: Test, lit?: string): Node { return { t: "char", test, ...(lit === undefined ? {} : { lit }) }; }
  private same(c: string): Test { if (!this.any) return (d) => d === c; const all = new Set([c, c.toLowerCase(), c.toUpperCase()]); return (d) => all.has(d); }
  private one(deep: number): Node {
    const c = this.s[this.i++]!;
    if (c === "(") {
      if (this.s[this.i] === "?") {
        const how = /^\?(?::|<[\p{L}_][\p{L}\p{N}_]*>)/u.exec(this.s.slice(this.i));
        if (!how) throw new WrongPattern("Looking ahead or behind isn't possible here.");
        this.i += how[0].length;
      }
      const in_ = this.either(deep + 1);
      if (this.s[this.i++] !== ")") throw new WrongPattern("There is a ( without its ).");
      return in_;
    }
    if (c === "[") return this.char(this.set());
    if (c === ".") return this.char((d) => !isLine(d));
    if (c === "^" || c === "$") return { t: "at", what: c };
    if (/[*+?]/.test(c)) throw new WrongPattern("There is nothing to repeat there.");
    if (c !== "\\") return this.char(this.same(c), c);
    const e = this.s[this.i];
    if (e === "b" || e === "B") { this.i++; return { t: "at", what: e }; }
    if (e && /[1-9k]/.test(e)) throw new WrongPattern("Pointing back at an earlier group isn't possible here.");
    const got = this.escape();
    return typeof got === "string" ? this.char(this.same(got), got) : this.char(got);
  }
  /** What stands after a backslash: one character, or a kind of them. */
  private escape(): string | Test {
    const c = this.s[this.i++];
    if (c === undefined) throw new WrongPattern("It ends with a \\.");
    if (c === "d") return isDigit; if (c === "D") return (d) => !isDigit(d);
    if (c === "w") return isWord; if (c === "W") return (d) => !isWord(d);
    if (c === "s") return isSpace; if (c === "S") return (d) => !isSpace(d);
    if (c === "n") return "\n"; if (c === "t") return "\t"; if (c === "r") return "\r"; if (c === "f") return "\f"; if (c === "v") return "\v"; if (c === "0") return "\0";
    const hex = c === "x" ? /^[\da-f]{2}/i : c === "u" ? /^[\da-f]{4}/i : null, h = hex?.exec(this.s.slice(this.i));
    if (h) { this.i += h[0].length; return String.fromCharCode(parseInt(h[0], 16)); }
    if (c === "p" || c === "P") {
      const p = /^\{[A-Za-z_=]{1,40}\}/.exec(this.s.slice(this.i));
      let re: RegExp; try { if (!p) throw 0; re = new RegExp(`\\p${p[0]}`, "u"); } catch { throw new WrongPattern(`\\${c} needs a kind of letter behind it, like \\p{Lu}.`); }
      this.i += p[0].length;
      return c === "p" ? (d) => re.test(d) : (d) => !re.test(d);
    }
    return c;
  }
  private set(): Test {
    const no = this.s[this.i] === "^", tests: Test[] = [];
    if (no) this.i++;
    const next = (): string | Test => { const c = this.s[this.i++]; if (c === undefined) throw new WrongPattern("There is a [ without its ]."); if (c !== "\\") return c; if (this.s[this.i] === "b") { this.i++; return "\b"; } return this.escape(); };
    while (this.s[this.i] !== "]") {
      const a = next();
      if (typeof a === "string" && this.s[this.i] === "-" && this.s[this.i + 1] !== "]" && this.i + 1 < this.s.length) {
        this.i++;
        const b = next();
        if (typeof b !== "string") { tests.push((d) => d === a || d === "-", b); continue; }
        if (b < a) throw new WrongPattern(`${a}-${b} runs backwards.`);
        tests.push((d) => d >= a && d <= b);
      } else tests.push(typeof a === "string" ? (d) => d === a : a);
    }
    this.i++;
    const any = (d: string) => tests.some((t) => t(d)), both: Test = this.any ? (d) => any(d) || any(d.toLowerCase()) || any(d.toUpperCase()) : any;
    return no ? (d) => !both(d) : both;
  }
}

/** What has to be in every text that matches: any one of these pieces. Null if nothing can be said. */
type Pieces = string[] | null;
const MOST_PIECES = 8, shortest = (p: Pieces): number => (p ? Math.min(...p.map((s) => s.length)) : 0);
function must(n: Node): Pieces {
  /** `all` is what this part of the pattern is, if it can be only one thing. */
  const look = (m: Node): { all?: string; any: Pieces } => {
    if (m.t === "char") return m.lit !== undefined && /^[\x20-\x7e]$/.test(m.lit) ? { all: m.lit, any: [m.lit] } : { any: null };
    if (m.t === "at") return { all: "", any: null };
    if (m.t === "times") return m.min > 0 ? { any: look(m.of).any } : { any: null };
    if (m.t === "or") { const each = m.of.map((q) => look(q).any), any = each.every((a) => a) ? [...new Set(each.flat() as string[])] : null; return { any: any && any.length <= MOST_PIECES ? any : null }; }
    let run = "", best: Pieces = null, whole = true;
    const try_ = (p: Pieces) => { if (shortest(p) > shortest(best)) best = p; };
    for (const q of m.of) { const r = look(q); if (r.all !== undefined) run += r.all; else { whole = false; if (run) try_([run]); run = ""; try_(r.any); } }
    if (run) try_([run]);
    return { any: best, ...(whole ? { all: run } : {}) };
  };
  return look(n).any;
}

// How long one text may take. A pattern takes as long as the text is, but a text can be a million letters long, and some
// patterns take thousands of steps for each.
let until = Infinity, steps = Infinity;
export class TooLong extends Error {}
/** Does something with patterns that has to be over in time. If it isn't, it throws. The steps count where a clock stands still while something is worked out. */
export function within<T>(most: { ms: number; steps?: number }, fn: () => T): T {
  const was = [until, steps] as const;
  until = Math.min(until, performance.now() + most.ms); steps = Math.min(steps, most.steps ?? Infinity);
  try { return fn(); } finally { [until, steps] = was; }
}
const EVERY = 1 << 16;
function pace(work: number): void { steps -= work; if (steps < 0 || (until < Infinity && performance.now() > until)) throw new TooLong(); }
let owed = 0;
/** For work that comes in small pieces, like the names of a hundred thousand files. */
function charge(work: number): void { owed += work; if (owed > EVERY) { const all = owed; owed = 0; pace(all); } }

interface State { old: number[]; before: number }
const START = 0, WORD = 1, OTHER = 2, HIT = 1 << 30, NEW = -1;

export class Regex {
  readonly source: string;
  /** Any one of these has to be in a text that matches. Capitals may differ. */
  readonly must: Pieces;
  /** The browser's own search for those is faster than anything here, and most texts don't have them. */
  private quick: RegExp | null;
  private ops: Op[] = [];
  private tests: Test[] = [];
  /** Characters that every test in the pattern treats alike are one kind. */
  private kinds = new Uint16Array(65536);
  private byKey = new Map<string, number>();
  private traits: { word: boolean; line: boolean; passes: boolean[] }[] = [{ word: false, line: true, passes: [] }];
  private states: State[] = [];
  private known = new Map<string, number>();
  /** Where each state goes with each kind of character. One row for a state. */
  private table = new Int32Array(0);
  private wide = 0;
  private emptied = 0;
  private mark: Int32Array;
  private turn = 0;

  private most: number;
  /** `most` is how many states it remembers at once. */
  constructor(source: string, anyCase: boolean, most = MOST_STATES) {
    this.most = most;
    if (source.length > 1000) throw new WrongPattern("That pattern is too long.");
    this.source = source;
    const tree = new Reader(source, anyCase).read();
    this.must = must(tree);
    this.quick = this.must && shortest(this.must) > 1 ? new RegExp(this.must.map((m) => m.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|"), anyCase ? "i" : "") : null;
    this.lay(tree); this.add(DONE);
    this.mark = new Int32Array(this.ops.length);
  }
  private add(op: number, more: Partial<Op> = {}): number { if (this.ops.length >= MOST_OPS) throw new WrongPattern("That repeats too much."); this.ops.push({ op, test: 0, a: 0, b: 0, at: "", ...more }); return this.ops.length - 1; }
  private lay(n: Node): void {
    if (n.t === "char") { this.tests.push(n.test); this.add(CHAR, { test: this.tests.length - 1 }); }
    else if (n.t === "at") this.add(AT, { at: n.what });
    else if (n.t === "seq") for (const m of n.of) this.lay(m);
    else if (n.t === "or") {
      const outs: number[] = [];
      n.of.forEach((m, i) => { const last = i === n.of.length - 1, s = last ? -1 : this.add(SPLIT); if (s >= 0) this.ops[s]!.a = this.ops.length; this.lay(m); if (!last) { outs.push(this.add(JUMP)); this.ops[s]!.b = this.ops.length; } });
      for (const o of outs) this.ops[o]!.a = this.ops.length;
    } else {
      for (let i = 0; i < n.min; i++) this.lay(n.of);
      const fork = (s: number, on: number, past: number) => Object.assign(this.ops[s]!, n.lazy ? { a: past, b: on } : { a: on, b: past });
      if (n.max === Infinity) { const s = this.add(SPLIT); this.lay(n.of); this.ops[this.add(JUMP)]!.a = s; fork(s, s + 1, this.ops.length); }
      else { const all: number[] = []; for (let i = n.min; i < n.max; i++) { all.push(this.add(SPLIT)); this.lay(n.of); } for (const s of all) fork(s, s + 1, this.ops.length); }
    }
  }
  private kindOf(code: number): number {
    const had = this.kinds[code]!;
    if (had) return had;
    charge(this.tests.length * 4);
    const c = String.fromCharCode(code), passes = this.tests.map((t) => t(c)), word = isWord(c), line = isLine(c), key = `${word ? 1 : 0}${line ? 1 : 0}${passes.map((p) => (p ? 1 : 0)).join("")}`;
    let k = this.byKey.get(key);
    if (k === undefined) { k = this.traits.length; this.traits.push({ word, line, passes }); this.byKey.set(key, k); }
    return (this.kinds[code] = k);
  }
  private static holds(at: Op["at"], before: number, word: boolean, line: boolean): boolean { return at === "^" ? before === START : at === "$" ? line : ((before === WORD) !== word) === (at === "b"); }
  /** Everything that can be reached from here without reading on, best way first. */
  private reach(from: number, before: number, word: boolean, line: boolean, out: number[]): void {
    const todo = [from];
    while (todo.length) {
      const pc = todo.pop()!;
      if (this.mark[pc] === this.turn) continue;
      this.mark[pc] = this.turn;
      const o = this.ops[pc]!;
      if (o.op === JUMP) todo.push(o.a); else if (o.op === SPLIT) todo.push(o.b, o.a); else if (o.op === AT) { if (Regex.holds(o.at, before, word, line)) todo.push(pc + 1); } else out.push(pc);
    }
  }
  private forget(): void { this.states = []; this.known.clear(); this.emptied++; }
  private state(old: number[], before: number): number {
    const key = `${before} ${old.join(" ")}`;
    let s = this.known.get(key);
    if (s === undefined) {
      if (this.states.length >= this.most) this.forget();
      s = this.states.length; this.states.push({ old, before }); this.known.set(key, s);
      if (this.states.length * this.wide > this.table.length) { const t = new Int32Array(Math.max(1024, this.table.length * 2, this.wide * 16)); t.set(this.table); this.table = t; }
      this.table.fill(NEW, s * this.wide, (s + 1) * this.wide);
    }
    return s;
  }
  private step(s: State, kind: number): number {
    const { word, line, passes } = this.traits[kind]!, now: number[] = [], done = this.ops.length - 1;
    this.turn++; charge(s.old.length * 8 + 16);
    for (const pc of s.old) this.reach(pc, s.before, word, line, now);
    if (this.mark[done] === this.turn) return HIT;
    this.reach(0, s.before, word, line, now);
    const on = kind ? [...new Set(now.filter((pc) => pc !== done && passes[this.ops[pc]!.test]).map((pc) => pc + 1))].sort((a, b) => a - b) : [];
    return this.state(on, line ? START : word ? WORD : OTHER);
  }
  /** Where a match ends for the first time, and a place before it where none had begun. */
  private near(text: string, from: number): { end: number; clear: number } | null {
    const n = text.length, had = this.emptied;
    let clear = from, s = 0, table = this.table, wide = this.wide, made = 0;
    charge(32);
    // A row has to have room for every kind of character there is. New kinds become rare very soon.
    const widen = (before: State) => { this.wide = wide = Math.max(32, this.wide * 2, this.traits.length + 8); this.table = new Int32Array(0); this.states = []; this.known.clear(); s = this.state(before.old, before.before); table = this.table; };
    if (!this.wide) widen({ old: [], before: this.before(text, from) }); else { s = this.state([], this.before(text, from)); table = this.table; }
    for (let i = from; i <= n; i++) {
      const kind = i < n ? this.kinds[text.charCodeAt(i)]! || this.kindOf(text.charCodeAt(i)) : 0;
      if (kind >= wide) widen(this.states[s]!);
      let to = table[s * wide + kind]!;
      if (to === NEW) {
        const at = this.states[s]!, turn = this.emptied;
        to = this.step(at, kind); table = this.table;
        if (turn === this.emptied) table[s * wide + kind] = to;
        // Too many different states, or a new one for every few letters. From here on it is quicker to follow every way by itself.
        if (to !== HIT && (this.emptied - had > 1 || (++made > 200 && made * 4 > i - from))) { const { old, before } = this.states[to]!; return this.crawl(text, i + 1, old, before, old.length ? clear : i + 1); }
      }
      if (to === HIT) return { end: i, clear };
      s = to;
      if (!this.states[s]!.old.length) clear = i + 1;
      if (i % EVERY === EVERY - 1) pace(EVERY);
    }
    return null;
  }
  /** The same without remembering states: all ways at once, letter by letter. */
  private crawl(text: string, from: number, old: number[], first: number, clear: number): { end: number; clear: number } | null {
    const n = text.length, done = this.ops.length - 1, bare = !this.ops.some((o) => o.op === AT), test = Int32Array.from(this.ops, (o) => o.test), far: (Int32Array | undefined)[] = [], seen = new Int32Array(this.ops.length).fill(-1);
    // Without ^, $ and \b it is always the same what can be reached from a place.
    const reach = (pc: number, before: number, word: boolean, line: boolean) => { const out: number[] = []; this.turn++; this.reach(pc, before, word, line, out); return Int32Array.from(out); };
    let list = new Int32Array(this.ops.length + 1), next = new Int32Array(this.ops.length + 1), many = old.length, before = first, work = 0, held = 0;
    list.set(old);
    for (let i = from; i <= n; i++) {
      const kind = i < n ? this.kinds[text.charCodeAt(i)]! || this.kindOf(text.charCodeAt(i)) : 0, { word, line, passes } = this.traits[kind]!;
      let m = 0;
      for (let j = 0; j <= many; j++) {
        const pc = j < many ? list[j]! : 0, to = far[pc] ?? reach(pc, before, word, line);
        if (bare && !far[pc] && held < 1e6) { far[pc] = to; held += to.length; }
        for (let k = 0; k < to.length; k++) {
          const q = to[k]!;
          if (q === done) { if (j < many) { charge(work); return { end: i, clear }; } continue; }
          if (seen[q] === i) continue;
          seen[q] = i;
          if (kind && passes[test[q]!]) next[m++] = q + 1;
        }
        work += to.length + 1;
      }
      [list, next] = [next, list]; many = m; before = line ? START : word ? WORD : OTHER;
      if (!m) clear = i + 1;
      if (work > EVERY * 4) { pace(work); work = 0; }
    }
    charge(work);
    return null;
  }
  private before(text: string, i: number): number { if (!i) return START; const c = text[i - 1]!; return isLine(c) ? START : isWord(c) ? WORD : OTHER; }
  /** The first match from here on, the way everyone counts them: the leftmost, and of those the one the pattern likes best. */
  private exact(text: string, from: number): [number, number, number] | null {
    let at: number[] = [], began: number[] = [], best: [number, number] | null = null, work = 0, told = 0;
    const done = this.ops.length - 1;
    for (let i = from; i <= text.length; i++) {
      const c = i < text.length ? this.traits[this.kindOf(text.charCodeAt(i))]! : this.traits[0]!, before = this.before(text, i), next: number[] = [], nextBegan: number[] = [], seen = new Set<number>();
      this.turn++;
      if (!best) { at.push(0); began.push(i); }
      let over = false;
      for (let t = 0; t < at.length && !over; t++) {
        const now: number[] = []; this.reach(at[t]!, before, c.word, c.line, now); work += now.length + 1;
        for (const pc of now) {
          if (pc === done) { best = [began[t]!, i]; over = true; break; }
          if (i < text.length && c.passes[this.ops[pc]!.test] && !seen.has(pc + 1)) { seen.add(pc + 1); next.push(pc + 1); nextBegan.push(began[t]!); }
        }
      }
      at = next; began = nextBegan;
      if (best && !at.length) break;
      if (work - told > EVERY) { pace((work - told) * 4); told = work; }
    }
    charge((work - told) * 4);
    return best && [best[0], best[1], work];
  }
  /** Where it matches. Matches of nothing at all don't count. */
  spans(text: string, most = Infinity): [number, number][] {
    const out: [number, number][] = [];
    if (this.quick && !this.quick.test(text)) return out;
    // A pattern can be written so that every match means reading to the end again. Then what was found by then has to do.
    for (let at = 0, left = 4e6 + 40 * text.length; at < text.length && out.length < most && left > 0;) {
      const n = this.near(text, at), m = n && this.exact(text, n.clear);
      if (!m) break;
      left -= m[2] + n.end - at;
      if (m[1] > m[0]) out.push([m[0], m[1]]);
      at = m[1] > m[0] ? m[1] : m[1] + 1;
    }
    return out;
  }
  test(text: string): boolean { return (!this.quick || this.quick.test(text)) && this.near(text, 0) !== null; }
  count(text: string): number { return this.spans(text).length; }
}
