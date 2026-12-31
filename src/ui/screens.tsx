import { useEffect, useState } from "react";
import { type Bridge, deskOf } from "../stores/desktop.ts";
import { nameOf, OwnDesk, type OwnWall } from "../stores/own.ts";
import { WebStore } from "../stores/web.ts";
import { Icon } from "./icons.tsx";
import { Pasteup } from "./pasteup.tsx";
import { AddStorage, type Recent } from "./storage.tsx";

export function Welcome({ desk, bring }: { desk: Bridge; bring: () => void }) {
  const [recent, setRecent] = useState<Recent[]>([]), [wrong, setWrong] = useState(""), ask = (name: string, ...a: unknown[]) => { setWrong(""); void desk.call(name, ...a).catch((e) => setWrong(e instanceof Error ? e.message : String(e))); };
  useEffect(() => { void desk.call("recent").then((r) => setRecent((r as Recent[]).filter((q) => q.there))); }, [desk]);
  return (
    <main className="screen lattice">
      <Pasteup />
      <section>
        <h1>Every document you have, already open on one wall.</h1>
        <p>Pick where you keep them. Everything in there goes up in its own formatting, folder by folder, and stays right where it is. Zoom in to write, zoom out to think.</p>
        {recent.length > 0 && <><h2>Your walls</h2><ul className="recent">{recent.slice(0, 5).map((r) => <li key={r.id}><button type="button" onClick={() => ask("openRecent", r.id)}><b>{r.name}</b><small>{r.where}</small></button></li>)}</ul></>}
        <h2>{recent.length ? "Start another from" : "Your documents are in"}</h2>
        <AddStorage desk={deskOf(desk, false)} />
        <div className="row"><button type="button" onClick={() => ask("openSample")}>Look around a sample wall</button><button type="button" onClick={bring}>Bring one down from the cloud</button></div>
        {wrong && <p className="wrong" role="alert">{wrong}</p>}
      </section>
    </main>
  );
}

export function BringDown({ desk, back }: { desk: Bridge; back: () => void }) {
  const [url, setUrl] = useState(""), [key, setKey] = useState(""), [walls, setWalls] = useState<{ id: string; name: string }[] | null>(null), [wrong, setWrong] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { void desk.call("cloudKnown").then((k) => { const c = k as { url: string } | null; if (c) setUrl(c.url); }); }, [desk]);
  const ask = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setWrong("");
    const r = (await desk.call("cloudWalls", url, key)) as { walls?: { id: string; name: string }[]; error?: string };
    setBusy(false);
    if (r.error) setWrong(r.error); else setWalls(r.walls!);
  };
  const pick = async (w: { id: string; name: string }) => { const r = (await desk.call("bringDown", w.id, w.name)) as { error?: string }; if (r?.error) setWrong(r.error); };
  return (
    <main className="screen lattice">
      <Pasteup />
      <section>
        <button type="button" className="back" onClick={back}><Icon name="left" />Back</button>
        <h1>Bring a wall down from the cloud</h1>
        {walls ? (
          <>
            <p>{walls.length ? "Pick a wall, then an empty folder for its files." : "There are no walls in this cloud yet. Open a folder first, then turn on the cloud from there."}</p>
            <ul className="recent">{walls.map((w) => <li key={w.id}><button type="button" onClick={() => void pick(w)}><b>{w.name}</b></button></li>)}</ul>
          </>
        ) : (
          <form onSubmit={(e) => void ask(e)}>
            <label>Address of your cloud<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="wall.example.com" autoCapitalize="off" spellCheck={false} required /></label>
            <label>Key<input type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" required /></label>
            <button type="submit" className="main" disabled={busy}>{busy ? "Looking" : "Show my walls"}</button>
          </form>
        )}
        {wrong && <p className="wrong" role="alert">{wrong}</p>}
      </section>
    </main>
  );
}

export function SignIn({ done }: { done: () => void }) {
  const [key, setKey] = useState(""), [wrong, setWrong] = useState(""), [busy, setBusy] = useState(false);
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setWrong("");
    try { await WebStore.signIn(key); done(); } catch (x) { setWrong(x instanceof Error ? x.message : String(x)); setBusy(false); }
  };
  return (
    <main className="screen lattice">
      <Pasteup />
      <section>
        <h1>Your wall</h1>
        {!window.isSecureContext && <p className="wrong" role="alert">This address isn’t encrypted, so your key would travel in the open and the browser holds back what the wall needs. Open it with https in front, or on the computer it runs on.</p>}
        <p>Everything on it is private. Enter the key you got when you set up this cloud.</p>
        <form onSubmit={(e) => void go(e)}>
          <label>Key<input type="password" name="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="current-password" autoFocus required /></label>
          {wrong && <p className="wrong" role="alert">{wrong}</p>}
          <button type="submit" className="main" disabled={busy || !window.isSecureContext}>{busy ? "Opening" : "Open the wall"}</button>
        </form>
      </section>
    </main>
  );
}

export function Walls({ list, own }: { list: { id: string; name: string }[]; own: OwnWall[] }) {
  const [name, setName] = useState(""), [wrong, setWrong] = useState(""), [all, setAll] = useState(false), [desk] = useState(() => new OwnDesk((w) => { location.hash = `own:${w.id}`; }));
  return (
    <main className="screen lattice">
      <Pasteup />
      <section>
        <h1>{list.length + own.length ? "Pick a wall" : "Every document you have, already open on one wall."}</h1>
        {list.length + own.length > 0 && (
          <ul className="recent">
            {own.map((w) => <li key={w.id}><button type="button" onClick={() => { location.hash = `own:${w.id}`; }}><b>{nameOf(w)}</b><small>{w.stores.map((s) => s.where).join(", ")}</small></button></li>)}
            {(all ? list : list.slice(0, 6)).map((w) => <li key={w.id}><button type="button" onClick={() => { location.hash = w.id; }}><b>{w.name}</b><small>In this cloud</small></button></li>)}
            {!all && list.length > 6 && <li><button type="button" onClick={() => setAll(true)}><b>Show {list.length - 6} more</b></button></li>}
          </ul>
        )}
        <h2>{list.length + own.length ? "Start another from" : "Your documents are in"}</h2>
        <AddStorage desk={desk} />
        <form onSubmit={(e) => { e.preventDefault(); setWrong(""); void WebStore.start(name.trim()).then((id) => { location.hash = id; }, (x) => setWrong(x instanceof Error ? x.message : String(x))); }}>
          <label>Or start an empty wall in this cloud<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Its name" required /></label>
          {wrong && <p className="wrong" role="alert">{wrong}</p>}
          <button type="submit">Start it</button>
        </form>
      </section>
    </main>
  );
}

/** Browsers want a click before a page may open a folder again. */
export function Allow({ wall, go }: { wall: OwnWall; go: () => void }) {
  return (
    <main className="screen lattice">
      <Pasteup />
      <section>
        <h1>{nameOf(wall)}</h1>
        <p>This wall is made of a folder on this computer. The browser asks you once per visit whether the wall may open it.</p>
        <div className="row"><button type="button" className="main" onClick={go}>Open the folder</button><button type="button" onClick={() => { location.hash = ""; }}>All walls</button></div>
      </section>
    </main>
  );
}
