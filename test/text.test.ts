import test from "node:test";
import assert from "node:assert/strict";
import { readText } from "../shared/text.ts";

const bytes = (...n: number[]) => new Uint8Array(n);
test("text files go back out in the encoding they came in", () => {
  const cases: [string, Uint8Array, string][] = [
    ["plain", new TextEncoder().encode("a\nb"), "a\nb"], ["Windows line ends", new TextEncoder().encode("a\r\nb"), "a\nb"], ["with a mark", bytes(0xef, 0xbb, 0xbf, 0x61), "a"],
    ["wide, little end first", bytes(0xff, 0xfe, 0x61, 0, 0xe9, 0), "a\u00e9"], ["wide, big end first", bytes(0xfe, 0xff, 0, 0x61, 0, 0xe9), "a\u00e9"], ["old Windows", bytes(0x93, 0x61, 0x94, 0xe9), "\u201ca\u201d\u00e9"],
  ];
  for (const [name, raw, text] of cases) { const f = readText(raw); assert.equal(f.text, text, name); assert.deepEqual([...f.encode(f.text)], [...raw], name); }
});
test("an old Windows file that gains a letter it can't hold becomes UTF-8", () => {
  const f = readText(bytes(0x93, 0x61, 0x94));
  assert.equal(new TextDecoder().decode(f.encode(`${f.text}\u4e2d`)), "\u201ca\u201d\u4e2d");
});
