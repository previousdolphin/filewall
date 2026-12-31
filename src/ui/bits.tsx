import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { PAGE_W, ROW, UNIT } from "../../shared/lattice.ts";
import { canEdit, kindOf, onlineOf } from "../../shared/paths.ts";
import type { DesktopStore } from "../stores/desktop.ts";
import { calm } from "../camera.ts";
import type { Wall } from "../wall.ts";
import { Icon } from "./icons.tsx";
import { looks } from "./look.ts";

export const mac = /Mac|iP(hone|ad)/.test(navigator.platform);
const cmd = mac ? "⌘" : "Ctrl+";

// ── Menus ───────────────────────────────────────────────────────────────────

export type Item = { label: string; keys?: string; run: () => void; danger?: boolean; /** One of several, and whether it is the one. */ on?: boolean } | "line" | false | null | undefined;

export function Menu({ x, y, items, close }: { x: number; y: number; items: Item[]; close: () => void }) {
  const box = useRef<HTMLDivElement>(null), [at, setAt] = useState({ x, y });
  useLayoutEffect(() => {
    const el = box.current!, r = el.getBoundingClientRect();
    setAt({ x: Math.max(6, Math.min(x, innerWidth - r.width - 6)), y: Math.max(6, Math.min(y, innerHeight - r.height - 6)) });
    const back = document.activeElement as HTMLElement | null;
    el.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => { if (!el.contains(e.target as Node)) close(); };
    addEventListener("pointerdown", away, true); addEventListener("blur", close);
    return () => { removeEventListener("pointerdown", away, true); removeEventListener("blur", close); if (back?.isConnected) back.focus({ preventScroll: true }); };
  }, []); // eslint-disable-line
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close(); return; }
    const all = [...box.current!.querySelectorAll<HTMLElement>("button")], i = all.indexOf(document.activeElement as HTMLElement), by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by) { e.preventDefault(); all[(i + by + all.length) % all.length]?.focus(); }
  };
  const list = items.filter((i) => !!i).filter((it, i, all) => it !== "line" || (i > 0 && i < all.length - 1 && all[i - 1] !== "line"));
  return (
    <div ref={box} className="menu" role="menu" data-ui style={{ left: at.x, top: at.y }} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
      {list.map((it, i) => (it === "line" ? <hr key={i} /> : <button key={i} type="button" role={it.on === undefined ? "menuitem" : "menuitemradio"} aria-checked={it.on} className={it.danger ? "danger" : it.on === undefined ? undefined : `pick-one${it.on ? " on" : ""}`} onClick={() => { close(); it.run(); }}>{it.on !== undefined && <Icon name="check" />}<span>{it.label}</span>{it.keys && <kbd>{it.keys}</kbd>}</button>))}
    </div>
  );
}

export function WallMenu({ wall, add }: { wall: Wall; add: () => void }) {
  const m = wall.menu;
  if (!m) return null;
  const { ids } = m, one = ids.length === 1 ? wall.docs.get(ids[0]!) : undefined, all = ids.map((i) => wall.docs.get(i)!).filter(Boolean), folded = !all.every((d) => d.fit), min = all.every((d) => d.min), desk = wall.store.kind === "desktop" ? (wall.store as DesktopStore).bridge : null;
  const group = m.group ? wall.l.group(m.group) : null, many = all.some((d) => wall.pagesOf(d.id) > 1);
  const grouped = group ? group.cols.flatMap((c) => c.ids) : [], rec = m.group ? wall.groups.get(m.group) : undefined, out = grouped.filter((id) => wall.pagesOf(id) > 1).every((id) => wall.docs.get(id)?.fit);
  const items: Item[] = group ? [
    !!group.box && { label: "Open it", run: () => wall.openBox(group.id) },
    { label: "Zoom to this group", run: () => wall.zoomTo(wall.l.frame(group)) },
    !wall.viewed && { label: group.name ? "Rename" : "Name this group", run: () => { wall.renaming = `g:${group.id}`; wall.bump(); } },
    !wall.viewed && !group.box && { label: "Tidy up", run: () => wall.tidy(group.id) },
    !wall.viewed && !group.box && { label: ({ spines: "Close to its spines", deck: "Stack into a deck", box: "Close into a box" })[wall.closesTo(group.id)] ?? "Close it", run: () => wall.dress(group.id, { box: wall.closesTo(group.id) }) },
    !wall.viewed && !!rec?.box && { label: "Always open", run: () => wall.dress(group.id, { box: "" }) },
    !wall.viewed && { label: "Backdrop and closed view", run: () => { wall.panel = { kind: "area", id: group.id }; wall.bump(); } },
    grouped.some((id) => wall.pagesOf(id) > 1) && { label: out ? "Fold them all to one page" : "Unfold every page in it", run: () => wall.unfold(grouped, !out) },
    { label: "Select its documents", run: () => { wall.sel = new Set(group.cols.flatMap((c) => c.ids)); wall.bump(); } },
  ] : ids.length ? [
    one && !one.shut && { label: kindOf(one.path) === "view" ? "Open this view" : canEdit(one.path) ? "Write in it" : "Look at it", keys: "Enter", run: () => wall.openDoc(one.id, wall.firstOf(one.id), null) },
    one && !one.shut && { label: opens(wall, one), run: () => void wall.outside(one.id) },
    one && !one.shut && desk && (wall.parts.get(one.part ?? "")?.kind ?? "folder") === "folder" && { label: mac ? "Show in Finder" : "Show in its folder", run: () => void desk.call("showInFolder", one.id) },
    "line",
    !min && many && { label: folded ? "Unfold every page" : "Fold to one page", keys: "U", run: () => wall.unfold(ids, folded) },
    { label: min ? "Bring back" : "Minimize", keys: "M", run: () => wall.minimize(ids, !min) },
    !wall.viewed && { label: ids.length > 1 ? "Group these" : "Start a group", keys: `${cmd}G`, run: () => wall.group(ids) },
    wall.listing && one && { label: "Show it on the wall", run: () => wall.goTo(one.id) },
    { label: "Shape", run: () => { wall.sel = new Set(ids); wall.panel = { kind: "shape" }; wall.bump(); } },
    one && !one.shut && { label: "Rename", keys: "F2", run: () => { wall.renaming = one.id; wall.bump(); } },
    one && !one.shut && { label: "Earlier versions", run: () => { wall.panel = { kind: "versions", id: one.id }; wall.bump(); } },
    { label: wall.shared ? "Put in another view" : "Share as a view", run: () => { wall.sel = new Set(ids); wall.panel = { kind: "share" }; wall.bump(); } },
    "line",
    wall.shared ? { label: ids.length > 1 ? `Take ${ids.length} out of this view` : "Take out of this view", keys: mac ? "⌫" : "Del", run: () => void wall.remove(ids) } : { label: ids.length > 1 ? `Move ${ids.length} to the trash` : "Move to the trash", keys: mac ? "⌫" : "Del", danger: true, run: () => void wall.remove(ids) },
  ] : [
    { label: "New document", keys: "N", run: () => void wall.newDocument() },
    { label: "Add files", run: add },
    "line",
    { label: "What’s here", run: () => { wall.panel = { kind: "insights" }; wall.bump(); } },
    { label: "See the whole wall", keys: "0", run: () => wall.whole() },
    { label: "Zoom to an area", keys: "Z, then drag", run: () => { wall.areaMode = true; wall.bump(); } },
    { label: "Share a view", run: () => { wall.panel = { kind: "share" }; wall.bump(); } },
    { label: "Look", run: () => { wall.panel = { kind: "look" }; wall.bump(); } },
    { label: "Shape", run: () => { wall.panel = { kind: "shape" }; wall.bump(); } },
    !!desk && { label: "Agents", run: () => { wall.panel = { kind: "agents" }; wall.bump(); } },
    { label: "Select everything", keys: `${cmd}A`, run: () => wall.selectAll() },
    "line",
    { label: "Undo move", keys: `${cmd}Z`, run: wall.undo },
    { label: "Redo move", keys: mac ? "⇧⌘Z" : "Ctrl+Y", run: wall.redo },
  ];
  return <Menu key={`${m.x},${m.y}`} x={m.x} y={m.y} items={items} close={() => { wall.menu = null; wall.bump(); }} />;
}

/** What opening a document somewhere else is called. */
export const opens = (wall: Wall, d: { path: string }): string => (onlineOf(d.path) ? "Open in the browser" : wall.store.kind === "desktop" ? "Open in its usual app" : "Download");

// ── Messages ────────────────────────────────────────────────────────────────

export function Notices({ wall }: { wall: Wall }) {
  return (
    <div className="notices" role="status" data-ui>
      {wall.notices.map((n) => (
        <div key={n.id} className={n.tone}>
          <p>{n.text}</p>
          {n.act && <button type="button" className="plain" onClick={() => { wall.unsay(n.id); n.act!.run(); }}>{n.act.label}</button>}
          <button type="button" className="x" aria-label="Dismiss" onClick={() => wall.unsay(n.id)}><Icon name="close" /></button>
        </div>
      ))}
    </div>
  );
}

// ── Minimap ─────────────────────────────────────────────────────────────────

/** Only there when part of the wall is out of sight. */
export function Minimap({ wall }: { wall: Wall }) {
  const canvas = useRef<HTMLCanvasElement>(null), [on, setOn] = useState(false), map = useRef({ x: 0, y: 0, k: 1 });
  useEffect(() => {
    // The wall itself is painted once and kept. Only the frame that shows where you are is new each time.
    const back = document.createElement("canvas");
    let painted = "";
    const draw = () => {
      const c = canvas.current, s = wall.camera.seen(), b = wall.l.bounds;
      const inside = wall.docs.size > 1 && !(s.x <= b.x && s.y <= b.y && s.x + s.w >= b.x + b.w && s.y + s.h >= b.y + b.h);
      setOn(inside);
      if (!c || !inside) return;
      const W = 176, H = Math.max(56, Math.min(132, (W * b.h) / b.w)), d = devicePixelRatio || 1, k = Math.min((W - 12) / b.w, (H - 12) / b.h), ox = (W - b.w * k) / 2 - b.x * k, oy = (H - b.h * k) / 2 - b.y * k;
      map.current = { x: ox, y: oy, k };
      const css = getComputedStyle(c), v = (n: string) => css.getPropertyValue(n), state = `${wall.view.by} ${wall.view.only} ${wall.l.rev} ${wall.find?.q ?? ""} ${wall.find?.docs ?? ""} ${wall.find?.names.size ?? ""} ${wall.sel.size} ${wall.sel.values().next().value ?? ""} ${d} ${looks.rev}`;
      if (painted !== state) {
        painted = state;
        for (const q of [c, back]) { q.width = Math.round(W * d); q.height = Math.round(H * d); }
        c.style.width = `${W}px`; c.style.height = `${H}px`;
        const g = back.getContext("2d")!, box = (id: string, fill: string) => { const r = wall.l.rect(id); if (!r) return; g.fillStyle = fill; g.fillRect(ox + r.x * k, oy + r.y * k, Math.max(1.6, r.w * k - 0.7), Math.max(1.6, r.h * k - 0.7)); };
        g.setTransform(d, 0, 0, d, 0, 0);
        g.fillStyle = v("--chip"); g.globalAlpha = wall.find ? 0.35 : 1;
        const few = wall.docs.size < 1500;
        for (const q of wall.l.bodies) { const x = ox + q.x * UNIT * k, y = oy + q.y * ROW * k; if (q.box) g.fillRect(x, y, PAGE_W * k - 0.7, ROW * 4 * k - 0.7); q.cols.forEach((col) => { if (few) for (const id of col.ids) { const z = q.slots.get(id)!; g.fillRect(x + col.x * PAGE_W * k, y + z.y * ROW * k, Math.max(1, z.wide * PAGE_W * k - 0.7), Math.max(1, z.rows * ROW * k - 0.7)); } else g.fillRect(x + col.x * PAGE_W * k, y, Math.max(0.6, col.wide * PAGE_W * k), Math.max(0.6, col.rows * ROW * k)); }); }
        g.globalAlpha = 1;
        if (wall.find) for (const id of new Set([...wall.find.on.keys(), ...wall.find.names])) box(id, v("--lit")); else if (wall.sel.size < 2000) for (const id of wall.sel) box(id, v("--blue"));
      }
      const g = c.getContext("2d")!;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.drawImage(back, 0, 0); g.setTransform(d, 0, 0, d, 0, 0);
      g.strokeStyle = v("--act"); g.lineWidth = 1.5;
      const x = Math.max(1, ox + s.x * k), y = Math.max(1, oy + s.y * k);
      g.strokeRect(x, y, Math.max(3, Math.min(W - 1, ox + (s.x + s.w) * k) - x), Math.max(3, Math.min(H - 1, oy + (s.y + s.h) * k) - y));
    };
    let queued = 0;
    const soon = () => { queued ||= requestAnimationFrame(() => { queued = 0; draw(); }); };
    soon();
    const a = wall.camera.on(soon), b = wall.subscribe(soon), l = looks.subscribe(soon);
    return () => { a(); b(); l(); cancelAnimationFrame(queued); };
  }, [wall, on]);
  const go = (e: React.PointerEvent) => {
    if (e.type === "pointermove" && !(e.buttons & 1)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect(), m = map.current, c = wall.camera, wx = (e.clientX - r.left - m.x) / m.k, wy = (e.clientY - r.top - m.y) / m.k, to = { k: c.cam.k, x: c.w / 2 - wx * c.cam.k, y: (c.h + c.top) / 2 - wy * c.cam.k };
    if (e.type === "pointerdown" && !calm()) c.fly(to); else { c.stop(); c.set(to); }
  };
  return <canvas ref={canvas} className={`minimap${on ? " on" : ""}`} data-ui aria-hidden="true" onPointerDown={go} onPointerMove={go} />;
}
