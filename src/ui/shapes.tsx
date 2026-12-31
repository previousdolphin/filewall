// The outline of windows: for the ones that are selected, or for all of them at once.
import { useState } from "react";
import { isThing } from "../../shared/things.ts";
import { ThingPicker } from "./area.tsx";
import { outline, SHAPES, wrongShape } from "../../shared/shape.ts";
import { useWall, type Wall } from "../wall.ts";
import { looks } from "./look.ts";
import { useLooks } from "./looks.tsx";

/** What the slider does, for shapes that come in more than one strength. */
const HOW: Record<string, { name: string; lo: number; hi: number; was: number }> = { round: { name: "How round", lo: 2, hi: 50, was: 12 }, torn: { name: "How deep", lo: 1, hi: 20, was: 5 }, stamp: { name: "Holes", lo: 1, hi: 10, was: 3 }, ticket: { name: "Bites", lo: 2, hi: 30, was: 9 }, cut: { name: "How much", lo: 2, hi: 50, was: 14 }, blob: { name: "How uneven", lo: 2, hi: 40, was: 18 }, star: { name: "Points", lo: 4, hi: 24, was: 12 } };

export function ShapePanel({ wall }: { wall: Wall }) {
  useWall(wall); useLooks();
  const ids = [...wall.sel].filter((id) => wall.docs.has(id)), some = ids.length > 0, [own, setOwn] = useState(""), [wrong, setWrong] = useState("");
  const now = some ? ids.map((id) => wall.docs.get(id)!.shape ?? "").reduce((a, b) => (a === b ? a : "?")) : (looks.now.shape ?? ""), kind = now.split(" ")[0]!, how = HOW[kind], n = Number(now.split(" ")[1] ?? how?.was);
  const set = (shape: string) => { if (some) wall.shape(ids.map((id) => ({ id, shape }))); else looks.change({ shape: shape === "plain" ? undefined : shape || undefined }); };
  const card = (id: string, name: string, path: string, on: boolean, go: () => void) => <li key={id}><button type="button" className="shape-card" aria-pressed={on} onClick={go}><svg viewBox="-24 -20 148 174" aria-hidden="true"><path d={path} /></svg><span>{name}</span></button></li>;
  const plain = "M0 0L100 0L100 134L0 134Z", several = ids.length > 1;
  return (
    <>
      <p role="status">{some ? `For ${several ? `the ${ids.length.toLocaleString()} documents you selected` : "the document you selected"}.` : "For every document that has no shape of its own. Select some first to change only those."}</p>
      <ul className="shapes">
        {card("plain", "Plain", plain, some ? now === "plain" || !now : !now, () => set("plain"))}
        {several && card("puzzle", "Puzzle", outline("jigsaw -50 50 50 -50", 408, 548, "a").replace(/-?\d+(\.\d+)?/g, (v) => String(Number(v) / 4.08)), ids.every((id) => wall.docs.get(id)!.shape?.startsWith("jigsaw")), () => { if (!wall.puzzle(ids)) wall.say("None of these touch each other. Group them first, and the pieces will fit."); })}
        {Object.entries(SHAPES).filter(([k]) => !several || k !== "jigsaw").map(([k, s]) => card(k, s.name, outline(k === "torn" ? "torn 7" : k, 408, 548, "a").replace(/-?\d+(\.\d+)?/g, (v) => String(Number(v) / 4.08)), kind === k, () => set(k)))}
      </ul>
      <h3>Or a thing</h3>
      <ThingPicker wall={wall} now={isThing(now) ? now : ""} none="A page" pick={(t) => set(t)} />
      {how && <label className="slide-row"><span>{how.name}</span><input type="range" min={how.lo} max={how.hi} value={n || how.was} onChange={(e) => set([kind, e.target.value, ...now.split(" ").slice(2)].join(" "))} /><output>{n || how.was}</output></label>}
      {some && ids.some((id) => wall.docs.get(id)!.shape) && <div className="row"><button type="button" onClick={() => set("")}>{looks.now.shape ? "Back to the shape all others have" : "Take the shape off"}</button></div>}
      <details>
        <summary>Draw your own</summary>
        <form onSubmit={(e) => { e.preventDefault(); const t = /^\s*m/i.test(own) ? `path ${own.trim()}` : own.trim(), bad = wrongShape(t); setWrong(bad); if (!bad) set(t); }}>
          <label>An outline like in SVG, or a name with numbers<textarea className="short" value={own} spellCheck={false} autoCapitalize="off" placeholder="M0 10 L100 0 L95 100 L5 90 Z" onChange={(e) => setOwn(e.target.value)} /></label>
          {wrong && <p className="wrong" role="alert">{wrong}</p>}
          <div className="row"><button type="submit">Use it</button><button type="button" disabled={!now || now === "?"} onClick={() => { setOwn(now); setWrong(""); }}>Show this one</button></div>
        </form>
        <p className="fine">0 0 is the top left corner of the window and 100 100 the bottom right.</p>
      </details>
      <p className="fine">Only the frame on the wall changes. The file stays as it is, and you see the whole page when you step into it. Undo works too.</p>
    </>
  );
}
