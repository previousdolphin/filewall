// Previews made by the computer. One that never comes must not hold up the others, or the app.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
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
  const png = await glimpse(fileURLToPath(new URL("../sample/Outline.docx", import.meta.url)), 480); assert.ok(png); assert.equal(png.subarray(1, 4).toString(), "PNG");
});
test("a preview that hangs doesn't outlive FileWall", { skip: process.platform === "win32" && "there is no sleep to try it with" }, () => {
  const from = new URL("../desktop/glimpse.ts", import.meta.url).href, long = `99.${process.pid}`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `const { inTime } = await import(${JSON.stringify(from)}); inTime("/bin/sleep", ["${long}"], 60_000).catch(() => {}); setTimeout(() => process.exit(0), 200);`]);
  assert.equal(r.status, 0, String(r.stderr)); assert.doesNotMatch(String(spawnSync("ps", ["-axo", "command"]).stdout), new RegExp(`sleep ${long.replace(".", "\\.")}`));
});
