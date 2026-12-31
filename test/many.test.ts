// Walls with hundreds of thousands of files.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { arrange, Lattice } from "../shared/lattice.ts";
import type { Entry } from "../shared/disk.ts";
import { Place } from "../shared/place.ts";
import { LocalDisk } from "../desktop/disk.ts";
import { planView } from "../src/view.ts";
import type { Doc } from "../shared/types.ts";

const COUNT = 200_000, path = (i: number) => `${1950 + (i % 75)}/${["Letters", "Minutes", "Pictures"][i % 3]}/${i}.${["md", "txt", "jpg"][i % 3]}`;

test("a storage with 200,000 files opens", async () => {
  const dir = await mkdtemp(join(tmpdir(), "many-"));
  try {
    const disk = new LocalDisk(dir), list: Entry[] = Array.from({ length: COUNT }, (_, i) => ({ path: path(i), size: 100, mtime: 1000 + i, stamp: `s${i}`, key: `k${i}` }));
    disk.walk = async (found) => { found(list); return { blind: [], drawers: [] }; };
    const p = await Place.open(disk, { device: "Test", name: "Many", watch: false });
    await p.scan();
    assert.equal(p.live().length, COUNT);
    await p.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("200,000 files can be laid out by folder, by date and by kind", () => {
  const { places } = arrange(Array.from({ length: COUNT }, (_, i) => ({ id: `d${i}`, path: path(i), seq: i })), "", (d) => `g:${d}`);
  assert.equal(places.size, COUNT);
  const docs = Array.from({ length: COUNT }, (_, i) => ({ id: `d${i}`, path: path(i), at: Date.UTC(1950 + (i % 75), i % 12, 3), rows: 4 }) as unknown as Doc);
  for (const by of ["date", "kind"] as const) {
    const { l } = planView({ by, only: null }, docs, () => "", () => 1);
    assert.equal(l.bodies.reduce((n, b) => n + b.slots.size, 0), COUNT);
  }
  assert.ok(new Lattice().bodies.length === 0);
});
