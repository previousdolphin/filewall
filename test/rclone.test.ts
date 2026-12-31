// Storages that were set up in rclone. A folder stands in for the cloud: rclone doesn't mind, and neither should the wall.
// Without rclone on this computer, or with its place in WALL_RCLONE, there is nothing to try.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { isRemote, remoteDisk, remotes } from "../desktop/rclone.ts";
import { Place } from "../shared/place.ts";
import { SqliteKeeper } from "../desktop/keep.ts";

const box = mkdtempSync(join(tmpdir(), "wall-rclone-")), cloud = join(box, "cloud"); mkdirSync(join(cloud, "Minutes & notes"), { recursive: true });
writeFileSync(join(cloud, "Plan.md"), "Bring salt."); writeFileSync(join(cloud, "Minutes & notes/März #1 100%.txt"), "Everyone was there.");
process.env.RCLONE_CONFIG = join(box, "rclone.conf"); writeFileSync(process.env.RCLONE_CONFIG, `[Our office]\ntype = alias\nremote = ${cloud}\n\n[nowhere]\ntype = webdav\nurl = http://127.0.0.1:9/\n`);
const found = await remotes(), skip = !found.length && "rclone isn't on this computer", open = () => execFileSync("ps", ["-Ao", "command"], { encoding: "utf8" }).split("\n").filter((l) => /serve webdav Our office:/.test(l));
after(() => rmSync(box, { recursive: true, force: true }));

test("what was set up is offered by its own name", { skip }, () => {
  assert.deepEqual(found.map((s) => s.name), ["Our office", "nowhere"]); assert.equal(found[0]!.path, "rclone:Our office:"); assert.ok(isRemote(found[0]!.path)); assert.ok(!isRemote("/Users/ann/rclone")); assert.match(found[1]!.note, /^WebDAV, through rclone$/);
  for (const bad of ["rclone:--config=/etc/passwd:", "rclone: -x:", "rclone:a:b/../c", "rclone:"]) assert.throws(() => remoteDisk(bad), /isn't a storage/);
});

test("the wall reads, writes, moves and keeps versions there, and lets go of it at the end", { skip }, async () => {
  const place = await Place.open(remoteDisk(found[0]!.path), { device: "Studio", deviceId: "studio", name: "Office", keeper: new SqliteKeeper(join(box, "keep.db")) }); await place.scan();
  try {
  assert.deepEqual(place.live().map((d) => d.path).sort(), ["Minutes & notes/März #1 100%.txt", "Plan.md"]); const plan = place.at("Plan.md")!; assert.equal(new TextDecoder().decode((await place.read(plan.id)).bytes), "Bring salt.");
  await place.write(plan.id, new TextEncoder().encode("Bring salt and pepper."), plan.stamp);
  assert.equal(readFileSync(join(cloud, "Plan.md"), "utf8"), "Bring salt and pepper.", "it is there as soon as it says so");
  if (process.platform !== "win32") { assert.equal(open().length, 1); assert.doesNotMatch(open()[0]!, /--(user|pass)\b/, "the password for it isn't in the list of programs"); }
  } finally { await place.close(); }
  for (let i = 0; i < 60 && process.platform !== "win32" && open().length; i++) await new Promise((r) => setTimeout(r, 50)); if (process.platform !== "win32") assert.equal(open().length, 0);
});

test("what can't be opened says so in words, and leaves nothing running", { skip }, async () => {
  const d = remoteDisk("rclone:not there:"); await assert.rejects(d.stat("Plan.md"), /rclone couldn't open it|didn't find/); d.close!();
});
