// What a file really is, when its name says something else. People rename files, and plenty of programs call a
// web page a Word file.
import { isOle } from "./ole.ts";
import type { Kind } from "./types.ts";
import { isZip } from "./zip.ts";

export function really(kind: Kind, b: Uint8Array): Kind {
  if (kind !== "doc" && kind !== "docx" && kind !== "rtf") return kind;
  const start = new TextDecoder("latin1").decode(b.subarray(0, 600)).replace(/^\xef\xbb\xbf/, "").trimStart();
  if (start.startsWith("{\\rtf")) return "rtf";
  if (isOle(b)) return "doc";
  if (isZip(b)) return kind === "doc" ? "docx" : kind;
  if (/^<(!doctype|html|head|body|\?xml[\s\S]*<html)/i.test(start)) return "html";
  return kind;
}
