// Changes that wait for a yes or a no. Each shows what would go and what would come, worked out from the file as it is now.
import { useEffect, useState } from "react";
import type { Listed, Shown } from "../../shared/proposals.ts";
import type { DesktopStore } from "../stores/desktop.ts";
import type { Wall } from "../wall.ts";
import { ago } from "./when.ts";

type Whole = { say: string; by: string; device: string; at: number; ops: Shown[] };
const upper = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s), low = (s: string) => s.replace(/^(Today|Yesterday)/, (d) => d.toLowerCase());
const fits = (o: Shown) => o.state === "ready" || o.state === "changed" || o.state === "already";
const wrong = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function SuggestionsPanel({ wall }: { wall: Wall }) {
  const list = wall.suggested, late = wall.late > 0 && <p className="fine" role="status">{wall.late === 1 ? "One more is" : `${wall.late} more are`} still on the way from iCloud.</p>, desk = (wall.store as DesktopStore).bridge, [busy, setBusy] = useState(false);
  const all = async () => {
    setBusy(true);
    let left = 0;
    for (const l of [...list].reverse()) await desk.call("answerSuggestion", l.id, true, undefined, true).then((t) => { if (t) left++; }, () => { left++; });
    setBusy(false);
    wall.say(left ? `Done. ${left === 1 ? "One suggestion no longer fits" : `${left} suggestions no longer fit`} and ${left === 1 ? "stays" : "stay"} in the list.` : "Done. All of them are in.");
  };
  if (!list.length) return <>{late || <p>Nothing is waiting. When an agent wants to change a file and you don’t answer right away, you find it here. Nothing happens to the file until you accept.</p>}<Answered wall={wall} /></>;
  return (
    <>
      <p>Nothing here has happened yet. The files change when you accept, and you can take that back.</p>
      {list.length > 1 && <div className="row"><button type="button" disabled={busy} onClick={() => void all()}>Accept everything that fits</button></div>}
      {list.map((l, i) => <Offer key={l.id} wall={wall} l={l} first={i < 6} />)}
      {late}
      <Answered wall={wall} />
    </>
  );
}

/** What was suggested before, with the answer it got. A suggestion that was turned down stays in here, with what it would have changed. */
function useAnswered(wall: Wall, doc?: string): Listed[] {
  const desk = wall.store.kind === "desktop" ? (wall.store as DesktopStore).bridge : null, [list, setList] = useState<Listed[]>([]);
  useEffect(() => { let on = true; desk?.call("answeredSuggestions", doc).then((v) => { if (on) setList(v as Listed[]); }, () => {}); return () => { on = false; }; }, [desk, doc, wall.suggested]);
  return list;
}
function Answered({ wall }: { wall: Wall }) {
  const list = useAnswered(wall), [most, setMost] = useState(0);
  if (!list.length) return null;
  return (
    <section className="answered" aria-label="Answered before">
      <h3>Answered before</h3>
      {!most ? <button type="button" className="link" onClick={() => setMost(20)}>Show {list.length === 1 ? "it" : `all ${list.length.toLocaleString()}`}</button> : <Past wall={wall} list={list.slice(0, most)} />}
      {most > 0 && list.length > most && <button type="button" className="link" onClick={() => setMost(most + 50)}>Show older ones</button>}
    </section>
  );
}
/** The same for one document, under its earlier versions. */
export function AnsweredFor({ wall, id }: { wall: Wall; id: string }) {
  const list = useAnswered(wall, id);
  return list.length ? <section className="answered" aria-label="Suggestions for this document"><h3>Suggestions</h3><Past wall={wall} list={list.slice(0, 50)} /></section> : null;
}
/** What became of it. A suggestion can have several parts, and something that was accepted can have been taken back since. */
const answerOf = ({ yes, no, undone }: Listed) => {
  const all = yes + no + undone, was = yes + undone;
  if (!was) return "Turned down";
  if (!undone) return no ? `${yes} of ${all} accepted` : "Accepted";
  return `${no ? `${was} of ${all} accepted` : "Accepted"}, then ${yes ? `${undone} ` : ""}taken back`;
};
const partOf = (o: Shown) => (o.state === "no" ? ", turned down" : o.state === "undone" ? ", accepted and then taken back" : o.state === "yes" ? ", accepted" : "");
function Past({ wall, list }: { wall: Wall; list: Listed[] }) { return <ul className="past">{list.map((l) => <Settled key={l.id} wall={wall} l={l} />)}</ul>; }
function Settled({ wall, l }: { wall: Wall; l: Listed }) {
  const [w, setW] = useState<Whole | null>(null), [open, setOpen] = useState(false);
  useEffect(() => { if (open && !w) (wall.store as DesktopStore).bridge.call("suggestion", l.id).then((v) => setW(v as Whole), (e) => { setOpen(false); wall.say(wrong(e), "warn"); }); }, [open, w, wall, l.id]);
  return (
    <li>
      <b>{upper(l.say)}</b>
      <p className="by">From {l.by}, {low(ago(l.at))}. <span className={l.no && !l.yes && !l.undone ? "no" : ""}>{answerOf(l)}</span>{l.last ? ` ${low(ago(l.last.at))}${l.last.device ? ` on ${l.last.device}` : ""}` : ""}.</p>
      <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide it" : "Show what was suggested"}</button>
      {open && w?.ops.map((o) => <div key={o.n}>{w.ops.length > 1 && <b>{o.title}{+!!l.yes + +!!l.no + +!!l.undone > 1 ? partOf(o) : ""}</b>}<pre className="diff" tabIndex={0}>{o.lines.slice(0, 300).map((s, i) => <span key={i} className={s.startsWith("+ ") ? "in" : s.startsWith("- ") ? "out" : ""}>{s}</span>)}</pre></div>)}
    </li>
  );
}

function Offer({ wall, l, first }: { wall: Wall; l: Listed; first: boolean }) {
  const desk = (wall.store as DesktopStore).bridge, [w, setW] = useState<Whole | null>(null), [open, setOpen] = useState(first), [busy, setBusy] = useState(false), [not, setNot] = useState<Set<number>>(new Set());
  // What the file holds now decides whether it still fits, so this looks again whenever one of them is saved.
  const stamps = l.docs.slice(0, 200).map((id) => { const d = wall.docs.get(id); return d ? d.stamp + d.path : ""; }).join("|");
  useEffect(() => { if (!open) return; let on = true; desk.call("suggestion", l.id).then((v) => { if (on) setW(v as Whole); }, () => {}); return () => { on = false; }; }, [desk, l.id, l.open, open, stamps]);
  const answer = (yes: boolean, which?: number[]) => { setBusy(true); void desk.call("answerSuggestion", l.id, yes, which).then((t) => { if (t) wall.say(String(t)); }, (e) => wall.say(wrong(e), "warn")).finally(() => setBusy(false)); };
  const show = (id: string) => { try { wall.forAgent("show", id); } catch (e) { wall.say(wrong(e), "warn"); } };
  const waiting = w?.ops.filter((o) => fits(o) || o.state === "misfit") ?? [], good = waiting.filter(fits), pick = good.filter((o) => !not.has(o.n)), many = waiting.length > 1, one = l.docs.length === 1 && l.parts === 1 && wall.docs.has(l.docs[0]!) ? l.docs[0]! : "";
  return (
    <section className="offer" aria-label={upper(l.say)}>
      <h3>{one ? <button type="button" className="link" title="Show it on the wall" onClick={() => show(one)}>{upper(l.say)}</button> : upper(l.say)}</h3>
      <p className="by">{l.by}{w?.device ? ` on ${w.device}` : ""}, {low(ago(l.at))}</p>
      {!open ? <button type="button" className="link" onClick={() => setOpen(true)}>Show what changes</button> : !w ? <p className="by">Reading the file</p> : (
        <ul className={many ? "parts" : ""}>
          {waiting.map((o) => {
            const moves = o.do === "move", aside = moves && /→ {2}(.*\/)?Set aside\/[^/]*$/.test(o.lines[0] ?? "");
            return (
              <li key={o.n}>
                {many && <input type="checkbox" aria-label={o.title} disabled={busy || !fits(o)} checked={fits(o) && !not.has(o.n)} onChange={() => setNot((s) => { const n = new Set(s); if (!n.delete(o.n)) n.add(o.n); return n; })} />}
                <div>
                  {one ? null : o.doc && wall.docs.has(o.doc) ? <button type="button" className="link" onClick={() => show(o.doc!)}>{o.title}</button> : <b>{o.title}</b>}
                  {moves ? <span className="to">{aside ? "goes to the folder Set aside" : o.lines[0]}</span> : <pre className="diff" tabIndex={0}>{o.lines.slice(0, 300).map((s, i) => <span key={i} className={s.startsWith("+ ") ? "in" : s.startsWith("- ") ? "out" : ""}>{s}</span>)}{o.lines.length > 300 && `and ${(o.lines.length - 300).toLocaleString()} more lines`}</pre>}
                  {o.state === "misfit" ? <p className="note-misfit">{o.why} It can’t go in as it is.</p> : o.state === "changed" && !moves ? <p className="by">{o.unsure ? "The document has changed since. This still fits, but check that it isn’t in there already in other words." : "The document has changed since, and this still fits."}</p> : o.state === "already" ? <p className="by">The document says this already.</p> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="row">
        <button type="button" className="main" disabled={busy || (open && !pick.length)} onClick={() => answer(true, many && pick.length < waiting.length ? pick.map((o) => o.n) : undefined)}>{many && w ? `Accept ${pick.length === waiting.length ? `all ${pick.length}` : pick.length}` : "Accept"}</button>
        <button type="button" disabled={busy} onClick={() => answer(false)}>Turn down</button>
      </div>
    </section>
  );
}
