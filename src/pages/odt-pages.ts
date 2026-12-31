// OpenDocument text, from LibreOffice and others: its own pages, styles, lists, tables, notes and pictures.
import { number } from "../../shared/doc.ts";
import { type Bit, bit, type CellDef, Composer, escape, hung, type Look, type RowDef, signs, type Stand, type Stretch } from "../../shared/word.ts";
import type { Page } from "./flatten.ts";
import { setParts } from "./flow-pages.ts";
import { len, type Level, line, openFile, type Picture, tint } from "./odf.ts";
import { all, attr, kid, kids } from "./xml.ts";

/** Cells can say that they are there many times over, with tables inside that say the same. This many pieces is enough for any book. */
const MOST_PIECES = 1_000_000;

export async function odtPages(bytes: Uint8Array, picture: Picture): Promise<Page[]> {
  const { doc, shared, chain, dress, styleOf, lists, label, srcOf, objectOf } = await openFile(bytes, picture), body = kid(all(doc, "body")[0], "text"), counts = new Map<string, number[]>();
  if (!body) throw new Error(all(doc, "parsererror").length ? "It may be damaged." : "There is no text in it.");

  // ── The text ──
  const notes = new Map<string, string>();
  let feet = 0, last = 0, closing = "", pieces = 0;
  const count = () => { if (++pieces > MOST_PIECES) throw new Error("It is too big to show."); };
  interface Way { out: Composer; deep: number; head: boolean; room: number; self: string }
  const words = (n: Element, look: Look, to: Bit[], beside: string[], way: Way): void => {
    for (const c of n.childNodes) {
      count();
      if (c.nodeType === 3) { const t = (c.nodeValue ?? "").replace(/[\t\n\r ]+/g, " "); if (t) to.push(bit(signs(look.font, t), look)); continue; }
      if (c.nodeType !== 1) continue;
      const e = c as Element, put = (html: string, m = 1) => to.push({ html, look, n: m });
      switch (e.localName) {
        case "span": case "a": { let l = look; const name = attr(e, "style-name") ?? (e.localName === "a" ? "Internet_20_link" : null); for (const s of chain("text", name, way.head)) l = dress(l, kid(s, "text-properties")); words(e, l, to, beside, way); break; }
        case "s": { const m = Math.max(1, Math.min(400, Number(attr(e, "c") ?? 1) || 1)); put(m > 1 ? "\u00a0".repeat(m - 1) + " " : " ", m); break; }
        case "tab": to.push(bit("\t", look)); break; case "line-break": put("<br>", 0); break;
        case "page-number": put('<span data-page="">1</span>'); break; case "page-count": put('<span data-page="all">1</span>'); break;
        case "note": { const end = attr(e, "note-class") === "endnote", mark = end ? number(++last, 2) : String(++feet), inner = new Composer(), sign = kid(e, "note-citation")?.textContent || mark; put(`<span data-note="${end ? "" : `f${mark}`}">${escape(sign)}</span>`); to.at(-1)!.look = { ...look, up: 1 }; blocks(kid(e, "note-body"), { ...way, out: inner, deep: 0, self: sign }); if (end) closing += inner.take(); else notes.set(`f${mark}`, inner.take()); break; }
        case "frame": case "custom-shape": case "rect": case "ellipse": case "circle": case "g": case "line": case "control": { const html = shape(e, way); if (attr(e, "anchor-type") === "as-char") put(html, 0); else beside.push(html); break; }
        case "annotation": case "annotation-end": case "tracked-changes": case "bookmark": case "bookmark-start": case "bookmark-end": case "change": case "change-start": case "change-end": case "soft-page-break": case "ruby-text": break;
        default: words(e, look, to, beside, way);
      }
    }
  };
  const shape = (e: Element, way: Way, inGroup = false): string => {
    const props = chain("graphic", attr(e, "style-name"), way.head).map((s) => kid(s, "graphic-properties")), a = (n: string) => { for (let i = props.length - 1; i >= 0; i--) { const v = attr(props[i], n); if (v !== null) return v; } return null; }, box = kid(e, "text-box"), src = srcOf(e);
    const w = len(attr(e, "width")) || (/%$/.test(attr(e, "rel-width") ?? "") ? (way.room * parseFloat(attr(e, "rel-width")!)) / 100 : 0) || len(attr(box, "min-width")) || 100, h = len(attr(e, "height")) || len(attr(box, "min-height")), text = box ?? (e.localName === "frame" ? null : e), across = a("horizontal-pos"), wrap = a("wrap") ?? (e.localName === "frame" ? "none" : "run-through"), anchor = attr(e, "anchor-type") ?? "paragraph";
    if (e.localName === "line") { const x = [attr(e, "x1"), attr(e, "y1"), attr(e, "x2"), attr(e, "y2")].map((v) => len(v)) as [number, number, number, number]; return `<div style="position:absolute;left:${x[0]}px;top:${x[1]}px;width:${Math.max(1, x[2] - x[0])}px;height:${Math.max(1, x[3] - x[1])}px;${Math.abs(x[2] - x[0]) > Math.abs(x[3] - x[1]) ? "border-top" : "border-left"}:${Math.max(1, len(a("stroke-width"), 1))}px solid ${tint(a("stroke-color")) || "#000"}"></div>`; }
    const made = e.localName === "frame" ? objectOf(e, w, h || 100) : "";
    let inner = "";
    if (made) inner = `<div style="position:relative;width:100%;height:100%">${made}</div>`;
    else if (e.localName === "g") inner = kids(e).map((c) => shape(c, way, true)).join("");
    else if (src) inner = `<img src="${src}" alt="" style="width:100%;height:${h ? "100%" : "auto"};max-width:none;display:block">`;
    else if (text) { const c = new Composer(); blocks(text, { ...way, out: c, deep: 0, room: w - 16 }); inner = c.take(); }
    const form = attr(kid(e, "enhanced-geometry"), "type") ?? "", drawn = e.localName !== "frame", fill = tint(a("fill") === "solid" || (drawn && a("fill") === null) ? a("fill-color") ?? (drawn ? "#99ccff" : "") : a("background-color") !== "transparent" ? a("background-color") : ""), edge = line(a("border")) || (drawn && e.localName !== "g" && a("stroke") !== "none" ? `${Math.max(1, len(a("stroke-width"))).toFixed(1)}px solid ${tint(a("stroke-color")) || "#000000"}` : "");
    const css = `box-sizing:border-box;width:${w.toFixed(1)}px;${h ? `height:${h.toFixed(1)}px;` : ""}${fill && e.localName !== "g" ? `background:${fill};` : ""}${edge ? `border:${edge};` : ""}${text && !src ? "padding:4px 6px;overflow:hidden;" : ""}${e.localName === "ellipse" || e.localName === "circle" || form === "ellipse" ? "border-radius:50%;" : /round/.test(form) ? "border-radius:9px;" : ""}`;
    if (!inner && !fill && !edge) return "";
    if (anchor === "as-char" && !inGroup) return `<span style="display:inline-block;vertical-align:bottom;max-width:100%;${css}">${inner}</span>`;
    if (inGroup) return `<div style="position:absolute;left:${len(attr(e, "x"))}px;top:${len(attr(e, "y"))}px;${css}">${inner}</div>`;
    const place = hung({ x: across === "center" ? (way.room - w) / 2 : across === "right" || across === "outside" ? way.room - w : across === "left" || across === "inside" ? 0 : len(attr(e, "x")), y: /^(top|middle|bottom)$/.test(a("vertical-pos") ?? "") && anchor !== "page" ? 0 : len(attr(e, "y")), w, h: h || 1, across: anchor === "page" ? 1 : 2, down: anchor === "page" ? 1 : 2, wrap: wrap === "none" || (across === "center" && wrap !== "run-through") ? 1 : wrap === "run-through" ? 3 : 2, behind: a("run-through") === "background" }, way.room, 0);
    return `<div${place.fixed ? ' data-fixed=""' : ""} style="${place.css}${css}">${inner}</div>`;
  };
  const para = (e: Element, way: Way, list?: { levels: Map<number, Level> | undefined; deep: number; now: number[]; first: boolean; from: number | null }): void => {
    const { look, stand, own } = styleOf(attr(e, "style-name"), way.head), bits: Bit[] = [], beside: string[] = [], outline = e.localName === "h" && !list ? { levels: lists.get("outline"), deep: Number(attr(e, "outline-level") ?? 1), now: counts.get("outline") ?? counts.set("outline", []).get("outline")!, first: true, from: attr(e, "restart-numbering") === "true" ? Number(attr(e, "start-value") ?? 1) : null } : undefined, l = list ?? outline, level = l?.levels?.get(l.deep);
    let s = { ...stand };
    if (way.self) { bits.push({ html: escape(way.self), look: { ...look, up: 1 }, n: 1 }, bit(" ", look)); way.self = ""; }
    words(e, look, bits, beside, way);
    if (l && level) {
      const mark = l.first && (bits.length || list) ? label(l.levels, l.deep, l.now, l.from, look, way.head) : undefined;
      if (mark || list) { if (level.aligned) { if (!own.has("margin-left")) s.left = level.left; if (!own.has("text-indent")) s.first = level.first; } else { s.left += level.left; s.first += level.first; } if (!mark) s.first = Math.max(0, s.first); }
      s = { ...s, ...(mark ? { mark } : {}) };
    }
    way.out.para(bits, s, look, way.deep, beside.join(""));
  };
  const listing = (e: Element, way: Way, deep: number, name: string, now: number[]): void => {
    const own = attr(e, "style-name") ?? name, levels = lists.get(own);
    for (const item of kids(e)) {
      if (item.localName !== "list-item" && item.localName !== "list-header") continue;
      let first = item.localName === "list-item", from = attr(item, "start-value") ? Number(attr(item, "start-value")) : null;
      for (const c of kids(item)) if (c.localName === "list") listing(c, way, deep + 1, own, now); else if (c.localName === "p" || c.localName === "h") { para(c, way, { levels, deep, now, first, from }); first = false; from = null; } else blocks(item, way, [c]);
    }
  };
  const table = (e: Element, way: Way): void => {
    const deep = way.deep + 1, of = (q: Element, family: string, what: string) => chain(family, attr(q, "style-name"), way.head).map((s) => kid(s, what)).filter((x) => !!x), val = (l: (Element | null)[], n: string) => l.map((x) => attr(x, n)).findLast((x) => x !== null) ?? null, props = of(e, "table", "table-properties"), widths: number[] = [];
    for (const c of [...e.querySelectorAll(":scope > *")].flatMap((q) => (q.localName === "table-column" ? [q] : /^table-(header-)?columns?(-group)?$/.test(q.localName) ? all(q, "table-column") : []))) { const w = len(val(of(c, "table-column", "table-column-properties"), "column-width")); for (let i = Math.min(64, Number(attr(c, "number-columns-repeated") ?? 1)); i > 0 && widths.length < 5000; i--) widths.push(w); }
    const total = len(val(props, "width")) || way.room, side = val(props, "align"), known = widths.reduce((s, w) => s + w, 0), blank = widths.filter((w) => !w).length, left = side === "left" || side === "margins" || !side ? len(val(props, "margin-left")) : 0;
    const wide = widths.map((w) => w || Math.max(20, (total - known) / Math.max(1, blank))), down: { left: number; first: boolean }[] = [];
    const rows = (n: Element, head: boolean): void => { for (const r of kids(n)) {
      if (r.localName === "table-header-rows") { rows(r, true); continue; } if (/^table-rows?-?(group)?$/.test(r.localName) && r.localName !== "table-row") { rows(r, head); continue; }
      if (r.localName !== "table-row") continue;
      const p = of(r, "table-row", "table-row-properties"), def: RowDef = { edges: [left], cells: [], height: len(val(p, "row-height")) || len(val(p, "min-row-height")), pad: [0, 5, 0, 5], head, ...(side === "center" || side === "right" ? { align: side } : {}) };
      let col = 0, over = 0;
      for (const c of kids(r)) {
        const covered = c.localName === "covered-table-cell";
        if (!covered && c.localName !== "table-cell") continue;
        for (let times = Math.min(64, Number(attr(c, "number-columns-repeated") ?? 1)); times > 0; times--) {
          const q = of(c, "table-cell", "table-cell-properties"), v = (n: string) => val(q, n), across = Math.min(1000, Number(attr(c, "number-columns-spanned") ?? 1)), high = Number(attr(c, "number-rows-spanned") ?? 1), pad = v("padding"), cell: CellDef = {};
          def.edges.push(def.edges.at(-1)! + (wide[col] ?? 60));
          if (covered) { if (over > 0) { cell.side = true; over--; } else if (down[col]?.left) { if (down[col]!.first) cell.up = true; else cell.side = true; } }
          else { over = across - 1; const frame = line(v("border")); cell.lines = ["top", "left", "bottom", "right"].map((k) => { const own = v(`border-${k}`); return own === "none" ? "none" : line(own) || frame || "none"; }); const back = v("background-color") ?? val(p, "background-color"); if (back && back !== "transparent") cell.back = tint(back); cell.stand = { middle: "middle", bottom: "bottom" }[v("vertical-align") ?? ""] ?? ""; if (pad || v("padding-left")) def.pad = ["top", "right", "bottom", "left"].map((k) => len(v(`padding-${k}`) ?? pad)); if (high > 1) for (let i = 0; i < across; i++) down[col + i] = { left: high, first: i === 0 }; blocks(c, { ...way, deep, room: Math.max(40, wide.slice(col, col + across).reduce((s, w) => s + w, 0) - 10) }); }
          count(); def.cells.push(cell); way.out.cell(deep); col++;
        }
      }
      for (const d of down) if (d?.left) d.left--;
      way.out.row(def, deep);
    } };
    rows(e, false);
    // Two tables in a row are two tables.
    way.out.raw("", way.deep);
  };
  const blocks = (e: Element | null, way: Way, only?: Element[]): void => {
    for (const c of only ?? kids(e)) { count(); switch (c.localName) {
      case "p": case "h": para(c, way); break; case "table": table(c, way); break;
      case "list": { const id = attr(c, "continue-list"), name = attr(c, "style-name") ?? "", on = attr(c, "continue-numbering") === "true" || !!id, now = (on ? counts.get(id ?? name) ?? counts.get(name) : undefined) ?? []; counts.set(name, now); if (attr(c, "id")) counts.set(attr(c, "id")!, now); listing(c, way, 1, name, now); break; }
      case "section": case "index-body": case "index-title": case "table-of-content": case "illustration-index": case "table-index": case "object-index": case "user-index": case "alphabetical-index": case "bibliography": if (attr(c, "display") !== "none") blocks(c, way); break;
      case "frame": case "custom-shape": case "rect": case "ellipse": case "line": case "g": way.out.raw(`<div style="position:relative;height:0">${shape(c, way)}</div>`, way.deep); break;
    } }
  };

  // ── Page by page ──
  const masters = new Map(all(shared, "master-page").map((m) => [attr(m, "name") ?? "", m])), layouts = new Map(all(shared, "page-layout").map((l) => [attr(l, "name") ?? "", l])), parts: Stretch[] = [];
  const start = (name: string): { part: Stretch; room: number } => {
    const m = masters.get(name) ?? masters.get("Standard") ?? masters.values().next().value ?? null, next = masters.get(attr(m, "next-style-name") ?? "") ?? m, layout = layouts.get(attr(m, "page-layout-name") ?? "") ?? null, p = kid(layout, "page-layout-properties"), four = len(attr(p, "margin"), 75), side = (n: string) => len(attr(p, `margin-${n}`), four), w = len(attr(p, "page-width"), 816), h = len(attr(p, "page-height"), 1056), sheet = { w, h, top: side("top"), right: side("right"), bottom: side("bottom"), left: side("left") }, room = w - sheet.left - sheet.right, cols = kid(p, "columns"), many = Math.max(1, Math.min(12, Number(attr(cols, "column-count") ?? 1) || 1));
    // The space between a header and the text belongs to the header.
    const strip = (from: Element | null, ...names: string[]): string | undefined => { for (const n of names) { const s = kid(from, n); if (!s || attr(s, "display") === "false") continue; const out = new Composer(), foot = n.startsWith("foot"), q = kid(kid(layouts.get(attr(from, "page-layout-name") ?? "") ?? null, foot ? "footer-style" : "header-style"), "header-footer-properties"), gap = len(attr(q, foot ? "margin-top" : "margin-bottom")), high = len(attr(q, "min-height")); blocks(s, { out, deep: 0, head: true, room, self: "" }); const html = out.take(), air = `<div style="height:${gap}px"></div>`; return html ? (foot ? air + html : `<div style="min-height:${Math.max(0, high - gap)}px">${html}</div>${air}`) : undefined; } return undefined; };
    const part: Stretch = { html: "", sheet, headTop: sheet.top, footEnd: sheet.bottom, heads: [strip(m, "header-first", "header"), strip(next, "header"), strip(next, "header-left", "header")], feet: [strip(m, "footer-first", "footer"), strip(next, "footer"), strip(next, "footer-left", "footer")], ...(many > 1 ? { columns: many, gap: len(attr(cols, "column-gap"), 20) } : {}) };
    return { part, room: many > 1 ? (room - (many - 1) * len(attr(cols, "column-gap"), 20)) / many : room };
  };
  const masterOf = (e: Element): string => { const q = e.localName === "list" ? all(e, "p")[0] ?? e : e, own = chain(q.localName === "table" ? "table" : "paragraph", attr(q, "style-name"), false).map((s) => attr(s, "master-page-name")).findLast((s) => s !== null); return own ?? ""; };
  let now = start(masterOf(kids(body).find((e) => /^(p|h|list|table)$/.test(e.localName)) ?? body) || "Standard"), way: Way = { out: new Composer(), deep: 0, head: false, room: now.room, self: "" }, begun = false;
  for (const e of kids(body)) {
    const master = /^(p|h|list|table)$/.test(e.localName) ? masterOf(e) : "";
    if (master && begun) { now.part.html = way.out.take(); parts.push(now.part); now = start(master); way = { ...way, out: new Composer(), room: now.room }; }
    if (/^(p|h|list|table|section)$/.test(e.localName)) begun = true;
    blocks(null, way, [e]);
  }
  now.part.html = way.out.take() + (closing ? `<p style="border-top:1px solid #000;width:192px;margin-top:24px;line-height:8px"><br></p>${closing}` : "");
  parts.push(now.part);
  return setParts(parts, notes);
}
