/// <reference lib="webworker" />
// Reads files on a thread of its own, so the wall never waits for it.
import "../older.ts";
import { pdfReader } from "../../shared/pdf-skim.ts";
import { type PdfReader, skim } from "../../shared/skim.ts";

// Fetched with the first PDF. If a browser can't run it, everything else is still read. This thread is already off to the
// side, so the library needn't start another one, and Safari 16 couldn't.
let lib: Promise<PdfReader> | undefined;
// @ts-expect-error: this file comes without types
const pdf: PdfReader = async (bytes) => (await (lib ??= Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs")]).then(([m, w]) => { Object.assign(globalThis, { pdfjsWorker: w }); return pdfReader(m); })))(bytes);
self.onmessage = async (e: MessageEvent<{ n: number; path: string; bytes: Uint8Array }>) => {
  const { n, path, bytes } = e.data;
  try { self.postMessage({ n, skim: await skim(path, bytes, pdf) }); } catch { self.postMessage({ n, skim: null }); }
};
