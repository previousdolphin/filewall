import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import type { Rect } from "../../shared/lattice.ts";
import { titleOf } from "../../shared/paths.ts";
import { type Sort, SORTS } from "../../shared/rules.ts";
import type { Finder } from "../find.ts";
import type { Wall } from "../wall.ts";
import { Icon } from "./icons.tsx";
import { Lit } from "./list.tsx";

export function Find({ wall }: { wall: Wall }) {
  const box = useRef<HTMLInputElement>(null), [q, setQ] = useState(wall.typed), [list, setList] = useState(false), [at, setAt] = useState(-1), f = wall.find, s = wall.sieve, sifted = !!(s.in || s.kind || s.when), modes = s.how === "pattern" || s.strict || s.whole;
  useEffect(() => { if (wall.typed !== q) setQ(wall.typed); }, [wall.typed]); // eslint-disable-line
  useEffect(() => { if (wall.wantFind) { wall.wantFind = false; box.current?.focus(); box.current?.select(); } });
  /** The list, and on a phone the keyboard, would cover what was found. In the list view the rows themselves are the answer. */
  const small = innerWidth < 760, quiet = wall.few || wall.listing, clear = () => { setList(false); if (small) box.current?.blur(); }, open = () => { if (wall.find && !quiet) setList(true); };
  const type = (v: string) => { setQ(v); setAt(-1); wall.look(v); if (!list) setList(!quiet && !!v); };
  const rows = f && list && !wall.listing ? results(wall, f) : [], go = (r: Result) => { if (r.id) { wall.visit(f!.first(r.id)); clear(); } else if (r.rect) { wall.listing = false; wall.zoomTo(r.rect); type(""); box.current?.blur(); } };
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (wall.listing) { document.querySelector<HTMLElement>(".list .rows")?.focus(); setList(false); return; }
      // The first Enter means what is at the top of the list. After that it goes from one place to the next.
      const r = rows[at] ?? (f && !f.now && !e.shiftKey ? rows[0] : undefined);
      if (r) go(r); else { wall.nextHit(e.shiftKey ? -1 : 1); clear(); }
    }
    if (e.key === "Escape") { setQ(""); wall.clearFind(); setList(false); e.currentTarget.blur(); }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && f) { e.preventDefault(); if (wall.listing) { document.querySelector<HTMLElement>(".list .rows")?.focus(); return; } if (!list) { setList(true); setAt(0); return; } setAt((n) => Math.max(-1, Math.min(rows.length - 1, n + (e.key === "ArrowDown" ? 1 : -1)))); }
  };
  return (
    <div className={`find${f || wall.wrong || list ? " on" : ""}`} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setList(false); }} onKeyDown={(e) => { if (e.key === "Escape" && e.target !== box.current) { e.stopPropagation(); setList(false); box.current?.focus(); } }}>
      <Icon name="search" />
      <input ref={box} type="search" value={q} placeholder={s.how === "pattern" ? "Find a pattern" : small ? "Find" : "Find on every page"} aria-label="Find on every page" role="combobox" aria-expanded={rows.length > 0} aria-controls="found" aria-autocomplete="list" aria-activedescendant={at >= 0 && rows[at] ? `found-${at}` : undefined} aria-invalid={!!wall.wrong} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(e) => type(e.target.value)} onFocus={() => { open(); void wall.readyToFind(); }} onClick={open} onKeyDown={key} />
      {(f || wall.wrong) && <output className={wall.wrong ? "wrong" : undefined}>{wall.wrong ? "Not a pattern yet" : small ? inShort(f!) : told(f!)}</output>}
      {f && !wall.listing && (f.total > 0 || f.names.size > 0) && <><button type="button" className="step" title="Previous (Shift+Enter)" onClick={() => wall.nextHit(-1)}><Icon name="up" /></button><button type="button" className="step" title="Next (Enter)" onClick={() => wall.nextHit(1)}><Icon name="down" /></button></>}
      {(f || wall.wrong || sifted) && <button type="button" title="Clear the search (Esc)" onClick={() => { setQ(""); wall.clearFind(); setAt(-1); if (small) { setList(false); box.current?.blur(); } else box.current?.focus(); }}><Icon name="close" /></button>}
      <button type="button" className={`sift${sifted || modes ? " on" : ""}`} aria-expanded={list} title="Narrow it down: folder, kind, time, patterns" aria-label="Narrow it down" onMouseDown={(e) => e.preventDefault()} onClick={() => { setList(!list); if (!small) box.current?.focus(); }}><Icon name="sift" /></button>
      {list && <div className="results">
        <Sift wall={wall} />
        {wall.wrong && <p className="hint" role="alert">{wall.wrong}</p>}
        {!q && !sifted && <p className="hint">{s.how === "pattern" ? <>For example <kbd>PO-\d{"{4,6}"}</kbd> or <kbd>\b(rent|lease)\b</kbd></> : <>Several words find documents that have all of them. <kbd>"in quotes"</kbd> is exact, <kbd>rent OR lease</kbd> is either, <kbd>-draft</kbd> leaves out.</>}</p>}
        {f && (f.total > 0 || f.names.size > 0) && <div className="with"><button type="button" onClick={() => { setList(false); wall.onlyFound(); }}>Show only these</button>{!wall.listing && <button type="button" onClick={() => { setList(false); wall.turnList(true); }}>As a list</button>}<button type="button" onClick={() => { setList(false); wall.sel = new Set(wall.hits()); wall.bump(); }}>Select them</button></div>}
        {rows.length > 0 && <Results rows={rows} at={at} go={go} wall={wall} />}
        {f?.failed && <p className="hint" role="alert">The texts couldn’t be looked through just now, only the names and the pages that are drawn. Try again in a moment.</p>}
        {f?.part != null && <p className="hint">Only about {f.part}% could be looked through in time. A longer piece of plain text in the pattern makes it faster.</p>}
      </div>}
    </div>
  );
}

const TIMES: [string, string][] = [["", "Any time"], ["changed:today", "Today"], ["changed:7d", "Past week"], ["changed:30d", "Past month"], ["changed:1y", "Past year"], ["before:1y", "Older than a year"]];
/** Folder, kind and time, and how the words are meant. */
function Sift({ wall }: { wall: Wall }) {
  const s = wall.sieve, all = wall.tally();
  const { dirs, kinds, years } = useMemo(() => {
    // The large ones matter most in a long list, and then they stand in the order of their folders.
    const list = [...all.dirs].sort((a, b) => b[1] - a[1]).slice(0, 200).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return { dirs: list, kinds: (Object.keys(SORTS) as Sort[]).filter((k) => all.kinds.has(k)).map((k) => [k, all.kinds.get(k)!] as const), years: all.years.slice(0, 15) };
  }, [all]);
  const one = wall.sel.size === 1 ? wall.docs.get([...wall.sel][0]!) : undefined, here = one && !one.shut ? wall.hung(one).split("/").slice(0, -1).join("/") : "", listed = new Set(dirs.map((d) => d[0]));
  const flip = (name: string, on: boolean, what: string, run: () => void) => <button type="button" aria-pressed={on} title={what} aria-label={what} onMouseDown={(e) => e.preventDefault()} onClick={run}>{name}</button>;
  return (
    <div className="sifts">
      <select aria-label="Folder" value={s.in} className={s.in ? "on" : ""} onChange={(e) => wall.sift({ in: e.target.value })}>
        <option value="">Every folder</option>
        {[...new Set([here, s.in])].filter((d) => d && !listed.has(d)).map((d) => <option key={d} value={d}>{d.split("/").join(" / ")}</option>)}
        {dirs.map(([d, k]) => <option key={d} value={d}>{"\u2003".repeat(d.split("/").length - 1)}{d.split("/").at(-1)} ({k.toLocaleString()})</option>)}
      </select>
      <select aria-label="Kind" value={s.kind} className={s.kind ? "on" : ""} onChange={(e) => wall.sift({ kind: e.target.value })}><option value="">Every kind</option>{kinds.map(([k, m]) => <option key={k} value={k}>{SORTS[k]} ({m.toLocaleString()})</option>)}</select>
      <select aria-label="When it was changed" value={s.when} className={s.when ? "on" : ""} onChange={(e) => wall.sift({ when: e.target.value })}>{TIMES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}{years.map((y) => <option key={y} value={`changed:${y}`}>In {y}</option>)}</select>
      <span role="group" aria-label="How the words are meant">
        {flip("Aa", s.strict, "Capitals and accents matter", () => wall.sift({ strict: !s.strict }))}
        {flip("ab|", s.whole, "Whole words only", () => wall.sift({ whole: !s.whole, how: "words" }))}
        {flip(".*", s.how === "pattern", "Regular expression", () => wall.sift({ how: s.how === "pattern" ? "words" : "pattern", whole: false }))}
      </span>
    </div>
  );
}

function told(f: Finder): string {
  const some = (n: number, what: string) => (n ? `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}` : "");
  if (!f.query.any.length) return some(f.names.size, "document") || "Nothing fits";
  const rest = [some(f.names.size, "name"), some(f.areas.length, "folder")].filter(Boolean).join(", ");
  if (f.total) return `${f.total.toLocaleString()}${f.more ? "+" : ""} in ${some(f.docs, "document")}${rest ? `, ${rest}` : ""}`;
  return rest || (f.busy ? "Looking" : f.failed ? "Couldn’t look" : "Nowhere on this wall");
}
const inShort = (f: Finder): string => { const n = new Set([...f.on.keys(), ...f.names]).size; return n ? `${n.toLocaleString()} found` : f.areas.length ? `${f.areas.length} folder${f.areas.length === 1 ? "" : "s"}` : f.busy ? "Looking" : f.failed ? "Couldn’t look" : "Nowhere"; };

interface Result { key: string; id?: string; rect?: Rect; title: string; where: string; n: number; bit?: string; head?: string }
/** Folders and names first, because that is how people look for a file. Then the documents that say it best. */
function results(wall: Wall, f: Finder): Result[] {
  const out: Result[] = [], where = (path: string) => path.split("/").slice(0, -1).join(" / "), sum = (per: number[]) => per.reduce((a, b) => a + b, 0);
  const folders = f.areas.slice(0, 5).map((a): Result => ({ key: a.key, rect: a.rect, title: a.name, where: a.where, n: 0 }));
  const doc = (id: string, n: number): Result[] => { const d = wall.docs.get(id); return d ? [{ key: id, id, title: titleOf(d.path), where: where(wall.hung(d)), n, bit: wall.bitOf(id) }] : []; };
  // The shorter a name is, the more of it is what was looked for. A file may have been deleted a moment ago.
  const most = f.query.any.length ? 8 : 40, best: { id: string; long: number }[] = [];
  for (const id of f.names) { const d = wall.docs.get(id), long = d ? titleOf(d.path).length : Infinity; if (long === Infinity || (best.length === most && long >= best[most - 1]!.long)) continue; const i = best.findIndex((b) => b.long > long); best.splice(i < 0 ? best.length : i, 0, { id, long }); if (best.length > most) best.pop(); }
  const names = best.flatMap(({ id }) => doc(id, sum(f.on.get(id) ?? []))), text = wall.hits().filter((id) => f.on.has(id)).slice(0, 40).flatMap((id) => doc(id, sum(f.on.get(id)!)));
  for (const [head, rows] of [["Folders", folders], [f.query.any.length ? "Names" : "Documents", names], ["In the text", text]] as const) rows.forEach((r, i) => out.push({ ...r, key: `${head} ${r.key}`, ...(i ? {} : { head }) }));
  return out;
}
function Results({ rows, at, go, wall }: { rows: Result[]; at: number; go: (r: Result) => void; wall: Wall }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [at]);
  return (
    <div ref={box} id="found" className="hits" role="listbox" aria-label="What was found">
      {rows.map((r, i) => <Fragment key={r.key}>{r.head && <h3>{r.head}</h3>}<button type="button" id={`found-${i}`} role="option" aria-selected={i === at} tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => go(r)}><b>{r.title}</b><small>{r.where}</small>{r.bit && <small className="bit"><Lit text={r.bit} wall={wall} /></small>}{r.n > 0 && <span>{r.n.toLocaleString()}</span>}</button></Fragment>)}
    </div>
  );
}
