// Who may come in, how far, and what they did.
import { useEffect, useState } from "react";
import type { AgentsNow } from "../../desktop/agents.ts";
import type { Way } from "../../desktop/connect.ts";
import type { DesktopStore } from "../stores/desktop.ts";
import type { Wall } from "../wall.ts";
import { ago } from "./when.ts";

const LEVELS = [["Only look", "They can read and search what is on the wall, take you to a document, and show you a new look that you can keep or not."], ["Ask me first", "They can suggest changes. You say yes or no, and changes to files wait until you do."], ["Change files", "They can write, move and rename without asking."]] as const;

export function AgentsPanel({ wall }: { wall: Wall }) {
  const desk = (wall.store as DesktopStore).bridge, [a, setA] = useState<(AgentsNow & { ways: Way[] }) | null | undefined>(), [way, setWay] = useState("claude"), [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    const get = () => void desk.call("agents").then((v) => { if (on) setA(v as typeof a); }, (e) => wall.say(e instanceof Error ? e.message : String(e), "warn")), off = desk.on((e) => { if (e.type === "agents" || e.type === "wall") get(); });
    get();
    return () => { on = false; off(); };
  }, [desk, wall]);
  if (a === null) return <p>Agents connect to the app on your own computer. In these samples there is nothing to connect to.</p>;
  if (!a) return null;
  const say = (p: Promise<unknown>) => { setBusy(true); void p.then((t) => { if (typeof t === "string") wall.say(t); }, (e) => wall.say(e instanceof Error ? e.message : String(e), "warn")).finally(() => setBusy(false)); };
  const set = (to: object) => say(desk.call("setAgents", to)), some = a.folders.length > 0, w = a.ways.find((q) => q.id === way) ?? a.ways[0]!;
  return (
    <>
      <p>Claude, or another agent on this computer, can work with your wall: find things, sort them, write, or give FileWall a new look. Nothing gets in until you turn this on, and no agent can delete a file.</p>
      <label className="switch"><input type="checkbox" role="switch" checked={a.on} disabled={busy} onChange={(e) => set({ on: e.target.checked })} /><span>Let agents in</span></label>
      {a.on && <>
        <p className={`state ${a.here.length ? "ok" : "off"}`} role="status"><i />{a.here.length ? `Connected: ${a.here.join(", ")}` : "Nobody is connected yet."}</p>
        <section>
          <h3>Connect one</h3>
          <div className="choice" role="group" aria-label="Which agent">{a.ways.map((q) => <button key={q.id} type="button" aria-pressed={w.id === q.id} onClick={() => setWay(q.id)}>{q.name}</button>)}</div>
          {w.text ? <><p>{w.how}</p><pre className="paste" tabIndex={0}>{w.text}</pre><div className="row"><button type="button" onClick={() => void navigator.clipboard.writeText(w.text!).then(() => wall.say("Copied."), () => wall.say("That couldn't be copied. Select the text instead.", "warn"))}>Copy</button></div></>
            : w.there ? <><p>FileWall adds itself to the settings of the Claude app on this computer.</p><div className="row"><button type="button" className="main" disabled={busy} onClick={() => say(desk.call("connectAgent", w.id))}>{w.done ? "Add it again" : "Add FileWall to Claude"}</button></div></>
            : <p>The Claude app isn’t on this computer. Pick Claude Code or Others.</p>}
        </section>
        <section>
          <fieldset><legend>What they may do</legend>{LEVELS.map(([name, about], i) => <label key={name} className="pick tall"><input type="radio" name="level" checked={a.level === i} disabled={busy} onChange={() => set({ level: i })} /><span>{name}<small>{about}</small></span></label>)}</fieldset>
        </section>
        <section>
          <fieldset><legend>Where</legend>
            <label className="pick"><input type="radio" name="where" checked={!some} disabled={busy} onChange={() => set({ folders: [] })} />Everything on the wall</label>
            <label className="pick"><input type="radio" name="where" checked={some} disabled={busy || !a.areas.length} onChange={() => set({ folders: [a.areas.find((q) => q.name.includes("/"))?.path ?? a.areas[0]!.path] })} />Only some folders</label>
            {some && <ul className="within">{a.areas.map((q) => { const whole = a.folders.some((f) => f !== q.path && q.path.startsWith(f)), on = whole || a.folders.includes(q.path); return <li key={q.path}><label className="pick"><input type="checkbox" checked={on} disabled={busy || whole || (on && a.folders.length === 1)} onChange={() => set({ folders: on ? a.folders.filter((f) => f !== q.path) : [...a.folders.filter((f) => !f.startsWith(q.path)), q.path] })} /><span>{q.name}</span></label></li>; })}</ul>}
          </fieldset>
        </section>
      </>}
      {wall.suggested.length > 0 && <section><h3>Waiting for you</h3><p>{wall.suggested.length === 1 ? "One change is suggested." : `${wall.suggested.length} changes are suggested.`}</p><div className="row"><button type="button" className="main" onClick={() => { wall.panel = { kind: "suggestions" }; wall.bump(); }}>Look at {wall.suggested.length === 1 ? "it" : "them"}</button></div></section>}
      {!wall.suggested.length && (a.on || a.log.length > 0) && <section><h3>Suggestions</h3><p>Nothing is waiting. <button type="button" className="link" onClick={() => { wall.panel = { kind: "suggestions" }; wall.bump(); }}>See what you answered before</button></p></section>}
      {(a.on || a.log.length > 0) && <section>
        <h3>What they did</h3>
        {a.log.length ? <ol className="log">{a.log.map((e) => <li key={e.n}><span>{e.say}<small>{e.by}, {ago(e.at).replace(/^(Today|Yesterday)/, (s) => s.toLowerCase())}{e.undone ? ", undone" : ""}</small></span>{e.can && <button type="button" className="link" disabled={busy} aria-label={`Undo: ${e.say}`} onClick={() => say(desk.call("undoAgent", e.n))}>Undo</button>}</li>)}</ol> : <p>Nothing yet. Every change is listed here. Changes to files can be undone here, and changes to the wall with Undo on the wall.</p>}
      </section>}
    </>
  );
}
