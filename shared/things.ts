// Things and sets. A thing stands on the wall in place of a page: a film in its case, a book, a record. A set is what
// is behind an area: oak shelves, a brick wall. The ones that come with FileWall are made in src/pages/solid.ts and
// scripts/sets. Anyone can add their own as a drawing in SVG that lies on the wall like any other file, with slots
// that the wall fills in.
//
// Such a drawing is only ever shown as a picture (<img>, canvas). A browser runs no script inside a picture and
// fetches nothing for it, so a drawing by a stranger or a model can look wrong, but it can't do anything.

export interface Slots { title: string; /** The title again, over up to four lines. */ lines: string[]; /** An address that starts with data:, or nothing. */ cover: string; note: string; tint: string; tint2: string; year: string; /** Not empty while somebody is about to open it. */ open?: string }
export const THING_W = 816, THING_H = 1096, MOST_SVG = 60_000;

const text = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** What is wrong with a drawing, in words that help whoever made it. */
export function wrongSvg(v: unknown): string {
  if (typeof v !== "string" || !/^\s*<svg[\s>]/i.test(v) || !/<\/svg>\s*$/i.test(v)) return "a drawing has to be one <svg> … </svg>";
  if (v.length > MOST_SVG) return `a drawing can have ${MOST_SVG.toLocaleString("en")} letters at most`;
  if (/<\s*(script|foreignObject|iframe|object|embed|audio|video|!DOCTYPE|!ENTITY)/i.test(v)) return "a drawing can't hold scripts or web pages";
  if (/(href|src)\s*=\s*["']?\s*(?!["']?\s*(#|\{\{cover\}\}|data:image\/))[^"'\s>]/i.test(v) || /url\(\s*["']?\s*(?!#)[^)]/i.test(v)) return "a drawing can't fetch anything from elsewhere";
  return "";
}
/** Fills the slots: {{title}}, {{line1}} to {{line4}}, {{cover}}, {{note}}, {{year}}, {{tint}}, {{tint2}}, {{open}}. What is between {{#cover}} and {{/cover}} is only there with a cover, and {{^cover}} … {{/cover}} only without. */
export function fillIn(svg: string, s: Slots): string {
  const has: Record<string, string> = { title: s.title, open: s.open ?? "", cover: s.cover, note: s.note, year: s.year, tint: s.tint, tint2: s.tint2, line1: s.lines[0] ?? "", line2: s.lines[1] ?? "", line3: s.lines[2] ?? "", line4: s.lines[3] ?? "" };
  return svg.replace(/\{\{([#^])(\w+)\}\}([\s\S]*?)\{\{\/\2\}\}/g, (_, how: string, k: string, inside: string) => (!!has[k] === (how === "#") ? inside : "")).replace(/\{\{(\w+)\}\}/g, (_, k: string) => (k === "cover" ? (/^data:image\/[\w+.-]+;base64,[\w+/=]*$/.test(s.cover) ? s.cover : "") : text(has[k] ?? "")));
}
/** Breaks a title into lines of about so many letters. */
export function inLines(title: string, room = 13, most = 4): string[] {
  const out: string[] = []; let line = "";
  for (const w of title.split(/\s+/)) { if (line && `${line} ${w}`.length > room) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w; }
  if (line) out.push(line);
  return out.length > most ? [...out.slice(0, most - 1), `${out[most - 1]!.slice(0, room - 1)}…`] : out;
}
const TINTS: [string, string][] = [["#b3261e", "#f6d13c"], ["#1c3f95", "#f2f2f2"], ["#0f6b4a", "#f4e3b2"], ["#5b2a86", "#ffd1e8"], ["#1b1b1f", "#ff6a3d"], ["#c65b12", "#fff3dc"], ["#0b6e7f", "#ffe08a"], ["#7a1f3d", "#f7e7ce"]];
export function slotsFor(title: string, seed: number, cover: string, note = ""): Slots {
  const year = /\b(1[4-9]\d\d|20\d\d)\b/.exec(title)?.[1] ?? "", bare = title.replace(/\s*[([]?\b(1[4-9]\d\d|20\d\d)\b[)\]]?\s*/, " ").replace(/\s+/g, " ").trim() || title, [tint, tint2] = TINTS[seed % TINTS.length]!;
  return { title: bare.length > 34 ? `${bare.slice(0, 33)}…` : bare, lines: inLines(bare), cover, note, year, tint, tint2 };
}

export const THINGS: Record<string, { name: string; about: string }> = {
  case: { name: "Film case", about: "a slim plastic case, the cover under clear film" }, steel: { name: "Steel case", about: "printed metal" }, tape: { name: "Video tape", about: "a white clamshell with round corners" },
  book: { name: "Hardback", about: "boards, a round back and pages" }, paperback: { name: "Paperback", about: "a soft matte cover" }, sleeve: { name: "Record", about: "half out of its sleeve" },
  frame: { name: "Picture frame", about: "behind glass" }, box: { name: "Archive box", about: "a cardboard box with a label" },
  card: { name: "Trading card", about: "a card in a clear sleeve. Foil makes it shimmer" }, deck: { name: "Deck of cards", about: "a stack, with the card called Back on top" },
};
export const FINISHES = ["gloss", "matte", "satin", "metal", "foil"] as const;
/** "case matte" is a case with a matte cover. */
export const partsOf = (t: string): { kind: string; finish: string } => { const [kind = "", finish = ""] = t.split(" "); return { kind, finish }; };
const NAMED = new RegExp(`^(${Object.keys(THINGS).join("|")})( (${FINISHES.join("|")}))?$`);

/** How a closed group looks: its spines side by side on the shelf, or any one thing that stands for all of it. */
export const CLOSED: Record<string, { name: string; about: string }> = { spines: { name: "Spines", about: "side by side on the shelf" }, box: { name: "Archive box", about: "one box with a label" }, case: { name: "One cover", about: "the first one, for all of them" }, deck: { name: "Deck of cards", about: "a stack, with the card called Back on top" } };
/** How thick a thing is, in millimeters. Books grow with their pages. */
export const thickOf = (kind: string, pages: number): number => { const more = Math.sqrt(Math.max(1, pages)); return kind === "tape" ? 25 : kind === "steel" ? 12 : kind === "sleeve" ? 10 : kind === "book" ? Math.min(44, 13 + more * 1.5) : kind === "case" ? 14 : Math.min(36, 7 + more * 1.4); };
/** The kinds that have a spine to show. Anything else is bound in paper. */
export const spineKind = (thing: string): string => { const { kind } = partsOf(thing); return ["case", "steel", "tape", "book", "paperback", "sleeve"].includes(kind) ? kind : "paperback"; };
/** How high each one is, in millimeters, and how much of a bay that fills. */
export const HIGH: Record<string, [number, number]> = { case: [190, 0.895], steel: [184, 0.895], tape: [204, 0.91], book: [208, 0.89], paperback: [196, 0.85], sleeve: [200, 0.62] };
/** The width of a spine on the wall. */
export const spineWide = (kind: string, pages: number): number => { const [mm, part] = HIGH[kind]!; return Math.round((thickOf(kind, pages) * THING_H * part) / mm) + 2; };
export const SPINE_EDGE = 26;
/** Fills shelves of this width with spines, in order. */
export function onShelves(wide: number[], room: number): number[][] { const out: number[][] = [[]]; let x = 0; wide.forEach((w, i) => { if (x + w > room && x) { out.push([]); x = 0; } out.at(-1)!.push(i); x += w; }); return out; }

/** What can stand behind an area. The pictures are in src/sets, one bay each, and repeat to whatever size it has. */
export const SETS: Record<string, { name: string; shelf: boolean }> = Object.fromEntries([
  ["shop", "Video shop", 1], ["oak", "Oak", 1], ["walnut", "Walnut", 1], ["rosewood", "Rosewood", 1], ["ply", "Pegboard", 1], ["loft", "Loft", 1], ["concrete", "Concrete", 1], ["marble", "Marble", 1], ["steel", "Steel", 1], ["velvet", "Theater", 1], ["night", "Neon", 1],
  ["brick", "Brick wall", 0], ["plaster", "Plaster", 0], ["linen", "Linen", 0], ["desk", "Desk", 0], ["leather", "Leather", 0], ["cork", "Cork board", 0], ["binder", "Binder page", 0],
].map(([k, name, shelf]) => [k, { name, shelf: !!shelf }])) as Record<string, { name: string; shelf: boolean }>;
/** How far a set reaches past its area on both sides. */
export const SET_EDGE = 44;
/** "like" and the id of a drawing on the wall: a thing or a set of one's own, which goes wherever the wall goes. */
const LIKE = /^like [A-Za-z0-9_-]{1,64}$/;
export const likeOf = (t: string | undefined): string => (t && LIKE.test(t) ? t.slice(5) : "");
export const isThing = (t: string | undefined): boolean => !!t && (NAMED.test(t) || LIKE.test(t));
export const isSet = (t: string | undefined): boolean => !!t && (Object.hasOwn(SETS, t) || LIKE.test(t));
/** For records that come from somewhere else. */
export const toSet = (v: unknown): string => (typeof v === "string" && (v === "none" || isSet(v)) ? v : "");
export const boxOf = (v: string | undefined): string => (v ?? "").replace(/ open$/, "");
export const isShut = (v: string | undefined): boolean => !!v && !v.endsWith(" open");
export const toBox = (v: unknown): string => (typeof v === "string" && (boxOf(v) === "spines" || isThing(boxOf(v))) ? v : "");
/** Only what somebody has said something about, so that an older FileWall can't undo it by keeping quiet. */
export const dressed = (g: { set?: unknown; box?: unknown }): { set?: string; box?: string } => ({ ...(g.set === undefined || g.set === null ? {} : { set: toSet(g.set) }), ...(g.box === undefined || g.box === null ? {} : { box: toBox(g.box) }) });
