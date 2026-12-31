// Pages, Numbers and Keynote. Apple doesn't say how these files are made, but each one carries a picture of its
// first page, and the text can be found: the parts are packed with Snappy and written down as protocol buffers.
import { boldName, fontStack, slantName } from "./faces.ts";
import { unescape } from "./net.ts";
import { Zip } from "./zip.ts";

export interface Iwork {
  /** The first page the way Apple's program last showed it, and the same in small. */
  picture: Uint8Array | null;
  small: Uint8Array | null;
  /** Older files have every page in here. */
  pdf: Uint8Array | null;
  /** The running text of a Pages document, with its own fonts, as simple HTML. */
  html: string;
  /** Every word in it, for Find. */
  text: string;
}

/** The most that all its parts together may unpack to. */
const MOST = 400 * 1024 * 1024, TOO_BIG = "It is too big to show.";
const dec = new TextDecoder(), esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export async function readIwork(b: Uint8Array): Promise<Iwork> {
  let z = new Zip(b);
  const top = z, names = z.names, of = (re: RegExp) => names.find((n) => re.test(n));
  if (of(/(^|\/)\.iwp/)) throw new Error("It is protected with a password.");
  const small = await top.bytes(of(/(^|\/)preview-web\.jpe?g$/i) ?? of(/(^|\/)QuickLook\/Thumbnail\.jpe?g$/i) ?? ""), picture = await top.bytes(of(/(^|\/)preview\.jpe?g$/i) ?? of(/(^|\/)QuickLook\/Thumbnail\.jpe?g$/i) ?? of(/(^|\/)preview-web\.jpe?g$/i) ?? ""), pdf = await top.bytes(of(/(^|\/)QuickLook\/Preview\.pdf$/i) ?? "");
  const old = of(/(^|\/)index\.(xml|apxl)$/i);
  if (old) {
    const xml = await top.text(old), paras = [...xml.slice(Math.max(0, xml.indexOf("<sl:drawables"), xml.indexOf("<sf:text-storage"))).matchAll(/<sf:(p|ct)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/sf:\1>)/g)].map((m) => (m[1] === "ct" ? unescape(/sfa:s="([^"]*)"/.exec(m[2]!)?.[1] ?? "") : unescape(m[3] ? m[3].replace(/<sf:(tab|br|lnbr)\b[^>]*>/g, " ").replace(/<[^>]*>/g, "") : ""))).map((t) => t.replace(/\s+/g, " ").trim());
    if (!xml.startsWith("<?xml") && !picture && !pdf) throw new Error("It is protected with a password.");
    return { picture, small, pdf, text: paras.filter(Boolean).join("\n"), html: paras.map((t) => `<p>${esc(t) || "<br>"}</p>`).join("") };
  }
  const packed = of(/(^|\/)Index\.zip$/);
  if (packed) z = new Zip((await top.bytes(packed))!);
  const parts = z.names.filter((n) => n.endsWith(".iwa") && !/(Template|Master)Slide/.test(n));
  if (!parts.length) { if (picture || pdf) return { picture, small, pdf, html: "", text: "" }; throw new Error("It isn't a complete file."); }

  // Everything in the file, by number. A piece of text points to its styles that way.
  const all = new Map<number, { type: number; body: Uint8Array; from: string }>();
  let room = MOST;
  for (const name of parts) {
    try { const b = unpack((await z.bytes(name))!, room); room -= b.length; for (const o of objects(b)) all.set(o.id, { ...o, from: name }); } catch (e) { if ((e as Error).message === TOO_BIG) room = -1; /* anything else is a part in some newer packing: do without */ }
    if (room < 0) throw new Error(TOO_BIG);
  }
  const texts: { kind: number; msg: Msg; from: string }[] = [], cells: string[] = [];
  for (const { type, body, from } of all.values()) {
    if (type === 2001 || type === 2005) { const msg = message(body); if (msg.some((f) => f[0] === 3)) texts.push({ kind: num(msg, 1) ?? 3, msg, from }); }
    // What is written in the cells of a table.
    else if (type === 6005) { const m = message(body); if (num(m, 1) === 1) for (const e of subs(m, 3)) { const t = str(e, 3); if (t) cells.push(t); } }
  }
  const words = (m: Msg) => m.filter((f) => f[0] === 3).map((f) => dec.decode(f[1] as Uint8Array)).join(""), clean = (t: string) => t.replace(/[\ufffc\ufff9-\ufffb\u0004-\u0008\u000b\u000e-\u001f]/g, "").replace(/[\u2028\u2029\f]/g, "\n");
  // Body text first, then what stands in boxes. Headers, footers and tables of contents only repeat things.
  const main = texts.filter((t) => t.kind === 0).sort((a, b) => words(b.msg).length - words(a.msg).length), boxes = texts.filter((t) => t.kind !== 0 && t.kind !== 1 && t.kind !== 7), slides = parts.some((n) => /(^|\/)Slide(-\d+)*\.iwa$/.test(n));
  const own = slides ? texts.filter((t) => /Slide/.test(t.from) && t.kind !== 1) : [...main, ...boxes];
  return { picture, small, pdf, text: [...own.map((t) => clean(words(t.msg))), ...cells].filter((t) => t.trim()).join("\n"), html: slides ? "" : main.map((t) => set(words(t.msg), t.msg, all)).join("") };
}

// ── The running text ────────────────────────────────────────────────────────

interface Look { [css: string]: string | undefined }
/** Sets the text in its paragraph and character styles. */
function set(text: string, m: Msg, all: Map<number, { type: number; body: Uint8Array }>): string {
  const seen = new Map<number, Look>(), look = (id: number | undefined, deep = 0): Look => {
    const o = id === undefined ? undefined : all.get(id), have = id === undefined ? undefined : seen.get(id);
    if (have || !o || deep > 12) return have ?? {};
    const s = message(o.body), up = sub(sub(s, 1), 3), own = { ...look(num(up, 1), deep + 1), ...charLook(sub(s, 11)), ...paraLook(sub(s, 12)) };
    seen.set(id!, own);
    return own;
  };
  /** Where each style starts to count. An entry that names none keeps the one before it. */
  const runs = (field: number, keep: boolean): [number, Look][] => { let last: Look = {}; return subs(sub(m, field), 1).map((e) => { const id = num(sub(e, 2), 1); if (id !== undefined) last = look(id); else if (!keep) last = {}; return [num(e, 1) ?? 0, last]; }); };
  const paras = runs(5, true), chars = runs(8, false), at = (list: [number, Look][], i: number) => { let lo = 0, hi = list.length - 1, best: Look = {}; while (lo <= hi) { const k = (lo + hi) >> 1; if (list[k]![0] <= i) { best = list[k]![1]; lo = k + 1; } else hi = k - 1; } return best; }, cuts = chars.map((c) => c[0]);
  let out = "", turn = false, i = 0;
  // Positions count characters the way people do, not the way JavaScript does.
  const wide = /[\ud800-\udbff]/.test(text), count = (s: string) => (wide ? [...s].length : s.length);
  for (const raw of text.split(/\n|\u2029/)) {
    const from = i, p = at(paras, from), pieces: string[] = [], n = count(raw), inside = cuts.filter((c) => c > from && c < from + n), marks = [from, ...inside, from + n], letters = wide ? [...raw] : null;
    for (let k = 0; k + 1 < marks.length; k++) {
      const a = marks[k]! - from, b = marks[k + 1]! - from, part = (letters ? letters.slice(a, b).join("") : raw.slice(a, b)).replace(/[\ufffc\ufff9-\ufffb\u0006-\u0008\u000b\u000e-\u001f]/g, ""), own = at(chars, marks[k]!);
      if (/[\u0004\u0005\f]/.test(part)) turn = true;
      const t = esc(part.replace(/[\u0004\u0005\f]/g, "")).replace(/\u2028/g, "<br>").replace(/\t/g, '<span style="white-space:pre">\t</span>'), c = css(own);
      if (t) pieces.push(c ? `<span style="${esc(c)}">${t}</span>` : t);
    }
    const c = css(p);
    out += `<p${turn || p.turn ? ' data-turn=""' : ""}${c ? ` style="${esc(c)}"` : ""}>${pieces.join("") || "<br>"}</p>`;
    turn = false; i += n + 1;
  }
  return out;
}
const css = (l: Look) => Object.entries(l).filter(([k, v]) => v && k !== "turn").map(([k, v]) => `${k}:${v}`).join(";");
const px = (n: number | undefined) => (n ? `${Math.round((n * 40) / 3) / 10}px` : undefined);
function charLook(m: Msg): Look {
  const l: Look = {}, size = num(m, 3), font = str(m, 5), b = num(m, 1), i = num(m, 2), colour = sub(m, 7), u = num(m, 11), s = num(m, 12);
  if (font) { l["font-family"] = fontStack(font); if (boldName(font)) l["font-weight"] = boldName(font); if (slantName(font)) l["font-style"] = "italic"; }
  if (b !== undefined) l["font-weight"] = b ? "700" : l["font-weight"]; if (i !== undefined) l["font-style"] = i ? "italic" : l["font-style"];
  if (size) l["font-size"] = px(size);
  if (u || s) l["text-decoration"] = [u && "underline", s && "line-through"].filter(Boolean).join(" ");
  if (colour.length && num(colour, 1) === 1) { const [r, g, w] = [3, 4, 5].map((k) => Math.round((num(colour, k) ?? 0) * 255)) as [number, number, number]; if (r + g + w > 0 && r + g + w < 700) l.color = `rgb(${r},${g},${w})`; }
  return l;
}
function paraLook(m: Msg): Look {
  const l: Look = {}, a = num(m, 1);
  if (a !== undefined) l["text-align"] = ["left", "right", "center", "justify"][a];
  for (const [field, name] of [[7, "text-indent"], [11, "margin-left"], [19, "margin-right"], [20, "margin-bottom"], [21, "margin-top"]] as const) { const v = num(m, field); if (v !== undefined) l[name] = px(v); }
  if (num(m, 14)) l.turn = "1";
  return l;
}
// ── Apple's packing ─────────────────────────────────────────────────────────

/** A row of chunks, each a zero, three bytes of length, and that much Snappy. */
function unpack(b: Uint8Array, room: number): Uint8Array {
  const parts: Uint8Array[] = [];
  let size = 0;
  for (let i = 0; i + 4 <= b.length; ) { const n = b[i + 1]! | (b[i + 2]! << 8) | (b[i + 3]! << 16), p = unsnap(b.subarray(i + 4, i + 4 + n)); if ((size += p.length) > room) throw new Error(TOO_BIG); parts.push(p); i += 4 + n; }
  const out = new Uint8Array(size);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function unsnap(s: Uint8Array): Uint8Array {
  let i = 0, len = 0, o = 0;
  for (let k = 0, b = 128; b > 127; k += 7) { b = s[i++] ?? 0; if (k > 28 || i > s.length) throw new Error("It may be damaged."); len += (b & 127) * 2 ** k; }
  // Three bytes give 64 at most, so anything that promises more than that is lying.
  if (len > s.length * 24) throw new Error("It may be damaged.");
  const out = new Uint8Array(len);
  while (i < s.length) {
    const t = s[i++]!, how = t & 3;
    let n = (t >> 2) + 1, back = 0;
    if (!how) { if (n > 60) { const more = n - 60; n = 1; for (let k = 0; k < more; k++) n += s[i++]! * 2 ** (8 * k); } out.set(s.subarray(i, i + n), o); i += n; o += n; continue; }
    if (how === 1) { n = ((t >> 2) & 7) + 4; back = ((t >> 5) << 8) | s[i++]!; } else { back = s[i]! | (s[i + 1]! << 8); i += 2; if (how === 3) { back += s[i]! * 65536 + s[i + 1]! * 16777216; i += 2; } }
    if (!back || back > o) throw new Error("It may be damaged.");
    for (let k = 0; k < n; k++, o++) out[o] = out[o - back]!;
  }
  return out;
}
/** Field numbers with their values. Which number means what was found out by looking. */
type Msg = [number, number | Uint8Array][];
function varint(b: Uint8Array, i: number): [number, number] { let n = 0, m = 1; for (;;) { const x = b[i++]; if (x === undefined) throw new Error("It may be damaged."); n += (x & 127) * m; if (x < 128) return [n, i]; m *= 128; } }
function message(b: Uint8Array): Msg {
  const out: Msg = [], v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let i = 0; i < b.length; ) {
    let tag: number, n: number;
    [tag, i] = varint(b, i);
    const field = Math.floor(tag / 8), how = tag & 7;
    if (how === 0) { [n, i] = varint(b, i); out.push([field, n]); }
    else if (how === 2) { [n, i] = varint(b, i); out.push([field, b.subarray(i, i + n)]); i += n; }
    else if (how === 5) { out.push([field, v.getFloat32(i, true)]); i += 4; }
    else if (how === 1) { out.push([field, v.getFloat64(i, true)]); i += 8; }
    else break;
  }
  return out;
}
const num = (m: Msg, f: number): number | undefined => { const v = m.find((q) => q[0] === f)?.[1]; return typeof v === "number" ? v : undefined; };
const subs = (m: Msg, f: number): Msg[] => m.filter((q) => q[0] === f && typeof q[1] !== "number").map((q) => message(q[1] as Uint8Array));
const sub = (m: Msg, f: number): Msg => subs(m, f)[0] ?? [];
const str = (m: Msg, f: number): string => { const v = m.find((q) => q[0] === f)?.[1]; return v && typeof v !== "number" ? dec.decode(v) : ""; };
function* objects(b: Uint8Array): Generator<{ id: number; type: number; body: Uint8Array }> {
  for (let i = 0; i < b.length; ) {
    let n: number;
    [n, i] = varint(b, i);
    const head = message(b.subarray(i, i + n)), id = num(head, 1) ?? 0;
    i += n;
    // Only the first message is the object itself; others are notes about its history.
    subs(head, 2).forEach((m) => { m.push([-1, i]); i += num(m, 3) ?? 0; });
    for (const m of subs(head, 2).slice(0, 1)) yield { id, type: num(m, 1) ?? 0, body: b.subarray(i - subs(head, 2).reduce((s, q) => s + (num(q, 3) ?? 0), 0)).subarray(0, num(m, 3) ?? 0) };
  }
}
