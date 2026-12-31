// The Word editor loads the exact font files a document needs, uses them while the document is open, and
// drops them when it closes. The wall shows pages long after that, so it keeps its own copy of each file
// and gives it a lasting name taken from its contents.

export interface KeptFace { family: string; weight: string; style: string; unicodeRange?: string; bytes: ArrayBuffer }

const Native = globalThis.FontFace;
const seen = new Map<string, { desc: FontFaceDescriptors; bytes: ArrayBuffer }[]>();
const names = new WeakMap<ArrayBuffer, Promise<string>>();
const added = new Set<string>();

/** Call once, before anything opens a document. */
export function watchFonts(): void {
  if (globalThis.FontFace !== Native) return;
  globalThis.FontFace = class extends Native {
    constructor(family: string, source: string | BufferSource, desc: FontFaceDescriptors = {}) {
      super(family, source, desc);
      if (typeof source === "string" || !/^docx-/.test(family)) return;
      const view = ArrayBuffer.isView(source) ? source : new Uint8Array(source);
      const list = seen.get(family) ?? seen.set(family, []).get(family)!;
      if (!list.some((f) => f.desc.weight === desc.weight && f.desc.style === desc.style && f.bytes.byteLength === view.byteLength)) {
        list.push({ desc, bytes: view.byteOffset === 0 && view.byteLength === view.buffer.byteLength ? (view.buffer as ArrayBuffer) : (view.buffer as ArrayBuffer).slice(view.byteOffset, view.byteOffset + view.byteLength) });
      }
    }
  } as typeof FontFace;
}

const digest = (b: ArrayBuffer) => names.get(b) ?? names.set(b, crypto.subtle.digest("SHA-256", b).then((d) => [...new Uint8Array(d).slice(0, 7)].map((n) => n.toString(16).padStart(2, "0")).join(""))).get(b)!;

/** A lasting name for a family the editor is using right now, with the files behind it. */
export async function keep(family: string): Promise<{ name: string; faces: KeptFace[] } | null> {
  const list = seen.get(family);
  if (!list?.length) return null;
  const marks = await Promise.all(list.map((f) => digest(f.bytes)));
  const name = `wall-${[...marks].sort()[0]}`;
  return { name, faces: list.map((f) => ({ family: name, weight: f.desc.weight ?? "400", style: f.desc.style ?? "normal", unicodeRange: f.desc.unicodeRange, bytes: f.bytes })) };
}

export function use(faces: KeptFace[]): void {
  for (const f of faces) {
    const key = `${f.family}|${f.weight}|${f.style}|${f.bytes.byteLength}`;
    if (added.has(key)) continue;
    added.add(key);
    const face = new Native(f.family, f.bytes, { weight: f.weight, style: f.style, ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}) });
    document.fonts.add(face);
    void face.load().catch(() => {});
  }
}
export const has = (family: string) => [...added].some((k) => k.startsWith(`${family}|`));
