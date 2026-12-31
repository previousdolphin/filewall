// Other ways to look at the same documents: by date, by kind, or only some of them. A view is worked out on
// the spot and never written down, so your own arrangement stays exactly as you left it.
import { arrange, Lattice, ROWS_PER_PAGE } from "../shared/lattice.ts";
import { baseOf } from "../shared/paths.ts";
import { type Sort, sortOf, SORTS } from "../shared/rules.ts";
import type { Doc, Place } from "../shared/types.ts";

export type By = "folder" | "date" | "kind";
export { SORTS, sortOf, type Sort };
export interface View { by: By; only: Sort | null; /** Only these, under this name. */ pick?: Picked | null }
export interface Picked { name: string; ids: Set<string> }

export interface Plan { l: Lattice; /** Where each document is filed in this view. */ paths: Map<string, string>; places: Map<string, Place> }

export function planView(v: View, docs: Doc[], partOf: (d: Doc) => string, pagesOf: (id: string) => number): Plan {
  const month = new Intl.DateTimeFormat(undefined, { month: "long" }), paths = new Map<string, string>(), files: { id: string; path: string; seq: number }[] = [], many = new Map<Sort, number>(), byId = new Map<string, Doc>(), kinds: Sort[] = [];
  // What sort of file it is only matters here when files are divided or chosen by it.
  if (v.by === "kind" || v.only) for (const d of docs) { const s = sortOf(d.path); kinds.push(s); many.set(s, (many.get(s) ?? 0) + 1); }
  // Asking for the name of a month is slow, and there are only so many months.
  const months = new Map<number, string>(), monthOf = (at: Date): string => { const n = at.getFullYear() * 12 + at.getMonth(); let m = months.get(n); if (m === undefined) months.set(n, (m = `${at.getFullYear()}/${month.format(at)}`)); return m; };
  const yearly = (d: Doc) => new Date(d.at || 0);
  docs.forEach((d, i) => {
    const sort = kinds[i];
    if ((d.shut && v.by !== "folder") || (v.only && sort !== v.only) || (v.pick && !v.pick.ids.has(d.id))) return;
    let path: string;
    if (v.by === "folder") { const part = partOf(d); path = part ? `${part}/${d.path}` : d.path; }
    // Months stand inside their year. A kind with a great many files in it is divided by year as well.
    else path = `${v.by === "date" ? monthOf(yearly(d)) : `${SORTS[sort!]}${many.get(sort!)! > 80 ? `/${yearly(d).getFullYear()}` : ""}`}/${baseOf(d.path)}`;
    paths.set(d.id, path); byId.set(d.id, d);
    // Folders keep the order they have on the wall. Everything else starts with what is newest.
    files.push({ id: d.id, path, seq: v.by === "folder" ? i : -d.at });
  });
  const { places, groups } = arrange(files, "", (dir) => `view:${dir}`), l = new Lattice(pagesOf);
  for (const g of groups) l.setGroup({ id: g.id, name: g.name, x: g.x, y: g.y, lt: 0, gone: false });
  for (const [id, p] of places) {
    const d = byId.get(id)!;
    p.fit = d.fit; p.min = d.min; if (d.rows > ROWS_PER_PAGE) p.rows = d.rows;
    l.setDoc({ id, path: d.path, gone: false, grp: p.grp, col: p.col, ord: p.ord, rows: p.rows, fit: p.fit, min: p.min, shape: d.shape });
  }
  l.update();
  return { l, paths, places };
}
