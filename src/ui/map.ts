// The wall from far away. Thousands of windows are drawn on one canvas, each as a small picture of its page,
// or only as a slip of paper when even that would be too small to see.
import type { Finder } from "../find.ts";
import { type Column, PAGE_W, type Rect, ROW, UNIT } from "../../shared/lattice.ts";
import { extOf, kindOf, titleOf } from "../../shared/paths.ts";
import { TAB } from "../../shared/shape.ts";
import { contrast } from "../../shared/theme.ts";
import { SET_EDGE } from "../../shared/things.ts";
import type { Doc } from "../../shared/types.ts";
import { blobOf, isPicture, sketch, sketchOf } from "../pages/marks.ts";
import { bayOf, photo, photoNow, setOf, wantsFor } from "../pages/things.ts";
import type { Wall } from "../wall.ts";
import { looks } from "./look.ts";

const MARGIN = 180;
/** What a page looks like when it is too small to show more than one colour. */
const SLIP = { get page() { return looks.colours.paper; }, get picture() { return looks.colours.slipPicture; }, get other() { return looks.colours.slipOther; } };
/** Small pictures are kept side by side on big sheets, in three sizes. */
const SIZES = [{ w: 26, h: 35, most: 3 }, { w: 52, h: 70, most: 4 }, { w: 104, h: 140, most: 5 }] as const;
const SHEET = 2080;

interface Slot { sheet: number; x: number; y: number; used: number; full: boolean; /** The part of it that a photo takes up. */ photo?: { x: number; w: number; h: number } }
class Tiles {
  private size: (typeof SIZES)[number];
  sheets: OffscreenCanvas[] = [];
  private slots = new Map<string, Slot>();
  private free: Slot[] = [];
  /** The last drawing for which nothing was left to take. Asking again for every window would mean looking through all of them each time. */
  private dry = -1;
  constructor(size: (typeof SIZES)[number]) { this.size = size; }
  get(key: string, now: number): Slot | undefined { const s = this.slots.get(key); if (s) s.used = now; return s; }
  /** Room for one more, taken from something that hasn't been on screen lately if need be. */
  take(key: string, now: number): Slot | null {
    if (!this.free.length) {
      if (this.dry === now) return null;
      if (this.sheets.length < this.size.most) {
        const n = this.sheets.push(new OffscreenCanvas(SHEET, SHEET)) - 1;
        for (let y = 0; y + this.size.h <= SHEET; y += this.size.h) for (let x = 0; x + this.size.w <= SHEET; x += this.size.w) this.free.push({ sheet: n, x, y, used: 0, full: false });
      } else for (const [k, s] of this.slots) if (s.used < now - 1) { this.slots.delete(k); this.free.push(s); }
    }
    const s = this.free.pop();
    if (!s) { this.dry = now; return null; }
    Object.assign(s, { used: now, full: false, photo: undefined });
    this.slots.set(key, s);
    return s;
  }
}

export class FarView {
  on = false;
  private wall: Wall;
  private canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private was = { x: 0, y: 0, k: 1 };
  private last = 0;
  private cost = 5;
  private fresh = false;
  private tick = 0;
  private again = 0;
  private tiles = SIZES.map((s) => new Tiles(s));
  private decoding = new Set<string>();
  private lines = new Map<string, string[]>();

  constructor(wall: Wall, canvas: HTMLCanvasElement) { this.wall = wall; this.canvas = canvas; this.g = canvas.getContext("2d")!; this.off = looks.subscribe(() => this.worn()); }
  stop(): void { cancelAnimationFrame(this.again); this.off(); }
  private off: () => void;
  /** Another look: nothing that was drawn in the old one is of use. */
  private worn(): void { this.tiles = SIZES.map((s) => new Tiles(s)); this.lines.clear(); this.tints = new WeakMap(); this.soon(); }

  show(on: boolean): void { if (this.on === on) return; this.on = on; this.canvas.style.display = on ? "" : "none"; if (on) this.draw(); }

  /** Called for every step of the camera. The last drawing is carried along until there is time for a new one. */
  step(moving: boolean): void {
    if (!this.on) return;
    const { x, y, k } = this.wall.camera.cam, r = k / this.was.k, now = performance.now();
    // What a drawing really costs is only known once the next frame comes: most of it is painted after this code is done.
    if (moving && this.fresh) this.cost = this.cost * 0.5 + Math.min(400, now - this.last) * 0.5 - 4;
    this.fresh = false;
    if (!moving || this.cost < 6 || performance.now() - this.last > Math.max(60, this.cost * 4) || r > 1.7 || r < 0.6) { this.draw(); this.fresh = moving; return; }
    this.canvas.style.transform = `translate(${MARGIN + x - (MARGIN + this.was.x) * r}px,${MARGIN + y - (MARGIN + this.was.y) * r}px) scale(${r})`;
  }
  /** Something looks different now. Several calls in one frame become one drawing. */
  soon(): void { if (this.on && !this.again && !this.hurried()) this.again = requestAnimationFrame(() => { this.again = 0; if (!this.hurried()) this.draw(); }); }
  /** On the move, on a computer that is slow to paint. Then `step` decides when to draw, and it always draws once at the end. */
  private hurried(): boolean { return this.wall.camera.moving && this.cost > 18; }

  private draw(): void {
    const t0 = performance.now(), { wall, g, canvas } = this, c = wall.camera, { x, y, k } = c.cam, full = Math.min(2, devicePixelRatio || 1), d = this.hurried() ? Math.min(1, full) : full, W = c.w + MARGIN * 2, H = c.h + MARGIN * 2;
    if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) { canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); canvas.style.cssText = `left:${-MARGIN}px;top:${-MARGIN}px;width:${W}px;height:${H}px`; }
    this.was = { x, y, k }; this.last = t0; this.tick++;
    canvas.style.transform = "";
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); g.translate(MARGIN, MARGIN);
    const view: Rect = { x: (-MARGIN - x) / k, y: (-MARGIN - y) / k, w: W / k, h: H / k }, w = PAGE_W * k, row = ROW * k, gap = w > 9 ? 1 : w > 3 ? 0.5 : 0.25, find = wall.find, spot = find ? null : wall.spot, veil = !!(find || spot), level = w * full > 52 ? 2 : w * full > 24 ? 1 : 0, size = SIZES[level]!, tiles = this.tiles[level]!;
    // White pages on white ground need an edge.
    const ink2 = looks.colours, edge = contrast(ink2.paper, veil ? ink2.night : ink2.board) < 1.2 && w > 5, round = (sx: number, sy: number, sw: number, sh: number) => { if (edge) { g.strokeStyle = ink2.hair; g.lineWidth = 1; g.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1); } };
    let more = false;
    const names: [string, number, number][] = [], glow = new Set<string>();
    g.globalAlpha = veil ? 0.22 : 1;
    this.sets(view, x, y, k);
    if (w < (wall.docs.size > 20_000 ? 4 : 2.4)) {
      // Too small to tell windows apart: whole columns.
      const see = wall.l.bodies.filter((b) => { const r = wall.l.frame(b); return r.x <= view.x + view.w && r.x + r.w >= view.x && r.y <= view.y + view.h && r.y + r.h >= view.y; });
      for (const slip of [SLIP.page, SLIP.picture, SLIP.other]) { g.fillStyle = slip; for (const b of see) b.cols.forEach((q) => { if (this.tint(q) === slip) g.fillRect(x + b.x * UNIT * k + q.x * w, y + b.y * row, Math.max(0.7, q.wide * w - gap), Math.max(0.7, q.rows * row - gap)); }); }
    } else {
      const slips = new Map<string, number[]>(), slip = (fill: string, sx: number, sy: number, sw: number, sh: number): void => { let q = slips.get(fill); if (!q) slips.set(fill, (q = [])); q.push(sx, sy, sw, sh); }, shown: { id: string; path: string; slot: Slot; sx: number; sy: number; h: number; rows: number; cut: string; plain: string; thing: string }[] = [], leaves: { id: string; slot: Slot; sx: number; sy: number }[] = [];
      wall.l.inside(view, (id, wx, wy, rows, wide) => {
        const doc = wall.docs.get(id), sx = x + wx * k, sy = y + wy * k;
        if (!doc) return;
        if (doc.shut) { g.strokeStyle = ink2.soft ?? ink2.hair; g.lineWidth = 1; g.strokeRect(sx + 1.5, sy + 1.5, Math.max(1, w - gap - 3), Math.max(1, rows * row - gap - 3)); return; }
        const kind = kindOf(doc.path), plain = kind === "card" || kind === "media" ? SLIP.other : kind === "image" ? SLIP.picture : SLIP.page;
        // Spread out, the pages after the first are sketched once they have been drawn, and are blank sheets until then.
        if (wide > 1) {
          const drawn = w < 11 ? undefined : wall.stillFor(id)?.pages;
          for (let i = 1, n = wall.pagesOf(id); i < n; i++) {
            const px = sx + (i % wide) * w, py = sy + Math.floor(i / wide) * 4 * row, page = drawn?.[i], key = `${id}.${doc.stamp}#${i}`;
            if (px > c.w + MARGIN || px + w < -MARGIN || py > c.h + MARGIN || py + 4 * row < -MARGIN) continue;
            let s: Slot | null | undefined = page?.text ? tiles.get(key, this.tick) : undefined;
            if (page?.text && !s) { if (!more && performance.now() - t0 < 9) { s = tiles.take(key, this.tick); if (s) this.fill(tiles.sheets[s.sheet]!, s, size, plain, sketchOf(page), "", key, true); } else more = true; }
            if (s) leaves.push({ id, slot: s, sx: px, sy: py }); else slip(plain, px, py, w - gap, 4 * row - gap);
          }
          rows = 4;
        }
        const h = rows * row - gap;
        if (w < 11) { slip(plain, sx, sy, w - gap, h); return; }
        const look = wall.lookOf(id), thing = wall.thingOf(doc), key = `${id}.${doc.stamp}${look?.look ? "+" : ""}${thing ? `~${thing}` : ""}`;
        let s: Slot | null | undefined = tiles.get(key, this.tick);
        if (!s && !more && performance.now() - t0 < 9) { s = tiles.take(key, this.tick); if (s && thing) this.stand(tiles.sheets[s.sheet]!, s, size, thing, doc, look?.look ?? "", key); else if (s) this.fill(tiles.sheets[s.sheet]!, s, size, plain, look?.look ?? "", extOf(doc.path), key); } else if (!s) more = true;
        if (s) shown.push({ id, path: doc.path, slot: s, sx, sy, h, rows, plain, thing, cut: w > 15 ? wall.outlineOf(doc, wide * PAGE_W, rows * ROW) : "" }); else slip(plain, sx, sy, w - gap, h);
      });
      // Only now, when nothing on the sheets changes any more: a browser copies a whole sheet each time it is
      // drawn from right after being drawn on.
      for (const { id, path, slot, sx, sy, h, rows, cut, plain, thing } of shown.sort((a, b) => +!!a.cut - +!!b.cut)) {
        if (w > 44 && !cut && !thing) names.push([titleOf(path), sx, sy]);
        if (find?.lit(id)) { glow.add(id); g.globalAlpha = 1; } else if (spot?.ids.has(id)) g.globalAlpha = 1;
        if (cut) { this.shaped(cut, slot, tiles.sheets[slot.sheet]!, size, { sx, sy, k, rows }, plain, edge ? ink2.hair : ""); if (veil) g.globalAlpha = 0.22; continue; }
        if (thing) { const z = Math.min(1, rows / 4); g.drawImage(tiles.sheets[slot.sheet]!, slot.x, slot.y, size.w, size.h, sx + (w * (1 - z)) / 2, sy + h - 4 * row * z, w * z, 4 * row * z); if (veil) g.globalAlpha = 0.22; continue; }
        g.drawImage(tiles.sheets[slot.sheet]!, slot.x, slot.y, size.w, size.h * Math.min(1, rows / 4), sx, sy, w - gap, Math.min(h, 4 * row - gap));
        if (h > 4 * row) { g.fillStyle = SLIP.page; g.fillRect(sx, sy + 4 * row, w - gap, h - 4 * row); }
        round(sx, sy, w - gap, h);
        if (veil) g.globalAlpha = 0.22;
      }
      for (const { id, slot, sx, sy } of leaves) { if (find?.lit(id) || spot?.ids.has(id)) g.globalAlpha = 1; g.drawImage(tiles.sheets[slot.sheet]!, slot.x, slot.y, size.w, size.h, sx, sy, w - gap, 4 * row - gap); round(sx, sy, w - gap, 4 * row - gap); if (veil) g.globalAlpha = 0.22; }
      for (const [fill, q] of slips) { g.fillStyle = fill; for (let i = 0; i < q.length; i += 4) { g.fillRect(q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!); if (edge) round(q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!); } }
    }
    g.globalAlpha = 1;
    // The same for what is lit up, when only slips of paper are drawn.
    if (spot && w <= 11) { g.fillStyle = ink2.lit; for (const id of spot.ids) { const r = wall.l.rect(id); if (!r) continue; const sx = x + r.x * k, sy = y + r.y * k; if (sx > c.w + MARGIN || sx + w < -MARGIN || sy > c.h + MARGIN || sy + r.h * k < -MARGIN) continue; const e = Math.max(0, 3.4 - w) / 2; g.fillRect(sx - e, sy - e, Math.max(1, w - gap) + e * 2, Math.max(4, Math.min(4 * row, r.h * k) - gap)); } }
    // What was found glows, and never gets too small to see.
    // Too many to tell apart: then the color says how much of each spot was found, like a map of where it rained.
    if (find && w < 4 && find.on.size + find.names.size > 400) this.heat(find, x, y, k, c.w, c.h);
    else if (find) { const { n, xy, on, ids } = this.spotsOf(find), low = -MARGIN - 8000 * k; g.fillStyle = ink2.lit; for (let q = 0; q < n; q++) { if (!on[q]) continue; const mx = x + xy[q * 2]! * k, my = y + xy[q * 2 + 1]! * k; if (mx < low || my < low || mx > c.w - low || my > c.h - low) continue; const id = ids[q]!; if (glow.has(id)) { this.ring(id, ink2.lit, 4); continue; } const r = wall.l.rect(id); if (!r) continue; const sx = x + r.x * k, sy = y + r.y * k, h = Math.min(4 * row, r.h * k); if (sx > c.w + MARGIN || sx + w < -MARGIN || sy > c.h + MARGIN || sy + h < -MARGIN) continue; const e = Math.max(0, 3.4 - w) / 2; g.fillRect(sx - e, sy - e, w - gap + e * 2, Math.max(4, h - gap) + e); } }
    // Close enough to read a title: up to two lines of it, over the page's own margin.
    if (names.length && names.length < 1200) {
      const line = 12.5 * looks.scale;
      g.font = `600 ${11 * looks.scale}px ${looks.font}`; g.fontStretch = "condensed"; g.textBaseline = "top";
      if (this.lines.size > 6000) this.lines.clear();
      for (const [name, sx, sy] of names) {
        const key = `${Math.round(w / 3)} ${name}`, two = this.lines.get(key) ?? this.lines.set(key, wrap(g, name, w - 8)).get(key)!;
        g.globalAlpha = veil ? 0.3 : 1;
        g.fillStyle = `${ink2.paper}e6`; g.fillRect(sx, sy, w - gap, two.length * line + 4); g.fillStyle = ink2.print;
        two.forEach((t, i) => g.fillText(t, sx + 4, sy + 3 + i * line));
      }
      g.globalAlpha = 1;
    }
    if (find?.now) this.ring(find.now.id, ink2.hot, 3);
    if (wall.sel.size && wall.sel.size < 3000) for (const id of wall.sel) this.ring(id, ink2.act, 2.5);
    // Making pictures is spread over several drawings, and says nothing about what a drawing costs.
    if (more) this.soon(); else this.cost = Math.max(this.cost * 0.8, performance.now() - t0);
  }
  private paths = new Map<string, Path2D>();
  private path(cut: string): Path2D { let p = this.paths.get(cut); if (!p) { if (this.paths.size > 4000) this.paths.clear(); this.paths.set(cut, (p = new Path2D(cut))); } return p; }
  /** A window with an outline of its own. A photo fills all of it, the way it does up close. */
  private shaped(cut: string, slot: Slot, from: OffscreenCanvas, size: (typeof SIZES)[number], at: { sx: number; sy: number; k: number; rows: number }, plain: string, edge: string): void {
    const { g } = this, p = this.path(cut), high = at.rows * ROW, f = slot.photo;
    g.save(); g.translate(at.sx, at.sy); g.scale(at.k, at.k);
    g.save(); g.clip(p); g.fillStyle = plain; g.fillRect(-TAB, -TAB, PAGE_W * 60, high + TAB * 2);
    if (f) { const W = PAGE_W + TAB * 2, H = high + TAB * 2, z = Math.max(W / f.w, H / f.h), w = W / z, h = H / z; g.drawImage(from, slot.x + f.x + (f.w - w) / 2, slot.y + (f.h - h) / 2, w, h, -TAB, -TAB, W, H); }
    else g.drawImage(from, slot.x, slot.y, size.w, size.h * Math.min(1, at.rows / 4), 0, 0, PAGE_W, Math.min(at.rows, 4) * ROW);
    g.restore();
    if (edge) { g.strokeStyle = edge; g.lineWidth = 1 / at.k; g.stroke(p); }
    g.restore();
  }
  /** The middle of every document, and whether it was found. Made once for each search and arrangement. */
  private spots: { find: Finder; l: object; rev: number; n: number; xy: Float64Array; on: Uint8Array; ids: string[] } | null = null;
  private spotsOf(find: Finder): NonNullable<FarView["spots"]> {
    const { l } = this.wall, was = this.spots;
    if (was?.find === find && was.l === l && was.rev === l.rev) return was;
    const room = l.bodies.reduce((n, b) => n + b.slots.size, 0), xy = new Float64Array(room * 2), on = new Uint8Array(room), ids: string[] = [];
    let n = 0;
    l.inside({ x: -1e12, y: -1e12, w: 2e12, h: 2e12 }, (id, x, y, rows, wide) => { if (n >= room) return; ids.push(id); xy[n * 2] = x + (PAGE_W * wide) / 2; xy[n * 2 + 1] = y + (rows * ROW) / 2; on[n++] = find.on.has(id) || find.names.has(id) ? 1 : 0; });
    return (this.spots = { find, l, rev: l.rev, n, xy, on, ids });
  }
  /** How many of the documents in each small square of the screen were found. The fuller, the brighter. */
  private heat(find: Finder, x: number, y: number, k: number, W: number, H: number): void {
    const { g } = this, S = 5, across = Math.ceil((W + MARGIN * 2) / S), down = Math.ceil((H + MARGIN * 2) / S), some = new Float32Array(across * down), all = new Float32Array(across * down), { n, xy, on } = this.spotsOf(find);
    for (let q = 0; q < n; q++) { const i = Math.floor((x + xy[q * 2]! * k + MARGIN) / S), j = Math.floor((y + xy[q * 2 + 1]! * k + MARGIN) / S); if (i < 0 || j < 0 || i >= across || j >= down) continue; all[j * across + i]!++; if (on[q]) some[j * across + i]!++; }
    g.fillStyle = looks.colours.lit;
    for (let i = 0; i < some.length; i++) if (some[i]) { g.globalAlpha = 0.16 + 0.84 * (some[i]! / all[i]!) ** 0.8; g.fillRect((i % across) * S - MARGIN, Math.floor(i / across) * S - MARGIN, S - 0.5, S - 0.5); }
    g.globalAlpha = 1;
  }
  private patterns = new Map<string, CanvasPattern | null>();
  /** What stands behind each area, from far away. */
  private sets(view: Rect, x: number, y: number, k: number): void {
    const { g, wall } = this;
    for (const b of wall.l.bodies) {
      const r = wall.l.frame(b);
      if (r.x > view.x + view.w || r.x + r.w < view.x || r.y > view.y + view.h || r.y + r.h < view.y) continue;
      const set = setOf(b, wall);
      if (!set) continue;
      const w = r.w + SET_EDGE * 2, sx = x + (r.x - SET_EDGE) * k, sy = y + r.y * k, i = set.image;
      if (set.whole) { const z = Math.max(w / i.width, r.h / i.height), cw = w / z, ch = r.h / z; g.drawImage(i, (i.width - cw) / 2, (i.height - ch) / 2, cw, ch, sx, sy, w * k, r.h * k); continue; }
      let p = this.patterns.get(set.key);
      if (p === undefined) { const c = document.createElement("canvas"); c.width = 408; c.height = 548; const q = c.getContext("2d")!; q.imageSmoothingQuality = "high"; q.drawImage(i, 0, 0, 408, 548); if (this.patterns.size > 40) this.patterns.clear(); this.patterns.set(set.key, (p = g.createPattern(c, "repeat"))); }
      if (!p) continue;
      const s = (k * PAGE_W * bayOf(b, wall)) / 408; p.setTransform(new DOMMatrix([s, 0, 0, s, x + r.x * k, sy])); g.fillStyle = p; g.fillRect(sx, sy, w * k, r.h * k);
    }
  }
  /** A case or a book, drawn small. */
  private stand(on: OffscreenCanvas, s: Slot, size: (typeof SIZES)[number], thing: string, doc: Doc, look: string, key: string): void {
    const g = on.getContext("2d")!, job = `${key}@${size.w}`, wants = wantsFor(thing, doc, look, this.wall.pagesOf(doc.id)), put = (b: ImageBitmap | null) => { if (!b) return; g.clearRect(s.x, s.y, size.w, size.h); g.imageSmoothingQuality = "high"; g.drawImage(b, s.x, s.y, size.w, size.h); };
    g.clearRect(s.x, s.y, size.w, size.h);
    const had = photoNow(wants, 0);
    if (had) { put(had); return; }
    if (this.decoding.has(job)) return;
    this.decoding.add(job);
    const tick = this.tick;
    void photo(wants, this.wall, 0, () => s.used >= tick - 1 || this.tick - s.used < 3).then((b) => { put(b); this.soon(); }).finally(() => this.decoding.delete(job));
  }
  private tints = new WeakMap<Column, string>();
  /** What a column mostly holds, once it is too narrow to show more than one colour. */
  private tint(c: Column): string {
    const have = this.tints.get(c);
    if (have) return have;
    const kind = kindOf(this.wall.docs.get(c.ids[c.ids.length >> 1]!)?.path ?? ""), t = kind === "image" ? SLIP.picture : kind === "card" || kind === "media" ? SLIP.other : SLIP.page;
    this.tints.set(c, t);
    return t;
  }
  private ring(id: string, colour: string, line: number): void {
    const r = this.wall.l.rect(id), { x, y, k } = this.wall.camera.cam;
    const d = this.wall.docs.get(id), cut = r && d && k * PAGE_W > 15 ? this.wall.outlineOf(d, r.w, r.h) : "";
    if (r && cut) { const { g } = this; g.save(); g.translate(x + r.x * k, y + r.y * k); g.scale(k, k); g.strokeStyle = colour; g.lineWidth = line / k; g.stroke(this.path(cut)); g.restore(); return; }
    if (r) { this.g.strokeStyle = colour; this.g.lineWidth = line; this.g.strokeRect(x + r.x * k - 0.5, y + r.y * k - 0.5, r.w * k, r.h * k); }
  }

  private fill(on: OffscreenCanvas, s: Slot, size: (typeof SIZES)[number], plain: string, look: string, ext: string, key: string, bare = false): void {
    const g = on.getContext("2d")!;
    g.fillStyle = look && isPicture(look) ? "#fff" : plain; g.fillRect(s.x, s.y, size.w, size.h);
    if (look && isPicture(look)) {
      const job = `${key}@${size.w}`;
      if (this.decoding.has(job)) return;
      this.decoding.add(job);
      // The slot may have gone to someone else by the time the picture is ready.
      blobOf(look).then((b) => createImageBitmap(b)).then((m) => { const f = Math.min(size.w / m.width, size.h / m.height); g.drawImage(m, s.x + (size.w - m.width * f) / 2, s.y, m.width * f, m.height * f); s.photo = { x: (size.w - m.width * f) / 2, w: m.width * f, h: m.height * f }; m.close(); this.soon(); }, () => {}).finally(() => this.decoding.delete(job));
      return;
    }
    // The strip with the title, and then the page.
    const strip = (size.h * 40) / 1096;
    if (plain === SLIP.page && !bare) { g.fillStyle = looks.colours.printSoft; g.fillRect(s.x + size.w * 0.03, s.y + strip * 0.35, size.w * 0.42, Math.max(0.6, strip * 0.4)); }
    if (look) sketch(g, look, s.x, s.y + strip, size.w, size.h - strip);
    else if (size.w > 40 && plain !== SLIP.page) { g.fillStyle = looks.colours.print; g.font = `600 ${size.w * 0.2}px ${looks.font}`; g.fillText(ext.slice(0, 5), s.x + size.w * 0.08, s.y + size.h * 0.2); }
  }
}

/** Breaks a title into at most two lines. */
function wrap(g: CanvasRenderingContext2D, name: string, room: number): string[] {
  const out: string[] = [], fits = (t: string) => g.measureText(t).width <= room, cut = (t: string) => { let n = t.length; while (n > 1 && !fits(`${t.slice(0, n)}…`)) n--; return `${t.slice(0, n)}…`; };
  let line = "";
  for (const word of name.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next)) { line = next; continue; }
    if (out.length || !line) { out.push(cut(next)); return out; }
    out.push(line); line = fits(word) ? word : cut(word);
  }
  if (line) out.push(line);
  return out;
}
