// Spreadsheets as pages, with their pictures and charts.
import type { Blip } from "../../shared/blips.ts";
import { fontStack } from "../../shared/faces.ts";
import { PAGE_H, PAGE_W } from "../../shared/lattice.ts";
import type { Art, Cell, Table } from "../../shared/sheets.ts";
import { chartSvg } from "./chart.ts";
import { colourOf } from "./colours.ts";
import type { Page } from "./flatten.ts";
import { blip, dataUrl } from "./pictures.ts";
import { shapesHtml } from "./slide-pages.ts";
import { esc, kid, parse } from "./xml.ts";

const EDGE = 40, HEAD = 30;
/** Fits the columns to the page, and turns to a new one when the rows run out of it. Very wide sheets go on beside it. */
export async function tablePages(tables: Table[]): Promise<Page[]> {
  const out: Page[] = [], MOST = 80;
  for (const t of tables) {
    // Words in the last column may run on beyond it.
    let over = 0;
    for (const r of t.rows) { const last = r.cells.findLastIndex((c) => c?.text), c = r.cells[last]; if (c && !c.wrap && !c.right && !c.center && !c.span) over = Math.max(over, c.text.length * 7 * ((c.size ?? 11) / 11) - t.widths.slice(last).reduce((s, w) => s + w, 0)); }
    for (let w = t.widths.reduce((s, q) => s + q, 0), most = w + over; over > 6 && w < Math.min(most, (PAGE_W - EDGE * 2) / 0.8); w += 64) t.widths.push(64);
    const art = await Promise.all((t.art ?? []).map(async (a) => ({ ...a, html: await artHtml(a, t.theme) }))), all = t.widths.reduce((s, w) => s + w, 0) || 100, bands: [number, number][] = [], most = (PAGE_W - EDGE * 2) / 0.5;
    if (all <= (PAGE_W - EDGE * 2) / 0.42) bands.push([0, t.widths.length]); else for (let c = 0; c < t.widths.length; ) { let to = c, w = 0; while (to < t.widths.length && (to === c || w + t.widths[to]! <= most)) w += t.widths[to++]!; bands.push([c, to]); c = to; }
    for (const [c0, c1] of bands) {
      const widths = t.widths.slice(c0, c1), x0 = t.widths.slice(0, c0).reduce((s, w) => s + w, 0), wide = widths.reduce((s, w) => s + w, 0) || 100, k = Math.min(1.1, Math.max(0.42, (PAGE_W - EDGE * 2) / wide)), room = (PAGE_H - EDGE * 2 - HEAD) / k;
      let from = 0, y0 = 0;
      // Beside the first pages there is often nothing.
      if (c0 && !t.rows.some((r) => r.cells.slice(c0, c1).some((c) => c?.text)) && !art.some((a) => a.x < x0 + wide && a.x + a.w > x0)) continue;
      do {
        let to = from, high = 0;
        while (to < t.rows.length && (to === from || high + t.rows[to]!.h <= room)) high += t.rows[to++]!.h;
        const rows = t.rows.slice(from, to), words: string[] = [];
        const cell = (c: Cell | undefined, x: number, y: number): string => {
          const lines = edges(t, x, from + y, c);
          if (!c) return `<td${lines ? ` style="${lines}"` : ""}></td>`;
          if (c.hidden) return "";
          if (c.text) words.push(c.text);
          // Long words run on over the empty cells beside them.
          let run = 0;
          if (c.text && !c.wrap && !c.span && !c.right && c.text.length * 9.5 * ((c.size ?? 11) / 11) > t.widths[x]! - 6) { const line = t.rows[from + y]!.cells; for (let q = x + 1; q < c1 && !line[q]?.text && !line[q]?.hidden && !line[q]?.span; q++) run += t.widths[q]!; if (c.center) run = 0; }
          const css = `${c.bold ? "font-weight:600;" : ""}${c.italic ? "font-style:italic;" : ""}${c.under || c.strike ? `text-decoration:${c.under ? "underline" : ""}${c.strike ? " line-through" : ""};` : ""}${c.font && c.font !== t.font ? `font-family:${face(c.font)};` : ""}${c.fill ? `background:${c.fill};` : ""}${c.color && c.color !== "#000000" ? `color:${c.color};` : ""}${c.size && c.size !== 11 ? `font-size:${((c.size * 4) / 3).toFixed(1)}px;` : ""}${c.right ? "text-align:right;" : c.center ? "text-align:center;" : ""}${c.wrap ? "white-space:pre-wrap;" : ""}${c.middle ? "vertical-align:middle;" : ""}${c.line && !c.edges ? "border-color:#5d717a;" : ""}${run ? "overflow:visible;" : ""}${lines}`;
          return `<td${c.span ? ` colspan="${Math.min(c.span[0], c1 - x)}" rowspan="${Math.min(c.span[1], rows.length - y)}"` : ""}${css ? ` style="${css}"` : ""}>${c.text ? `<div${run ? ` style="width:${t.widths[x]! + run - 6}px;position:relative;z-index:1"` : ""}>${esc(c.text)}</div>` : ""}</td>`;
        };
        const body = rows.map((r, y) => `<tr style="height:${r.h}px">${widths.map((_, i) => cell(r.cells[c0 + i], c0 + i, y)).join("")}</tr>`).join(""), left = t.rows.length - to + (t.more ?? 0), last = to >= t.rows.length || out.length + 1 >= MOST;
        const over = art.filter((a) => a.html && a.y < y0 + high && a.y + a.h > y0 && a.x < x0 + wide && a.x + a.w > x0).map((a) => `<div style="position:absolute;z-index:2;left:${(a.x - x0).toFixed(1)}px;top:${(a.y - y0).toFixed(1)}px;width:${a.w.toFixed(1)}px;height:${a.h.toFixed(1)}px">${a.html}</div>`).join("");
        for (const a of art) if (a.text && a.y >= y0 && a.y < y0 + high && a.x >= x0 && a.x < x0 + wide) words.push(a.text);
        out.push({ w: PAGE_W, h: PAGE_H, text: words.join("\n"), html: `<div class="cells leaf${t.bare ? " bare" : ""}"${last && left > 0 ? ` data-more="and ${left.toLocaleString()} more rows"` : ""}>${t.name ? `<b>${esc(t.name)}${from || c0 ? " (continued)" : ""}</b>` : ""}<div style="position:absolute;width:${wide}px;height:${Math.min(high, room).toFixed(1)}px;transform:scale(${k.toFixed(3)});transform-origin:0 0${over ? ";overflow:hidden" : ""}"><table style="width:${wide}px${t.font ? `;font-family:${face(t.font)}` : ""}"><colgroup>${widths.map((w) => `<col style="width:${w}px">`).join("")}</colgroup><tbody>${body}</tbody></table>${over}</div></div>` });
        from = to; y0 += high;
      } while (from < t.rows.length && out.length < MOST);
    }
  }
  const rest = tables.at(-1)?.rest, end = out.at(-1);
  if (rest && end) end.html = end.html.replace(/^<div class="(cells leaf[^"]*)"(?: data-more="([^"]*)")?/, (_, c, rows) => `<div class="${c}" data-more="${rows ? `${rows}, ` : ""}and ${rest} more sheet${rest === 1 ? "" : "s"}"`);
  return out.length ? out : [{ w: PAGE_W, h: PAGE_H, text: "", html: "" }];
}
const face = (f: string) => fontStack(f).replace(/"/g, "'");
/** A line between two cells belongs to both. */
function edges(t: Table, x: number, y: number, c: Cell | undefined): string {
  const at = (q: number, r: number) => t.rows[r]?.cells[q]?.edges, own = c?.edges, across = c?.span?.[0] ?? 1, down = c?.span?.[1] ?? 1;
  const four = [own?.[0] || at(x, y - 1)?.[2], own?.[1] || at(x + across - 1, y)?.[1] || at(x + across, y)?.[3], own?.[2] || at(x, y + down - 1)?.[2] || at(x, y + down)?.[0], own?.[3] || at(x - 1, y)?.[1]];
  return ["top", "right", "bottom", "left"].map((side, i) => (four[i] ? `border-${side}:${four[i]};` : "")).join("");
}
/** A picture, a chart or a box that lies on the sheet. */
async function artHtml(a: Art, theme: Record<string, string> = {}): Promise<string> {
  if (a.chart) {
    const doc = parse(a.chart), colours = new Map(Object.entries(theme)), svg = chartSvg(doc, a.w, a.h, (n) => colourOf(n, colours, null)), back = kid(doc.documentElement, "spPr"), fill = kid(back, "noFill") ? "transparent" : colourOf(kid(back, "solidFill"), colours, null) ?? "#fff";
    return svg ? `<div style="width:100%;height:100%;background:${fill}${kid(kid(back, "ln"), "noFill") ? "" : ";box-shadow:inset 0 0 0 1px #d3d8da"}">${svg}</div>` : "";
  }
  if (a.shapes) { const html = await shapesHtml(a.shapes, a.w, a.h, theme); if (html) return html; }
  if (a.picture) { const { type, bytes, packed } = a.picture, src = type === "svg" ? await dataUrl(new Blob([bytes as BlobPart], { type: "image/svg+xml" })) : await blip({ type: type as Blip["type"], bytes, packed }); return src ? `<img src="${src}" alt="" style="width:100%;height:100%;display:block">` : ""; }
  return a.text ? `<div style="box-sizing:border-box;width:100%;height:100%;overflow:hidden;padding:4px 8px;white-space:pre-wrap;background:${a.fill ?? "#fff"};border:1px solid #9aa5a9">${esc(a.text)}</div>` : "";
}
