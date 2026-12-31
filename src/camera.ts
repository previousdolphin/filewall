import { interpolateZoom } from "d3-interpolate";
import type { Rect } from "../shared/lattice.ts";

export interface Cam { x: number; y: number; k: number }
/** Lower than d3's default, so a short hop doesn't pull back as far. (Missing from the published types.) */
const swoop = (interpolateZoom as unknown as { rho(n: number): typeof interpolateZoom }).rho(1.1);
export const MIN_K = 0.0004, MAX_K = 3;
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Where the wall is, relative to the screen. Screen = world × k + offset. */
export class Camera {
  cam: Cam = { x: 0, y: 0, k: 0.2 };
  w = 1200;
  h = 800;
  /** Space the bar takes at the top. */
  top = 46;
  /** Space an open panel takes at the right. */
  side = 0;
  moving = false;
  private flight = 0;
  private rest = 0;
  private fns = new Set<(moving: boolean) => void>();

  on(fn: (moving: boolean) => void) { this.fns.add(fn); return () => { this.fns.delete(fn); }; }
  private tell(moving: boolean) { this.moving = moving; for (const f of this.fns) f(moving); }

  set(c: Cam): void {
    this.cam = { x: c.x, y: c.y, k: Math.min(MAX_K, Math.max(MIN_K, c.k)) };
    this.tell(true);
    clearTimeout(this.rest);
    this.rest = window.setTimeout(this.still, 140);
  }
  /** On a slow phone one picture of a flight can take longer than that. It isn't over then. */
  private still = (): void => { if (this.flight) this.rest = window.setTimeout(this.still, 140); else this.tell(false); };
  /** How much of the screen there is for the wall. */
  room(w: number, h: number): void { if (w === this.w && h === this.h) return; this.w = w; this.h = h; this.tell(this.moving); }
  stop(): void { cancelAnimationFrame(this.flight); this.flight = 0; }
  pan(dx: number, dy: number): void { this.stop(); this.set({ ...this.cam, x: this.cam.x + dx, y: this.cam.y + dy }); }
  zoomAt(sx: number, sy: number, by: number): void {
    this.stop();
    const { x, y, k } = this.cam, n = Math.min(MAX_K, Math.max(MIN_K, k * by));
    this.set({ k: n, x: sx - ((sx - x) / k) * n, y: sy - ((sy - y) / k) * n });
  }
  toWorld(sx: number, sy: number) { return { x: (sx - this.cam.x) / this.cam.k, y: (sy - this.cam.y) / this.cam.k }; }
  /** The part of the wall that is on screen. */
  seen(): Rect { const { x, y, k } = this.cam; return { x: -x / k, y: -y / k, w: this.w / k, h: this.h / k }; }

  /** `over` is room for what stands above it, like the names of areas. */
  fit(r: Rect, o: { pad?: number; max?: number; over?: number } = {}): Cam {
    const pad = o.pad ?? 36, top = this.top + (o.over ?? 0), room = this.w - this.side, w = Math.max(50, room - pad * 2), h = Math.max(50, this.h - top - pad * 2);
    const k = Math.min(w / r.w, h / r.h, o.max ?? 1.4);
    return { k, x: (room - r.w * k) / 2 - r.x * k, y: top + (this.h - top - r.h * k) / 2 - r.y * k };
  }

  /** Pulls back and swoops, so you always see where you came from. */
  fly(to: Cam, done?: () => void): void {
    this.stop();
    const a = this.cam, cx = this.w / 2, cy = (this.h + this.top) / 2;
    const p0: [number, number, number] = [(cx - a.x) / a.k, (cy - a.y) / a.k, this.w / a.k], p1: [number, number, number] = [(cx - to.x) / to.k, (cy - to.y) / to.k, this.w / to.k];
    const far = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * a.k + Math.abs(Math.log(to.k / a.k)) * 300;
    if (calm() || far < 2) { this.set(to); done?.(); return; }
    const path = swoop(p0, p1), ms = Math.min(900, Math.max(260, path.duration * 0.55)), t0 = performance.now();
    const step = (t: number) => {
      const u = Math.min(1, Math.max(0, (t - t0) / ms)), e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
      if (u >= 1) { this.set(to); this.flight = 0; done?.(); return; }
      const [px, py, w] = path(e), k = this.w / w;
      this.set({ k, x: cx - px * k, y: cy - py * k });
      this.flight = requestAnimationFrame(step);
    };
    this.flight = requestAnimationFrame(step);
  }
}
