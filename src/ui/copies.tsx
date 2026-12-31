// A file that is on this computer and in the cloud is there twice, and each copy is deleted by itself. These lists show
// what is left in only one of the two places, and what can be done about it.
import { useEffect, useRef, useState } from "react";
import { baseOf, dirOf } from "../../shared/paths.ts";
import type { Lone } from "../../shared/copies.ts";
import type { Apart, ApartDesk } from "../stores/store.ts";
import type { Wall } from "../wall.ts";

const SHOWN = 60, files = (n: number) => `${n.toLocaleString()} ${n === 1 ? "file" : "files"}`;
const wrong = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/\.$/, "");

export function Copies({ wall }: { wall: Wall }) {
  const desk = wall.store.apart, [all, setAll] = useState<Apart[]>([]), { at, state } = wall.sync;
  useEffect(() => { let on = true; desk?.list().then((v) => { if (on) setAll(v.filter((p) => p.there.length || p.here.length)); }, () => {}); return () => { on = false; }; }, [desk, at, state, wall.docs.size]);
  if (!desk || !all.length) return null;
  return <>{all.map((p) => <One key={p.part} wall={wall} desk={desk} p={p} named={wall.parts.size > 1} again={async () => { setAll((await desk.list()).filter((q) => q.there.length || q.here.length)); }} />)}</>;
}

function One({ wall, desk, p, named, again }: { wall: Wall; desk: ApartDesk; p: Apart; named: boolean; again: () => Promise<void> }) {
  const [busy, setBusy] = useState(false), [sure, setSure] = useState<"" | "all" | string[]>("");
  // Whoever uses the keyboard goes on where something happened: at the question, or at the head of the list that has changed.
  const there = useRef<HTMLHeadingElement>(null), here = useRef<HTMLHeadingElement>(null), keep = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (sure) keep.current?.focus(); }, [sure]);
  const run = async (head: typeof there, job: () => Promise<string>) => {
    setBusy(true);
    try { const t = await job(); if (t) wall.say(t); } catch (e) { wall.say(`That didn’t work: ${wrong(e)}.`, "warn"); }
    await again().catch(() => {}); setBusy(false);
    requestAnimationFrame(() => { const at = document.activeElement; if (!at || at === document.body || (at as HTMLButtonElement).disabled) (keep.current ?? head.current ?? there.current ?? here.current)?.focus(); });
  };
  const back = (list: Lone[]) => run(there, async () => { const gone = await desk.bringBack(p.part, list.map((d) => d.id)); return gone.length ? `${gone[0]}${gone.length > 1 ? ` and ${gone.length - 1} more aren’t` : " isn’t"} in the cloud any more.` : `${list.length === 1 ? baseOf(list[0]!.path) : files(list.length)} ${list.length === 1 ? "is" : "are"} back on this computer.`; });
  const away = (ids: string[], last: boolean) => run(there, async () => { const left = await desk.deleteThere(p.part, ids, last); setSure(left.length ? left : ""); return left.length === ids.length ? "" : `${files(ids.length - left.length)} deleted in the cloud.`; });
  const up = (list: Lone[]) => run(here, async () => { await desk.sendUp(p.part, list.map((d) => d.id)); return `${list.length === 1 ? `${baseOf(list[0]!.path)} is` : `${files(list.length)} are`} on the way to the cloud again.`; });
  // Only what is still in the list counts, because one of them can have been brought back while the question was open.
  const last = Array.isArray(sure) ? sure.filter((id) => p.there.some((d) => d.id === id)) : [], at = named ? `, from ${p.name}` : "", one = p.there.length === 1;
  return (
    <>
      {p.there.length > 0 && (
        <section className="copies" aria-label={`Not on this computer${at}`}>
          <h3 ref={there} tabIndex={-1}>Not on this computer{at}</h3>
          <p>You deleted {one ? "this one" : "these"} here. The cloud keeps its copy.</p>
          <Names list={p.there} label="Bring back" busy={busy} act={(d) => void back([d])} />
          {last.length > 0 ? (
            <><p role="alert">{last.length === 1 ? `${baseOf(p.there.find((d) => d.id === last[0])!.path)} is nowhere else.` : `${files(last.length)} are nowhere else.`} If you delete {last.length === 1 ? "it" : "them"} in the cloud, the last copy is gone.</p>
              <div className="row"><button ref={keep} type="button" className="main" disabled={busy} onClick={() => { setSure(""); there.current?.focus(); }}>Keep {last.length === 1 ? "it" : "them"}</button><button type="button" disabled={busy} onClick={() => void away(last, true)}>Delete the last {last.length === 1 ? "copy" : "copies"}</button></div></>
          ) : sure === "all" ? (
            <><p>{one ? "It is" : `All ${files(p.there.length)} are`} deleted in the cloud then. If another computer doesn’t have {one ? "it" : "one of them"}, you are asked once more.</p>
              <div className="row"><button ref={keep} type="button" className="main" disabled={busy} onClick={() => { setSure(""); there.current?.focus(); }}>Keep {one ? "it" : "them"}</button><button type="button" disabled={busy} onClick={() => void away(p.there.map((d) => d.id), false)}>Delete in the cloud</button></div></>
          ) : (
            <div className="row">{!one && <button type="button" disabled={busy} onClick={() => void back(p.there)}>Bring all {p.there.length.toLocaleString()} back</button>}<button type="button" disabled={busy} onClick={() => setSure("all")}>Delete in the cloud too</button></div>
          )}
        </section>
      )}
      {p.here.length > 0 && (
        <section className="copies" aria-label={`Not in the cloud${at}`}>
          <h3 ref={here} tabIndex={-1}>Not in the cloud{at}</h3>
          <p>{p.here.length === 1 ? "This one was" : "These were"} deleted there. This computer keeps its copy and doesn’t send it by itself.</p>
          <Names list={p.here} label="Copy to the cloud" busy={busy} act={(d) => void up([d])} />
          {p.here.length > 1 && <div className="row"><button type="button" disabled={busy} onClick={() => void up(p.here)}>Copy all {p.here.length.toLocaleString()} to the cloud</button></div>}
        </section>
      )}
    </>
  );
}

function Names({ list, label, busy, act }: { list: Lone[]; label: string; busy: boolean; act: (d: Lone) => void }) {
  const [most, setMost] = useState(SHOWN), more = list.length - most;
  return (
    <ul className="lone">
      {list.slice(0, most).map((d) => <li key={d.id}><span><b>{baseOf(d.path)}</b>{dirOf(d.path) && <small>{dirOf(d.path)}</small>}</span><button type="button" className="link" disabled={busy} aria-label={`${label}: ${baseOf(d.path)}`} onClick={() => act(d)}>{label}</button></li>)}
      {more > 0 && <li><button type="button" className="link" onClick={() => setMost(most + 500)}>Show {more > 500 ? `500 of ${more.toLocaleString()}` : more} more</button></li>}
    </ul>
  );
}
