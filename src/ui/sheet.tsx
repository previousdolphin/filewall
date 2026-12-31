// Writing in a document. The editor sits over the window it belongs to, at the wall's own zoom but never
// inside the zoomed layer: an editor that is scaled from outside puts the caret in the wrong place.
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CELL_H, PAGE_W, STRIP } from "../../shared/lattice.ts";
import { baseOf, kindOf } from "../../shared/paths.ts";
import { readText, type TextFile } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import { drawNow, keyOf } from "../pages/shelf.ts";
import { MARGIN } from "../pages/flow-pages.ts";
import { textFor, Writing } from "../stores/writing.ts";
import type { Sheet, Wall } from "../wall.ts";

export interface Part { wall: Wall; sheet: Sheet; doc: Doc; bar: HTMLElement | null }

/** The Word editor is most of this app's size, so it loads by itself. The wall shows without waiting for it. */
const loadWord = () => import("./word.tsx");
const Word = lazy(loadWord);

export function Sheets({ wall, bar }: { wall: Wall; bar: HTMLElement | null }) {
  // A document can be deleted elsewhere while it is open. What is being written here still has to be saved.
  const known = useRef(new Map<string, Doc>());
  // Fetched ahead of time only where there are Word files. It is the largest part by far, and not every wall has any.
  useEffect(() => { const t = setTimeout(() => { for (const d of wall.docs.values()) if (kindOf(d.path) === "docx") { void loadWord(); break; } }, 1500); return () => clearTimeout(t); }, [wall]);
  return wall.sheets.map((s) => {
    const doc = wall.docs.get(s.id) ?? known.current.get(s.id);
    if (!doc) return null;
    known.current.set(s.id, doc);
    const El = kindOf(doc.path) === "docx" ? Word : Plain;
    return <Suspense key={s.key} fallback={null}><El wall={wall} sheet={s} doc={doc} bar={bar} /></Suspense>;
  });
}

/** What both editors share: loading, saving, following outside changes, and leaving without a flicker. */
export function useWriting({ wall, sheet, doc }: Part, take: () => Promise<Uint8Array>, settle: () => void = () => {}, leaving: () => void = () => {}) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const now = useRef({ take, settle, leaving });
  now.current = { take, settle, leaving };
  const w = useMemo(() => new Writing(wall, sheet, () => now.current.take(), () => now.current.settle()), [wall, sheet]);
  const load = useCallback(async () => {
    try { const b = await w.load(); if (b) setBytes(b); }
    catch (e) { wall.say(`Couldn't open it: ${e instanceof Error ? e.message : e}`, "warn"); wall.putAway(sheet.key); }
  }, [wall, sheet, w]);
  useEffect(() => { wall.setSaving("saved"); void load(); }, [w, load, wall]);
  // Tidied up before the editor's own elements go, so that a last save can still read them.
  useLayoutEffect(() => { w.begin(); sheet.save = w.save; sheet.safe = () => w.safe; return () => { w.end(); sheet.save = null; }; }, [sheet, w]);

  // Changed in Word, or on another device, while it was open here but untouched: show the new text.
  useEffect(() => { if (w.base && doc.stamp !== w.base && w.safe && sheet.phase !== "closing" && doc.id === sheet.id) { const t = setTimeout(() => { if (wall.docs.get(sheet.id)?.stamp !== w.base && w.safe) void load(); }, 700); return () => clearTimeout(t); } }, [doc.stamp, doc.id, sheet, w, load, wall]);

  const gone = !wall.docs.has(sheet.id);
  useEffect(() => { if (gone && w.base && !w.dirty) { wall.say(`${baseOf(doc.path)} was deleted somewhere else.`); wall.putAway(sheet.key); } }, [gone, w, wall, sheet, doc.path]);

  const closing = sheet.phase === "closing";
  useEffect(() => {
    if (!closing) return;
    let on = true;
    void (async () => {
      await w.save();
      if (!on) return;
      if (w.dirty) { sheet.phase = "open"; wall.bump(); return; } // it couldn't be saved, so it stays
      const d = wall.docs.get(sheet.id), b = w.last;
      if (w.changed && d && b) await Promise.race([drawNow({ id: d.id, key: keyOf({ id: d.id, stamp: w.base }), path: d.path, page: wall.firstOf(d.id), read: async () => b }), new Promise((r) => setTimeout(r, 8000))]);
      if (!on || sheet.phase !== "closing") return;
      now.current.leaving();
      wall.putAway(sheet.key);
    })();
    return () => { on = false; };
  }, [closing, sheet, w, wall]);
  return { w, bytes };
}

/** Keeps an element exactly over the window's paper, or over one column of it when the pages are spread out. While the wall moves it is only carried along. */
export function useOver(wall: Wall, sheet: Sheet, box: React.RefObject<HTMLDivElement | null>, settled: (k: number) => void) {
  const base = useRef({ x: 0, y: 0, k: 0 }), after = useRef(settled);
  after.current = settled;
  const place = useCallback((moving: boolean) => {
    const el = box.current, r = wall.l.rect(sheet.id), page = wall.cell(sheet.id, sheet.page), c = wall.camera, { x, y, k } = c.cam;
    if (!el || !r || !page) return;
    const left = x + page.x * k, top = y + (r.y + STRIP) * k, bottom = y + (r.y + r.h) * k, b = base.current;
    if (moving && b.k) { el.style.transform = `translate(${left - b.x * (k / b.k)}px, ${top - b.y * (k / b.k)}px) scale(${k / b.k})`; return; }
    if (sheet.phase === "open" && (k < wall.small || left > c.w - 60 || left + PAGE_W * k < 60 || top > c.h - 60 || bottom < c.top + 60)) { void wall.close(); return; }
    base.current = { x: left, y: top, k };
    const t = Math.max(c.top, top), h = Math.max(0, Math.min(c.h, bottom) - t);
    Object.assign(el.style, { transform: "", left: `${left}px`, top: `${t}px`, width: `${PAGE_W * k}px`, height: `${h}px`, transformOrigin: `${-left}px ${-t}px` });
    after.current(k);
  }, [wall, sheet, box]);
  useLayoutEffect(() => { place(false); return wall.camera.on((moving) => place(moving && sheet.phase !== "flying")); }, [place, wall, sheet]);
  useLayoutEffect(() => { if (!wall.camera.moving) place(false); }, [wall.l.rev, sheet.phase, place, wall]);
  // The editor's own element can turn up long after this was first called, with nothing moving that would place it.
  useLayoutEffect(() => { if (box.current && !base.current.k) place(false); });
  return place;
}

// ── Markdown and plain text ─────────────────────────────────────────────────

const caretAt = (x: number, y: number): { node: Node; offset: number } | null => {
  const d = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null; caretRangeFromPoint?: (x: number, y: number) => Range | null }, q = d.caretPositionFromPoint?.(x, y);
  if (q) return { node: q.offsetNode, offset: q.offset };
  const r = "caretPositionFromPoint" in document ? null : d.caretRangeFromPoint?.(x, y); // older Safari
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
};
/** How far down its text the caret of a text field is. The browser doesn't say, so the same text is set once more, out of sight. */
function caretDown(t: HTMLTextAreaElement): number {
  const same = document.createElement("div"), end = document.createElement("span"), c = getComputedStyle(t);
  Object.assign(same.style, { position: "absolute", visibility: "hidden", boxSizing: "border-box", whiteSpace: "pre-wrap", overflowWrap: "break-word", width: `${t.clientWidth}px`, padding: c.padding, font: c.font, lineHeight: c.lineHeight, letterSpacing: c.letterSpacing });
  same.textContent = t.value.slice(0, t.selectionEnd); end.textContent = "\u200b"; same.append(end); t.parentElement!.append(same);
  const down = end.offsetTop;
  same.remove();
  return down;
}
/** Where in the text the words are that lie under a point of the drawn page. `how` far through the document that is decides between places that read the same. */
function lineUnder(id: string, over: HTMLElement, at: { x: number; y: number }, text: string, how: number): number {
  const guess = Math.round(text.length * how), win = document.querySelector(`[data-win="${CSS.escape(id)}"]`);
  // The editor is in front of the drawn page by now, and that page normally lets every click through to the wall.
  over.style.pointerEvents = "none"; win?.classList.add("asked");
  const q = caretAt(at.x, at.y);
  over.style.pointerEvents = ""; win?.classList.remove("asked");
  if (!q || !(q.node instanceof Text) || !win?.contains(q.node)) return text.lastIndexOf("\n", Math.max(0, guess - 1)) + 1;
  const all = q.node.data, from = all.lastIndexOf("\n", q.offset - 1) + 1, end = all.indexOf("\n", q.offset), line = all.slice(from, end < 0 ? undefined : end), into = q.offset - from;
  for (const room of [60, 24, 10]) {
    const a = Math.max(0, into - room), piece = line.slice(a, into + room);
    let best = -1;
    for (let i = piece.trim() ? text.indexOf(piece) : -1; i >= 0; i = text.indexOf(piece, i + 1)) if (best < 0 || Math.abs(i - guess) < Math.abs(best - guess)) best = i;
    if (best >= 0) return best + into - a;
  }
  return text.lastIndexOf("\n", Math.max(0, guess - 1)) + 1;
}

function Plain(p: Part) {
  const { wall, sheet, doc } = p, box = useRef<HTMLDivElement>(null), area = useRef<HTMLTextAreaElement>(null), file = useRef<TextFile | null>(null), shown = useRef<Uint8Array | null>(null);
  const { w, bytes } = useWriting(p, async () => file.current!.encode(area.current!.value));
  const kind = kindOf(doc.path) === "md" ? "md" : "txt";
  const first = useMemo(() => { if (!bytes) return null; file.current = readText(bytes); return file.current.text; }, [bytes]);
  useEffect(() => {
    sheet.history = (what) => { area.current?.focus(); document.execCommand(what); };
    sheet.sight = () => {
      const t = area.current;
      if (!t) return;
      const y = caretDown(t), line = parseFloat(getComputedStyle(t).lineHeight) || 20, over = y + line * 2 - t.scrollTop - t.clientHeight;
      if (over > 0) t.scrollTop += over; else if (y < t.scrollTop) t.scrollTop = Math.max(0, y - line);
    };
    return () => { sheet.history = sheet.sight = null; };
  }, [sheet]);
  useOver(wall, sheet, box, (k) => { const s = area.current, into = s ? s.scrollTop / Number(box.current!.style.getPropertyValue("--k") || 1) : 0; box.current!.style.setProperty("--k", String(k)); if (s) s.scrollTop = into * k; });

  useEffect(() => {
    const t = area.current;
    if (first === null || !bytes || !t || sheet.phase !== "open") return;
    // It also comes by here when the sheet is opened again before it was put away. By then there is newer text in it than was read.
    const text = textFor(shown.current, bytes, first, t.value);
    if (t.value !== text) t.value = text;
    shown.current = bytes;
    const c = wall.cell(sheet.id, sheet.page), { x, y, k } = wall.camera.cam, spot = c && { x: x + (c.x + (sheet.at?.x ?? 0.5) * PAGE_W) * k, y: y + (c.y + (sheet.at?.y ?? 0.1) * CELL_H) * k };
    t.focus({ preventScroll: true });
    if (!spot) return;
    if (sheet.page === 0) t.scrollTop = Math.max(0, wall.camera.top - (y + (c.y + STRIP) * k)); // the same lines as in the page underneath
    const under = sheet.page === 0 ? caretAt(spot.x, spot.y) : null;
    const at = under?.node === t ? under.offset : lineUnder(sheet.id, box.current!, spot, text, (sheet.page + (sheet.at?.y ?? 0)) / Math.max(1, wall.pagesOf(sheet.id)));
    t.setSelectionRange(at, at);
    if (sheet.page === 0) return;
    // Scroll until the same words are under the hand. What is there grows with every step down, so it can be found by halving.
    let lo = 0, hi = t.scrollHeight;
    for (let i = 0; i < 22 && hi - lo > 1; i++) { const mid = (lo + hi) / 2; t.scrollTop = mid; const there = caretAt(spot.x, Math.max(spot.y, wall.camera.top + 4)); if (there?.node === t && there.offset < at) lo = mid; else hi = mid; }
    t.scrollTop = hi;
  }, [first, bytes, sheet, sheet.phase, wall, doc.id]);

  return (
    <div ref={box} className={`sheet plain${sheet.phase !== "flying" && first !== null ? " shown" : ""}${sheet.phase === "closing" ? " closing" : ""}`} data-ui data-scroll style={{ "--margin": `${MARGIN}px` } as React.CSSProperties}>
      <textarea ref={area} className={`flow flow-${kind}`} aria-label={baseOf(doc.path)} spellCheck readOnly={sheet.phase === "closing"} onChange={w.touch} />
    </div>
  );
}
