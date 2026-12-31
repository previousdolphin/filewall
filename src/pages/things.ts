// Gets things and sets ready for the wall. Things are photographed in src/pages/solid.ts, one after the other, and
// drawings of someone's own are only ever used as pictures, so nothing in them can run.
import type { Body } from "../../shared/lattice.ts";
import { kindOf, titleOf } from "../../shared/paths.ts";
import { boxOf, fillIn, isThing, likeOf, partsOf, SETS, slotsFor, spineKind, spineWide, thickOf, wrongSvg } from "../../shared/things.ts";
import type { Doc } from "../../shared/types.ts";
import { looks } from "../ui/look.ts";
import type { Wall } from "../wall.ts";
import { blobOf, isPicture } from "./marks.ts";
import { keyOf, pictureOf } from "./shelf.ts";
import type { Finish, Solid } from "./solid.ts";
import { bitmap, pictureType } from "./thumbs.ts";

const seedOf = (id: string): number => { let s = 7; for (let i = 0; i < id.length; i++) s = (s * 31 + id.charCodeAt(i)) >>> 0; return s; };
const dataOf = (b: Blob): Promise<string> => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(b); });

/** What a thing shows on its front. */
export interface Wants { thing: string; key: string; seed: number; title: string; note?: string; open?: boolean; /** The document whose picture is on it. */ from?: Doc; /** A small picture of it that is there already. */ look?: string; /** How many pages it has, which makes a book thicker. */ pages?: number; /** Only its spine. */ back?: boolean }
export const wantsFor = (thing: string, d: Doc, look: string, pages = 1): Wants => ({ thing, pages, key: `${d.id}.${d.stamp}.${d.path}`, seed: seedOf(d.id), title: titleOf(d.path), from: d, look: look && isPicture(look) ? look : "" });

/** The picture for the front: the image itself, a frame of the film, or the first page. Null if the file has none. */
async function coverFor(w: Wants, wall: Wall, large: boolean): Promise<ImageBitmap | null> {
  if (w.look && !large) return createImageBitmap(await blobOf(w.look));
  const d = w.from;
  if (!d || d.away) return null;
  const kind = kindOf(d.path);
  if (kind === "image" && d.size < 60e6) return bitmap(new Blob([(await wall.store.read(d.id)).bytes as BlobPart], { type: pictureType(d.path) }));
  if (kind === "pdf") { const b = await pictureOf(keyOf(d), 0, !large, () => wall.store.read(d.id).then((r) => r.bytes), () => true); return b && createImageBitmap(b); }
  const look = w.look || (kind === "media" ? await wall.store.picture(d.id, true) : "");
  return look ? createImageBitmap(await blobOf(look)) : null;
}

// ── One after the other ─────────────────────────────────────────────────────

interface Job { w: Wants; wall: Wall; size: Size; wanted: () => boolean; done: (b: ImageBitmap | null) => void }
const jobs: Job[] = [], shot = new Map<string, ImageBitmap>();
let busy = false, dark = false;
/** Small for the far view, middle for a wall seen as a whole, large for coming closer, and the last for standing right in front of it. */
export type Size = 0 | 1 | 2 | 3;
export const SCALE = [0.2549, 0.55, 1.25, 2.4] as const;
const MOST = [500, 160, 48, 6] as const;
/** What is left on each side of a spine for its shadow. */
export const BACK = 24;
/** The size that is sharp when a page is this many real pixels wide. */
export const sizeFor = (px: number): Size => (px > 1240 ? 3 : px > 480 ? 2 : px > 225 ? 1 : 0);
const nameOf = (w: Wants, size: Size) => `${size} ${w.thing} ${w.key} ${w.open ? "open" : ""} ${w.look ? 1 : 0} ${w.back ? "back" : ""} ${w.pages ?? 1}`;

/** A thing, photographed. The newest wish comes first, because that is what somebody is looking at. */
export function photo(w: Wants, wall: Wall, size: Size, wanted: () => boolean): Promise<ImageBitmap | null> {
  const key = nameOf(w, size), had = shot.get(key);
  if (had) { shot.delete(key); shot.set(key, had); return Promise.resolve(had); }
  return new Promise((done) => { jobs.push({ w, wall, size, wanted, done }); if (!busy) void work(); });
}
export const photoNow = (w: Wants, size: Size): ImageBitmap | undefined => shot.get(nameOf(w, size));

async function work(): Promise<void> {
  busy = true;
  for (let j = jobs.pop(); j; j = jobs.pop()) {
    if (!j.wanted()) { j.done(null); continue; }
    const key = nameOf(j.w, j.size), had = shot.get(key);
    if (had) { j.done(had); continue; }
    let out: ImageBitmap | null = null;
    try { out = await take(j); } catch (e) { console.warn("a thing couldn't be drawn", e); }
    if (out) { shot.set(key, out); const { size } = j, kind = `${size} `, most = MOST[size], all = [...shot.keys()].filter((k) => k.startsWith(kind)); for (const k of all.slice(0, Math.max(0, all.length - most))) shot.delete(k); }
    j.done(out);
    await new Promise((ok) => requestAnimationFrame(ok));
  }
  busy = false;
}
async function take({ w, wall, size }: Job): Promise<ImageBitmap | null> {
  const scale = SCALE[size], large = size > 0, id = likeOf(w.thing);
  if (id) {
    const svg = await drawing(id, wall);
    if (!svg) return null;
    const c = await coverFor(w, wall, large).catch(() => null); let cover = "";
    if (c) { const k = Math.min(1, 900 / c.width, 1200 / c.height), o = new OffscreenCanvas(Math.max(1, c.width * k), Math.max(1, c.height * k)); o.getContext("2d")!.drawImage(c, 0, 0, o.width, o.height); cover = await dataOf(await o.convertToBlob({ type: "image/jpeg", quality: 0.85 })); }
    const url = URL.createObjectURL(new Blob([fillIn(svg, { ...slotsFor(w.title, w.seed, cover, w.note), open: w.open ? "1" : "" })], { type: "image/svg+xml" })), i = new Image(), o = new OffscreenCanvas(816 * scale, 1096 * scale), g = o.getContext("2d")!;
    try { i.src = url; await i.decode(); const k = Math.min(o.width / (i.naturalWidth || 816), o.height / (i.naturalHeight || 1096)), iw = (i.naturalWidth || 816) * k, ih = (i.naturalHeight || 1096) * k; g.drawImage(i, (o.width - iw) / 2, o.height - ih, iw, ih); } finally { URL.revokeObjectURL(url); }
    return o.transferToImageBitmap();
  }
  const { kind, finish } = w.back ? { ...partsOf(w.thing), kind: spineKind(w.thing) } : partsOf(w.thing), s = slotsFor(w.title, w.seed, ""), art = { title: s.title, year: s.year, note: w.note ?? "", seed: w.seed, open: w.open, thick: thickOf(kind, w.pages ?? 1), cover: await coverFor(w, wall, large && !w.back).catch(() => null) };
  const { photograph, photographBack, plainly, plainlyBack } = await import("./solid.ts"), flat = (e: unknown): void => { dark = true; console.warn("no 3D here, so things are drawn flat", e); };
  if (!dark) try { return (w.back ? photographBack(kind as Solid, art, (finish || undefined) as Finish | undefined, scale, spineWide(kind, w.pages ?? 1), BACK) : photograph(kind as Solid, art, (finish || undefined) as Finish | undefined, scale)).transferToImageBitmap(); } catch (e) { flat(e); }
  return (w.back ? plainlyBack(art, scale, spineWide(kind, w.pages ?? 1), BACK, kind === "book") : plainly(art, scale)).transferToImageBitmap();
}

// ── Drawings of one's own ───────────────────────────────────────────────────

const drawings = new Map<string, Promise<string>>();
function drawing(id: string, wall: Wall): Promise<string> {
  const d = wall.docs.get(id), key = `${id}.${d?.stamp}`;
  if (!d || !/\.svg$/i.test(d.path) || d.size > 80_000) return Promise.resolve("");
  let p = drawings.get(key);
  if (!p) { if (drawings.size > 60) drawings.clear(); drawings.set(key, (p = wall.store.read(id).then((r) => { const t = new TextDecoder().decode(r.bytes).replace(/^\uFEFF?\s*(<\?xml[^>]*\?>)?\s*(<!--[\s\S]*?-->\s*)*/, "").trim(); return wrongSvg(t) ? "" : t; }, () => ""))); }
  return p;
}

// ── Sets ────────────────────────────────────────────────────────────────────

/** `whole` is one picture over all of the area. Otherwise it is one bay, that repeats. */
export interface Behind { key: string; url: string; image: ImageBitmap; whole: boolean }
const behind = new Map<string, Behind | null>();
export const setUrl = (name: string): string => new URL(`../sets/${name}.webp`, import.meta.url).href;
/** What stands behind an area, once it has been loaded. */
export function setOf(b: Body, wall: Wall): Behind | null {
  const name = wall.groups.get(b.id)?.set || wall.areaOf(b.id).behind || "none";
  if (name === "none" || (b.box && !wall.groups.get(b.id)?.set && boxOf(wall.groups.get(b.id)?.box) !== "spines")) return null;
  const id = likeOf(name), d = id ? wall.docs.get(id) : undefined, key = id ? `${name} ${d?.stamp}` : name, had = behind.get(key);
  if (had !== undefined) return had;
  behind.set(key, null);
  void (async () => {
    let blob: Blob | null = null;
    if (id) { if (!d || d.away || kindOf(d.path) !== "image" || d.size > 60e6) return; const type = pictureType(d.path); if (type === "image/svg+xml") { const t = await drawing(id, wall); if (!t) return; blob = new Blob([t], { type }); } else blob = new Blob([(await wall.store.read(id)).bytes as BlobPart], { type }); }
    else if (SETS[name]) blob = await (await fetch(setUrl(name))).blob();
    if (!blob) return;
    behind.set(key, { key, url: URL.createObjectURL(blob), image: await bitmap(blob), whole: !!id });
    wall.bump();
  })().catch(() => {});
  return null;
}
/** One bay is as high as the things that stand in it. */
export function bayOf(b: Body, wall: Wall): number {
  if (b.box || !b.slots.size) return 1;
  let most = 0;
  for (const s of b.slots.values()) { most = Math.max(most, s.rows); if (most >= 4) return 1; }
  return !looks.now.shape && !isThing(wall.docs.get(b.cols[0]!.ids[0]!)?.shape) ? 1 : most / 4;
}
