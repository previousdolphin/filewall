/// <reference lib="webworker" />
// The thread behind away.ts.
import { readDoc } from "../../shared/doc.ts";
import { readIwork } from "../../shared/iwork.ts";
import { mailHtml, readMail } from "../../shared/mail.ts";
import { readPpt } from "../../shared/ppt.ts";
import { readRtf } from "../../shared/rtf.ts";
import { readTables } from "../../shared/sheets.ts";
import type { Answer, Kinds, Task } from "./away.ts";

/** Only what the pages need goes back, and no more of the file than that. */
async function iwork(bytes: Uint8Array): Promise<Kinds["iwork"]> { const { picture, html, text } = await readIwork(bytes); return { picture: picture && picture.slice(), html, text }; }

self.onmessage = async ({ data: { kind, path, bytes, beside } }: MessageEvent<Task>) => {
  try { self.postMessage({ got: kind === "sheet" ? await readTables(path, bytes) : kind === "doc" ? readDoc(bytes) : kind === "rtf" ? readRtf(bytes, beside) : kind === "iwork" ? await iwork(bytes) : kind === "mail" ? mailHtml(readMail(bytes)) : readPpt(bytes) } satisfies Answer); }
  // What a program says when it stumbles is of no use to anyone.
  catch (e) { self.postMessage({ error: e instanceof Error && e.constructor === Error ? e.message : "It may be damaged." } satisfies Answer); }
};
