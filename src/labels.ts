// The names on the wall. It reads like a map: from far away the big folders, closer by the small ones.
import type { Rect } from "../shared/lattice.ts";
import { dirOf, folderName } from "../shared/paths.ts";
import { looks } from "./ui/look.ts";
import type { Wall } from "./wall.ts";

/** A folder with folders in it, as an area of the wall. */
export interface Region { key: string; name: string; depth: number; rect: Rect; groups: number; /** The group that holds its own files, and so has the same name. */ own: string }
export interface Label { key: string; x: number; y: number; w: number; h: number; size: number; /** Stands on its area, because there is no room above it. */ inside?: boolean; /** How many documents in it were found. */ found?: number; bits: { text: string; region?: Region; group?: string; /** How high its area is. */ tall: number }[] }

export function regionsOf(wall: Wall): Region[] {
  const all = new Map<string, Region>(), several = !wall.viewed && wall.parts.size > 1, corners = new Map<string, string>();
  for (const b of wall.l.bodies) {
    if ((wall.groups.get(b.id)?.lt ?? 0) > 0) continue; // someone put it there by hand, so it stands for itself
    const d = wall.docs.get(b.box ?? b.cols[0]?.ids[0] ?? ""), r = wall.l.frame(b);
    if (!d) continue;
    const home = dirOf(wall.pathOf(d)), part = wall.viewed ? "" : (d.part ?? "");
    corners.set(`${r.x},${r.y}`, `${part}:${home}/`);
    for (let dir = home, own = b.id; ; dir = dirOf(dir), own = "") {
      if (dir || several) {
        const key = `${part}:${dir}`, q = all.get(key);
        if (!q) all.set(key, { key, name: dir ? folderName(dir) : (wall.parts.get(part)?.name ?? ""), depth: (dir ? dir.split("/").length : 0) + (several ? 0 : -1), rect: { ...r }, groups: 1, own });
        else { const x = Math.min(q.rect.x, r.x), y = Math.min(q.rect.y, r.y); q.rect = { x, y, w: Math.max(q.rect.x + q.rect.w, r.x + r.w) - x, h: Math.max(q.rect.y + q.rect.h, r.y + r.h) - y }; q.groups++; if (own) q.own = own; }
      }
      if (!dir) break;
    }
  }
  // A name stands at the corner of its folder's area. If that corner belongs to someone else, it would mislead.
  return [...all.values()].filter((q) => { const at = corners.get(`${q.rect.x},${q.rect.y}`); return (q.groups > 1 || q.depth < 0 || (several && q.depth === 0)) && at && (at.startsWith(`${q.key}/`) || q.key.endsWith(":")); }).sort((a, b) => a.depth - b.depth);
}

let tally: { find: object | null; l: object | null; rev: number; by: Map<string, number> } = { find: null, l: null, rev: -1, by: new Map() };
/** How many documents were found in each folder and group. */
function foundIn(wall: Wall): Map<string, number> | null {
  const f = wall.find;
  if (!f || f.busy) return null;
  if (tally.find === f && tally.l === wall.l && tally.rev === wall.l.rev) return tally.by;
  const by = new Map<string, number>(), more = (key: string) => by.set(key, (by.get(key) ?? 0) + 1);
  for (const id of new Set([...f.on.keys(), ...f.names])) {
    const d = wall.docs.get(id), g = wall.l.groupOf(id);
    if (g) more(g.id);
    if (d) for (let dir = dirOf(wall.pathOf(d)); ; dir = dirOf(dir)) { more(`${wall.viewed ? "" : (d.part ?? "")}:${dir}`); if (!dir) break; }
  }
  tally = { find: f, l: wall.l, rev: wall.l.rev, by };
  return by;
}

const SIZES = [20, 17, 15], SMALL = [16, 14, 13];

/** The names that fit on screen without running into each other. Bigger folders come first. */
export function labelsOf(wall: Wall, seen: Rect, k: number): Label[] {
  const at = new Map<string, Label>(), out: Label[] = [], taken: [number, number, number, number][] = [], named = new Set<string>(), frames: Rect[] = [];
  const near = (r: Rect) => r.x < seen.x + seen.w && r.x + r.w > seen.x && r.y > seen.y - 60 / k && r.y < seen.y + seen.h + 60 / k;
  const add = (r: Rect, size: number, bit: Label["bits"][number]) => {
    const key = `${r.x},${r.y}`, l = at.get(key);
    // A folder and the first folder in it start at the same corner. Their names share a line.
    if (l) l.bits.push(bit); else at.set(key, { key: bit.region?.key ?? bit.group!, x: r.x, y: r.y, w: r.w, h: r.h, size, bits: [bit] });
  };
  // When the whole wall is small, the names of the big folders matter more than the pages under them.
  const phone = wall.camera.w < 700, sizes = phone ? SMALL : SIZES;
  for (const q of wall.regions()) if (near(q.rect) && q.rect.w * k >= (q.depth > 0 ? 88 : 52) && q.rect.h * k >= (q.depth < 1 ? (phone ? 14 : 18) : 44)) { add(q.rect, sizes[q.depth] ?? 13, { text: q.name, region: q, tall: q.rect.h }); if (q.own) named.add(q.own); }
  const few = wall.few;
  for (const b of wall.l.bodies) {
    const r = wall.l.frame(b), renaming = wall.renaming === `g:${b.id}`;
    if (!near(r)) continue;
    frames.push(r);
    if (named.has(b.id) && !renaming) continue;
    if (!renaming && !few && r.w * k < 54) continue;
    if (b.name || renaming || (b.slots.size > 1 && r.w * k > 60)) add(r, few ? 15 : 14, { text: b.name, group: b.id, tall: r.h });
  }
  const found = foundIn(wall), count = (l: Label): number => { const b = l.bits[l.bits.length - 1]!; return found?.get(b.region?.key ?? b.group ?? "") ?? 0; };
  const wide = (l: Label) => (l.bits.reduce((n, b) => n + b.text.length + 3, -3) * looks.wide + (count(l) ? String(count(l)).length * 0.55 + 1.5 : 0)) * l.size * looks.scale;
  for (const l of at.values()) {
    // When there isn't room for "Letters / 2024", "Letters" says more.
    // And a folder that is flatter than its own name is too small to be named from here.
    while (l.bits.length > 1 && l.bits[0]!.region && (wide(l) * 1.08 > l.w * k || l.bits[l.bits.length - 1]!.tall * k < l.size * looks.scale * 1.2)) l.bits.pop();
    const w = Math.min(l.w * k, wide(l) + l.size * looks.scale * 1.6), h = l.size * looks.scale * 1.45, x = l.x * k;
    let y = l.y * k - h;
    // From very far away the letters are higher than the space between two areas. A name on the area above would mislead.
    if (frames.some((f) => f.y + f.h <= l.y + 1 && f.y + f.h > l.y - (h * 0.8) / k && f.x < l.x + w / k && f.x + f.w > l.x)) { if (l.h * k < h * 0.9) continue; l.inside = true; y += h; }
    // On a small wall there is room for nearly all of them, so only a real clash counts.
    const near = few ? -3 : 6;
    if (taken.some((t) => x < t[0] + t[2] + Math.min(0, near) && t[0] < x + w + near && y < t[1] + t[3] - 2 && t[1] < y + h - 2)) continue;
    const n = count(l);
    // Without room for both, the name matters more than the number.
    if (n && wide(l) <= l.w * k) l.found = n;
    taken.push([x, y, w, h]); out.push(l);
    if (out.length > 220) break;
  }
  return out;
}
