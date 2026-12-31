import { Fragment, useEffect, useRef, useState } from "react";
import type { Rect } from "../../shared/lattice.ts";
import { isCloudFolder, titleOf } from "../../shared/paths.ts";
import type { DesktopStore } from "../stores/desktop.ts";
import { nameOf, ownWalls } from "../stores/own.ts";
import { WebStore } from "../stores/web.ts";
import { type Finder, looksFor } from "../find.ts";
import { type By, type Sort, sortOf, SORTS, type View } from "../view.ts";
import type { Wall } from "../wall.ts";
import { type Item, mac, Menu, opens } from "./bits.tsx";
import type { Recent } from "./storage.tsx";
import { Icon } from "./icons.tsx";

export function Bar({ wall, slot, add }: { wall: Wall; slot: (el: HTMLElement | null) => void; add: () => void }) {
  const open = wall.open, doc = open && wall.docs.get(open.id), read = !doc && wall.reading ? wall.docs.get(wall.reading) : undefined, page = wall.pageRead + 1, pages = read && !read.min ? wall.pagesOf(read.id) : 1, [menu, setMenu] = useState<{ x: number; y: number; items: Item[] } | null>(null);
  const drop = (e: React.MouseEvent, items: Item[]) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, items }); };
  return (
    <header className={`bar${doc ? " writing" : read ? " reading" : ""}`} data-ui>
      {doc || read ? (
        <>
          <button type="button" className="back" onClick={() => (doc ? void wall.close() : wall.stepBack())} title="Back to the wall (Esc)"><Icon name="left" /><span>Wall</span></button>
          <strong className="now">{titleOf((doc ?? read)!.path)}</strong>
          {pages > 1 && <span className="pager"><button type="button" title="Previous page" disabled={page <= 1} onClick={() => wall.page(-1)}><Icon name="left" /></button>{page} of {pages}<button type="button" title="Next page" disabled={page >= pages} onClick={() => wall.page(1)}><Icon name="right" /></button></span>}
        </>
      ) : (
        <>
          <button type="button" className="name" onClick={async (e) => { const at = e.currentTarget.getBoundingClientRect(), items = await wallItems(wall); setMenu({ x: at.left, y: at.bottom + 4, items }); }}><span>{wall.name}</span><Icon name="down" /></button>
          <Find wall={wall} />
          <button type="button" className={`view${wall.viewed ? " on" : ""}`} title="Look at the wall another way" aria-label={viewName(wall.turning ?? wall.view)} onClick={(e) => drop(e, viewItems(wall))}><Icon name="view" /><span>{viewName(wall.turning ?? wall.view)}</span></button>
        </>
      )}
      <div ref={slot} className="slot" />
      {doc ? (
        <span className={`saved ${wall.saving}`} role="status">{{ saved: "Saved", typing: "Writing", saving: "Saving", failed: "Not saved" }[wall.saving]}</span>
      ) : read ? (
        <button type="button" className="away" aria-label={opens(wall, read)} onClick={() => void wall.outside(read.id)}><Icon name="out" /><span>{opens(wall, read)}</span></button>
      ) : (
        <>
          <button type="button" className="add" aria-label="Add" onClick={(e) => drop(e, [{ label: "New document", keys: "N", run: () => void wall.newDocument() }, { label: "Add files", run: add }])}><Icon name="plus" /><span>Add</span></button>
          <Zoom wall={wall} />
        </>
      )}
      {wall.suggested.length > 0 && <button type="button" className="waiting" title="Suggestions that wait for your answer" aria-label={`${wall.suggested.length} ${wall.suggested.length === 1 ? "suggestion" : "suggestions"}`} onClick={() => { wall.panel = wall.panel?.kind === "suggestions" ? null : { kind: "suggestions" }; wall.bump(); }}><b>{wall.suggested.length}</b><span>{wall.suggested.length === 1 ? "suggestion" : "suggestions"}</span></button>}
      <Sync wall={wall} />
      {menu && <Menu {...menu} close={() => setMenu(null)} />}
    </header>
  );
}

const finger = matchMedia("(pointer: coarse)").matches;
const BY: Record<By, string> = { folder: "By folder", date: "By date", kind: "By kind" };
const viewName = ({ by, only, pick }: View) => (pick ? pick.name : only ? (by === "folder" ? `Only ${low(SORTS[only])}` : `${SORTS[only]} ${low(BY[by])}`) : BY[by]);
const low = (s: string) => (s === "PDFs" ? s : s[0]!.toLowerCase() + s.slice(1));
function viewItems(wall: Wall): Item[] {
  const v = wall.view, many = new Map<Sort, number>();
  for (const d of wall.docs.values()) { const s = sortOf(d.path); many.set(s, (many.get(s) ?? 0) + 1); }
  return [
    { label: "What’s here", run: () => { wall.panel = { kind: "insights" }; wall.bump(); } }, "line",
    ...(["folder", "date", "kind"] as const).map((by): Item => ({ label: by === "folder" ? "By folder, the way you left it" : by === "date" ? "By date, newest first" : BY[by], on: v.by === by && !v.pick, run: () => wall.turnTo({ by, ...(by === "folder" ? { pick: null } : {}) }) })), "line",
    { label: "Everything", keys: wall.docs.size.toLocaleString(), on: !v.only && !v.pick, run: () => wall.turnTo({ only: null, pick: null }) },
    ...(Object.keys(SORTS) as Sort[]).filter((s) => many.has(s)).map((s): Item => ({ label: `Only ${low(SORTS[s])}`, keys: many.get(s)!.toLocaleString(), on: v.only === s, run: () => wall.turnTo({ only: s }) })),
  ];
}

async function wallItems(wall: Wall): Promise<Item[]> {
  const help: Item = { label: finger ? "How it works" : "Shortcuts", keys: finger ? "" : "?", run: () => { wall.panel = { kind: "help" }; wall.bump(); } }, cloud: Item = { label: wall.store.kind === "web" ? "Sync status" : "Cloud", run: () => { wall.panel = { kind: "sync" }; wall.bump(); } }, look: Item = { label: "Look", run: () => { wall.panel = { kind: "look" }; wall.bump(); } }, shape: Item = { label: "Shape", run: () => { wall.panel = { kind: "shape" }; wall.bump(); } }, agents: Item = { label: "Agents", run: () => { wall.panel = { kind: "agents" }; wall.bump(); } };
  if (wall.store.kind === "desktop") {
    const b = (wall.store as DesktopStore).bridge, recent = (await b.call("recent")) as Recent[];
    return [
      { label: "Storage on this wall", run: () => { wall.panel = { kind: "storage" }; wall.bump(); } }, cloud, "line",
      { label: "Open another folder", keys: mac ? "⌘O" : "Ctrl+O", run: () => void b.call("chooseFolder") },
      ...recent.filter((r) => r.there).slice(0, 6).map((r): Item => ({ label: r.name, run: () => void b.call("openRecent", r.id).catch((e) => wall.say(`Couldn't open ${r.name}: ${e instanceof Error ? e.message : e}`, "warn")) })), "line", look, shape, agents, help,
    ];
  }
  const [walls, own] = await Promise.all([WebStore.walls().catch(() => []), ownWalls()]), here = location.hash.slice(1);
  return [
    ...(wall.store.desk ? [{ label: "Storage on this wall", run: () => { wall.panel = { kind: "storage" }; wall.bump(); } } satisfies Item, "line" as const] : []),
    ...[...own.map((w) => ({ id: `own:${w.id}`, name: nameOf(w) })), ...walls].filter((w) => w.id !== here).slice(0, 12).map((w): Item => ({ label: w.name, run: () => { location.hash = w.id; } })),
    { label: "All walls", run: () => { history.replaceState(null, "", location.pathname + "#all"); location.reload(); } }, "line", ...(wall.store.desk ? [] : [cloud]), look, shape, help, "line",
    { label: "Sign out", run: () => void wall.flush().then(() => WebStore.signOut()).then(() => location.reload()) },
  ];
}

function Find({ wall }: { wall: Wall }) {
  const box = useRef<HTMLInputElement>(null), [q, setQ] = useState(wall.find?.q ?? ""), [list, setList] = useState(false), [at, setAt] = useState(-1), f = wall.find;
  useEffect(() => { if (wall.wantText !== null) { setQ(wall.wantText); wall.wantText = null; } });
  useEffect(() => { if (wall.wantFind) { wall.wantFind = false; box.current?.focus(); box.current?.select(); } });
  useEffect(() => { if (!f && looksFor(q)) setQ(""); }, [f]); // eslint-disable-line
  /** The list, and on a phone the keyboard, would cover what was found. */
  const small = innerWidth < 760, clear = () => { setList(false); if (small) box.current?.blur(); }, open = () => { if (wall.find && !wall.few) setList(true); };
  const type = (v: string) => { setQ(v); setAt(-1); wall.look(v); setList(!wall.few); };
  const rows = f && list ? results(wall, f) : [], go = (r: Result) => { if (r.id) { wall.visit(f!.first(r.id)); clear(); } else if (r.rect) { wall.zoomTo(r.rect); type(""); box.current?.blur(); } };
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      // The first Enter means what is at the top of the list. After that it goes from one place to the next.
      const r = rows[at] ?? (f && !f.now && !e.shiftKey ? rows[0] : undefined);
      if (r) go(r); else { wall.nextHit(e.shiftKey ? -1 : 1); clear(); }
    }
    if (e.key === "Escape") { type(""); wall.find = null; wall.bump(); e.currentTarget.blur(); }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && f) { e.preventDefault(); if (!list) { setList(true); setAt(0); return; } setAt((n) => Math.max(-1, Math.min(rows.length - 1, n + (e.key === "ArrowDown" ? 1 : -1)))); }
  };
  return (
    <div className={`find${f ? " on" : ""}`} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setList(false); }}>
      <Icon name="search" />
      <input ref={box} type="search" value={q} placeholder={innerWidth < 760 ? "Find" : "Find on every page"} aria-label="Find on every page" role="combobox" aria-expanded={rows.length > 0} aria-controls="found" aria-autocomplete="list" aria-activedescendant={at >= 0 && rows[at] ? `found-${at}` : undefined} spellCheck={false} onChange={(e) => type(e.target.value)} onFocus={open} onClick={open} onKeyDown={key} />
      {f && <output>{small ? inShort(f) : told(f)}</output>}
      {f && (f.total > 0 || f.names.size > 0) && <><button type="button" title="Previous (Shift+Enter)" onClick={() => wall.nextHit(-1)}><Icon name="up" /></button><button type="button" title="Next (Enter)" onClick={() => wall.nextHit(1)}><Icon name="down" /></button></>}
      {f && <button type="button" title="Clear the search (Esc)" onClick={() => type("")}><Icon name="close" /></button>}
      {rows.length > 0 && <Results rows={rows} at={at} go={go} />}
    </div>
  );
}
function told(f: Finder): string {
  const some = (n: number, what: string) => (n ? `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}` : ""), rest = [some(f.names.size, "name"), some(f.areas.length, "folder")].filter(Boolean).join(", ");
  if (f.total) return `${f.total.toLocaleString()}${f.more ? "+" : ""} in ${some(f.docs, "document")}${rest ? `, ${rest}` : ""}`;
  return rest || (f.busy ? "Looking" : "Nowhere on this wall");
}

const inShort = (f: Finder): string => { const n = new Set([...f.on.keys(), ...f.names]).size; return n ? `${n.toLocaleString()} found` : f.areas.length ? `${f.areas.length} folder${f.areas.length === 1 ? "" : "s"}` : f.busy ? "Looking" : "Nowhere"; };

interface Result { key: string; id?: string; rect?: Rect; title: string; where: string; n: number; head?: string }
/** Folders and names first, because that is how people look for a file. Then the documents that say it most often. */
function results(wall: Wall, f: Finder): Result[] {
  const out: Result[] = [], where = (path: string) => path.split("/").slice(0, -1).join(" / ");
  const folders = f.areas.slice(0, 5).map((a): Result => ({ key: a.key, rect: a.rect, title: a.name, where: a.where, n: 0 }));
  const doc = (id: string, n: number): Result[] => { const d = wall.docs.get(id); return d ? [{ key: id, id, title: titleOf(d.path), where: where(d.path), n }] : []; }, sum = (per: number[]) => per.reduce((a, b) => a + b, 0);
  const names = [...f.names].slice(0, 300).sort((a, b) => titleOf(wall.docs.get(a)!.path).length - titleOf(wall.docs.get(b)!.path).length).slice(0, 8).flatMap((id) => doc(id, sum(f.on.get(id) ?? []))), text = [...f.on].map(([id, per]) => [id, sum(per)] as const).sort((a, b) => b[1] - a[1]).slice(0, 40).flatMap(([id, n]) => doc(id, n));
  for (const [head, rows] of [["Folders", folders], ["Names", names], ["In the text", text]] as const) rows.forEach((r, i) => out.push({ ...r, key: `${head} ${r.key}`, ...(i ? {} : { head }) }));
  return out;
}
function Results({ rows, at, go }: { rows: Result[]; at: number; go: (r: Result) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [at]);
  return (
    <div ref={box} id="found" className="results" role="listbox" aria-label="What was found">
      {rows.map((r, i) => <Fragment key={r.key}>{r.head && <h3>{r.head}</h3>}<button type="button" id={`found-${i}`} role="option" aria-selected={i === at} tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => go(r)}><b>{r.title}</b><small>{r.where}</small>{r.n > 0 && <span>{r.n.toLocaleString()}</span>}</button></Fragment>)}
    </div>
  );
}

function Zoom({ wall }: { wall: Wall }) {
  const [k, setK] = useState(wall.camera.cam.k);
  useEffect(() => wall.camera.on(() => setK(wall.camera.cam.k)), [wall]);
  const pct = k * 100;
  return (
    <div className="zoom" role="group" aria-label="Zoom">
      <button type="button" className={wall.areaMode ? "on" : ""} title="Zoom to an area: hold Z and drag" onClick={() => { wall.areaMode = !wall.areaMode; wall.bump(); }}><Icon name="area" /></button>
      <button type="button" title="See the whole wall (0)" aria-label="See the whole wall" onClick={() => wall.whole()}><Icon name="whole" /></button>
      <button type="button" title="Zoom out (-)" onClick={() => wall.step(-1)}><Icon name="minus" /></button>
      <button type="button" className="pct" title="Actual size (1)" onClick={() => wall.actualSize()}>{pct < 10 ? pct.toFixed(1) : Math.round(pct)}%</button>
      <button type="button" title="Zoom in (+)" onClick={() => wall.step(1)}><Icon name="plus" /></button>
    </div>
  );
}

function Sync({ wall }: { wall: Wall }) {
  const { state, pending } = wall.sync, looking = [...wall.parts.values()].find((p) => p.state === "looking" && !p.count);
  if (looking) return <button type="button" className="sync busy" aria-label={`Looking through ${looking.name}`} onClick={() => { wall.panel = { kind: "storage" }; wall.bump(); }}><i /><span>{looking.found ? `${looking.found.toLocaleString()} files so far` : "Looking"}</span></button>;
  const text = state === "off" ? ([...wall.parts.values()].every((p) => p.kind === "folder" && !isCloudFolder(p.where)) ? "Only on this computer" : "In your own storage") : state === "ok" ? "Synced" : state === "busy" ? (pending ? `Syncing ${pending}` : "Syncing") : state === "refused" ? "Key refused" : "Offline";
  return <button type="button" className={`sync ${state}`} title={wall.sync.error ?? text} aria-label={text} onClick={() => { const kind = state === "off" && (wall.store.kind === "web" || wall.parts.size > 1) ? "storage" : "sync"; wall.panel = wall.panel?.kind === kind ? null : { kind }; wall.bump(); }}><i /><span>{text}</span></button>;
}
