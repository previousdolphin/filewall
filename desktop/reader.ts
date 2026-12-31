// Reads files on a thread of its own, so that going through a whole drive never holds up the wall.
import { readFileSync, statSync } from "node:fs";
import { parentPort } from "node:worker_threads";
import { inflateRawSync } from "node:zlib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
// @ts-expect-error it comes without a description of itself
import * as pdfWorker from "pdfjs-dist/legacy/build/pdf.worker.mjs";
import { pdfReader } from "../shared/pdf-skim.ts";
import { skim } from "../shared/skim.ts";
import { inflateWith } from "../shared/zip.ts";

inflateWith(inflateRawSync);
(globalThis as unknown as { pdfjsWorker: unknown }).pdfjsWorker = pdfWorker; // this thread is already off to the side

const pdf = pdfReader(pdfjs);

export interface Ask { n: number; path: string; file?: string; bytes?: Uint8Array }
parentPort!.on("message", async ({ n, path, file, bytes }: Ask) => {
  let all = bytes;
  // That the file can't be had right now says nothing about what is in it.
  if (file) try {
    // A placeholder that turned up since the last look must not be fetched just for this.
    const st = statSync(file);
    if (st.blocks === 0 && st.size > 4096 && process.platform !== "win32") throw new Error("It isn't on this computer.");
    all = new Uint8Array(readFileSync(file));
  } catch (e) { parentPort!.postMessage({ n, away: true, error: e instanceof Error ? e.message : String(e) }); return; }
  try { parentPort!.postMessage({ n, skim: await skim(path, all!, pdf) }); }
  catch (e) { parentPort!.postMessage({ n, error: e instanceof Error ? e.message : String(e) }); }
});
// From here on, a thread that dies was brought down by its file.
parentPort!.postMessage({ ready: true });
