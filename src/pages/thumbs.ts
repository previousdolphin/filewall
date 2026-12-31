// Small versions of pictures, for when they are too far away to be worth opening in full.
import { extOf, kindOf } from "../../shared/paths.ts";
import type { Doc } from "../../shared/types.ts";
import type { Store } from "../stores/store.ts";

const W = 208, H = 280, MOST = 60 * 1024 * 1024;
interface Job { doc: Doc; store: Store; seen: () => boolean; done: (look: { pages: number; look: string } | null) => void }
const jobs: Job[] = [];
let hands = 0;
/** Whether someone is moving or typing. Small pictures can wait for that. */
let busy: () => boolean = () => false;
export const waitWhile = (fn: () => boolean) => { busy = fn; };

export const pictureType = (path: string) => { const e = extOf(path); return `image/${e === "jpg" || e === "jfif" ? "jpeg" : e === "ico" ? "x-icon" : e === "svg" ? "svg+xml" : e}`; };
/** Any picture this browser can read. Drawings made of lines have to go through an element of the page. */
export async function bitmap(blob: Blob): Promise<ImageBitmap> {
  if (blob.type !== "image/svg+xml") return createImageBitmap(blob);
  const url = URL.createObjectURL(blob), img = new Image();
  try {
    img.src = url;
    await img.decode();
    // Some only say what shape they are.
    const k = Math.min(1632 / (img.naturalWidth || 300), 2112 / (img.naturalHeight || 150)), w = Math.max(1, Math.round((img.naturalWidth || 300) * k)), h = Math.max(1, Math.round((img.naturalHeight || 150) * k)), c = new OffscreenCanvas(w, h);
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return c.transferToImageBitmap();
  } finally { URL.revokeObjectURL(url); }
}

/** Asks for one. It is skipped if the window has left the screen by the time it is its turn. */
export function thumb(doc: Doc, store: Store, seen: () => boolean, done: Job["done"]): void {
  const kind = kindOf(doc.path);
  if (doc.away || !(kind === "image" ? doc.size < MOST : kind === "card" || kind === "media")) return;
  jobs.push({ doc, store, seen, done });
  if (hands < 3) void work();
}

async function work(): Promise<void> {
  hands++;
  for (;;) {
    while (jobs.length && busy()) await new Promise((r) => setTimeout(r, 120));
    const j = jobs.pop();
    if (!j) break;
    if (!j.seen()) { j.done(null); continue; }
    const system = async (): Promise<void> => { const look = await j.store.picture(j.doc.id).catch(() => ""); if (look) j.store.keepLook(j.doc.id, j.doc.stamp, { pages: 1, look }); j.done({ pages: 1, look }); };
    if (kindOf(j.doc.path) !== "image") { await system(); continue; }
    try {
      const { bytes, stamp } = await j.store.read(j.doc.id), full = await bitmap(new Blob([bytes as BlobPart], { type: pictureType(j.doc.path) })), fit = Math.min(1, W / full.width, H / full.height);
      const c = new OffscreenCanvas(Math.max(1, Math.round(full.width * fit)), Math.max(1, Math.round(full.height * fit))), g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high"; g.drawImage(full, 0, 0, c.width, c.height); full.close();
      const b = await c.convertToBlob({ type: "image/webp", quality: 0.72 }), look = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsDataURL(b); });
      j.store.keepLook(j.doc.id, stamp, { pages: 1, look });
      j.done({ pages: 1, look });
    } catch { await system(); }
  }
  hands--;
}
