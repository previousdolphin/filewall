// A look is a small file: a few colours, a typeface, the shape of things, and if someone wants, CSS of their own.
import { toShape, wrongShape } from "./shape.ts";
import { canClose, MOST_RULES, readRules, type Rule, SORTS } from "./rules.ts";
import { CLOSED, SETS, THINGS } from "./things.ts";
// Four colours are enough. Whatever is left out is worked out from them, so that it can be read.
// This file only knows about values. Putting them on the screen, and checking CSS, is up to src/ui/look.ts.

export const COLOURS = {
  board: "the ground behind the pages", bar: "bars, panels and menus", ink: "text and icons", act: "buttons, links and what is selected",
  onAct: "text on a button", soft: "quieter text", hair: "thin lines", guide: "guides while moving, and patterns on the ground", lit: "what was found", hot: "the match you are at", red: "warnings",
  paper: "the strip with a page's title", print: "text on that strip", printSoft: "quieter text on that strip", night: "the ground while you search",
} as const;
export type Colour = keyof typeof COLOURS;
/** With two more that always follow from the others: the ones that stand on paper, and the pages from far away. */
export type Colours = Record<Colour, string> & { actPaper: string; slipPicture: string; slipOther: string; nightInk: string; ok: string; wait: string };
export type Palette = Partial<Record<Colour, string>>;
export const CORE = ["board", "bar", "ink", "act"] as const satisfies readonly Colour[];

export const FONTS = {
  archivo: { name: "Archivo", css: '"Archivo Variable", system-ui, sans-serif' },
  system: { name: "This computer's own", css: "system-ui, -apple-system, \"Segoe UI\", sans-serif" },
  serif: { name: "Book", css: '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif' },
  mono: { name: "Typewriter", css: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace' },
  round: { name: "Rounded", css: 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Varela Round", system-ui, sans-serif' },
} as const;
export const PATTERNS = ["plain", "grid", "dots", "lines", "weave", "checker"] as const;
export type Pattern = (typeof PATTERNS)[number];

export interface Theme {
  name: string;
  by?: string;
  /** With only one of the two, that one is used day and night. */
  light?: Palette;
  dark?: Palette;
  /** One of FONTS, or the name of any font on the computer. */
  font?: string;
  /** Size of the text in bars and menus, in pixels. */
  size?: number;
  /** Rounding of corners, in pixels. */
  corner?: number;
  /** Thickness of lines, in pixels. */
  line?: number;
  /** How deep the shadows are, from 0 to 1. */
  shadow?: number;
  pattern?: Pattern;
  /** The shape of every document that has none of its own. */
  shape?: string;
  /** What stands behind every area. One of SETS. */
  set?: string;
  /** Come close to a thing, and it turns into its page. */
  near?: "page";
  /** What an area closes to, unless a rule or the area itself says something else. */
  closed?: string;
  /** What becomes of which documents. This is what turns a look into a whole setup. */
  rules?: Rule[];
  /** Where the bar is. */
  bar?: "top" | "bottom";
  css?: string;
}
export const LIMITS = { size: [12, 18], corner: [0, 18], line: [0, 4], shadow: [0, 1] } as const;
export const MOST_CSS = 40_000;

// ── Colours ─────────────────────────────────────────────────────────────────

type RGB = [number, number, number];
export function rgb(hex: string): RGB { const h = hex.slice(1), s = h.length === 3 ? [...h].map((c) => c + c).join("") : h; return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB; }
const hex = (c: RGB): string => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
/** So much of `a` in `b`. */
export const mix = (a: string, b: string, part: number): string => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v * part + y[i]! * (1 - part)) as RGB); };
const light = (c: string): number => { const [r, g, b] = rgb(c).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as RGB; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const isDark = (c: string): boolean => light(c) < 0.18;
/** From 1, the same, to 21, black on white. 4.5 is what small text needs. */
export const contrast = (a: string, b: string): number => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const best = (on: string, ...from: string[]): string => from.reduce((a, b) => (contrast(b, on) > contrast(a, on) ? b : a));
/** Moves a colour away from what lies behind it until it can be read on all of it. */
function legible(c: string, on: string[], need = 4.6): string {
  const to = best(on[0]!, "#000000", "#ffffff");
  for (let i = 0; i <= 20; i++) { const t = mix(to, c, i / 20); if (on.every((o) => contrast(t, o) >= need)) return t; }
  return to;
}

/** Every colour of a look, by day or by night. */
export function coloursOf(t: Theme, dark: boolean): Colours {
  const c = (dark ? (t.dark ?? t.light) : (t.light ?? t.dark)) ?? {}, night = c.board ? isDark(c.board) : dark, base = night ? BASE.dark : BASE.light;
  const board = c.board ?? base.board, bar = c.bar ?? (c.board ? mix("#ffffff", board, night ? 0.06 : 0.6) : base.bar), ink = c.ink ?? legible(base.ink, [bar, board], 7), act = c.act ?? legible(base.act, [bar]);
  // The documents themselves are black on white, so the strip above them stays light too.
  const paper = c.paper && light(c.paper) > 0.6 ? c.paper : "#ffffff", print = c.print ?? legible(isDark(ink) ? ink : isDark(board) ? mix("#000000", board, 0.3) : "#1d2529", [paper], 7);
  const dusk = c.night ?? mix("#000000", night ? board : legible(mix(ink, board, 0.85), ["#ffffff"], 9), night ? 0.35 : 0.1);
  return {
    board, bar, ink, act, paper, print, night: dusk, nightInk: legible(mix("#ffffff", dusk, 0.78), [dusk], 7),
    ok: legible("#2f9e6b", [bar], 3.2), wait: legible("#e0a100", [bar], 3.2),
    actPaper: legible(act, [paper], 4.5), slipPicture: mix(act, paper, 0.35), slipOther: mix(ink, isDark(ink) ? paper : mix(board, paper, 0.25), 0.2),
    onAct: c.onAct ?? best(act, "#ffffff", isDark(board) ? mix("#000000", board, 0.5) : "#0d1418"),
    soft: c.soft ?? legible(mix(ink, bar, 0.68), [bar, board]), hair: c.hair ?? mix(ink, bar, 0.28), guide: c.guide ?? mix(act, board, 0.45),
    lit: c.lit ?? "#ffdc3d", hot: c.hot ?? "#ff9f1c", red: c.red ?? legible(night ? "#ff8a80" : "#b92b25", [bar]),
    printSoft: c.printSoft ?? legible(mix(print, paper, 0.7), [paper]),
  };
}

const PAIRS: [Colour, Colour][] = [["ink", "bar"], ["ink", "board"], ["soft", "bar"], ["act", "bar"], ["onAct", "act"], ["red", "bar"], ["print", "paper"], ["printSoft", "paper"]];
/** What can't be read well, in words that help whoever made the look, a person or a model. */
export function hardToRead(t: Theme): string[] {
  const out: string[] = [];
  for (const [when, dark] of t.light && t.dark ? ([["light", false], ["dark", true]] as const) : ([["", !t.light]] as const)) {
    const c = coloursOf(t, dark);
    for (const [a, b] of PAIRS) { const k = contrast(c[a], c[b]); if (k < 4.5) out.push(`${when ? `${when}: ` : ""}${a} ${c[a]} on ${b} ${c[b]} is ${k.toFixed(1)} to 1, and text needs 4.5`); }
  }
  return out;
}

// ── Reading one ─────────────────────────────────────────────────────────────

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
/** Makes a look out of whatever was pasted or sent. What isn't understood is left out, and said. */
export function readTheme(from: unknown): { theme: Theme; notes: string[] } {
  let v = from;
  if (typeof v === "string") {
    const text = v.trim().replace(/^```\w*\s*\n([\s\S]*?)\n?```$/, "$1").trim();
    if (!text) throw new Error("There is nothing in it.");
    // Someone may paste CSS and nothing else.
    if (!text.startsWith("{")) return readTheme({ name: "My own", css: text });
    try { v = JSON.parse(text); } catch (e) { throw new Error(`That isn't a finished look: ${e instanceof Error ? e.message : e}`); }
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("A look is an object with a name and colors.");
  const o = v as Record<string, unknown>, notes: string[] = [], theme: Theme = { name: words(o.name, 60) || "My own" };
  const known = new Set(["name", "by", "light", "dark", "font", "size", "corner", "line", "shadow", "pattern", "shape", "set", "near", "closed", "rules", "bar", "css"]);
  for (const k of Object.keys(o)) if (!known.has(k)) notes.push(`"${k.slice(0, 40)}" isn't part of a look and was left out`);
  if (words(o.by, 60)) theme.by = words(o.by, 60);
  for (const side of ["light", "dark"] as const) {
    if (o[side] === undefined) continue;
    if (!o[side] || typeof o[side] !== "object") { notes.push(`"${side}" has to be a list of colors`); continue; }
    const out: Palette = {};
    for (const [k, c] of Object.entries(o[side] as Record<string, unknown>)) {
      if (!Object.hasOwn(COLOURS, k)) notes.push(`${side}: there is no color called "${k.slice(0, 40)}"`);
      else if (typeof c !== "string" || !HEX.test(c)) notes.push(`${side}: ${k} has to be written like #0a6c9b`);
      else if (k === "paper" && light(c) <= 0.6) notes.push(`${side}: paper has to be light, because the documents on it are`);
      else out[k as Colour] = c.toLowerCase();
    }
    if (Object.keys(out).length) theme[side] = out;
  }
  if (typeof o.font === "string" && o.font.trim()) { if (Object.hasOwn(FONTS, o.font) || /^[\p{L}\p{N} ._-]{1,60}$/u.test(o.font)) theme.font = o.font; else notes.push("font has to be the name of one font"); }
  for (const k of ["size", "corner", "line", "shadow"] as const) if (o[k] !== undefined) { const n = o[k], [lo, hi] = LIMITS[k]; if (typeof n !== "number" || !Number.isFinite(n)) notes.push(`${k} has to be a number`); else { theme[k] = Math.max(lo, Math.min(hi, n)); if (theme[k] !== n) notes.push(`${k} goes from ${lo} to ${hi}`); } }
  if (o.shape !== undefined) { const wrong = wrongShape(o.shape); if (wrong) notes.push(wrong); else if (toShape(o.shape)) theme.shape = toShape(o.shape); }
  if (o.set !== undefined) { if (typeof o.set === "string" && Object.hasOwn(SETS, o.set)) theme.set = o.set; else notes.push(`set is one of ${Object.keys(SETS).join(", ")}`); }
  if (o.near !== undefined) { if (o.near === "page") theme.near = "page"; else notes.push(`near can only be "page"`); }
  if (o.closed !== undefined) { if (canClose(o.closed)) theme.closed = o.closed; else notes.push(`closed is ${Object.keys(CLOSED).join(", ")}, or a thing`); }
  if (o.rules !== undefined) { const r = readRules(o.rules); notes.push(...r.notes); if (r.rules.length) theme.rules = r.rules; }
  if (o.pattern !== undefined) { if (PATTERNS.includes(o.pattern as Pattern)) theme.pattern = o.pattern as Pattern; else notes.push(`pattern is one of ${PATTERNS.join(", ")}`); }
  if (o.bar !== undefined) { if (o.bar === "top" || o.bar === "bottom") theme.bar = o.bar; else notes.push("bar is top or bottom"); }
  if (typeof o.css === "string" && o.css.trim()) { if (o.css.length > MOST_CSS) throw new Error(`The CSS is longer than ${MOST_CSS.toLocaleString("en")} letters.`); theme.css = o.css.trim(); }
  return { theme, notes };
}
const words = (v: unknown, most: number): string => (typeof v === "string" ? v.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim().slice(0, most) : "");
export const fontOf = (t: Theme): string => (!t.font ? FONTS.archivo.css : Object.hasOwn(FONTS, t.font) ? FONTS[t.font as keyof typeof FONTS].css : `"${t.font}", ${FONTS.archivo.css}`);
export const writeTheme = (t: Theme): string => `${JSON.stringify(t, null, 2)}\n`;

// ── The ones that come with it ──────────────────────────────────────────────

const BASE = {
  light: { board: "#dce3e6", bar: "#f3f6f7", ink: "#14303d", act: "#0a6c9b", onAct: "#ffffff", soft: "#4d656f", hair: "#aebfc6", guide: "#8fd0ea", red: "#b92b25", print: "#14303d", printSoft: "#5a717b", night: "#22343c" },
  dark: { board: "#1d2c33", bar: "#24363e", ink: "#e4ecef", act: "#7dcbec", onAct: "#0d2029", soft: "#a3b7bf", hair: "#47606b", guide: "#5fb4d6", red: "#ff8a80", print: "#14303d", printSoft: "#5a717b", night: "#131e23" },
} satisfies Record<string, Palette>;

export const LOOKS: Record<string, Theme> = {
  pasteup: { name: "Paste-up", ...BASE },
  newsprint: { name: "Newsprint", light: { board: "#d9d5cb", bar: "#f1eee6", ink: "#1a1917", act: "#a3231c", hair: "#1a1917", guide: "#c08e80", paper: "#fbf9f3" }, dark: { board: "#191816", bar: "#24221f", ink: "#ece7da", act: "#f08a7a", hair: "#6d675c" }, font: "serif", size: 14, line: 1, pattern: "lines" },
  blueprint: { name: "Blueprint", dark: { board: "#123a78", bar: "#0e2f63", ink: "#eaf2ff", act: "#ffd95a", hair: "#5b86c6", guide: "#7fa9e6" }, font: "mono", size: 12.5, pattern: "grid" },
  linen: { name: "Linen", light: { board: "#dfe3d8", bar: "#f8f8f2", ink: "#2b3329", act: "#3f6b4a", guide: "#9dbb9b" }, dark: { board: "#20261f", bar: "#2a3229", ink: "#e6ebe0", act: "#a5d3a4" }, font: "round", size: 13.5, corner: 12, shadow: 0.5, pattern: "weave" },
  riso: { name: "Riso", light: { board: "#f4efe2", bar: "#fffaf0", ink: "#23308f", act: "#c8235f", onAct: "#ffffff", hair: "#23308f", guide: "#ff8fb0", lit: "#ffe14a", hot: "#ff6f91" }, line: 2, corner: 0, pattern: "dots" },
  kraft: { name: "Kraft", light: { board: "#c9a77c", bar: "#ecdcc3", ink: "#33200f", act: "#8a3412", hair: "#a07d53", guide: "#8f6b41", paper: "#fffdf8" }, corner: 3, shadow: 0.7, pattern: "weave" },
  chalk: { name: "Chalkboard", dark: { board: "#24372f", bar: "#1c2c25", ink: "#f1f4ea", act: "#f7d774", hair: "#5f7a6d", guide: "#a9c4b6" }, font: "round", size: 14, corner: 6, line: 1.5 },
  darkroom: { name: "Darkroom", dark: { board: "#120808", bar: "#1e0d0c", ink: "#ffb8a8", act: "#ff5a45", hair: "#5c231d", guide: "#a53628", lit: "#ffcf5c" }, shadow: 0.8 },
  phosphor: { name: "Phosphor", dark: { board: "#050a06", bar: "#0a130c", ink: "#8ef5a2", act: "#b6ff5c", hair: "#24532f", guide: "#2f7a40" }, font: "mono", size: 13, pattern: "grid" },
  onebit: { name: "One bit", light: { board: "#ffffff", bar: "#ffffff", ink: "#000000", act: "#000000", onAct: "#ffffff", soft: "#000000", hair: "#000000", guide: "#000000", lit: "#ffffff", hot: "#ffffff", red: "#000000", print: "#000000", printSoft: "#000000", night: "#000000" }, font: "mono", size: 13, line: 1, pattern: "checker", css: ".label { background: var(--board); padding: 2px 6px; border: 1px solid var(--ink); }\n.menu, .results { box-shadow: 2px 2px 0 var(--ink); }\n.empty { background: var(--board); }" },
  videoshop: { name: "Video shop", dark: { board: "#241a36", bar: "#1a1228", ink: "#f6eefc", act: "#ff6f91", hair: "#54416f", guide: "#6b4f92" }, rules: [{ when: "media", as: "case", behind: "shop", closed: "spines" }, { when: "pictures", as: "case", behind: "shop", closed: "spines" }], shadow: 0.6, corner: 6, css: ".label .group { background: #ffdf5a; color: #241a36; font-weight: 800; padding: 5px 18px; border-radius: 5px; text-shadow: none; text-transform: uppercase; letter-spacing: .04em; box-shadow: 0 0 22px #ffdf5a66, inset 0 0 0 2px #fff8; }" },
  library: { name: "Library", dark: { board: "#2a1a10", bar: "#1c110a", ink: "#f3ead9", soft: "#cdb99a", act: "#e0b255", hair: "#5f452f", guide: "#8a6a48" }, font: "serif", rules: [{ when: "writing", as: "book", near: "page", behind: "walnut", closed: "spines" }, { when: "pdf", as: "book", near: "page", behind: "walnut", closed: "spines" }, { when: "pictures", as: "frame", behind: "rosewood" }, { when: "media", as: "sleeve", behind: "walnut", closed: "spines" }], shadow: 0.5, corner: 2, css: ".label .group { background: #e9d9b8; color: #2b1a0e; padding: 2px 12px; text-shadow: none; }" },
  lawdesk: { name: "Law desk", light: { board: "#cfd4d1", bar: "#f5f4ef", ink: "#1d2622", act: "#1f5a46", hair: "#a9b1ac", guide: "#7fae9b" }, font: "serif", size: 13.5, line: 1, shadow: 0.5, corner: 2, closed: "box", rules: [{ when: "named signed", as: "pinned 3", behind: "leather", closed: "box" }, { when: "pictures", as: "pinned 5", behind: "cork", closed: "box" }, { when: "all", as: "pinned 3", behind: "desk", closed: "box" }] },
  writers: { name: "Writer’s room", light: { board: "#d8cbb8", bar: "#fbf6ec", ink: "#2d2118", act: "#a03a22", hair: "#b9a58a", guide: "#c79a6a" }, font: "mono", size: 12.5, shadow: 0.7, rules: [{ when: "pictures", as: "frame matte", behind: "brick" }, { when: "pdf", as: "paperback", near: "page", behind: "oak", closed: "spines" }, { when: "ends epub", as: "book", near: "page", behind: "oak", closed: "spines" }, { when: "all", as: "pinned 5", behind: "cork", closed: "box" }] },
  records: { name: "Listening room", dark: { board: "#17211f", bar: "#0f1716", ink: "#eef3ea", act: "#f2a54a", hair: "#3f5450", guide: "#58786f" }, font: "round", corner: 8, shadow: 0.6, rules: [{ when: "media", as: "sleeve", behind: "oak", closed: "spines" }, { when: "pictures", as: "sleeve matte", behind: "oak", closed: "spines" }, { when: "all", closed: "box" }] },
  gallery: { name: "Gallery", light: { board: "#e9e8e5", bar: "#ffffff", ink: "#1b1b1b", act: "#1b1b1b", soft: "#5c5b58", hair: "#cfcdc8", guide: "#a7a49d" }, size: 12.5, corner: 0, line: 0.5, shadow: 0.3, rules: [{ when: "pictures", as: "frame", behind: "plaster" }, { when: "media", as: "frame", behind: "plaster" }, { when: "all", closed: "box" }] },
  cards: { name: "Card binder", dark: { board: "#14161b", bar: "#1b1e25", ink: "#eef0f4", act: "#e7b84b", hair: "#444a57", guide: "#5d6678" }, corner: 8, shadow: 0.6, rules: [{ when: "pictures, named foil", as: "card foil", behind: "binder", closed: "deck" }, { when: "pictures", as: "card", behind: "binder", closed: "deck" }, { when: "all", closed: "box" }] },
  clear: { name: "High contrast", light: { board: "#d4d4d4", bar: "#ffffff", ink: "#000000", act: "#0033b8", soft: "#262626", hair: "#000000", guide: "#0033b8", red: "#9b0000" }, dark: { board: "#000000", bar: "#000000", ink: "#ffffff", act: "#ffe500", soft: "#e0e0e0", hair: "#ffffff", guide: "#ffe500", red: "#ff9d94" }, size: 15, line: 2 },
};

// ── For whoever makes one ───────────────────────────────────────────────────

/** The names CSS can count on. They stay the same from one version to the next. */
export const PLACES: Record<string, string> = {
  ".board": "the ground", ".win": "a page or a stack of pages", ".strip": "the strip with its title", ".title": "the title", ".label": "names of groups and folders, on the ground", ".label .group": "the name of a group",
  ".bar": "the bar", ".bar .name": "the wall's name", ".bar .add": "the Add button", ".find": "the search box", ".results": "what was found", ".zoom": "the zoom buttons", ".menu": "menus", ".panel": "the panel at the side", ".notices > div": "messages", ".minimap": "the small map",
};
/** Everything a model needs to know to make a look, on its own page. */
export function guide(): string {
  return `A look for FileWall is one JSON object. FileWall is an app that hangs every document a person has on one zoomable wall.

{ "name": "Harbour", "light": { "board": "#d5dde0", "bar": "#f4f7f8", "ink": "#10262e", "act": "#0b6a78" }, "dark": { "board": "#10262e", "bar": "#173540", "ink": "#e6eff1", "act": "#7fd3df" }, "font": "archivo", "size": 13, "corner": 4, "line": 1, "shadow": 0.4, "pattern": "grid", "bar": "top", "css": "" }

Colors, written like #0a6c9b. board, bar, ink and act are enough; the rest is worked out from them.
${Object.entries(COLOURS).map(([k, v]) => `- ${k}: ${v}`).join("\n")}

- Give "light", "dark" or both. With one of them, it is used day and night.
- font: ${Object.keys(FONTS).join(", ")}, or the name of a font on the person's computer.
- size ${LIMITS.size.join(" to ")}, corner ${LIMITS.corner.join(" to ")}, line ${LIMITS.line.join(" to ")}, shadow ${LIMITS.shadow.join(" to ")}. pattern: ${PATTERNS.join(", ")}. bar: top or bottom. shape: the outline of every document window, for example "torn 5" or "oval", or a thing like "book"; leave it out for ordinary windows.
- Text needs a contrast of 4.5 to 1 with what is behind it: ${PAIRS.map(([a, b]) => `${a} on ${b}`).join(", ")}.

A look can also be a whole setup, made for one kind of work or one part of a life. "rules" say what becomes of which documents, up to ${MOST_RULES} of them:
"rules": [{ "when": "in Contracts, pdf", "closed": "box", "behind": "leather" }, { "when": "pictures", "as": "frame", "behind": "plaster" }, { "when": "media", "as": "case", "behind": "shop", "closed": "spines" }, { "when": "writing", "as": "book", "near": "page" }]
- when: all, ${Object.keys(SORTS).join(", ")}, ends mp4 mkv, in Folder, named word. A comma means both. "not" before one means the opposite. The first rule that fits wins, for each part on its own.
- as: a shape, "plain" for an ordinary page, or a thing: ${Object.keys(THINGS).join(", ")}, with gloss, matte, satin, metal or foil behind it if you like.
- near: "page" turns a thing into its page when the person comes close.
- behind: what stands behind the area: none, ${Object.keys(SETS).join(", ")}.
- closed: what the area looks like when it is folded up: ${Object.entries(CLOSED).map(([k, c]) => `${k} (${c.about})`).join(", ")}, or a thing.
"shape", "near", "set" and "closed" on the look itself hold for everything no rule speaks about. What the person sets by hand on the wall always wins.

"css" is optional, for what the values can't do. Use these names, and the colors as var(--board), var(--bar), var(--ink), var(--act), var(--soft), var(--hair), var(--guide):
${Object.entries(PLACES).map(([k, v]) => `- ${k}: ${v}`).join("\n")}
Nothing can be loaded from the internet, there is no JavaScript, and the pages of the documents themselves stay as they are. Don't hide buttons or cover them. Pictures only as small data: addresses.

The person sees the look at once and decides whether to keep it.`;
}
