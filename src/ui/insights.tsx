// What is on this wall, at a glance. Everything here can be clicked, and then the wall shows which documents are meant.
import { useEffect, useMemo, useState } from "react";
import { bytes, type Insight, insights } from "../../shared/insights.ts";
import { titleOf } from "../../shared/paths.ts";
import { type Sort, SORTS, sortOf } from "../view.ts";
import { useWall, type Wall } from "../wall.ts";

export function InsightsPanel({ wall }: { wall: Wall }) {
  useWall(wall);
  const [same, setSame] = useState<string[][] | null>(null), [words, setWords] = useState<{ word: string; docs: number }[]>([]), [all, setAll] = useState(false), n = wall.docs.size, on = wall.spot?.name;
  useEffect(() => { let here = true; void wall.same().then((s) => { if (here) setSame(s); }); void wall.store.themes?.().then((w) => { if (here) setWords(w); }, () => {}); return () => { here = false; }; }, [wall, n]);
  const seen = useMemo(() => {
    const docs = [...wall.docs.values()], kinds = new Map<Sort, string[]>(), years = new Map<number, string[]>();
    for (const d of docs) { const s = sortOf(d.path); kinds.set(s, [...(kinds.get(s) ?? []), d.id]); if (d.at > 0) { const y = new Date(d.at).getFullYear(); years.set(y, [...(years.get(y) ?? []), d.id]); } }
    return { size: docs.reduce((t, d) => t + d.size, 0), folders: new Set(docs.map((d) => `${d.part}/${d.path.slice(0, d.path.lastIndexOf("/") + 1)}`)).size, kinds: [...kinds].sort((a, b) => b[1].length - a[1].length), years: [...years].sort((a, b) => a[0] - b[0]).slice(-14), told: insights(docs, same ?? []) };
  }, [wall, n, same]); // eslint-disable-line
  const most = Math.max(1, ...seen.years.map((y) => y[1].length)), show = (name: string, ids: string[]) => wall.shine(on === name ? null : { name, ids: new Set(ids) }), now = seen.told.find((i) => i.title === on);
  if (!n) return <p>Nothing hangs here yet. Add files or a storage, and this will tell you about them.</p>;
  return (
    <>
      <p>{n.toLocaleString()} {n === 1 ? "document" : "documents"} in {seen.folders.toLocaleString()} {seen.folders === 1 ? "folder" : "folders"}, {bytes(seen.size)}. Pick anything below, and the wall shows you where it is.</p>
      {wall.spot && <div className="spot"><p role="status"><b>{wall.spot.name}</b>: {wall.spot.ids.size.toLocaleString()} lit up</p><div className="row">
        <button type="button" className="main" onClick={() => wall.gather()}>Bring them together</button><button type="button" onClick={() => { wall.sel = new Set(wall.spot!.ids); wall.shine(null); }}>Select them</button><button type="button" onClick={() => wall.shine(null)}>Done</button>
      </div></div>}

      {seen.told.length > 0 && <section>
        <h3>Worth a look</h3>
        <ul className="told">{seen.told.map((i) => <li key={i.id}><button type="button" aria-pressed={on === i.title} onClick={() => { setAll(false); show(i.title, i.ids); }}><b>{i.title}</b><span>{i.about}</span></button>{now === i && i.sets && <Sets wall={wall} i={i} all={all} more={() => setAll(true)} />}</li>)}</ul>
        {same === null && <p className="fine" role="status">Still comparing files, to find copies.</p>}
      </section>}

      <section>
        <h3>What they are</h3>
        <ul className="bars">{seen.kinds.map(([k, ids]) => <li key={k}><button type="button" aria-pressed={on === SORTS[k]} onClick={() => show(SORTS[k], ids)}><span>{SORTS[k]}</span><i style={{ width: `${(ids.length / seen.kinds[0]![1].length) * 100}%` }} /><b>{ids.length.toLocaleString()}</b></button></li>)}</ul>
      </section>

      {seen.years.length > 1 && <section>
        <h3>When they were last changed</h3>
        <ul className="years">{seen.years.map(([y, ids]) => <li key={y}><button type="button" aria-pressed={on === `From ${y}`} aria-label={`${y}: ${ids.length.toLocaleString()}`} title={`${y}: ${ids.length.toLocaleString()}`} onClick={() => show(`From ${y}`, ids)}><i style={{ height: `${Math.max(4, (ids.length / most) * 100)}%` }} /><span>{seen.years.length > 7 ? `’${String(y).slice(2)}` : y}</span></button></li>)}</ul>
      </section>}

      {words.length > 0 && <section>
        <h3>Words that run through them</h3>
        <ul className="themes">{words.map((w) => <li key={w.word}><button type="button" title={`In ${w.docs} documents`} onClick={() => wall.findFor(w.word)}>{w.word}</button></li>)}</ul>
      </section>}
      <p className="fine">Worked out on your own {wall.store.kind === "desktop" ? "computer" : "wall"}. Nothing is sent anywhere, and nothing is changed.</p>
    </>
  );
}

/** Which documents belong together. Going to one of them shows it on the wall. */
function Sets({ wall, i, all, more }: { wall: Wall; i: Insight; all: boolean; more: () => void }) {
  const sets = all ? i.sets! : i.sets!.slice(0, 6);
  return <><ol className="sets">{sets.map((s) => <li key={s[0]}>{s.slice(0, 8).map((id) => { const d = wall.docs.get(id); return d && <button key={id} type="button" title={d.path} onClick={() => wall.goTo(id)}><span>{titleOf(d.path)}</span><small>{d.path.includes("/") ? d.path.split("/").at(-2) : ""}{d.at ? ` ${new Date(d.at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}` : ""}</small></button>; })}</li>)}</ol>{sets.length < i.sets!.length && <button type="button" className="link" onClick={more}>Show all {i.sets!.length.toLocaleString()}</button>}</>;
}
