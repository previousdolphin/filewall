// Screenplays, from Final Draft and from Fountain, the plain text that several writing programs share.
import { unescape } from "./net.ts";
import type { Run } from "./sketch.ts";

type Sort = "scene" | "action" | "who" | "aside" | "says" | "cut" | "middle" | "title";
export interface Line { is: Sort; text: string; /** Starts a new page. */ turn?: boolean }

const PLACE = /^(INT|EXT|EST|I\/E|INT\.?\/EXT|EXT\.?\/INT)[. ]/i;

export function fountain(source: string): Line[] {
  const out: Line[] = [], all = source.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\[\[[\s\S]*?\]\]/g, "").split("\n");
  let i = 0, turn = false;
  const add = (is: Sort, text: string) => { out.push({ is, text, ...(turn ? { turn } : {}) }); turn = false; };
  // The first lines can say what is on the title page.
  while (i < all.length && !all[i]!.trim()) i++;
  if (/^(title|credit|authors?|source|draft date|date|contact|copyright|revision|notes)\s*:/i.test(all[i] ?? "")) {
    let key = "";
    for (; i < all.length && all[i]!.trim(); i++) { const m = /^([A-Za-z][A-Za-z ]*):\s*(.*)$/.exec(all[i]!), text = bare(m ? m[2]! : all[i]!.trim()); if (m) key = m[1]!.toLowerCase(); if (text && /^(title|credit|author|source|draft|date)/.test(key)) add("title", text); }
    turn = out.length > 0;
  }
  for (; i < all.length; i++) {
    const raw = all[i]!, l = raw.trim(), before = !(all[i - 1] ?? "").trim(), after = !(all[i + 1] ?? "").trim();
    if (!l) continue;
    if (/^={3,}$/.test(l)) { turn = true; continue; }
    if (/^#/.test(l) || /^=[^=]/.test(l)) continue; // sections and summaries are for the writer
    if (/^>.*<$/.test(l)) { add("middle", l.slice(1, -1).trim()); continue; }
    if (l[0] === "!") { add("action", l.slice(1)); continue; }
    if (before && ((l[0] === "." && l[1] !== ".") || PLACE.test(l))) { add("scene", l.replace(/^\./, "").replace(/\s*#[^#]*#$/, "").toUpperCase()); continue; }
    if (l[0] === ">" || (before && after && /TO:$/.test(l) && l === l.toUpperCase())) { add("cut", l.replace(/^>\s*/, "")); continue; }
    const name = l.replace(/\([^)]*\)/g, "").replace(/\^$/, "").trim();
    if (before && !after && (l[0] === "@" || (/\p{L}/u.test(name) && name === name.toUpperCase()))) {
      add("who", l.replace(/^@/, "").replace(/\s*\^$/, ""));
      for (i++; i < all.length && all[i]!.trim(); i++) { const s = all[i]!.trim(); if (/^\(.*\)$/.test(s)) add("aside", s); else if (out.at(-1)!.is === "says") out.at(-1)!.text += `\n${s}`; else add("says", s); }
      continue;
    }
    if (!before && out.at(-1)?.is === "action") out.at(-1)!.text += `\n${raw.trimEnd()}`; else add("action", raw.trimEnd());
  }
  return out;
}

const SORTS: Record<string, Sort> = { "scene heading": "scene", shot: "scene", character: "who", parenthetical: "aside", dialogue: "says", singing: "says", transition: "cut", "cast list": "middle", "new act": "middle", "end of act": "middle" };
export function finalDraft(xml: string): Line[] {
  const text = (p: string) => [...p.matchAll(/<Text\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Text>)/g)].map((m) => { const t = unescape(m[2] ?? ""), how = /\bStyle="([^"]*)"/.exec(m[1]!)?.[1] ?? ""; return t.trim() ? `${/Bold/.test(how) ? "**" : ""}${/Italic/.test(how) ? "*" : ""}${/Underline/.test(how) ? "_" : ""}${t}${/Underline/.test(how) ? "_" : ""}${/Italic/.test(how) ? "*" : ""}${/Bold/.test(how) ? "**" : ""}` : t; }).join("");
  const lines = (part: string, title: boolean): Line[] => [...part.matchAll(/<Paragraph\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Paragraph>)/g)].flatMap((m): Line[] => {
    // Two people talking at once are kept in one paragraph around their own.
    const inner = m[2] ?? "", at = inner.indexOf("<Paragraph");
    if (at >= 0) return lines(`${inner.slice(at)}</Paragraph>`, title);
    const is = title ? "title" : SORTS[(/\bType="([^"]*)"/.exec(m[1]!)?.[1] ?? "").toLowerCase()] ?? (/\bAlignment="Center"/.test(m[1]!) ? "middle" : "action"), t = text(inner).trimEnd();
    return t.trim() ? [{ is, text: is === "scene" ? t.toUpperCase() : t, ...(/\bStartsNewPage="Yes"/.test(m[1]!) ? { turn: true } : {}) }] : [];
  });
  const front = /<TitlePage\b[\s\S]*?<\/TitlePage>/.exec(xml)?.[0] ?? "", body = /<Content>([\s\S]*?)<\/Content>/.exec(front ? xml.replace(front, "") : xml)?.[1] ?? "", first = lines(front, true), rest = lines(body, false);
  if (first.length && rest[0]) rest[0].turn = true;
  return [...first, ...rest];
}

/** Whatever comes in: the words of a play, line by line. */
export const readPlay = (path: string, text: string): Line[] => (/\.fdx$/i.test(path) ? finalDraft(text) : fountain(text));
export const isPlay = (path: string): boolean => /\.(fdx|fountain|spmd)$/i.test(path);

const bare = (s: string) => s.replace(/\\([*_])/g, "\u0001$1").replace(/\*{1,3}([^*\n]+)\*{1,3}/g, "$1").replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, "$1$2").replace(/\u0001/g, "");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const rich = (s: string) => esc(s).replace(/\\([*_])/g, (_, c: string) => `&#${c.charCodeAt(0)};`).replace(/\*\*\*([^*\n]+)\*\*\*/g, "<b><i>$1</i></b>").replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/\*([^*\n]+)\*/g, "<i>$1</i>").replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, "$1<u>$2</u>").replace(/\n/g, "<br>").replace(/ {2}/g, " &nbsp;");

/** Where each kind of line stands: space above, then from the left and how wide, in pixels, the way every studio wants it. */
const SET: Record<Sort, readonly [above: number, left: number, wide: number]> = { scene: [32, 48, 576], action: [16, 48, 576], who: [16, 259, 340], aside: [0, 202, 230], says: [0, 144, 336], cut: [16, 48, 576], middle: [16, 48, 576], title: [16, 48, 576] };

export function playHtml(list: Line[]): string {
  let html = "", open = false;
  const close = () => { if (open) html += "</div>"; open = false; };
  list.forEach((l, i) => {
    const [above, left, wide] = SET[l.is];
    let space = above;
    // A name stays with what is said, and a place with what happens there first.
    const joined = (l.is === "aside" || l.is === "says") && open;
    if (!joined && !(open && list[i - 1]?.is === "scene")) { close(); html += `<div${l.turn ? ' data-turn=""' : ""} style="${i === 0 && l.is === "title" ? "padding-top:288px" : `margin-top:${above}px`}">`; open = true; space = 0; }
    html += `<p style="margin:${space}px 0 0 ${left}px;width:${wide}px;${l.is === "cut" ? "text-align:right;" : l.is === "middle" || l.is === "title" ? "text-align:center;" : ""}">${rich(l.text)}</p>`;
    if (l.is !== "scene" && l.is !== "who" && l.is !== "aside" && !(l.is === "says" && list[i + 1]?.is === "aside")) close();
  });
  close();
  return html;
}
export const playRuns = (list: Line[]): Run[] => list.map((l, i): Run => { const [above, left, wide] = SET[l.is]; return { text: bare(l.text).replace(/\n/g, " "), size: 16, lead: 1, letter: 0.6, indent: Math.min(left, 624 - Math.min(wide, 624)), before: i ? above : 0, align: l.is === "cut" ? "right" : l.is === "middle" || l.is === "title" ? "center" : "left", ...(l.turn ? { turn: true } : {}) }; });
export const playText = (list: Line[]): string => list.map((l) => bare(l.text)).join("\n");
