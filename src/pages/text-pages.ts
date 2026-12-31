// Markdown and plain text, set on the same size of page as everything else.
import DOMPurify from "dompurify";
import { marked } from "marked";
import type { Page } from "./flatten.ts";
import { flowPages, MOST } from "./flow-pages.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** `more` says that the source is only the start of the file. */
export async function textPages(source: string, kind: "md" | "txt", more = false): Promise<Page[]> {
  const clean = source.replace(/\r\n?/g, "\n").replace(/^\ufeff/, ""), set = kind === "txt" ? lines(clean) : null;
  return flowPages(!set
    ? DOMPurify.sanitize(await marked.parse(clean.replace(/^---\n[\s\S]*?\n---\n/, ""), { gfm: true }), { FORBID_TAGS: ["style", "form", "input", "iframe", "video", "audio"], FORBID_ATTR: ["style", "class", "id"] })
    : set.out.map((l) => `<div class="para">${esc(l) || "<br>"}</div>`).join(""), kind, more || !!set?.more);
}
/**
 * Data often comes as one endless line. Cut into pieces that each fill whole lines on the page, it looks the
 * same and can be turned page by page. What wouldn't fit on the last page is left out here.
 */
function lines(text: string): { out: string[]; more: boolean } {
  const out: string[] = [], most = MOST * 41, all = text.split("\n", most + 1);
  for (const l of all) { if (out.length >= most) break; if (l.length <= PIECE) out.push(l); else for (let i = 0; i < l.length && out.length < most; i += PIECE) out.push(l.slice(i, i + PIECE)); }
  return { out, more: out.length >= most };
}
/** 74 letters fit on a line of plain text. */
const PIECE = 74 * 24;
