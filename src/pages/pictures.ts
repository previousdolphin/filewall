// Pictures from inside of files, made small enough to carry along in a page.
import { type Blip, kindOf } from "../../shared/blips.ts";
import { metafileSvg } from "../../shared/metafile.ts";
import { extOf } from "../../shared/paths.ts";
import { unpack, type Zip } from "../../shared/zip.ts";

/** The largest picture worth carrying along. */
const MOST = 40 * 1024 * 1024;
/** A picture from inside the file, made small enough to carry along in the page. */
export async function picture(zip: Zip, name: string): Promise<string | null> {
  const b = /^(xml|rels|rtf|txt|bin|vml|html?)$/.test(extOf(name)) ? null : await zip.bytes(name);
  if (!b || b.length > MOST) return null;
  const kind = kindOf(b, name);
  try {
    if (kind === "emf" || kind === "wmf") return (await drawing(b)) || null;
    if (kind === "svg") return b.length < 3 * 1024 * 1024 ? await dataUrl(new Blob([b as BlobPart], { type: "image/svg+xml" })) : null;
    if (!kind) return null;
    const blob = new Blob([b as BlobPart], { type: `image/${kind}` });
    return b.length < 30_000 ? await dataUrl(blob) : await small(blob);
  } catch { return null; }
}
/** Made small enough to carry along in the page. */
async function small(b: Blob): Promise<string> { const m = await createImageBitmap(b), k = Math.min(1, 1400 / Math.max(m.width, m.height)), c = new OffscreenCanvas(Math.max(1, Math.round(m.width * k)), Math.max(1, Math.round(m.height * k))); c.getContext("2d")!.drawImage(m, 0, 0, c.width, c.height); m.close(); return dataUrl(await c.convertToBlob({ type: "image/webp", quality: 0.84 })); }
/** A picture from a file from before 2007. */
export async function blip(b: Blip): Promise<string> {
  try { return b.type === "emf" || b.type === "wmf" ? await drawing(b.packed ? await unpack(b.bytes, "deflate", MOST) : b.bytes) : await small(new Blob([b.bytes as BlobPart], { type: `image/${b.type}` })); } catch { return ""; }
}
/** A drawing in one of Windows' own formats. */
const drawing = async (b: Uint8Array): Promise<string> => { const svg = metafileSvg(b); return svg ? dataUrl(new Blob([svg], { type: "image/svg+xml" })) : ""; };
export const dataUrl = (b: Blob) => new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsDataURL(b); });
/** The colour that a picture has on the whole. */
export async function mean(src: string): Promise<number[]> { try { const i = new Image(); i.src = src; await i.decode(); const c = new OffscreenCanvas(1, 1), g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(i, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)]; } catch { return [255, 255, 255]; } }
/** Where a link in one part of a file leads to. */
export const beside = (from: string, to: string) => { const parts = to.startsWith("/") ? [] : from.split("/").slice(0, -1); for (const p of to.replace(/^\//, "").split("/")) { if (p === "..") parts.pop(); else if (p !== ".") parts.push(p); } return parts.join("/"); };
