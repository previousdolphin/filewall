import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isCloudFolder, titleOf } from "../../shared/paths.ts";
import type { DesktopStore } from "../stores/desktop.ts";
import { nameOf, ownWalls } from "../stores/own.ts";
import { WebStore } from "../stores/web.ts";
import { type By, type Sort, sortOf, SORTS, type View } from "../view.ts";
import type { Wall } from "../wall.ts";
import { looks } from "./look.ts";
import { type Item, mac, Menu, opens } from "./bits.tsx";
import { Find } from "./find.tsx";
import { Safe } from "./safe.tsx";
import type { Recent } from "./storage.tsx";
import { Icon } from "./icons.tsx";

/**
 * When the bar gets too tight, words give way one after the other: those of the sync button, those of the view button,
 * then the steps of the zoom. How much room they need depends on the look and its letters, so it is measured.
 */
function useTight(bar: React.RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = bar.current; if (!el) return;
    const right = (e: Element) => e.getBoundingClientRect().right;
    const fits = () => {
      const end = [...el.children].filter((c) => c.matches("button, .zoom, .saved")).at(-1), find = el.querySelector(".find");
      return (!end || right(end) <= right(el) + 0.5) && (!find || [...find.querySelectorAll(":scope > :is(button, input, output)")].every((c) => right(c) <= right(find) + 1));
    };
    const fit = () => { for (let n = 0; n < 4; n++) { el.dataset.tight = String(n); if (fits()) break; } };
    // The number in the zoom changes all the time and has a fixed place, and the results hang below the bar.
    const seen = new MutationObserver((all) => { if (all.some(({ target: t }) => t === el || (t instanceof Element ? t : t.parentElement)?.closest(".find, .zoom, .bar > *")?.matches(":not(.zoom, .find, .slot)") || (t as Element).matches?.(".find"))) fit(); });
    fit();
    seen.observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
    const off = looks.subscribe(fit); addEventListener("resize", fit); document.fonts?.addEventListener("loadingdone", fit);
    return () => { seen.disconnect(); off(); removeEventListener("resize", fit); document.fonts?.removeEventListener("loadingdone", fit); };
  }, [bar]);
}

export function Bar({ wall, slot, add }: { wall: Wall; slot: (el: HTMLElement | null) => void; add: () => void }) {
  const open = wall.open, doc = open && wall.docs.get(open.id), read = !doc && wall.reading ? wall.docs.get(wall.reading) : undefined, page = wall.pageRead + 1, pages = read && !read.min ? wall.pagesOf(read.id) : 1, [menu, setMenu] = useState<{ x: number; y: number; items: Item[] } | null>(null);
  const bar = useRef<HTMLElement>(null); useTight(bar);
  const drop = (e: React.MouseEvent, items: Item[]) => { const r = e.currentTarget.getBoundingClientRect(); setMenu({ x: r.left, y: r.bottom + 4, items }); };
  return (
    <header ref={bar} className={`bar${doc ? " writing" : read ? " reading" : ""}`} data-ui>
      {doc || read ? (
        <>
          <button type="button" className="back" onClick={() => wall.back()} title={wall.fromList ? "Back to the list (Esc)" : "Back to the wall (Esc)"}><Icon name="left" /><span>{wall.fromList ? "List" : "Wall"}</span></button>
          <strong className="now">{titleOf((doc ?? read)!.path)}</strong>
          {pages > 1 && <span className="pager"><button type="button" title="Previous page" disabled={page <= 1} onClick={() => wall.page(-1)}><Icon name="left" /></button>{page} of {pages}<button type="button" title="Next page" disabled={page >= pages} onClick={() => wall.page(1)}><Icon name="right" /></button></span>}
        </>
      ) : (
        <>
          {wall.shared && <button type="button" className="back" onClick={() => void wall.leaveView()} title="Back to your own wall"><Icon name="left" /><span>My wall</span></button>}
          {wall.shared ? <button type="button" className="name shared" title="About this view" onClick={() => { wall.panel = wall.panel?.kind === "shared" ? null : { kind: "shared" }; wall.bump(); }}><span>{wall.name}</span>{wall.shared.v.by && <small>by {wall.shared.v.by}</small>}</button> : <button type="button" className="name" onClick={async (e) => { const at = e.currentTarget.getBoundingClientRect(), items = await wallItems(wall); setMenu({ x: at.left, y: at.bottom + 4, items }); }}><span>{wall.name}</span><Icon name="down" /></button>}
          <Safe what="Find" close={() => wall.clearFind()}><Find wall={wall} /></Safe>
          <button type="button" className={`view${wall.viewed ? " on" : ""}`} title="Look at the wall another way" aria-label={viewName(wall.turning ?? wall.view)} onClick={(e) => drop(e, viewItems(wall))}><Icon name="view" /><span>{viewName(wall.turning ?? wall.view)}</span></button>
          <button type="button" className={`rowed${wall.listing ? " on" : ""}`} aria-pressed={wall.listing} title={wall.listing ? "Back to the wall (L)" : "As a list (L)"} aria-label="As a list" onClick={() => wall.turnList()}><Icon name="menu" /></button>
          {wall.shared?.changed && !wall.shared.free && <button type="button" className="tell" title="Only you see what you moved here" onClick={() => void (wall.shared!.keeping === "here" ? wall.copyView() : wall.shareView())}><span>{wall.shared.keeping === "here" ? "Keep a copy" : <>Save<i> for everyone</i></>}</span></button>}
        </>
      )}
      <div ref={slot} className="slot" />
      {doc ? (
        <span className={`saved ${wall.saving}`} role="status">{wall.fixed.has(doc.id) && wall.saving === "saved" ? "Only reading" : { saved: "Saved", typing: "Writing", saving: "Saving", failed: "Not saved" }[wall.saving]}</span>
      ) : read ? (
        <button type="button" className="away" aria-label={opens(wall, read)} onClick={() => void wall.outside(read.id)}><Icon name="out" /><span>{opens(wall, read)}</span></button>
      ) : (
        <>
          <button type="button" className="add" aria-label="Add" onClick={(e) => drop(e, [{ label: "New document", keys: "N", run: () => void wall.newDocument() }, { label: "Add files", run: add }])}><Icon name="plus" /><span>Add</span></button>
          {!wall.listing && <Zoom wall={wall} />}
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
  const views = wall.views();
  return [
    { label: "What’s here", run: () => { wall.panel = { kind: "insights" }; wall.bump(); } }, "line",
    ...(["folder", "date", "kind"] as const).map((by): Item => ({ label: by === "folder" ? "By folder, the way you left it" : by === "date" ? "By date, newest first" : BY[by], on: v.by === by && !v.pick && (by !== "folder" || !v.only), run: () => wall.turnTo({ by, ...(by === "folder" ? { only: null, pick: null } : {}) }) })),
    { label: wall.listing ? "Back to the wall" : "As a list", keys: finger ? "" : "L", run: () => wall.turnList() }, "line",
    { label: "Everything", keys: wall.docs.size.toLocaleString(), on: !v.only && !v.pick, run: () => wall.turnTo({ only: null, pick: null }) },
    ...(Object.keys(SORTS) as Sort[]).filter((s) => many.has(s)).map((s): Item => ({ label: `Only ${low(SORTS[s])}`, keys: many.get(s)!.toLocaleString(), on: v.only === s, run: () => wall.turnTo({ only: s }) })), "line",
    ...views.slice(0, 12).map((d): Item => ({ label: titleOf(d.path), keys: "shared view", on: wall.shared?.file === d.id, run: () => void wall.openView(d.id) })),
    { label: "Share a view", run: () => { wall.panel = { kind: "share" }; wall.bump(); } },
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
