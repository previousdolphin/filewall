/// <reference lib="webworker" />
// Reads files on a thread of its own, so the wall never waits for it.
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { pdfReader } from "../../shared/pdf-skim.ts";
import { skim } from "../../shared/skim.ts";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const pdf = pdfReader(pdfjs);
self.onmessage = async (e: MessageEvent<{ n: number; path: string; bytes: Uint8Array }>) => {
  const { n, path, bytes } = e.data;
  try { self.postMessage({ n, skim: await skim(path, bytes, pdf) }); } catch { self.postMessage({ n, skim: null }); }
};
