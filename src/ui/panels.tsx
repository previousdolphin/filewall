import { AreaPanel } from "./area.tsx";
import { useEffect, useRef, useState } from "react";
import { PAGE_H, PAGE_W } from "../../shared/lattice.ts";
import { baseOf } from "../../shared/paths.ts";
import type { Version } from "../../shared/types.ts";
import { drawNow, type Still } from "../pages/shelf.ts";
import type { DesktopStore } from "../stores/desktop.ts";
import type { Wall } from "../wall.ts";
import { mac } from "./bits.tsx";
import { setWheelIs, type WheelIs, wheelIs } from "./hands.ts";
import { Icon } from "./icons.tsx";
import { AgentsPanel } from "./agents.tsx";
import { Copies } from "./copies.tsx";
import { AnsweredFor, SuggestionsPanel } from "./suggestions.tsx";
import { InsightsPanel } from "./insights.tsx";
import { LookPanel } from "./looks.tsx";
import { ShapePanel } from "./shapes.tsx";
import { PeoplePanel, SharedPanel, SharePanel } from "./share.tsx";
import { StoragePanel } from "./storage.tsx";
import { ago } from "./when.ts";

export function Panel({ wall }: { wall: Wall }) {
  const p = wall.panel;
  return p && <Open key={p.kind} wall={wall} p={p} />;
}
function Open({ wall, p }: { wall: Wall; p: NonNullable<Wall["panel"]> }) {
  // The wall fits itself in what is left beside the panel. On a phone the panel covers everything anyway.
  const box = useRef<HTMLElement>(null);
  useEffect(() => { const c = wall.camera, see = () => { const w = box.current?.offsetWidth ?? 0; c.side = w < innerWidth * 0.55 ? w : 0; }; see(); addEventListener("resize", see); return () => { c.side = 0; removeEventListener("resize", see); }; }, [wall]);
  // The keyboard goes into the panel, and back to where it was.
  const head = useRef<HTMLHeadingElement>(null), close = () => { wall.panel = null; wall.bump(); };
  useEffect(() => { const was = document.activeElement as HTMLElement | null; head.current?.focus({ preventScroll: true }); return () => { if (was?.isConnected && (!document.activeElement || document.activeElement === document.body)) was.focus({ preventScroll: true }); }; }, []);
  const title = p.kind === "versions" ? "Earlier versions" : p.kind === "sync" ? "Cloud" : p.kind === "storage" ? "Storage" : p.kind === "look" ? "Look" : p.kind === "agents" ? "Agents" : p.kind === "suggestions" ? "Suggestions" : p.kind === "shape" ? "Shape" : p.kind === "share" ? "Share a view" : p.kind === "shared" ? "This view" : p.kind === "people" ? "Is one of these you?" : p.kind === "area" ? (wall.groups.get(p.id)?.name || "This group") : p.kind === "insights" ? "What’s here" : matchMedia("(pointer: coarse)").matches ? "How it works" : "Shortcuts";
  return (
    <aside ref={box} className="panel" data-ui aria-label={title} onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <h2 ref={head} tabIndex={-1}>{title}<button type="button" aria-label="Close" onClick={close}><Icon name="close" /></button></h2>
      {p.kind === "versions" ? <Versions key={p.id} wall={wall} id={p.id} /> : p.kind === "area" ? <AreaPanel key={p.id} wall={wall} id={p.id} /> : p.kind === "sync" ? <Cloud wall={wall} /> : p.kind === "storage" ? <StoragePanel wall={wall} /> : p.kind === "look" ? <LookPanel wall={wall} /> : p.kind === "share" ? <SharePanel wall={wall} /> : p.kind === "shared" ? <SharedPanel wall={wall} /> : p.kind === "people" ? <PeoplePanel key={p.part} wall={wall} part={p.part} /> : p.kind === "agents" ? <AgentsPanel wall={wall} /> : p.kind === "suggestions" ? <SuggestionsPanel wall={wall} /> : p.kind === "shape" ? <ShapePanel wall={wall} /> : p.kind === "insights" ? <InsightsPanel wall={wall} /> : <Help />}
    </aside>
  );
}

function Versions({ wall, id }: { wall: Wall; id: string }) {
  const doc = wall.docs.get(id), [list, setList] = useState<Version[] | null>(null), [pick, setPick] = useState<Version | null>(null), [still, setStill] = useState<Still | null>(null), [box, setBox] = useState<HTMLElement | null>(null);
  useEffect(() => { wall.store.versions(id).then(setList, (e) => wall.say(`Couldn't list the versions: ${e instanceof Error ? e.message : e}`, "warn")); }, [wall, id, doc?.stamp]);
  useEffect(() => {
    setStill(null);
    if (!pick || !doc) return;
    let on = true;
    drawNow({ id: "", key: `old.${pick.hash}`, path: doc.path, read: () => wall.store.readVersion(id, pick.hash) }).then((s) => { if (on) setStill(s); }, () => {});
    return () => { on = false; };
  }, [pick]); // eslint-disable-line
  if (!doc) return <p>This document isn't on the wall any more.</p>;
  const back = async () => {
    if (!pick) return;
    if (wall.open?.id === id) await wall.close();
    try { await wall.store.write(id, await wall.store.readVersion(id, pick.hash), wall.docs.get(id)!.stamp); wall.say(`${baseOf(doc.path)} is back to how it was ${ago(pick.at).replace(/^(Today|Yesterday)/, (s) => s.toLowerCase())}. The newer one is in this list too.`); setPick(null); }
    catch (e) { wall.say(`Couldn't bring it back: ${e instanceof Error ? e.message : e}`, "warn"); }
  };
  const page = still?.pages[0], k = (box?.clientWidth ?? 292) / PAGE_W, s = page ? Math.min(PAGE_W / page.w, PAGE_H / page.h) * k : k;
  return (
    <>
      <p className="lead">{baseOf(doc.path)}</p>
      {list && list.length < 2 && <p>There is only this version so far. A new one is kept each time the document is saved.</p>}
      <ol className="versions">
        {list?.map((v, i) => <li key={v.hash + v.at}><button type="button" aria-pressed={pick?.hash === v.hash} onClick={() => setPick(i ? v : null)} disabled={!i}><span>{ago(v.at)}</span><small>{i ? v.by : `Now, from ${v.by}`}</small></button></li>)}
      </ol>
      {pick && (
        <div className="look">
          <div ref={setBox} className="paper" style={{ height: PAGE_H * k }}>
            {page?.html && <div className={still!.kind === "docx" ? "docx-editor leaf" : "leaf"} style={{ width: page.w, height: page.h, transform: `scale(${s})` }} dangerouslySetInnerHTML={{ __html: page.html }} />}
            {!page && <p className="sorry">{still?.error ?? "Drawing it"}</p>}
          </div>
          <button type="button" className="main" onClick={() => void back()}>Put this version back</button>
        </div>
      )}
      <AnsweredFor wall={wall} id={id} />
    </>
  );
}

function Cloud({ wall }: { wall: Wall }) {
  const s = wall.sync, desk = wall.store.kind === "desktop" ? (wall.store as DesktopStore).bridge : null, [url, setUrl] = useState(""), [key, setKey] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const when = s.at ? `Last synced ${ago(s.at).replace(/^Today, /, "at ")}.` : "";
  if (!desk || s.state !== "off") return (
    <>
      <p className={`state ${s.state}`}><i />{s.state === "ok" ? (s.error ?? "Everything is in the cloud.") : s.state === "busy" ? (s.pending ? `${s.pending} document${s.pending === 1 ? "" : "s"} to go.` : "Checking.") : s.error ?? "Offline."}</p>
      {when && <p>{when}</p>}
      {s.url && <p>This wall is at <button type="button" className="link" onClick={() => void desk?.call("openCloud")}>{s.url.replace(/^https?:\/\//, "")}</button>. Sign in there with the same key.</p>}
      <div className="row">
        <button type="button" className="main" onClick={() => wall.store.syncNow()}>Sync now</button>
        {desk && <button type="button" onClick={() => void desk.call("cloudOff")}>Stop syncing this wall</button>}
      </div>
      {desk && <p className="fine">Deleting a file on this computer leaves the cloud’s copy alone, and the other way round. Stopping leaves every file where it is, here and in the cloud.</p>}
      <Copies wall={wall} />
    </>
  );
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setWrong("");
    const r = (await desk.call("cloudOn", url, key)) as { error?: string };
    setBusy(false);
    if (r.error) setWrong(r.error);
  };
  const left = [...wall.parts.values()].filter((p) => p.apart && p.cloud);
  return (
    <form onSubmit={(e) => void go(e)}>
      {left.map((p) => <p key={p.id} className="fine">{p.apart!.toLocaleString()} {p.apart === 1 ? "file" : "files"} from {p.name} {p.apart === 1 ? "is" : "are"} only in the cloud you used before, at {p.cloud!.replace(/^https?:\/\//, "")}. Start syncing with it again to bring {p.apart === 1 ? "it" : "them"} back.</p>)}
      <p>Keep this wall in the cloud as well, and it opens in any browser and on your other computers. Your files stay where they are either way.</p>
      <label>Address of your cloud<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="wall.example.com" autoCapitalize="off" spellCheck={false} required /></label>
      <label>Key<input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" required /></label>
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
      <button type="submit" className="main" disabled={busy}>{busy ? "Connecting" : "Start syncing"}</button>
      <p className="fine">You get both when you set up your own cloud. It runs with almost any host, or on a computer at home. How to do that is on filewall.placeright.now, in the guide “Your wall on a phone”.</p>
    </form>
  );
}

function Help() {
  const c = mac ? "⌘" : "Ctrl+", [wheel, setWheel] = useState<WheelIs>(wheelIs());
  const touch = matchMedia("(pointer: coarse)").matches, rows: [string, string][] = touch ? [
    ["Zoom", "Pinch"], ["Move around", "Drag"], ["Step into a page", "Tap it"], ["Back to the wall", "Pinch out, or tap beside it"], ["Move a window", "Drag its title"], ["Rename", "Tap its title twice"], ["Wall or list", "As a list, in the menu beside Find"], ["Select several", "In the list: hold one, then tap others"], ["Everything else", "Press and hold"],
  ] : [
    ["Zoom", "Scroll wheel, or pinch"], ["Move around", "Drag, or two fingers"], ["Step into a page", "Click it"], ["Back to the wall", "Esc"], ["Whole wall", "0"], ["Actual size", "1"], ["Zoom to an area", "Z and drag"],
    ["Find on every page", `${c}F`], ["Next match", "Enter"], ["Wall or list", "L"], ["Select several", "Shift and drag"], ["Move a window", "Drag its title"], ["Next window", "Arrow keys"], ["Next page, in a PDF", "Left and right"], ["Select one", "Click its title"], ["Group the selected", `${c}G`], ["Unfold or fold them", "U"], ["Minimize them", "M"], ["Rename", "Double-click its title"], ["New document", "N"], ["Undo a move", `${c}Z`], ["Everything else", "Right-click"],
  ];
  return (
    <>
      <dl className="keys">{rows.map(([a, b]) => <div key={a}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>
      <h3>What Find understands</h3>
      <dl className="keys">{([["Both words, in any order", "salt harbour"], ["Exactly that", "\"salt harbour\""], ["Either", "salt OR pepper"], ["Without a word", "salt -draft"], ["A regular expression", "/PO-\\d{4,6}/"], ["The same, capitals or not", "/po-\\d+/i"], ["In a folder", "in:Contracts"], ["Of a kind", "kind:pdf"], ["By name only", "name:offer"], ["By time", "after:2025-03  before:2026  changed:30d"]] as const).map(([a, b]) => <div key={a}><dt>{a}</dt><dd><kbd>{b}</kbd></dd></div>)}</dl>
      {!touch && <fieldset><legend>Scrolling over the wall</legend>
        {([["auto", "Mouse wheel zooms, trackpad moves"], ["zoom", "Always zooms"], ["pan", "Always moves"]] as const).map(([v, t]) => <label key={v} className="pick"><input type="radio" name="wheel" checked={wheel === v} onChange={() => { setWheelIs(v); setWheel(v); }} />{t}</label>)}
      </fieldset>}
    </>
  );
}
