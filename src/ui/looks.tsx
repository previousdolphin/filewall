// Choosing how FileWall looks: one that comes with it, one of your own, or one that an agent made for you.
import { RuleList } from "./rules.tsx";
import { SETS } from "../../shared/things.ts";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { type Colour, COLOURS, coloursOf, CORE, FONTS, guide, hardToRead, LIMITS, LOOKS, PATTERNS, type Theme, writeTheme } from "../../shared/theme.ts";
import type { Wall } from "../wall.ts";
import { Icon } from "./icons.tsx";
import { looks, type Mode } from "./look.ts";

export const useLooks = () => useSyncExternalStore(looks.subscribe, looks.version);
const NAMES: Record<Colour, string> = { board: "Wall", bar: "Bars", ink: "Text", act: "Buttons", onAct: "Text on buttons", soft: "Quiet text", hair: "Lines", guide: "Guides", lit: "Found", hot: "This match", red: "Warnings", paper: "Title strip", print: "Title", printSoft: "Quiet title", night: "Searching" };
const PATTERN_NAMES = { plain: "Plain", grid: "Grid", dots: "Dots", lines: "Lines", weave: "Weave", checker: "Checker" } as const;

/** The wall as it would look, as small as a stamp. */
function Card({ t, dark }: { t: Theme; dark: boolean }) {
  const c = coloursOf(t, dark), r = Math.min(3, (t.corner ?? 0) / 4), w = Math.min(1.5, (t.line ?? 1) * 0.6);
  const page = (x: number, y: number, on = false) => <g key={`${x} ${y}`}><rect x={x} y={y} width="17" height="22" rx={r / 2} fill={c.paper} stroke={on ? c.act : c.hair} strokeWidth={on ? 1.8 : w} /><rect x={x + 2} y={y + 2} width="9" height="2" fill={c.print} />{[7, 10, 13, 16].map((l, i) => <rect key={l} x={x + 2} y={y + l} width={i === 3 ? 7 : 13} height="1" fill={c.slipOther} />)}</g>;
  const bottom = t.bar === "bottom", top = bottom ? 5 : 16;
  return (
    <svg viewBox="0 0 130 78" aria-hidden="true">
      <rect width="130" height="78" fill={c.board} />
      {t.pattern && t.pattern !== "plain" && <g stroke={c.guide} fill={c.guide} strokeWidth=".5" opacity=".5">{t.pattern === "dots" ? Array.from({ length: 78 }, (_, i) => <circle key={i} cx={5 + (i % 13) * 10} cy={5 + Math.floor(i / 13) * 12} r=".8" stroke="none" />) : t.pattern === "checker" ? Array.from({ length: 22 }, (_, i) => <path key={i} d={`M0 ${i * 3.6 + 1}H130`} strokeDasharray="1.8 1.8" strokeDashoffset={i % 2 ? 1.8 : 0} strokeWidth="1.8" />) : <>{Array.from({ length: 8 }, (_, i) => <path key={`h${i}`} d={t.pattern === "weave" ? `M${i * 20 - 30} 0L${i * 20 + 48} 78` : `M0 ${i * 11 + 4}H130`} />)}{t.pattern !== "lines" && Array.from({ length: 12 }, (_, i) => <path key={`v${i}`} d={t.pattern === "weave" ? `M${i * 16 + 10} 0L${i * 16 - 68} 78` : `M${i * 11 + 4} 0V78`} />)}</>}</g>}
      {[8, 25, 42].map((x) => page(x, top + 4))}{[8, 25].map((x) => page(x, top + 26))}{[74, 91].map((x, i) => page(x, top + 4, i === 1))}{[74, 91, 108].map((x) => page(x, top + 26))}
      <rect y={bottom ? 67 : 0} width="130" height="11" fill={c.bar} /><path d={bottom ? "M0 67H130" : "M0 11H130"} stroke={c.hair} strokeWidth={w} />
      <rect x="6" y={bottom ? 71 : 4} width="20" height="3" fill={c.ink} /><rect x="102" y={bottom ? 69.5 : 2.5} width="21" height="6" rx={r} fill={c.act} />
    </svg>
  );
}

export function LookPanel({ wall }: { wall: Wall }) {
  useLooks();
  const { kept, now, dark } = looks, both = !!(now.light && now.dark), side = both ? (looks.kept.mode === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : looks.kept.mode) : now.dark && !now.light ? "dark" : "light", c = looks.colours, given = now[side] ?? {};
  const set = (k: Colour, v: string | null) => { const next = { ...given }; if (v === null) delete next[k]; else next[k] = v; looks.change({ [side]: next }); };
  const colour = (k: Colour) => <label key={k} className="colour"><Well value={c[k]} set={(v) => set(k, v)} /><span><b>{NAMES[k]}</b><small>{COLOURS[k]}</small></span>{!CORE.includes(k as never) && given[k] && <button type="button" className="link" onClick={(e) => { e.preventDefault(); set(k, null); }}>Automatic</button>}</label>;
  const slide = (k: keyof typeof LIMITS, name: string, was: number, step: number, say: (v: number) => string) => { const v = now[k] ?? was; return <label className="slide-row"><span>{name}</span><input type="range" min={LIMITS[k][0]} max={LIMITS[k][1]} step={step} value={v} onChange={(e) => looks.change({ [k]: Number(e.target.value) })} /><output>{say(v)}</output></label>; };
  const card = (id: string, t: Theme, own = false) => <li key={id}><button type="button" className="look-card" aria-pressed={!looks.trial && kept.from === id} onClick={() => looks.pick(id)}><Card t={t} dark={dark} /><span>{t.name}</span></button>{own && <button type="button" className="x" title={`Throw ${t.name} away`} aria-label={`Throw ${t.name} away`} onClick={() => { looks.drop(id); wall.say(`${t.name} is gone.`, "calm", { label: "Bring it back", run: () => { looks.try(t); looks.keep(); } }); }}><Icon name="close" /></button>}</li>;
  const own = Object.entries(kept.own), hard = hardToRead(now), known = !now.font || Object.hasOwn(FONTS, now.font);
  return (
    <>
      {own.length > 0 && <><h3>Yours</h3><ul className="looks">{own.map(([id, t]) => card(id, t, true))}</ul></>}
      <h3>Setups</h3><p className="fine">Made for one kind of work. Each is a few rules, and all of them can be changed below.</p>
      <ul className="looks">{Object.entries(LOOKS).filter(([, t]) => t.rules).map(([id, t]) => card(id, t))}</ul>
      <h3>Colors and type</h3>
      <ul className="looks">{Object.entries(LOOKS).filter(([, t]) => !t.rules).map(([id, t]) => card(id, t))}</ul>
      <div className="choice" role="group" aria-label="Day or night">{([["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]] as [Mode, string][]).map(([m, name]) => <button key={m} type="button" aria-pressed={kept.mode === m} onClick={() => looks.mode(m)}>{name}</button>)}</div>
      <p className="fine">{both ? "Automatic follows this computer." : `${now.name} looks the same day and night.`}</p>

      <section>
        <h3>Colors{both ? (side === "dark" ? ", dark" : ", light") : ""}</h3>
        {CORE.map(colour)}
        <details><summary>More colors</summary><p className="fine">These follow from the four above, until you pick one yourself.</p>{(Object.keys(COLOURS) as Colour[]).filter((k) => !CORE.includes(k as never)).map(colour)}</details>
        {hard.length > 0 && <p className="wrong" role="status">Some text is hard to read with these colors. <button type="button" className="link" onClick={() => { const fix = (p: Theme["light"]) => p && Object.fromEntries(Object.entries(p).filter(([k]) => ["board", "bar", "guide", "lit", "hot", "night"].includes(k))); looks.change({ ...(now.light ? { light: fix(now.light) } : {}), ...(now.dark ? { dark: fix(now.dark) } : {}) }); }}>Make it readable</button></p>}
      </section>

      <section>
        <h3>Type and shape</h3>
        <label>Typeface<select value={known ? (now.font ?? "archivo") : "other"} onChange={(e) => looks.change({ font: e.target.value === "other" ? "Georgia" : e.target.value })}>{Object.entries(FONTS).map(([k, f]) => <option key={k} value={k}>{f.name}</option>)}<option value="other">Another one on this computer</option></select></label>
        {!known && <label>Its name<input key={kept.from} defaultValue={now.font} spellCheck={false} maxLength={60} onBlur={(e) => { const v = e.target.value.trim(); if (/^[\p{L}\p{N} ._-]{1,60}$/u.test(v)) looks.change({ font: v }); }} /></label>}
        {slide("size", "Text", 13, 0.5, (v) => `${v}`)}{slide("corner", "Corners", 0, 1, (v) => (v ? `${v}` : "square"))}{slide("line", "Lines", 1, 0.5, (v) => (v ? `${v}` : "none"))}{slide("shadow", "Shadows", 0.4, 0.1, (v) => (v ? `${Math.round(v * 100)}%` : "none"))}
        <label>Behind every area<select value={now.set ?? ""} onChange={(e) => looks.change({ set: e.target.value || undefined })}><option value="">Nothing</option>{Object.entries(SETS).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select></label>
        <label>Behind the pages<select value={now.pattern ?? "plain"} onChange={(e) => looks.change({ pattern: e.target.value as Theme["pattern"] })}>{PATTERNS.map((p) => <option key={p} value={p}>{PATTERN_NAMES[p]}</option>)}</select></label>
        <div className="choice" role="group" aria-label="Where the bar is">{(["top", "bottom"] as const).map((b) => <button key={b} type="button" aria-pressed={(now.bar ?? "top") === b} onClick={() => looks.change({ bar: b })}>Bar at the {b}</button>)}</div>
      </section>
      <RuleList now={now} />

      <Code wall={wall} />
    </>
  );
}

/** A browser reports every step of a hand on its colour picker. One a frame is enough. */
function Well({ value, set }: { value: string; set: (v: string) => void }) {
  const wait = useRef(0);
  return <input type="color" value={value} onChange={(e) => { const v = e.target.value; cancelAnimationFrame(wait.current); wait.current = requestAnimationFrame(() => set(v)); }} />;
}

/** Where code goes in: written by hand, or by whatever agent someone likes to work with. */
function Code({ wall }: { wall: Wall }) {
  const [text, setText] = useState(""), [wrong, setWrong] = useState(""), wait = useRef(0), file = useRef<HTMLInputElement>(null), now = looks.now, notes = looks.trial && !looks.trial.by ? looks.trial.notes : [];
  useEffect(() => () => clearTimeout(wait.current), []);
  const wear = (v: string) => { setWrong(""); if (!v.trim()) { if (looks.trial && !looks.trial.by) looks.undo(); return; } try { const r = looks.try(v); if (!r.ok) setWrong(r.notes[0]!); } catch (e) { setWrong(e instanceof Error ? e.message : String(e)); } };
  const copy = (what: string, said: string) => void navigator.clipboard.writeText(what).then(() => wall.say(said), () => wall.say("The browser didn't allow copying.", "warn"));
  const save = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([writeTheme(now)], { type: "application/json" })); a.download = `${now.name.replace(/[^\p{L}\p{N} -]/gu, "") || "Look"}.filewall-look.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  return (
    <section>
      <h3>Let your agent do it</h3>
      <p>{window.wallDesktop ? "An agent that is connected to FileWall can put a look on the wall itself. With any other, copy the instructions, tell it what you like, and paste what it gives you here." : "Copy the instructions, give them to Claude, ChatGPT or whoever you work with, say what you like, and paste what you get here."}</p>
      <div className="row"><button type="button" className="main" onClick={() => copy(`${guide()}\n\nThe look that is on now:\n${writeTheme(now)}\nPlease make me a look that is: `, "Copied. Paste it to your agent and say what you want.")}>Copy the instructions</button></div>
      <label>A look, or CSS<textarea value={text} spellCheck={false} autoCapitalize="off" placeholder={'{ "name": "Harbour", "light": { "board": "#d5dde0" … } }'} onChange={(e) => { const v = e.target.value; setText(v); clearTimeout(wait.current); wait.current = window.setTimeout(() => wear(v), 350); }} /></label>
      {wrong && <p className="wrong" role="alert">{wrong}</p>}
      {!wrong && notes.length > 0 && <ul className="notes">{notes.slice(0, 8).map((n) => <li key={n}>{n}</li>)}</ul>}
      <div className="row"><button type="button" onClick={() => setText(writeTheme(now))}>Show this look as code</button><button type="button" onClick={save}>Save it as a file</button><button type="button" onClick={() => file.current?.click()}>Open a file</button></div>
      <input ref={file} type="file" accept=".json,.css,application/json,text/css" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void f.text().then((v) => { setText(v); wear(v); }); }} />
      <p className="fine">Nothing in a look can run, load anything or touch your files. If one ever gets in your way, {/Mac/.test(navigator.platform) ? "⇧⌘L" : "Ctrl+Shift+L"} brings back the one FileWall came with.</p>
    </section>
  );
}

// ── Keep it? ────────────────────────────────────────────────────────────────

/** Whether the browser can put it above everything, dialogs too. Safari 16 can't, and shows it in its place. */
const LAYER = "popover" in HTMLElement.prototype;
/** Stands outside the wall, in a room of its own, so that no look can hide it or change it. */
export function Trying(): void {
  const host = document.createElement("div"), room = host.attachShadow({ mode: "closed" }), sheet = document.createElement("style"), box = document.createElement("div");
  host.dataset.ui = ""; host.hidden = true; if (LAYER) host.popover = "manual";
  sheet.textContent = `:host { all: initial !important; position: fixed !important; inset: auto auto max(72px, calc(env(safe-area-inset-bottom) + 72px)) var(--mid, 50%) !important; translate: -50% 0 !important; z-index: 2147483647 !important; font: 14px/1.4 system-ui, sans-serif !important; } :host([hidden]) { display: none !important; }
  div { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px 10px; box-sizing: border-box; max-width: calc(100vw - 24px); width: max-content; padding: 10px 12px 10px 16px; color: #fff; background: #111; border: 1px solid #fff; box-shadow: 0 8px 30px rgb(0 0 0 / .4); }
  p { margin: 0; flex: 1 1 auto; max-width: 44ch; overflow-wrap: anywhere; } pre { order: 1; flex: 1 0 100%; box-sizing: border-box; margin: 2px 0 0; padding: 8px 10px; max-width: min(640px, calc(100vw - 52px)); max-height: min(38vh, 320px); overflow: auto; font: 12.5px/1.5 ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; background: #000; border: 1px solid #666; } pre:focus-visible { outline: 2px solid #ffdc3d; } .in { color: #9be59b; } .out { color: #ffb3a8; } button { font: inherit; font-weight: 600; height: 36px; padding: 0 16px; border: 1px solid #fff; border-radius: 0; color: #fff; background: #111; cursor: pointer; } button.main { color: #111; background: #fff; } button:hover { text-decoration: underline; } button:focus-visible { outline: 2px solid #ffdc3d; outline-offset: 2px; } @media (pointer: coarse) { button { height: 44px; } }`;
  room.append(sheet, box); document.body.append(host);
  createRoot(box).render(<Ask host={host} />);
  // What an agent sends arrives here, whatever is open.
  const desk = window.wallDesktop;
  desk?.on((e) => {
    if (e.type !== "ask") return;
    const answer = (value: unknown) => void desk.call("answered", e.ask, value);
    if (e.what === "look" && typeof e.data !== "string") answer({ how: guide(), now: JSON.parse(writeTheme(looks.now)), dark: looks.dark });
    else if (e.what === "look") { try { answer(looks.try(e.data as string, e.by)); } catch (x) { answer({ ok: false, notes: [x instanceof Error ? x.message : String(x)] }); } }
    else if (e.what === "allow") { asked.list = [...asked.list, { ask: e.ask, by: e.by, ...(e.data as { title: string; lines: string[]; id?: string }), answer: (yes) => { asked.drop(e.ask); answer(yes); } }]; asked.tell(); }
    else if (e.what === "never mind") asked.drop(e.ask);
  });
}
interface May { ask: number; by: string; title: string; lines: string[]; /** It is kept, so it can also be answered later. */ id?: string; answer: (yes: boolean | null) => void }
/** What agents are waiting to be allowed. */
const asked = { list: [] as May[], fns: new Set<() => void>(), tell() { for (const f of asked.fns) f(); }, drop(n: number) { asked.list = asked.list.filter((a) => a.ask !== n); asked.tell(); }, hear: (f: () => void) => { asked.fns.add(f); return () => { asked.fns.delete(f); }; } };
function Ask({ host }: { host: HTMLElement }) {
  useLooks();
  const may = useSyncExternalStore(asked.hear, () => asked.list)[0], t = looks.trial, up = !!(t || may);
  useEffect(() => { if (!up) { if (LAYER && !host.hidden) host.hidePopover(); host.hidden = true; return; } if (!host.isConnected) document.body.append(host); const side = document.querySelector(".panel")?.getBoundingClientRect(), free = side && side.left > 420 ? side.left : innerWidth; host.style.setProperty("--mid", `${free / 2}px`); host.hidden = false; if (LAYER && !host.matches(":popover-open")) host.showPopover(); }, [up, host]);
  if (may) return <><p role="alert"><b>{may.by}</b> wants to {may.title}.</p>{may.lines.length > 0 && <pre tabIndex={0}>{may.lines.map((l, i) => <span key={i} className={l.startsWith("+ ") ? "in" : l.startsWith("- ") ? "out" : ""}>{l}{"\n"}</span>)}</pre>}<button type="button" className="main" onClick={() => may.answer(true)}>Allow</button><button type="button" onClick={() => may.answer(false)}>Don’t allow</button>{may.id && <button type="button" onClick={() => may.answer(null)}>Later</button>}</>;
  if (!t) return null;
  return <><p role="status">{t.by ? `${t.by} made this look for you: ${t.theme.name}.` : `Trying ${t.theme.name}.`}</p><button type="button" className="main" onClick={() => looks.keep()}>Keep it</button><button type="button" onClick={() => looks.undo()}>Undo</button></>;
}
