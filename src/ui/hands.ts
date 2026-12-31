// Turns what your hands do (mouse, trackpad, touch, keys) into calls on the wall.
import { CELL_H, type Drop, PAGE_W, type Rect, ROW, ROWS_PER_PAGE, UNIT } from "../../shared/lattice.ts";
import type { Wall } from "../wall.ts";

/** Narrower than this on screen, a window can't be told apart well enough to act on it. */
const GRABBABLE = 40;
/** A page smaller than this, across on the screen, is as small as a stamp. Two dozen documents in a laptop's window are 94 wide, and there a title is still a title. */
const STAMP = 72;

/** What is under way right now. It is drawn on its own, so a drag never redraws the wall itself. */
export interface Doing {
  carry: { ids: string[]; x: number; y: number; drop: Drop } | null;
  group: { id: string; rect: Rect } | null;
  lasso: { rect: Rect; kind: "pick" | "area" } | null;
}
type Kind = "text" | "pan" | "move" | "group" | "resize" | "pick" | "area";
interface Grip { kind: Kind; id: number; touch: boolean; x: number; y: number; px: number; py: number; moved: boolean; win: string | null; onTitle: boolean; key: string; region: string; dx: number; dy: number; /** Which one of a closed shelf. */ spine: string; shift: boolean; hold: number; vx: number; vy: number; t: number }

const NOTHING: Doing = { carry: null, group: null, lasso: null };
export type WheelIs = "auto" | "zoom" | "pan";
export const wheelIs = (): WheelIs => { try { return (localStorage.getItem("wall-wheel") as WheelIs) ?? "auto"; } catch { return "auto"; } };
export const setWheelIs = (v: WheelIs) => { try { localStorage.setItem("wall-wheel", v); } catch { /* private window */ } };

export class Hands {
  doing: Doing = NOTHING;
  /** The window under the pointer, while the wall is a map. */
  over: { id: string; x: number; y: number } | null = null;
  private wall: Wall;
  private el: HTMLElement;
  private grip: Grip | null = null;
  private touches = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; x: number; y: number } | null = null;
  private space = false;
  private z = false;
  private fns = new Set<() => void>();
  private off = new AbortController();
  private drift = 0;
  /** The windows being carried, in reading order. */
  private hand: string[] | null = null;
  private glide = 0;
  private wheelKind: { mouse: boolean; at: number } = { mouse: false, at: 0 };
  /** The last title that was clicked. Two clicks on the same one rename it. */
  private tap = { key: "", at: 0 };
  /** Where the last click led. */
  private went: { x: number; y: number; at: number; go: () => void } = { x: 0, y: 0, at: -1e9, go: () => {} };

  constructor(wall: Wall, el: HTMLElement) {
    this.wall = wall; this.el = el;
    const on = <K extends keyof HTMLElementEventMap>(name: K, fn: (e: HTMLElementEventMap[K]) => void, o: AddEventListenerOptions = {}) => el.addEventListener(name, fn, { signal: this.off.signal, ...o });
    on("pointerdown", this.down); on("pointermove", this.move); on("pointerup", this.up); on("pointercancel", this.cancel);
    on("wheel", this.wheel, { passive: false }); on("contextmenu", this.menu); on("pointerleave", this.away);
    this.off.signal.addEventListener("abort", wall.camera.on(this.away));
    window.addEventListener("keydown", this.key, { signal: this.off.signal }); window.addEventListener("keyup", this.keyUp, { signal: this.off.signal });
    document.addEventListener("copy", this.copy, { signal: this.off.signal });
    // The browser would go on selecting by itself, and lose its way between the words of a PDF.
    document.addEventListener("mousemove", (e) => { if (this.printed && this.grip?.kind === "text") e.preventDefault(); }, { signal: this.off.signal });
    window.addEventListener("blur", () => { this.space = this.z = false; el.classList.remove("space"); }, { signal: this.off.signal });
    // Safari reports a trackpad pinch in its own way, and on an iPhone two fingers in both ways. Over an open page this is the only one.
    let last = 1;
    el.addEventListener("gesturestart", (e) => { e.preventDefault(); last = 1; }, { signal: this.off.signal });
    el.addEventListener("gesturechange", (e) => { e.preventDefault(); const g = e as Event & { scale: number; clientX: number; clientY: number }; if (!this.touches.size) wall.camera.zoomAt(g.clientX, g.clientY, g.scale / last); last = g.scale; }, { signal: this.off.signal });
  }
  detach(): void { this.off.abort(); cancelAnimationFrame(this.drift); cancelAnimationFrame(this.glide); }
  subscribe = (fn: () => void) => { this.fns.add(fn); return () => { this.fns.delete(fn); }; };
  private show(d: Partial<Doing>): void { this.doing = { ...NOTHING, ...d }; for (const f of this.fns) f(); }

  // ── Pointer ───────────────────────────────────────────────────────────────

  private down = (e: PointerEvent): void => {
    const t = e.target as Element, w = this.wall;
    if (t.closest("[data-ui]")) return;
    cancelAnimationFrame(this.glide);
    const touch = e.pointerType === "touch";
    if (touch) {
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.touches.size === 2) { this.drop(); const [a, b] = [...this.touches.values()]; this.pinch = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y), x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 }; return; }
      if (this.touches.size > 2) return;
    }
    if (e.button > 1) return;
    if (w.menu) { w.menu = null; w.bump(); }
    // Text in a page that is being read can be selected, like anywhere else. A drag beside it still moves the wall.
    const read = !touch && !e.button && !this.space && w.reading && t.closest<HTMLElement>("[data-win]")?.dataset.win === w.reading && !!t.closest(".words span, .leaf :is(p, td, li, span, h1, h2, h3, h4, h5, h6, pre, text, tspan), .leaf .para");
    if (read) { const on = t.closest(".words") && t.closest(".win"); this.printed = on ? { on, from: null, at: [] } : null; this.grip = { kind: "text", id: e.pointerId, touch, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, moved: false, win: w.reading, onTitle: false, key: "", region: "", spine: "", shift: false, dx: 0, dy: 0, hold: 0, vx: 0, vy: 0, t: 0 }; return; }
    getSelection()?.removeAllRanges();
    (document.activeElement as HTMLElement | null)?.blur?.();
    w.camera.stop();
    const at = w.camera.toWorld(e.clientX, e.clientY), title = !!t.closest("[data-title]"), region = t.closest<HTMLElement>("[data-region]")?.dataset.region ?? "", group = t.closest<HTMLElement>("[data-group]")?.dataset.group, edge = !!t.closest("[data-edge]");
    // From far away the windows are only drawn, so what was hit has to be worked out.
    const win = t.closest<HTMLElement>("[data-win]")?.dataset.win ?? (group || region ? null : w.at(at.x, at.y)?.id ?? null);
    let kind: Kind = "pan";
    if (e.button === 1 || this.space) kind = "pan";
    else if (this.z || w.areaMode) kind = "area";
    else if (edge && win) kind = "resize";
    else if (e.shiftKey && !title) kind = "pick";
    else if (group) kind = "group";
    else if (win && (title || (w.sel.has(win) && !touch && PAGE_W * w.camera.cam.k < w.camera.w * 0.45))) kind = "move"; // close up, dragging a page is for reading on
    const g = group ? w.l.group(group) : null, f = g && w.l.frame(g);
    this.grip = {
      kind, id: e.pointerId, touch, x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, moved: false, win, onTitle: title, key: group ?? "", region, spine: t.closest<HTMLElement>("[data-group]")?.querySelector<HTMLElement>("[data-spine]")?.dataset.spine ?? "", shift: e.shiftKey || e.metaKey || e.ctrlKey,
      dx: f ? at.x - f.x : 0, dy: f ? at.y - f.y : 0, hold: touch ? window.setTimeout(() => this.longPress(), 480) : 0, vx: 0, vy: 0, t: performance.now(),
    };
    this.el.setPointerCapture(e.pointerId);
  };

  private move = (e: PointerEvent): void => {
    const w = this.wall;
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.touches.size === 2) {
      const [a, b] = [...this.touches.values()], d = Math.hypot(a!.x - b!.x, a!.y - b!.y), x = (a!.x + b!.x) / 2, y = (a!.y + b!.y) / 2;
      w.camera.pan(x - this.pinch.x, y - this.pinch.y); w.camera.zoomAt(x, y, d / this.pinch.d);
      this.pinch = { d, x, y };
      return;
    }
    const g = this.grip;
    if (!g && e.pointerType === "mouse") this.look(e);
    if (!g || g.id !== e.pointerId) return;
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < (g.touch ? 9 : 4)) return;
      g.moved = true;
      clearTimeout(g.hold);
      if (g.kind === "text") { this.stretch(g, e); return; }
      if ((g.kind === "move" || g.kind === "group") && w.viewed) { g.kind = "pan"; w.onlyLooking(); }
      if (g.kind === "move" && !w.sel.has(g.win!)) { w.sel = new Set([g.win!]); w.bump(); }
      if (g.kind === "pan") this.el.classList.add("panning");
      if (g.kind === "move" || g.kind === "group") this.startDrift();
    }
    if (g.kind === "text") { this.stretch(g, e); return; }
    const t = performance.now(), dt = Math.max(1, t - g.t);
    if (g.kind === "pan") { w.camera.pan(e.clientX - g.px, e.clientY - g.py); g.vx = 0.7 * ((e.clientX - g.px) / dt) + 0.3 * g.vx; g.vy = 0.7 * ((e.clientY - g.py) / dt) + 0.3 * g.vy; g.t = t; }
    g.px = e.clientX; g.py = e.clientY;
    if (g.kind !== "pan") this.drag(g);
  };

  private look(e: PointerEvent): void {
    const w = this.wall, at = w.camera.toWorld(e.clientX, e.clientY), hit = !w.few && !(e.target as Element).closest("[data-ui], [data-win]") && !w.camera.moving ? w.at(at.x, at.y) : null;
    if (!hit && !this.over) return;
    this.over = hit && { id: hit.id, x: e.clientX, y: e.clientY };
    for (const f of this.fns) f();
  }

  /** The pointer has left the wall, or the wall has moved under it: the name beside it belongs to nothing any more. */
  private away = (): void => { if (this.over) { this.over = null; for (const f of this.fns) f(); } };

  private drag(g: Grip): void {
    const w = this.wall, at = w.camera.toWorld(g.px, g.py);
    if (g.kind === "move") {
      const ids = (this.hand ??= w.inOrder(w.sel));
      this.show({ carry: { ids, x: g.px, y: g.py, drop: w.dropFor(at.x, at.y, w.sel) } });
    } else if (g.kind === "group") {
      const q = w.l.group(g.key), r = q && w.l.frame(q);
      if (r) this.show({ group: { id: g.key, rect: { x: Math.round((at.x - g.dx) / UNIT) * UNIT, y: Math.round((at.y - g.dy) / ROW) * ROW, w: r.w, h: r.h } } });
    } else if (g.kind === "resize") {
      const r = w.l.rect(g.win!);
      if (r) w.stretch(g.win!, Math.max(1, Math.min(w.pagesOf(g.win!) * ROWS_PER_PAGE, Math.round((at.y - r.y) / ROW))));
    } else {
      this.show({ lasso: { kind: g.kind === "area" ? "area" : "pick", rect: { x: Math.min(g.x, g.px), y: Math.min(g.y, g.py), w: Math.abs(g.px - g.x), h: Math.abs(g.py - g.y) } } });
    }
  }

  private up = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.pinch) { if (this.touches.size < 2) this.pinch = null; return; }
    const g = this.grip, w = this.wall, d = this.doing;
    if (!g || g.id !== e.pointerId) return;
    this.drop();
    if (g.kind === "text") { if (!g.moved && !String(getSelection() ?? "")) this.click(g); return; }
    if (!g.moved) { if (e.button !== 1) this.click(g); return; }
    if (g.kind === "pan") { if (g.touch && performance.now() - g.t < 60) this.coast(g.vx, g.vy); }
    else if (g.kind === "move" && d.carry) w.drop(d.carry.ids, d.carry.drop);
    else if (g.kind === "group" && d.group) w.moveGroup(d.group.id, Math.round(d.group.rect.x / UNIT), Math.round(d.group.rect.y / ROW));
    else if (g.kind === "resize") w.stretched();
    else if (d.lasso) {
      const a = w.camera.toWorld(d.lasso.rect.x, d.lasso.rect.y), k = w.camera.cam.k, r = { x: a.x, y: a.y, w: d.lasso.rect.w / k, h: d.lasso.rect.h / k };
      if (d.lasso.kind === "area") { w.areaMode = false; w.bump(); w.zoomTo(r, 3); }
      else {
        w.sel = new Set(w.sel);
        w.l.inside(r, (id) => w.sel.add(id));
        w.bump();
      }
    }
  };

  private cancel = (e: PointerEvent): void => { this.touches.delete(e.pointerId); if (this.touches.size < 2) this.pinch = null; this.drop(); };
  /** Lets go of whatever is in hand without doing anything with it. */
  private drop(): void {
    if (this.grip) clearTimeout(this.grip.hold);
    this.grip = null; this.hand = null;
    cancelAnimationFrame(this.drift); this.drift = 0;
    this.el.classList.remove("panning");
    if (this.doing !== NOTHING) this.show({});
  }

  /** The page whose printed words are being selected: where the selection began, and where each word lies. */
  private printed: { on: Element; from: [Node, number] | null; at: { r: DOMRect; n: Node }[] } | null = null;
  /** The selection goes to the letter nearest to the pointer, also from between two lines or beside them. */
  private stretch(g: Grip, e: PointerEvent): void {
    const p = this.printed; if (!p) return;
    if (!p.at.length) for (const x of p.on.querySelectorAll(".words span")) { const n = x.firstChild, r = x.getBoundingClientRect(); if (n?.nodeType === 3 && r.width) p.at.push({ r, n }); }
    const near = (x: number, y: number): [Node, number] | null => {
      let best = p.at[0], least = Infinity;
      for (const w of p.at) { const d = 4 * Math.max(w.r.top - y, y - w.r.bottom, 0) + Math.max(w.r.left - x, x - w.r.right, 0); if (d < least) { least = d; best = w; } }
      if (!best) return null;
      const range = document.createRange(), end = best.n.textContent?.length ?? 0; let a = 0, b = end; range.setStart(best.n, 0);
      while (a < b) { const m = (a + b) >> 1; range.setStart(best.n, m); range.setEnd(best.n, m + 1); const r = range.getBoundingClientRect(); if (x > r.left + r.width / 2) a = m + 1; else b = m; }
      return [best.n, a];
    };
    p.from ??= near(g.x, g.y); const to = near(e.clientX, e.clientY);
    if (p.from && to) getSelection()?.setBaseAndExtent(p.from[0], p.from[1], to[0], to[1]);
  }

  /** All the text of the document that is being read, as far as it is drawn. */
  private all(): void { const win = this.el.querySelector(".win.read"); if (win?.textContent?.trim()) getSelection()?.selectAllChildren(win); }

  /** The words of a PDF lie one by one where they are printed. Copied, they are lines again. */
  private copy = (e: ClipboardEvent): void => {
    const s = getSelection(), r = s?.rangeCount ? s.getRangeAt(0).cloneRange() : null, win = this.el.querySelector(".win.read");
    if (!r || r.collapsed || !win?.querySelector(".words") || !r.intersectsNode(win)) return;
    // Only from the page being read, also when the mouse was let go over the one beside it.
    if (!win.contains(r.startContainer)) r.setStart(win, 0);
    if (!win.contains(r.endContainer)) r.setEnd(win, win.childNodes.length);
    const got = r.cloneContents(); for (const x of got.querySelectorAll(".folio, .marks, .title")) x.remove();
    const text = (got.textContent ?? "").replace(/[ \t]+\n/g, "\n").trim();
    if (text && e.clipboardData) { e.clipboardData.setData("text/plain", text); e.preventDefault(); }
  };

  private click(g: Grip): void {
    const w = this.wall;
    if (w.areaMode) { w.areaMode = false; w.bump(); return; }
    // From far away the title covers much of a page the size of a stamp. There, a click on it means the page.
    const title = g.onTitle && (!g.win || PAGE_W * w.camera.cam.k >= STAMP), key = title ? g.win ?? `g:${g.key}` : "", now = performance.now(), twice = key !== "" && key === this.tap.key && now - this.tap.at < 420;
    this.tap = { key: twice ? "" : key, at: now };
    if (twice) { w.camera.stop(); w.renaming = key; w.bump(); return; }
    // The second half of a double click: by now something else is under the hand, but it is still the same wish.
    if (now - this.went.at < 450 && Math.hypot(g.x - this.went.x, g.y - this.went.y) < 6) { this.went.go(); return; }
    const go = (fn: () => void) => { this.went = { x: g.x, y: g.y, at: now, go: fn }; fn(); }, to = (r: Rect) => go(() => w.zoomTo(r));
    if (g.region) { const q = w.regions().find((r) => r.key === g.region); if (q) to(q.rect); return; }
    if (g.kind === "group") { const q = w.l.group(g.key); if (q?.box) go(() => { w.openBox(g.key); if (g.spine) w.goTo(g.spine); }); else if (q) to(w.l.frame(q)); return; }
    if (!g.win) { void w.close(); w.letGo(); if (w.sel.size) { w.sel.clear(); w.bump(); } return; }
    if (g.shift) { if (w.sel.has(g.win)) w.sel.delete(g.win); else w.sel.add(g.win); w.bump(); return; }
    if (title) { w.sel = new Set([g.win]); w.bump(); return; }
    // Too small to have picked one on purpose: go closer to where it is.
    if (PAGE_W * w.camera.cam.k < GRABBABLE && !w.few) { const q = w.l.groupOf(g.win), f = q && w.l.frame(q), c = w.camera; if (f) { if (f.w * c.cam.k < c.w * 0.8 && f.h * c.cam.k < c.h * 0.8) to(f); else { const s = c.toWorld(g.x, g.y), wide = c.w / c.cam.k / 4; to({ x: s.x - wide / 2, y: s.y - wide / 3, w: wide, h: wide / 1.5 }); } } return; }
    const { win } = g, at = w.camera.toWorld(g.x, g.y), r = w.l.rect(win)!, { wide } = w.l.slot(win)!, down = Math.max(0, Math.floor((at.y - r.y) / CELL_H)), over = Math.max(0, Math.min(wide - 1, Math.floor((at.x - r.x) / PAGE_W)));
    // Beside the last page there may be room without a page. A click there means the last one.
    const page = Math.max(0, Math.min(w.firstOf(win) + down * wide + over, w.pagesOf(win) - 1)), spot = { x: (at.x - r.x) / PAGE_W - over, y: (at.y - r.y) / CELL_H - down };
    go(() => w.openDoc(win, page, spot));
  }

  private menu = (e: MouseEvent): void => {
    const t = e.target as Element, w = this.wall;
    if (t.closest("[data-ui]")) return;
    e.preventDefault();
    const at = w.camera.toWorld(e.clientX, e.clientY), group = t.closest<HTMLElement>("[data-group]")?.dataset.group, win = t.closest<HTMLElement>("[data-win]")?.dataset.win ?? (group || t.closest("[data-region]") ? undefined : w.at(at.x, at.y)?.id);
    if (win && !w.sel.has(win)) w.sel = new Set([win]);
    w.menu = { x: e.clientX, y: e.clientY, ids: win ? w.inOrder(w.sel) : [], group };
    this.drop();
    w.bump();
  };
  private longPress(): void {
    const g = this.grip, w = this.wall;
    if (!g || g.moved || w.menu) return;
    if (g.win && !w.sel.has(g.win)) w.sel = new Set([g.win]);
    w.menu = { x: g.x, y: g.y, ids: g.win ? w.inOrder(w.sel) : [], group: g.key || undefined };
    this.drop();
    w.bump();
  }

  /** Pulls the wall along when something is carried to the edge of the screen. */
  private startDrift(): void {
    const step = () => {
      const g = this.grip, c = this.wall.camera;
      if (!g) return;
      const pull = (p: number, a: number, b: number) => (p < a + 44 ? (a + 44 - p) / 3.2 : p > b - 44 ? (b - 44 - p) / 3.2 : 0);
      const dx = pull(g.px, 0, c.w), dy = pull(g.py, c.top, c.h);
      if (dx || dy) { c.pan(Math.max(-16, Math.min(16, dx)), Math.max(-16, Math.min(16, dy))); this.drag(g); }
      this.drift = requestAnimationFrame(step);
    };
    this.drift = requestAnimationFrame(step);
  }
  private coast(vx: number, vy: number): void {
    let last = performance.now();
    const step = (t: number) => {
      const dt = Math.min(32, t - last); last = t;
      vx *= 0.995 ** dt; vy *= 0.995 ** dt;
      if (Math.hypot(vx, vy) < 0.03) return;
      this.wall.camera.pan(vx * dt, vy * dt);
      this.glide = requestAnimationFrame(step);
    };
    this.glide = requestAnimationFrame(step);
  }

  // ── Wheel ─────────────────────────────────────────────────────────────────

  /** A wheel turns in even clicks, straight up and down. Fingers on a trackpad don't. */
  private isMouse(e: WheelEvent): boolean {
    const now = performance.now(), like = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 4 && ((Math.abs((e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 1) % 120 === 0 && Math.abs(e.deltaY) >= 50) || Math.abs(Math.abs(e.deltaY / 4.000244140625) % 1) < 0.001));
    if (now - this.wheelKind.at > 350) this.wheelKind.mouse = like;
    else if (!like) this.wheelKind.mouse = false;
    this.wheelKind.at = now;
    return this.wheelKind.mouse;
  }
  private wheel = (e: WheelEvent): void => {
    const t = e.target as Element, c = this.wall.camera, zoom = e.ctrlKey || e.metaKey;
    // Inside an open document the wheel scrolls its text. A pinch still zooms the wall.
    if (!zoom && t.closest("[data-scroll], [data-ui]")) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1, dy = e.deltaY * unit, set = wheelIs();
    const mouse = this.isMouse(e), w = this.wall;
    // A mouse wheel zooms the wall, but in a document that is being read it scrolls, as it does everywhere else.
    if (!zoom && mouse && set === "auto" && w.reading && w.at(...(Object.values(c.toWorld(e.clientX, e.clientY)) as [number, number]))?.id === w.reading) { w.scroll(dy); return; }
    if (zoom || (set === "auto" ? mouse : set === "zoom")) c.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-160, Math.min(160, dy)) * (zoom && !mouse ? 0.011 : 0.0019)));
    else c.pan(-(e.shiftKey && !e.deltaX ? dy : e.deltaX * unit), e.shiftKey && !e.deltaX ? 0 : -dy);
  };

  // ── Keys ──────────────────────────────────────────────────────────────────

  private keyUp = (e: KeyboardEvent): void => { if (e.code === "Space") { this.space = false; this.el.classList.remove("space"); } if (e.key.toLowerCase() === "z") this.z = false; };
  private key = (e: KeyboardEvent): void => {
    const w = this.wall, t = e.target as HTMLElement, cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (e.defaultPrevented) return;
    const typing = !!t.closest?.("input, textarea, select, [contenteditable=true], [data-scroll]");
    if (cmd && k === "f" && !e.altKey && !e.shiftKey) { e.preventDefault(); w.askFind(); return; }
    if (k === "escape") { if (this.grip) { this.drop(); return; } if (!typing || t.closest("[data-scroll]")) { w.escape(); e.preventDefault(); } return; }
    if (typing) return;
    // With a page open, what is typed is meant for the page, even if it can't be written in or isn't ready for it yet. It must never make, move or remove a file.
    if ((w.open || w.reading) && !cmd && (/^\p{L}$/u.test(k) || k === "delete" || k === "backspace" || (k.length === 1 && k !== " " && w.writable()))) return;
    // A button that was reached with the keyboard is pressed with the keyboard.
    if ((k === "enter" || e.code === "Space") && t.closest?.("button, a, summary, [role=option]")?.matches(":focus-visible")) return;
    if ((k === "delete" || k === "backspace") && t.closest?.("[data-ui]")?.matches(":focus-within") && t.matches(":focus-visible") && !t.matches(".list .rows")) return;
    const go = (fn: () => void) => { e.preventDefault(); fn(); };
    if (cmd) {
      if (k === "z") go(e.shiftKey ? w.redo : w.undo);
      else if (k === "y") go(w.redo);
      else if (k === "a") go(() => { if (w.reading) this.all(); else w.selectAll(); });
      else if (k === "g") go(() => w.group([...w.chosen()]));
      else if (k === "0") go(() => w.whole());
      else if (k === "=" || k === "+") go(() => w.step(1));
      else if (k === "-") go(() => w.step(-1));
      return;
    }
    if (k === "l" && !e.altKey) { go(() => w.turnList()); return; }
    // The list has keys of its own. What only makes sense on the wall is left out while it is up.
    if (w.listing && !(k === "/" || k === "?" || k === "n" || (w.sel.size && (k === "g" || k === "f2" || k === "delete" || k === "backspace")))) return;
    if (e.code === "Space") { e.preventDefault(); if (!e.repeat) { this.space = true; this.el.classList.add("space"); } return; }
    if (k === "z") { this.z = true; return; }
    const ids = [...w.chosen()];
    if (w.reading && (k === "pagedown" || k === "arrowdown")) go(() => w.scroll(k === "pagedown" ? (w.camera.h - w.camera.top) * 0.86 : 90));
    else if (w.reading && (k === "pageup" || k === "arrowup")) go(() => w.scroll(k === "pageup" ? (w.camera.h - w.camera.top) * -0.86 : -90));
    else if (w.reading && (k === "arrowright" || k === "arrowleft")) go(() => w.page(k === "arrowright" ? 1 : -1));
    else if (k.startsWith("arrow")) go(() => w.nudge(k.slice(5) as "up" | "down" | "left" | "right", e.shiftKey));
    else if (k === "enter" && ids[0]) go(() => w.openDoc(ids[0]!, w.firstOf(ids[0]!), null));
    else if ((k === "f10" && e.shiftKey) || k === "contextmenu") go(() => { const id = ids[0], r = id && w.l.rect(id), c = w.camera; w.menu = { x: r ? c.cam.x + (r.x + r.w / 2) * c.cam.k : c.w / 2, y: r ? Math.max(c.top, c.cam.y + r.y * c.cam.k) + 20 : c.h / 2, ids: w.inOrder(w.sel) }; w.bump(); });
    else if (k === "/") go(() => w.askFind());
    else if (k === "0" || k === "home") go(() => w.whole());
    else if (k === "1") go(() => w.actualSize());
    else if (k === "+" || k === "=") go(() => w.step(1));
    else if (k === "-") go(() => w.step(-1));
    else if (k === "?") go(() => { w.panel = w.panel?.kind === "help" ? null : { kind: "help" }; w.bump(); });
    else if (k === "n") go(() => void w.newDocument());
    else if (!ids.length) return;
    else if (k === "m") go(() => w.minimize(ids, !ids.every((i) => w.docs.get(i)?.min)));
    else if (k === "u") go(() => w.unfold(ids, !ids.every((i) => w.docs.get(i)?.fit)));
    else if (k === "g") go(() => w.group(ids));
    else if (k === "f2") go(() => { w.renaming = ids[0]!; w.bump(); });
    else if (k === "delete" || k === "backspace") go(() => void w.remove(ids));
  };
}
