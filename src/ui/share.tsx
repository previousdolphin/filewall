// Shared views: making one out of what is on the wall, and what there is to know about the one that is open.
import { useEffect, useMemo, useState } from "react";
import { dirOf, folderName, titleOf } from "../../shared/paths.ts";
import { holds, SORTS, wrongWhen } from "../../shared/rules.ts";
import type { Doc } from "../../shared/types.ts";
import { addTo, makeView, MOST_LINES } from "../../shared/views.ts";
import type { DesktopStore } from "../stores/desktop.ts";
import { made } from "../made.ts";
import { useWall, type Wall } from "../wall.ts";
import { ago } from "./when.ts";

const some = (n: number, what: string): string => `${n.toLocaleString()} ${what}${n === 1 ? "" : "s"}`;
const bridgeOf = (wall: Wall) => (wall.store.kind === "desktop" ? (wall.store as DesktopStore).bridge : null);
/** What this person is called in the things they share. It is asked for when it is needed, and remembered. */
export async function myName(wall: Wall): Promise<string> { const b = bridgeOf(wall); return b ? String((await b.call("me").catch(() => "")) ?? "") : (localStorage.getItem("wall-me") ?? ""); }
export function callMe(wall: Wall, name: string): void { const b = bridgeOf(wall); if (b) void b.call("callMe", name).catch(() => {}); else try { localStorage.setItem("wall-me", name); } catch { /* private window */ } }

/** The folders a view about these documents could be kept in, the closest one that has them all first. */
function foldersFor(wall: Wall, docs: Doc[]): { part: string; dir: string }[] {
  const many = new Map<string, number>();
  for (const d of docs) many.set(d.part ?? "", (many.get(d.part ?? "") ?? 0) + 1);
  const part = [...many].sort((a, b) => b[1] - a[1])[0]?.[0] ?? [...wall.parts.keys()][0] ?? "", dirs = docs.filter((d) => (d.part ?? "") === part).map((d) => dirOf(d.path).split("/").filter((s) => s)), top = dirs[0] ?? [];
  let n = top.length;
  for (const d of dirs) { let i = 0; while (i < n && d[i] === top[i]) i++; n = i; }
  const out = [top.slice(0, n).join("/")];
  for (let d = out[0]!; d; ) { d = dirOf(d); out.push(d); }
  // And all the others that have files in them, for a view that is meant for somewhere else.
  const all = new Set<string>();
  for (const d of wall.docs.values()) if ((d.part ?? "") === part) for (let q = dirOf(d.path); q && !all.has(q); q = dirOf(q)) all.add(q);
  return [...out, ...[...all].filter((d) => !out.includes(d) && !/\.scriv(\/|$)/i.test(d)).sort().slice(0, 400)].map((dir) => ({ part, dir }));
}

export function SharePanel({ wall }: { wall: Wall }) {
  useWall(wall);
  // Whatever was selected when it was opened. Selecting something else while it is open changes it.
  const sel = wall.chosen().filter((id) => !wall.docs.get(id)?.shut), lit = wall.spot ? [...wall.spot.ids] : wall.find ? [...new Set([...wall.find.on.keys(), ...wall.find.names])] : [];
  const picked = sel.length ? sel : lit.length ? lit : wall.showing(), ids = picked.filter((id) => { const d = wall.docs.get(id); return d && !d.shut && !d.path.toLowerCase().endsWith(".wall"); }), docs = ids.map((id) => wall.docs.get(id)!), from = sel.length ? "you selected" : lit.length ? (wall.spot ? "that are lit up" : "that were found") : "on this wall";
  const views = wall.views(), [into, setInto] = useState(""), [name, setName] = useState(""), [by, setBy] = useState(""), [note, setNote] = useState(""), [names, setNames] = useState(false), [live, setLive] = useState(false), [rule, setRule] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  const places = useMemo(() => foldersFor(wall, docs), [ids.join()]), [spot, setSpot] = useState(-1), at = places[Math.max(0, spot)] ?? { part: "", dir: "" }, called = (p: { part: string; dir: string }) => (p.dir ? p.dir.split("/").map(folderName).join(" / ") : (wall.parts.get(p.part)?.name ?? "This wall"));
  useEffect(() => { void myName(wall).then((n) => setBy((v) => v || n)); }, [wall]);
  const inside = docs.filter((d) => (d.part ?? "") === at.part && (!at.dir || d.path.startsWith(`${at.dir}/`))).length, out = docs.length - inside, bad = live ? wrongWhen(rule) : "", fits = live && !bad ? [...wall.docs.values()].filter((d) => (d.part ?? "") === at.part && !d.shut && holds({ when: rule }, d.path)).length : 0;
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setWrong("");
    try {
      if (into) {
        const v = wall.under.docs.get(into)!, n = await addTo(wall.under.store, v, docs);
        wall.panel = null; wall.sel.clear();
        wall.say(n ? `${some(n, "document")} added to ${titleOf(v.path)}.` : `They are all in ${titleOf(v.path)} already.`, "calm", { label: "Open it", run: () => void wall.openView(into) });
      } else {
        if (by.trim()) callMe(wall, by.trim());
        const laid = live ? { docs: [], groups: [] } : wall.layoutOf(ids), { doc: d, view } = await makeView(wall.under.store, { name, head: { by, note, names, rule: live ? rule : "" }, ...laid, dir: at.dir, part: at.part, docOf: (id) => wall.docs.get(id) });
        made(view);
        await wall.under.arrived(d.id);
        wall.panel = null; wall.sel.clear();
        await wall.openView(d.id);
      }
    } catch (x) { setWrong(x instanceof Error ? x.message : String(x)); }
    setBusy(false); wall.bump();
  };
  return (
    <form className="share" onSubmit={(e) => void go(e)}>
      <p>A view shows documents the way you laid them out. It is a small file in the folder you choose, and everyone who can open that folder can open it.</p>
      {views.length > 0 && !live && <label>Put them in<select value={into} onChange={(e) => setInto(e.target.value)}><option value="">A new view</option>{views.map((v) => <option key={v.id} value={v.id}>{titleOf(v.path)}{dirOf(v.path) ? `, in ${folderName(dirOf(v.path))}` : ""}</option>)}</select></label>}
      {!into && <label>Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Board pack" maxLength={120} required /></label>}
      {!into && <fieldset>
        <legend>What is in it</legend>
        <label className="pick"><input type="radio" name="what" checked={!live} onChange={() => setLive(false)} /><span>{ids.length > MOST_LINES ? `The first ${some(MOST_LINES, "document")} ${from}` : `The ${some(ids.length, "document")} ${from}`}</span></label>
        <label className="pick"><input type="radio" name="what" checked={live} onChange={() => { setLive(true); if (!rule) setRule(at.dir ? `in ${folderName(at.dir)}` : "pdf"); }} /><span>Everything that fits, now and later</span></label>
        {live && <><input aria-label="What has to fit" value={rule} onChange={(e) => setRule(e.target.value)} placeholder="pdf, in Contracts, named 2026" spellCheck={false} autoCapitalize="off" /><p className="fine" role="status">{bad ? `Write ${Object.keys(SORTS).join(", ")}, ends docx, in Folder, or named word, with commas between.` : `${some(fits, "document")} right now.`}</p></>}
      </fieldset>}
      {!into && <>
        <label>Keep it in<select value={Math.max(0, spot)} onChange={(e) => setSpot(Number(e.target.value))}>{places.map((p, i) => <option key={p.dir} value={i}>{called(p)}</option>)}</select></label>
        <label>Your name, for the others<input value={by} onChange={(e) => setBy(e.target.value)} maxLength={60} autoComplete="name" /></label>
        <label>A note about it<textarea className="short" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Optional" /></label>
        <h3>Who sees what</h3>
        <ul className="plain"><li>People see the documents they can open anyway. This changes nobody’s access.</li><li>{live ? "The others are missing for them, without a word about it." : "In place of the others there is an empty outline."}</li><li>Whoever can open the view can read its name, its note, your name, its rule, the names of its groups and how many documents it holds.</li><li>Whoever can change files in {called(at)} can change the view for everyone.</li></ul>
        {!live && out > 0 && <p>{some(out, "document")} of these {out === 1 ? "is" : "are"} outside of {called(at)}, so some people may not see {out === 1 ? "it" : "them"}.</p>}
        {!live && <label className="switch"><input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} />Names on the empty places</label>}
        {names && !live && <p className="fine">Then everyone who can open the view, now or later, can read the names of all its documents.</p>}
      </>}
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
      <button type="submit" className="main" disabled={busy || (!ids.length && !live) || !!bad}>{busy ? "Saving" : into ? "Add them" : "Save the view"}</button>
      {wall.shared && wall.shared.shut > 0 && !live && <p className="fine">{some(wall.shared.shut, "document")} of this view you can’t open, so {wall.shared.shut === 1 ? "it is" : "they are"} left out.</p>}
      {!ids.length && !live && <p className="fine">There is nothing to put in it yet.</p>}
    </form>
  );
}

/** Others have arranged this storage before. One of them can be the person here, on another computer. */
export function PeoplePanel({ wall, part }: { wall: Wall; part: string }) {
  useWall(wall);
  const p = wall.parts.get(part), people = p?.people ?? [], [name, setName] = useState(""), [busy, setBusy] = useState(false), [wrong, setWrong] = useState("");
  useEffect(() => { void myName(wall).then((n) => setName((v) => v || n)); }, [wall]);
  if (!p || !people.length) return <p>That is settled. From now on this wall is yours.</p>;
  const say = async (who: string | null) => {
    setBusy(true); setWrong("");
    if (who === null && name.trim()) callMe(wall, name.trim()); else if (who !== null) { const n = people.find((q) => q.who === who)?.name; if (n && !name.trim()) callMe(wall, n); }
    try { await wall.store.settle?.(part, who); wall.panel = null; wall.say(who === null ? "This wall is yours. What you move here changes nobody else’s." : "This wall follows your other computer now."); } catch (e) { setWrong(e instanceof Error ? e.message : String(e)); }
    setBusy(false); wall.bump();
  };
  return (
    <div className="share">
      <p>{p.name} has been arranged before. If one of these is you on another computer, pick it, and you get the same wall here.</p>
      <ul className="people">{people.map((q) => <li key={q.who}><button type="button" disabled={busy} onClick={() => void say(q.who)}><b>{q.name || `Somebody on ${q.device || "another computer"}`}</b><small>{[q.name && q.device, q.at ? `last moved something ${ago(q.at).replace(/^(Today|Yesterday)/, (w) => w.toLowerCase())}` : ""].filter(Boolean).join(", ")}</small></button></li>)}</ul>
      <h3>I’m new here</h3>
      <p>You start from how {people[0]!.name || "the last person"} left it. After that this wall is your own: everybody arranges theirs, and shares a view when others should see it.</p>
      <label>Your name, for the others<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" placeholder="Optional" /></label>
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
      <button type="button" className="main" disabled={busy} onClick={() => void say(null)}>Start my own wall</button>
      <p className="fine">Nobody checks this. Whoever can write in the folder could say that they are Ann.</p>
    </div>
  );
}

/** The view that is open: who made it, what they say about it, and whether what is done here goes to the others. */
export function SharedPanel({ wall }: { wall: Wall }) {
  useWall(wall);
  const s = wall.shared, v = s?.v, called = s?.name ?? "", [name, setName] = useState(called), [note, setNote] = useState(v?.note ?? ""), [rule, setRule] = useState(v?.rule ?? ""), [sure, setSure] = useState(false);
  useEffect(() => { setNote(v?.note ?? ""); setRule(v?.rule ?? ""); }, [v?.lt]); // eslint-disable-line
  useEffect(() => { setName(called); }, [called]);
  if (!s || !v) return <p>This view isn’t open any more.</p>;
  const n = wall.docs.size, shut = s.shut, here = s.keeping === "here", bad = rule ? wrongWhen(rule) : "", file = wall.under.docs.get(s.file), dir = file ? dirOf(file.path) : "", where = dir ? folderName(dir) : (wall.parts.get(file?.part ?? "")?.name ?? "this wall"), closed = [...wall.docs.values()].filter((d) => d.shut).length;
  const save = (e: React.FormEvent) => { e.preventDefault(); if (bad) return; if (note !== v.note || rule !== v.rule) s.say({ note, rule }); if (name.trim() && name.trim() !== called) wall.under.rename(s.file, name); void wall.shareView(); };
  return (
    <div className="share">
      <p className="lead">{called}</p>
      {v.note && <p className="note">{v.note}</p>}
      <p>{v.by ? `By ${v.by}. ` : ""}{some(n, "document")}{shut ? `, ${shut === n ? "none of which" : `${shut.toLocaleString()} of which`} you can${shut === n ? "" : "’t"} open` : ""}.{v.rule ? ` It fills itself with ${v.rule}.` : ""}</p>
      {closed > 0 && <p className="fine">An empty outline shows where each of those hangs. They may not be shared with you, or they were moved or deleted.{closed === n ? " If you only have a part of the folder on your wall, open the whole folder." : ""}{v.by ? ` ${v.by} may know.` : ""}</p>}
      <p className={`state ${here || !s.free ? "off" : s.keeping === "keeping" ? "busy" : "ok"}`} role="status"><i />{here ? "Only you see what you move here, because you can’t change this file." : !s.free ? (s.changed ? "Only you see what you moved here." : "What you move here is only for you, and only until you quit, unless you save it.") : s.keeping === "keeping" ? "Saving" : "What you move here is saved for everyone who opens this view."}</p>
      <div className="row">
        {s.changed && !here && !s.free && <button type="button" className="main" onClick={() => void wall.shareView()}>Save for everyone</button>}
        {s.changed && !s.free && <button type="button" onClick={() => void s.drop().catch((e) => wall.say(String(e), "warn"))}>Forget my changes</button>}
        <button type="button" onClick={() => wall.copyView()}>Keep a copy of my own</button>
      </div>
      {!here && <details><summary>Change what it says</summary><form onSubmit={save}>
        <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required /></label>
        <label>Note<textarea className="short" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="What this is for, and where to start" /></label>
        <label>Fills itself with<input value={rule} onChange={(e) => setRule(e.target.value)} placeholder="Nothing. For example: pdf, in Contracts" spellCheck={false} autoCapitalize="off" /></label>
        {bad && <p className="wrong" role="alert">{bad}</p>}
        <button type="submit" className="main" disabled={!!bad || (name === called && note === v.note && rule === v.rule)}>Save for everyone</button>
      </form>
      <label className="switch"><input type="checkbox" checked={v.names || sure} onChange={(e) => { if (e.target.checked) setSure(true); else { setSure(false); s.say({ names: false }); void wall.shareView(); } }} />Names on the empty places</label>
      {sure && !v.names && <><p>Then everyone who can open the view can read the names of its {some(n, "document")}, also of those they can’t open. Older versions of the file may keep them after you turn this off.</p><div className="row"><button type="button" onClick={() => { setSure(false); s.say({ names: true }); void wall.shareView(); }}>Write the names in</button><button type="button" onClick={() => setSure(false)}>Leave them out</button></div></>}
      </details>}
      <p className="fine">The view is a file in {where}. Whoever can open it sees the view with its name, its note and the names of its groups. Whoever can change it can change the view for everyone.</p>
      <p className="fine">Taking a document out of a view leaves its file where it is. Renaming one here renames the file.</p>
    </div>
  );
}
