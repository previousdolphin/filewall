// The Word editor, lined up with the still page underneath it.
import type { DocxEditorInstance } from "@docx-editor.dev/core/editor";
import { packagedFonts } from "@docx-editor.dev/fonts";
import { DocxEditor, useFonts } from "@docx-editor.dev/react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CELL_H, PAGE_H, PAGE_W, STRIP } from "../../shared/lattice.ts";
import { type Part, useOver, useWriting } from "./sheet.tsx";

export default function Word(p: Part) {
  const { wall, sheet, doc, bar } = p, fonts = useFonts(packagedFonts());
  const box = useRef<HTMLDivElement>(null), ed = useRef<DocxEditorInstance | null>(null), placed = useRef(false);
  const [shown, setShown] = useState(false);
  const size = wall.stillFor(doc.id)?.pages[sheet.page] ?? { w: PAGE_W, h: PAGE_H }, fit = Math.min(PAGE_W / size.w, PAGE_H / size.h), zoom = useRef(sheet.k * fit);
  const { w, bytes } = useWriting(p, async () => new Uint8Array(await ed.current!.save()), () => ed.current?.surface?.flushPendingInput(), () => { const q = spot(), r = box.current?.getBoundingClientRect(); if (q && r) wall.lineUp(sheet.id, q.page, r.left, (scroller()?.getBoundingClientRect().top ?? 0) - q.into * zoom.current); });

  const scroller = () => box.current?.querySelector<HTMLElement>("[data-testid=docx-editor-scroll]") ?? null;
  const pageAt = (n: number) => box.current?.querySelector<HTMLElement>(`.docx-page[data-page-index="${n}"]`) ?? null;

  /** Where the reader is: which page crosses the top of the box, and how far into it, at 100%. */
  const spot = () => {
    const s = scroller();
    if (!s) return null;
    const top = s.getBoundingClientRect().top, z = zoom.current;
    for (const el of s.querySelectorAll<HTMLElement>(".docx-page")) { const r = el.getBoundingClientRect(); if (r.bottom > top + 1) return { page: Number(el.dataset.pageIndex), into: (top - r.top) / z }; }
    return null;
  };
  const goTo = (page: number, into: number) => {
    const s = scroller(), el = pageAt(page);
    if (s && el) s.scrollTop += el.getBoundingClientRect().top + into * zoom.current - s.getBoundingClientRect().top;
  };

  const place = useOver(wall, sheet, box, (k) => {
    const next = k * fit;
    if (sheet.phase === "flying" || Math.abs(next - zoom.current) < 0.0005) return;
    const was = placed.current ? spot() : null;
    zoom.current = next;
    ed.current?.setZoom(next);
    if (was) requestAnimationFrame(() => goTo(was.page, was.into));
  });

  // Line the editor up with the still page underneath, then swap one for the other.
  const [ready, setReady] = useState(0);
  useEffect(() => {
    if (!ready || sheet.phase !== "open") return;
    let on = true;
    void (async () => {
      const e = ed.current!, end = performance.now() + 2500;
      while (on && performance.now() < end && (e.fontMeasurement().resolving || e.getTotalPages() <= sheet.page)) await new Promise((r) => setTimeout(r, 30));
      if (!on) return;
      place(false);
      const c = wall.cell(sheet.id, sheet.page), s = scroller(), { x, y, k } = wall.camera.cam;
      if (!c || !s) return;
      goTo(sheet.page, (s.getBoundingClientRect().top - (y + (c.y + STRIP) * k)) / zoom.current);
      placed.current = true;
      setShown(true);
      if (!sheet.at) { e.focus(); return; }
      // Far into a long document the editor takes a moment to set the page. Until then nothing is there to be hit.
      const px = x + (c.x + sheet.at.x * PAGE_W) * k, py = y + (c.y + Math.max(0, sheet.at.y) * CELL_H) * k, lines = () => [...(pageAt(sheet.page)?.querySelectorAll<HTMLElement>(".docx-line") ?? [])];
      for (const until = performance.now() + 3000; ; ) { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); if (!on) return; if (lines().length || performance.now() > until) break; }
      let at = e.positionAtPoint(px, py);
      if (!at) {
        // In the margin, or under the last line: the nearest line is meant.
        const far = (r: DOMRect) => Math.max(r.top - py, py - r.bottom, 0), r = lines().map((l) => l.getBoundingClientRect()).filter((q) => q.width > 0).sort((p, q) => far(p) - far(q))[0];
        if (r) at = e.positionAtPoint(Math.max(r.left + 1, Math.min(r.right - 1, px)), (r.top + r.bottom) / 2);
      }
      if (at) { const q = { blockId: at.paragraphId, offset: at.offset }; e.exec({ type: "setSelection", range: { anchor: q, head: q } }); }
      e.focus();
    })();
    return () => { on = false; };
  }, [ready, sheet, sheet.phase, sheet.page, wall, place]);

  useEffect(() => {
    sheet.turn = (n) => goTo(n, 0);
    sheet.history = (what) => { ed.current?.exec({ type: what }); ed.current?.focus(); };
    sheet.sight = () => {
      const s = scroller(), c = ed.current?.surface?.caretClientRect(), r = s?.getBoundingClientRect();
      if (!s || !c || !r) return;
      if (c.y + c.height + 24 > r.bottom) s.scrollTop += c.y + c.height + 24 - r.bottom; else if (c.y < r.top) s.scrollTop -= r.top - c.y + 24;
    };
    return () => { sheet.turn = sheet.history = sheet.sight = null; };
  }, [sheet]);

  // Turning pages inside a folded window turns the window too, so it closes on the page you were reading.
  useEffect(() => {
    const s = shown && scroller();
    if (!s) return;
    let last = -1;
    const look = () => { const q = spot(); if (!q) return; const n = q.into > PAGE_H * 0.6 ? q.page + 1 : q.page; if (n !== last) { last = n; wall.leaf.set(sheet.id, n); wall.bump(); } };
    s.addEventListener("scroll", look, { passive: true });
    return () => s.removeEventListener("scroll", look);
  }, [shown, wall, sheet]);

  if (!bytes) return null;
  return (
    <DocxEditor.Root document={bytes} fonts={fonts} mode="edit" zoom={zoom.current} zoomMode={{ type: "fixed" }}
      onReady={(e) => { ed.current = e as DocxEditorInstance; ed.current.setZoom(zoom.current); if (e.snapshot().openFailure) { wall.say("Word can open this file, but the wall's editor can't yet, so it is only shown.", "warn"); wall.putAway(sheet.key); return; } setReady((n) => n + 1); }}
      onChange={() => { if (placed.current) w.touch(); }}>
      {bar && sheet.phase !== "closing" && createPortal(<DocxEditor.Toolbar className="format"><DocxEditor.Toolbar.Group id="zoom" hidden /><DocxEditor.Toolbar.Group id="review" hidden /></DocxEditor.Toolbar>, bar)}
      <div ref={box} className={`sheet word${shown ? " shown" : ""}${sheet.phase === "closing" ? " closing" : ""}`} data-ui data-scroll>
        <DocxEditor.Viewport style={{ height: "100%", overflow: "auto" }}><DocxEditor.Content /></DocxEditor.Viewport>
      </div>
    </DocxEditor.Root>
  );
}
