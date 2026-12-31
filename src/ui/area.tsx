// What stands behind one area of the wall, and the box it can be kept in.
import { boxOf, CLOSED, FINISHES, isShut, isThing, likeOf, partsOf, SETS, THINGS } from "../../shared/things.ts";
import { kindOf, titleOf } from "../../shared/paths.ts";
import { setUrl } from "../pages/things.ts";
import { useWall, type Wall } from "../wall.ts";
import { looks } from "./look.ts";
import { useLooks } from "./looks.tsx";

const byName = (wall: Wall, which: (path: string) => boolean) => [...wall.docs.values()].filter((d) => which(d.path)).sort((a, b) => titleOf(a.path).localeCompare(titleOf(b.path))).slice(0, 400);

export function SetPicker({ now, pick }: { now: string; pick: (set: string) => void }) {
  return <ul className="sets-grid">{Object.entries(SETS).map(([k, s]) => <li key={k}><button type="button" aria-pressed={now === k} onClick={() => pick(k)}><i style={{ backgroundImage: `url(${setUrl(k)})` }} /><span>{s.name}</span></button></li>)}</ul>;
}
/** Which thing stands in place of a page. */
export function ThingPicker({ wall, now, pick, none }: { wall: Wall; now: string; pick: (thing: string) => void; none: string }) {
  const { kind, finish } = partsOf(now), like = likeOf(now), svgs = byName(wall, (p) => /\.svg$/i.test(p));
  return (
    <>
      <div className="chips" role="group" aria-label="Thing"><button type="button" aria-pressed={!now} onClick={() => pick("")}>{none}</button>{Object.entries(THINGS).map(([k, t]) => <button key={k} type="button" title={t.about} aria-pressed={kind === k} onClick={() => pick(k)}>{t.name}</button>)}</div>
      {!!THINGS[kind] && kind !== "box" && <div className="chips" role="group" aria-label="Surface">{["", ...FINISHES].map((f) => <button key={f} type="button" aria-pressed={finish === f} onClick={() => pick(f ? `${kind} ${f}` : kind)}>{f ? f[0]!.toUpperCase() + f.slice(1) : "As usual"}</button>)}</div>}
      {svgs.length > 0 && <label>Or a drawing of your own<select value={like} onChange={(e) => pick(e.target.value ? `like ${e.target.value}` : "")}><option value="">None</option>{svgs.map((d) => <option key={d.id} value={d.id}>{titleOf(d.path)}</option>)}</select></label>}
    </>
  );
}

export function AreaPanel({ wall, id }: { wall: Wall; id: string }) {
  useWall(wall); useLooks();
  const g = wall.groups.get(id), set = g?.set ?? "", box = g?.box ?? "", from = g && !g.gone ? wall.areaOf(id).behind : "", pictures = byName(wall, (p) => kindOf(p) === "image"), ids = g ? wall.own.within(id).map((d) => d.id) : [], kinds = new Set(ids.map((i) => wall.docs.get(i)?.shape ?? "")), one = kinds.size === 1 ? [...kinds][0]! : "", same = isThing(one) ? one : "";
  if (!g || g.gone) return <p>This group isn’t there any more.</p>;
  return (
    <>
      <h3>Behind it</h3>
      <div className="chips" role="group" aria-label="Backdrop"><button type="button" aria-pressed={!set} onClick={() => wall.dress(id, { set: "" })}>{from && from !== "none" ? `As the look: ${SETS[from]?.name}` : "Nothing"}</button>{from && from !== "none" && <button type="button" aria-pressed={set === "none"} onClick={() => wall.dress(id, { set: "none" })}>Nothing</button>}</div>
      <SetPicker now={set} pick={(s) => wall.dress(id, { set: s })} />
      {pictures.length > 0 && <label>Or a picture from this wall, as large as the area<select value={likeOf(set)} onChange={(e) => wall.dress(id, { set: e.target.value ? `like ${e.target.value}` : "" })}><option value="">None</option>{pictures.map((d) => <option key={d.id} value={d.id}>{titleOf(d.path)}</option>)}</select></label>}
      <h3>Each document is</h3>
      <ThingPicker wall={wall} now={same} none={looks.now.shape || looks.now.rules ? "As the look" : "A page"} pick={(t) => wall.shape(ids.map((i) => ({ id: i, shape: t })))} />
      {!isShut(box) && ids.length > 1 && !wall.viewed && <label>Side by side<select value={wall.own.group(id)?.cols.length ?? 1} onChange={(e) => wall.tidy(id, Number(e.target.value))}>{Array.from({ length: Math.min(24, Math.max(ids.length, wall.own.group(id)?.cols.length ?? 1)) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>}
      <h3>Closed, the group is</h3>
      <div className="chips" role="group" aria-label="Closed view">{Object.entries(CLOSED).map(([k, c]) => <button key={k} type="button" title={c.about} aria-pressed={(box ? partsOf(boxOf(box)).kind : wall.closesTo(id)) === k} onClick={() => wall.dress(id, { box: isShut(box) ? k : `${k} open` })}>{c.name}</button>)}</div>
      <div className="row"><button type="button" onClick={() => (isShut(box) ? wall.openBox(id) : wall.dress(id, { box: wall.closesTo(id) }))}>{isShut(box) ? "Open it" : "Close it"}</button></div>
      <p className="fine">The files stay in their folders. What is in a closed group still turns up in Find, and you can drop documents on it.</p>
    </>
  );
}
