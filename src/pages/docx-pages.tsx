// Draws a Word file off to one side, exactly as the editor would, and takes a still copy of each page.
import { packagedFonts } from "@docx-editor.dev/fonts";
import { DocxEditor, useFonts } from "@docx-editor.dev/react";
import type { DocxEditorInstance } from "@docx-editor.dev/core/editor";
import { createRoot, type Root } from "react-dom/client";
import { borrow, flatten, type Page } from "./flatten.ts";
import { keep, type KeptFace } from "./fonts.ts";
import { Zip, zipUp } from "../../shared/zip.ts";

/** Places out of sight where documents are laid out. Most of the work is waiting for fonts, so a few go at once. */
interface Place { host: HTMLElement; root: Root; turn: number; busy: boolean }
const places: Place[] = [];
function freePlace(): Place {
  let p = places.find((q) => !q.busy);
  if (!p) {
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.inert = true;
    // On screen but out of sight: a browser won't lay out what it thinks can't be seen.
    host.style.cssText = "position:fixed;left:0;top:0;width:1600px;height:2600px;opacity:0;pointer-events:none;z-index:-1;contain:strict";
    document.body.append(host);
    places.push((p = { host, root: createRoot(host), turn: 0, busy: false }));
  }
  p.busy = true;
  return p;
}
/** The next frame, or a moment later if the window is hidden and frames have stopped. */
const frame = () => new Promise<void>((r) => { const t = setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(t); r(); }); });

function Stage({ bytes, ready }: { bytes: Uint8Array; ready: (e: DocxEditorInstance) => void }) {
  const fonts = useFonts(packagedFonts());
  return (
    <DocxEditor.Root document={bytes} fonts={fonts} mode="view" zoom={1} zoomMode={{ type: "fixed" }} onReady={(e) => ready(e as DocxEditorInstance)}>
      <DocxEditor.Viewport style={{ height: 2600, width: 1600, overflow: "auto" }}><DocxEditor.Content /></DocxEditor.Viewport>
    </DocxEditor.Root>
  );
}

/**
 * The first pages paint early, in stand-in fonts, while the rest are still being laid out. A still has to
 * wait for the document's own fonts and for the last page.
 */
async function settled(editor: DocxEditorInstance): Promise<void> {
  let busy = false, calm = 0, pages = -1;
  editor.setOpeningIndicatorHost({ publish: (el) => { busy = el !== null; } });
  const end = performance.now() + 40_000;
  while (calm < 3) {
    if (performance.now() > end) break;
    await frame();
    const s = editor.snapshot(), n = editor.getTotalPages();
    if (s.openFailure || s.parseError) throw new Error("It may be damaged or protected with a password.");
    calm = !busy && !s.isLoading && !s.isOpening && !editor.fontMeasurement().resolving && n > 0 && n === pages ? calm + 1 : 0;
    pages = n;
  }
  await document.fonts.ready;
}

export interface Drawn { pages: Page[]; looks: [string, string][]; faces: KeptFace[] }
/**
 * Draws every page. A long document takes a while, so `early` gets the page someone is waiting for as soon
 * as it is there, with the others still empty, and then again whenever there are more.
 */
export async function docxPages(bytes: Uint8Array, first: number, early: (d: Drawn) => void): Promise<Drawn> {
  const place = freePlace();
  bytes = await plainly(bytes).catch(() => bytes);
  try { return await draw(bytes, place, first, early); } finally { place.root.render(null); place.busy = false; }
}

/** Word's own cover pages say twice where things stand: in shares of the page, and in plain lengths. The editor only follows the second. */
async function plainly(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = new Zip(bytes), xml = await zip.text("word/document.xml");
  if (!/pctPos[HV]Offset/.test(xml)) return bytes;
  const clear = xml.replace(/<mc:AlternateContent>\s*<mc:Choice Requires="wp14">\s*<wp:position[HV]\b(?:(?!<\/mc:Choice>)[\s\S])*<\/mc:Choice>\s*<mc:Fallback>\s*(<wp:position([HV])\b(?:(?!<\/mc:Fallback>)[\s\S])*<\/wp:position\2>)\s*<\/mc:Fallback>\s*<\/mc:AlternateContent>/g, "$1");
  return zipUp(await Promise.all(zip.names.filter((n) => !n.endsWith("/")).map(async (n): Promise<[string, Uint8Array]> => [n, n === "word/document.xml" ? new TextEncoder().encode(clear) : (await zip.bytes(n)) ?? new Uint8Array()])));
}

async function draw(bytes: Uint8Array, place: Place, first: number, early: (d: Drawn) => void): Promise<Drawn> {
  const { host, root } = place;
  const editor = await new Promise<DocxEditorInstance>((ok, no) => {
    const t = setTimeout(() => no(new Error("It took too long to lay out.")), 45_000);
    root.render(<Stage key={++place.turn} bytes={bytes} ready={(e) => { clearTimeout(t); ok(e); }} />);
  });
  await settled(editor);
  const scroller = host.querySelector<HTMLElement>(".docx-pages")!.closest<HTMLElement>("[data-testid=docx-editor-scroll]")!;
  const count = host.querySelectorAll(".docx-page").length;
  const looks = new Map<string, string>(), faces = new Map<string, KeptFace[]>(), names = new Map<string, string>(), pages: Page[] = Array.from({ length: count }, () => ({ w: 816, h: 1056, html: "", text: "", later: true }));
  const start = Math.min(first, count - 1), order = [start, ...Array.from({ length: count }, (_, i) => i).filter((i) => i !== start)], all = (): Drawn => { borrow(looks); return { pages: [...pages], looks: [...looks], faces: [...faces.values()].flat() }; };
  // Charts, and drawings in Windows' own formats, are drawn here instead.
  const windows = new Zip(bytes).names.some((n) => /\.(emf|wmf)$/i.test(n));
  let art: ((id: string, w: number, h: number) => Promise<{ html?: string; src?: string } | null>) | null = null;
  const mend = async (copy: HTMLElement): Promise<void> => {
    for (const d of copy.querySelectorAll<HTMLElement>("[data-drawing-node-id]")) {
      const card = d.querySelector(".docx-drawing-placeholder-card"), img = windows ? d.querySelector("img") : null;
      if (!card && !img) continue;
      art ??= (await import("./office-pages.ts")).wordArt(bytes);
      const made = await art(d.dataset.drawingNodeId!, parseFloat(d.style.width) || 480, parseFloat(d.style.height) || 288).catch(() => null);
      if (made?.src && img) img.src = made.src; else if (card && (made?.html || made?.src)) card.outerHTML = `<div style="position:absolute;left:0px;top:0px;width:100%;height:100%">${made.html ?? `<img src="${made.src}" alt="" style="width:100%;height:100%">`}</div>`;
    }
  };
  let told = 0;
  for (const i of order) {
    const find = () => host.querySelector<HTMLElement>(`.docx-page[data-page-index="${i}"]`)!;
    let page = find();
    if (page.dataset.materialized !== "true") {
      scroller.scrollTop = page.offsetTop;
      for (let n = 0; n < 40 && (page = find()).dataset.materialized !== "true"; n++) await frame();
    }
    for (let n = 0; n < 25 && [...page.querySelectorAll(".docx-drawing")].some((d) => !d.classList.contains("docx-drawing-ready") && !d.querySelector(".docx-drawing-placeholder")); n++) await frame();
    await Promise.all([...page.querySelectorAll("img")].map((m) => m.decode().catch(() => {})));
    page = find();
    for (const f of new Set((page.innerHTML.match(/docx-(?:embedded|font)[a-z0-9-]*/g) ?? []).filter((f) => !names.has(f)))) {
      const kept = await keep(f);
      names.set(f, kept?.name ?? f);
      if (kept) faces.set(kept.name, kept.faces);
    }
    pages[i] = await flatten(page, i === 0, (f) => names.get(f) ?? f, looks, mend);
    // The longer it takes, the less often: whoever listens looks at every page each time.
    if (count > 4 && (i === start || performance.now() - told > Math.max(700, count * 4))) { early(i === start ? all() : { pages: [...pages], looks: [...looks], faces: [...faces.values()].flat() }); told = performance.now(); }
  }
  return all();
}
