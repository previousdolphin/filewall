import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { titleOf } from "../../shared/paths.ts";
import type { Doc } from "../../shared/types.ts";
import { type Sort, sortOf } from "../../shared/rules.ts";
import type { Order, Wall } from "../wall.ts";
import { mac } from "./bits.tsx";
import { Rename } from "./board.tsx";
import { Icon } from "./icons.tsx";
import { looks } from "./look.ts";

const KIND: Record<Sort, string> = { writing: "Writing", pdf: "PDF", sheets: "Spreadsheet", slides: "Slides", pictures: "Picture", media: "Sound or film", code: "Code or data", other: "Other" };
const day = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });
export const size = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : n >= 1000 ? `${Math.round(n / 1000).toLocaleString()} KB` : n ? `${n} bytes` : "");
const finger = matchMedia("(pointer: coarse)").matches;
const HEADS: [Order["by"], string][] = [["name", "Name"], ["folder", "Folder"], ["kind", "Kind"], ["date", "Changed"], ["size", "Size"]];

/** The same documents as rows. Only the rows that are in sight are there, so a list of 250,000 is as quick as one of ten. */
export function List({ wall }: { wall: Wall }) {
  const box = useRef<HTMLDivElement>(null), probe = useRef<HTMLDivElement>(null), rows = wall.rows(), [view, setView] = useState({ top: 0, high: 600, tall: 30 }), press = useRef(0);
  // The row that the keyboard is on is a document, not a number: others may come and go above it.
  const [cur, setCur] = useState<{ id?: string; i: number }>(() => { const id = [...wall.sel][0], i = id ? rows.indexOf(id) : -1; return i < 0 ? { i: 0 } : { id, i }; }), from = useRef(cur.id);
  const now = useMemo(() => { const i = cur.id === undefined ? -1 : rows[cur.i] === cur.id ? cur.i : rows.indexOf(cur.id); return i >= 0 ? i : Math.max(0, Math.min(cur.i, rows.length - 1)); }, [rows, cur]), setAt = (i: number) => setCur({ i, id: rows[i] });
  const f = wall.find, words = !!f?.query.any.length, order = wall.ordered();
  const measure = () => { const b = box.current!, tall = (b.querySelector(".gauge") as HTMLElement).offsetHeight; setView((v) => (v.top === b.scrollTop && v.high === b.clientHeight && v.tall === tall ? v : { top: b.scrollTop, high: b.clientHeight, tall })); };
  useLayoutEffect(measure, [words, wall.panel]);
  useEffect(() => { const see = new ResizeObserver(measure), off = looks.subscribe(() => requestAnimationFrame(measure)); see.observe(box.current!); box.current!.focus({ preventScroll: true }); if (now) show(now, true); return () => { see.disconnect(); off(); }; }, []); // eslint-disable-line
  // Another order or another search begins at the top.
  const key = `${order.by} ${order.down} ${f?.q ?? ""} ${wall.view.by} ${wall.view.only ?? ""}`, was = useRef(key);
  useEffect(() => { if (was.current === key) return; was.current = key; box.current!.scrollTop = 0; setCur({ i: 0 }); from.current = undefined; }, [key]);
  const show = (i: number, middle = false) => { const b = box.current!, tall = (b.querySelector(".gauge") as HTMLElement).offsetHeight, y = i * tall, under = parseFloat(getComputedStyle(b.querySelector(".stack")!).marginBottom) || 0, room = b.clientHeight - (probe.current?.offsetHeight ?? 0) - under; if (middle) b.scrollTop = y - room / 2; else if (y < b.scrollTop) b.scrollTop = y; else if (y + tall > b.scrollTop + room) b.scrollTop = y + tall - room; };
  const pick = (i: number, e: { shiftKey: boolean; metaKey: boolean; ctrlKey: boolean }) => {
    const id = rows[i];
    if (id === undefined) return;
    if (e.shiftKey) { const j = Math.max(0, rows.indexOf(from.current ?? "")), [a, b] = j < i ? [j, i] : [i, j]; wall.sel = new Set([...(e.metaKey || e.ctrlKey ? wall.sel : []), ...rows.slice(a, b + 1)]); }
    else { if (e.metaKey || e.ctrlKey) { wall.sel = new Set(wall.sel); if (!wall.sel.delete(id)) wall.sel.add(id); } else wall.sel = new Set([id]); from.current = id; }
    setAt(i); wall.bump();
  };
  const menu = (x: number, y: number, i: number) => { const id = rows[i]; if (id === undefined) return; if (!wall.sel.has(id)) pick(i, { shiftKey: false, metaKey: false, ctrlKey: false }); wall.menu = { x, y, ids: rows.filter((r) => wall.sel.has(r)) }; wall.bump(); };
  const keys = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input, button")) return;
    const page = Math.max(1, Math.floor(view.high / view.tall) - 2), to = { ArrowDown: now + 1, ArrowUp: now - 1, PageDown: now + page, PageUp: now - page, Home: 0, End: rows.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); const i = Math.max(0, Math.min(rows.length - 1, to)); if ((e.metaKey || e.ctrlKey) && !e.shiftKey) setAt(i); else pick(i, { shiftKey: e.shiftKey, metaKey: false, ctrlKey: false }); show(i); }
    else if (e.key === " ") { e.preventDefault(); pick(now, { shiftKey: false, metaKey: true, ctrlKey: false }); }
    else if (e.key === "Enter" && rows[now]) { e.preventDefault(); wall.openFromList(rows[now]!); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") { e.preventDefault(); wall.sel = new Set(rows); wall.bump(); }
    else if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") { e.preventDefault(); const r = document.getElementById(`row-${now}`)?.getBoundingClientRect(); menu((r?.left ?? 0) + 60, r?.bottom ?? 80, now); }
  };
  const a = Math.max(0, Math.floor(view.top / view.tall) - 8), b = Math.min(rows.length, Math.ceil((view.top + view.high) / view.tall) + 8), shut = !f && !wall.viewed ? wall.docs.size - rows.length : 0;
  const total = wall.sum(rows);
  return (
    <section className={`list${words ? " wordy" : ""}`} data-ui>
      <div ref={box} className="rows" role="grid" aria-label={`${wall.name} as a list. The arrow keys go from one document to the next, Space selects, Enter opens.`} aria-rowcount={rows.length + 1} aria-colcount={words ? 6 : 5} aria-multiselectable="true" aria-activedescendant={rows.length ? `row-${now}` : undefined} tabIndex={0} onScroll={measure} onKeyDown={keys}>
        <div ref={probe} className="heads" role="row" aria-rowindex={1}>
          {[...HEADS, ...(words ? [["found", "Matches"] as [Order["by"], string]] : [])].map(([by, name]) => <div key={by} role="columnheader" className={`c-${by}`} aria-sort={order.by === by ? (order.down ? "descending" : "ascending") : "none"}><button type="button" title={`Sort by ${name.toLowerCase()}`} onClick={() => wall.sortBy(by)}>{name}{order.by === by && <Icon name={order.down ? "down" : "up"} />}</button></div>)}
        </div>
        <div className="gauge" aria-hidden="true" />
        <div className="stack" role="rowgroup" style={{ height: rows.length * view.tall }}>
          {rows.slice(a, b).map((id, k) => {
            const i = a + k, d = wall.docs.get(id);
            return d && <Row key={id} wall={wall} d={d} i={i} y={i * view.tall} on={wall.sel.has(id)} now={i === now} words={words} renaming={wall.renaming === id} pick={pick} menu={menu} press={press} />;
          })}
        </div>
        {!rows.length && <p className="none">{f ? (f.busy ? "Looking" : "Nothing fits. Try fewer words, or a wider choice of folder, kind and time.") : "Nothing here."}</p>}
      </div>
      <p className="sum" role="status">{rows.length.toLocaleString()} {rows.length === 1 ? "document" : "documents"}{total ? `, ${size(total)}` : ""}{shut ? `. ${shut.toLocaleString()} more in this view aren’t open to you` : ""}{f?.part != null ? `. Only about ${f.part}% of the texts were looked through` : ""}</p>
    </section>
  );
}

function Row({ wall, d, i, y, on, now, words, renaming, pick, menu, press }: { wall: Wall; d: Doc; i: number; y: number; on: boolean; now: boolean; words: boolean; renaming: boolean; pick: (i: number, e: React.MouseEvent) => void; menu: (x: number, y: number, i: number) => void; press: React.RefObject<number> }) {
  const f = wall.find, title = titleOf(d.path), base = d.path.slice(d.path.lastIndexOf("/") + 1), hung = wall.hung(d), dir = hung.slice(0, Math.max(0, hung.lastIndexOf("/"))).split("/").join(" / "), n = (f?.on.get(d.id) ?? []).reduce((a, b) => a + b, 0), bit = words ? wall.bitOf(d.id) : "", date = d.at ? day.format(d.at) : "";
  const hold = (e: React.PointerEvent) => { if (e.pointerType !== "touch") return; const { clientX, clientY } = e; clearTimeout(press.current); press.current = window.setTimeout(() => { press.current = -1; menu(clientX, clientY, i); }, 480); };
  const free = () => { if (press.current > 0) { clearTimeout(press.current); press.current = 0; } };
  return (
    <div id={`row-${i}`} role="row" aria-rowindex={i + 2} aria-selected={on} className={`line${on ? " on" : ""}${now ? " now" : ""}`} style={{ transform: `translateY(${y}px)` }} onPointerDown={hold} onPointerMove={free} onPointerUp={free} onPointerCancel={free}
      onClick={(e) => { if (press.current === -1) { press.current = 0; return; } if (finger && !e.shiftKey && !wall.sel.size) wall.openFromList(d.id); else pick(i, finger && wall.sel.size ? { ...e, metaKey: true } : e); }} onDoubleClick={() => { if (!finger) wall.openFromList(d.id); }} onContextMenu={(e) => { e.preventDefault(); if (e.nativeEvent instanceof PointerEvent && (e.nativeEvent as PointerEvent).pointerType === "touch") return; menu(e.clientX, e.clientY, i); }}>
      <div role="gridcell" className="c-name">{renaming ? <Rename was={title} done={(v) => { if (v === null) { wall.renaming = null; wall.bump(); } else wall.rename(d.id, v); }} /> : <b title={base}>{title}{base.length > title.length && <i>{base.slice(title.length)}</i>}</b>}{bit && <small><Lit text={bit} wall={wall} /></small>}<small className="under">{[dir, date].filter(Boolean).join(", ")}</small></div>
      <div role="gridcell" className="c-folder" title={dir}>{dir}</div>
      <div role="gridcell" className="c-kind">{KIND[sortOf(d.path)]}</div>
      <div role="gridcell" className="c-date">{date}</div>
      <div role="gridcell" className="c-size">{size(d.size)}</div>
      {words && <div role="gridcell" className="c-found">{n ? n.toLocaleString() : f?.on.has(d.id) ? "some" : "name"}</div>}
    </div>
  );
}

/** A line of text with what was looked for marked. There is often room for only half of it, so it starts shortly before the first match. */
export function Lit({ text, wall }: { text: string; wall: Wall }) {
  const spans = wall.find?.query.spans(text, 12) ?? [], out: React.ReactNode[] = [], first = spans[0]?.[0] ?? 0;
  let at = first > 18 ? text.lastIndexOf(" ", first - 10) + 1 : 0;
  if (at) out.push("… ");
  for (const [a, b] of spans) { out.push(text.slice(at, a), <mark key={a}>{text.slice(a, b)}</mark>); at = b; }
  return <>{out}{text.slice(at)}</>;
}

/** What can be done with several documents at once. Only there while several are selected. */
export function Chosen({ wall }: { wall: Wall }) {
  if (wall.sel.size < 2 || wall.open || wall.reading || wall.menu) return null;
  const n = wall.chosen().length, ids = () => [...wall.chosen()];
  if (n < 2) return null;
  return (
    <div className="chosen" role="toolbar" aria-label="What to do with the selected documents" data-ui>
      <b role="status">{n.toLocaleString()}<span> selected</span></b>
      {!wall.viewed && <button type="button" title={`Put them side by side on the wall (${mac ? "⌘" : "Ctrl+"}G)`} onClick={() => wall.group(ids())}>Group</button>}
      <button type="button" title="Save them as a view that others can open" onClick={() => { wall.panel = { kind: "share" }; wall.bump(); }}>Share</button>
      <button type="button" className={wall.shared ? "" : "danger"} title={wall.shared ? "The files stay where they are" : wall.store.putBack ? "They can be put back" : "Moves the files to the trash"} onClick={() => void wall.remove(ids())}>{wall.shared ? "Take out" : "Trash"}</button>
      <button type="button" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); wall.menu = { x: r.left, y: Math.max(60, r.top - 330), ids: ids() }; wall.bump(); }}>More</button>
      <button type="button" className="x" aria-label="Select nothing" title="Select nothing (Esc)" onClick={() => { wall.sel = new Set(); wall.bump(); }}><Icon name="close" /></button>
    </div>
  );
}
