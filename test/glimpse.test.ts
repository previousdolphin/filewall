// Previews made by the computer. One that never comes must not hold up the others, or the app.
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import test from "node:test";
import { glimpse } from "../desktop/glimpse.ts";

test("a preview comes back, and no more than two are made at once", async () => {
  let now = 0, most = 0;
  const all = await Promise.all(Array.from({ length: 9 }, (_, i) => glimpse(`/x/${i}.key`, 480, async (_f, _s, into) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 20)); await fs.writeFile(path.join(into, "a.png"), String(i)); now--; })));
  assert.deepEqual(all.map(String), Array.from({ length: 9 }, (_, i) => String(i))); assert.equal(most, 2);
});
test("a kind that never answers is given up on, and other failures aren't held against it", async () => {
  let asked = 0; const never = async () => { asked++; throw Object.assign(new Error("too long"), { killed: true }); };
  for (let i = 0; i < 6; i++) assert.equal(await glimpse(`/x/${i}.zip`, 480, never), null); assert.equal(asked, 2);
  asked = 0; for (let i = 0; i < 4; i++) assert.equal(await glimpse(`/x/${i}.mov`, 480, async () => { asked++; throw new Error("broken file"); }), null); assert.equal(asked, 4);
});
test("the Mac's own Quick Look draws a Word file", { skip: process.platform !== "darwin" && "only on a Mac" }, async () => {
  const png = await glimpse(new URL("../sample/Outline.docx", import.meta.url).pathname, 480); assert.ok(png); assert.equal(png.subarray(1, 4).toString(), "PNG");
});
