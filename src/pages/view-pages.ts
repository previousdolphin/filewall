// What the file of a shared view looks like on the wall: a small plan of it, with its name and what the maker says.
import { CELL_H, Lattice, PAGE_H, PAGE_W } from "../../shared/lattice.ts";
import { hanging, readView } from "../../shared/views.ts";
import type { Page } from "./flatten.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
export function viewPages(bytes: Uint8Array, name: string): Page[] {
  const v = readView(bytes);
  if (!v) throw new Error("It isn't a view that can be read here.");
  const l = new Lattice(() => 1), n = hanging(v);
  for (const g of v.groups.values()) if (!g.gone) l.setGroup({ ...g, box: "" });
  for (const d of v.docs.values()) if (!d.gone) l.setDoc({ ...d, path: "" });
  l.update();
  const W = PAGE_W - 128, H = 520, b = l.bounds, k = Math.min(W / b.w, H / b.h, 0.5), sheets: string[] = [];
  if (n) l.inside({ x: b.x - 1, y: b.y - 1, w: b.w + 2, h: b.h + 2 }, (_id, x, y, rows, wide) => { if (sheets.length < 4000) sheets.push(`<rect x="${((x - b.x) * k).toFixed(1)}" y="${((y - b.y) * k).toFixed(1)}" width="${Math.max(1, wide * PAGE_W * k - 2).toFixed(1)}" height="${Math.max(1, (rows * CELL_H * k) / 4 - 2).toFixed(1)}"/>`); });
  const names = [...v.groups.values()].filter((g) => !g.gone && g.name && l.within(g.id).length).map((g) => g.name).slice(0, 12), what = [n ? `${n.toLocaleString()} ${n === 1 ? "document" : "documents"}` : "", v.rule ? `Fills itself: ${v.rule}` : "", v.by ? `by ${v.by}` : ""].filter(Boolean).join(", ");
  const html = `<div class="view-page"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${sheets.join("")}</svg><h1>${esc(name)}</h1><p class="by">${esc(what)}</p>${v.note ? `<p>${esc(v.note.slice(0, 600)).replace(/\n/g, "<br>")}</p>` : ""}${names.length ? `<p class="groups">${names.map(esc).join(" · ")}</p>` : ""}</div>`;
  return [{ w: PAGE_W, h: PAGE_H, html, text: [name, what, v.note, ...names].filter(Boolean).join("\n") }];
}
