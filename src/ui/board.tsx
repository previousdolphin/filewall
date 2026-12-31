import { boxOf, onShelves, SET_EDGE, SPINE_EDGE } from "../../shared/things.ts";
// The wall itself: groups, windows and their pages, all inside one layer that the camera moves.
import { BACK, bayOf, photo, photoNow, SCALE, setOf, type Size, sizeFor, wantsFor, type Wants } from "../pages/things.ts";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CELL_H, PAGE_H, PAGE_W, type Rect, ROW, ROWS_PER_PAGE, STRIP, UNIT } from "../../shared/lattice.ts";
import { canEdit, extOf, kindOf, onlineOf, titleOf } from "../../shared/paths.ts";
import type { Doc } from "../../shared/types.ts";
import { type Label, labelsOf } from "../labels.ts";
import { type Page, textOf } from "../pages/flatten.ts";
import { isPicture, sketchSvg } from "../pages/marks.ts";
import { drawable, pictureOf, type Still } from "../pages/shelf.ts";
import { FEW, READABLE, useWall, type Wall } from "../wall.ts";
import { opens } from "./bits.tsx";
import { Hands } from "./hands.ts";
import { Icon } from "./icons.tsx";
import { looks } from "./look.ts";
import { FarView } from "./map.ts";
import { Sheets } from "./sheet.tsx";

const grown = (r: Rect, by: number): Rect => ({ x: r.x - r.w * by, y: r.y - r.h * by, w: r.w * (1 + 2 * by), h: r.h * (1 + 2 * by) });
const SAFARI = "GestureEvent" in window;
interface Up { id: string; x: number; y: number; rows: number; wide: number }

/** The windows to put up as pages, or null when they are so small on a large wall that a map says more. */
function windowsNear(wall: Wall, near: Rect, k: number, wasFar: boolean): Up[] | null {
  const out: Up[] = [], take = (r: Rect) => { out.length = 0; wall.l.inside(r, (id, x, y, rows, wide) => { out.push({ id, x, y, rows, wide }); }); return out; };
  // Safari paints every page again for each letter typed into Find, however small it is on the screen.
  if (wall.few && !(SAFARI && k * PAGE_W < READABLE * (wasFar ? 1 : 0.9))) return take(grown(wall.l.bounds, 0.01));
  if (k * PAGE_W < READABLE * (wasFar ? 1 : 0.9)) return null;
  for (const by of [0.4, 0.15]) if (take(grown(near, by)).length <= FEW) return out;
  return take(near);
}

export function Board({ wall, bar }: { wall: Wall; bar: HTMLElement | null }) {
  useWall(wall);
  useSyncExternalStore(looks.subscribe, looks.version);
  const board = useRef<HTMLDivElement>(null), world = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), ground = useRef<HTMLDivElement>(null), far = useRef<FarView | null>(null);
  const [hands, setHands] = useState<Hands | null>(null);

  useLayoutEffect(() => {
    const cam = wall.camera, el = world.current!, b = board.current!, dpr = () => window.devicePixelRatio || 1, map = (far.current = new FarView(wall, canvas.current!));
    let u = 0, looked = 0;
    const paint = (moving: boolean) => {
      const { x, y, k } = cam.cam, d = dpr();
      // At rest the wall sits on whole pixels, which keeps text crisp.
      el.style.transform = moving ? `translate(${x}px,${y}px) scale(${k})` : `translate(${Math.round(x * d) / d}px,${Math.round(y * d) / d}px) scale(${k})`;
      if (!moving || Math.abs(Math.log(k * u)) > 0.14) {
        u = 1 / k;
        el.style.setProperty("--u", String(u));
        b.dataset.zoom = k < 0.06 ? "far" : k < 0.34 ? "mid" : "near"; b.classList.toggle("close", k >= 0.55);
      }
      b.classList.toggle("moving", moving);
      map.step(moving);
      if (ground.current) ground.current.style.transform = `translate(${Math.round(x % 24)}px,${Math.round(y % 24)}px)`;
      const t = performance.now();
      if (!moving || t - looked > 160) { looked = t; wall.near = cam.seen(); if (moving) wall.later(); else wall.bump(); }
    };
    const off = cam.on(paint), size = new ResizeObserver(() => { const less = b.clientHeight < cam.h; cam.room(b.clientWidth, b.clientHeight); if (less) for (const s of wall.sheets) s.sight?.(); });
    size.observe(b);
    // How much the bar takes depends on the look: its text can be larger, and it can be at the bottom.
    const under = () => { cam.top = looks.now.bar === "bottom" ? (document.documentElement.classList.contains("darwin") ? 30 : 0) : Math.round(document.querySelector(".bar")?.getBoundingClientRect().height ?? 46); };
    under();
    const worn = looks.subscribe(() => { under(); wall.restyled(); });
    cam.w = b.clientWidth; cam.h = b.clientHeight;
    paint(false);
    const h = new Hands(wall, b);
    setHands(h);
    return () => { off(); worn(); size.disconnect(); h.detach(); map.stop(); };
  }, [wall]);

  const { find, near } = wall, held = hands?.doing.carry?.ids, wasFar = useRef(false), k = near.w > 1 ? wall.camera.w / near.w : wall.camera.cam.k, up = windowsNear(wall, near, k, wasFar.current), area = grown(near, 0.35);
  wasFar.current = up === null;
  // What is being written in, renamed or kept in hand stays up even from far away.
  const list = up ?? [...new Set([...wall.sheets.map((s) => s.id), ...(wall.renaming && !wall.renaming.startsWith("g:") ? [wall.renaming] : [])])].flatMap((id): Up[] => { const r = wall.l.rect(id); return r ? [{ id, x: r.x, y: r.y, rows: r.h / ROW, wide: r.w / PAGE_W }] : []; });
  const one = wall.sel.size === 1 ? wall.docs.get([...wall.sel][0]!) : undefined, told = one ? `${titleOf(one.path)}${one.path.includes("/") ? `, in ${one.path.split("/").at(-2)}` : ""}` : wall.sel.size ? `${wall.sel.size.toLocaleString()} selected` : "";
  useLayoutEffect(() => { const m = far.current!; m.show(up === null); m.soon(); });
  return (
    <div ref={board} className={`board${find || wall.spot ? " finding" : ""}${wall.settling ? " settling" : ""}${wall.areaMode ? " area" : ""}${wall.turning ? " turning" : ""}`} data-zoom="near" data-one={one ? "" : undefined} tabIndex={0} role="application" aria-label={`${wall.name}, ${wall.docs.size.toLocaleString()} documents. The arrow keys go from one to the next, Enter opens it, Shift and F10 shows what else you can do.`}>
      <div ref={ground} className="ground" />
      <p className="unseen" aria-live="polite">{told}</p>
      <canvas ref={canvas} className="map" style={{ display: "none" }} />
      <div ref={world} className="world">
        {/* The map paints them itself, and lies below everything in here. */}
        {up && <Backdrops wall={wall} near={area} />}
        <Boxes wall={wall} near={area} size={sizeFor(k * PAGE_W * devicePixelRatio)} />
        {hands && <Grid hands={hands} near={near} />}
        {list.map((w) => {
          const doc = wall.docs.get(w.id);
          if (!doc) return null;
          const h = w.rows * ROW, seen = w.x < area.x + area.w && area.x < w.x + w.wide * PAGE_W && w.y < area.y + area.h && area.y < w.y + h, hits = find?.on.get(w.id), still = wall.stillFor(w.id);
          return (
            <Win key={w.id} wall={wall} doc={doc} x={w.x} y={w.y} h={h} rows={w.rows} wide={w.wide} pages={wall.pagesOf(w.id)} first={wall.firstOf(w.id)} still={still} cut={wall.outlineOf(doc, w.wide * PAGE_W, h)} thing={k * PAGE_W > 620 && wall.opensNear(doc) ? "" : wall.thingOf(doc)} born={wall.burst?.grp === doc.grp ? `${Math.round(wall.burst.x - w.x - PAGE_W / 2)}px ${Math.round(wall.burst.y - w.y - h / 2)}px` : ""} look={still && still.kind !== "pdf" ? "" : (wall.lookOf(w.id)?.look ?? "")}
              from={seen ? Math.max(0, Math.floor((area.y - w.y) / CELL_H)) : 0} to={seen ? Math.min(Math.ceil(w.rows / ROWS_PER_PAGE), Math.ceil((area.y + area.h - w.y) / CELL_H)) : 0}
              left={w.wide > 1 ? Math.max(0, Math.floor((area.x - w.x) / PAGE_W)) : 0} right={w.wide > 1 ? Math.min(w.wide, Math.ceil((area.x + area.w - w.x) / PAGE_W)) : 1}
              fine={k * PAGE_W > 230} size={sizeFor(k * PAGE_W * devicePixelRatio)} close={wall.few || k >= 0.3} selected={wall.sel.has(w.id)} writing={wall.sheets.some((s) => s.id === w.id)} held={!!held?.includes(w.id)} renaming={wall.renaming === w.id} reading={wall.reading === w.id}
              q={hits && !find!.rough.has(w.id) ? find!.q : ""} lit={!!find && (hits ? find.rough.has(w.id) : find.names.has(w.id))} dim={find ? !find.lit(w.id) : !!wall.spot && !wall.spot.ids.has(w.id)} hot={find?.now?.id === w.id && find.now.page >= 0 ? find.now.page * 100_000 + find.now.n : -1} />
          );
        })}
      </div>
      <Labels wall={wall} list={labelsOf(wall, near, k)} />
      <Sheets wall={wall} bar={bar} />
      {hands && <Carry wall={wall} hands={hands} />}
      {hands && up === null && <Tip wall={wall} hands={hands} />}
    </div>
  );
}

/** Names of groups and folders. They keep their size on screen, so they stand above the wall and follow it. */
function Labels({ wall, list }: { wall: Wall; list: Label[] }) {
  const box = useRef<HTMLDivElement>(null), now = useRef(list);
  now.current = list;
  useLayoutEffect(() => {
    const put = () => { const { x, y, k } = wall.camera.cam, els = box.current!.children; now.current.forEach((l, i) => { const e = els[i] as HTMLElement | undefined; if (e) { e.style.transform = `translate(${(x + l.x * k).toFixed(1)}px,${(y + l.y * k).toFixed(1)}px) translateY(${l.inside ? 0 : -100}%)`; e.style.maxWidth = `${(l.w * k).toFixed(1)}px`; } }); };
    put();
    return wall.camera.on(put);
  });
  return (
    <div ref={box} className="labels">
      {list.map((l) => (
        <div key={l.key} className={`label${l.inside ? " inside" : ""}`} style={{ fontSize: l.size * looks.scale }}>
          {l.bits.map((b, i) => {
            const id = b.group, last = i === l.bits.length - 1;
            return id && wall.renaming === `g:${id}` ? <Rename key={id} was={b.text} done={(v) => { wall.renaming = null; if (v !== null && v.trim() !== b.text) wall.nameGroup(id, v); else wall.bump(); }} />
              : <span key={b.region?.key ?? id} className={b.region ? "region" : `group${b.text ? "" : " unnamed"}`} data-region={b.region?.key} data-group={id} data-title={id ? "" : undefined}>{b.text || <i />}{!last && <em>/</em>}</span>;
          })}
          {l.found && <b className="found">{l.found.toLocaleString()}</b>}
        </div>
      ))}
    </div>
  );
}

function useDoing(hands: Hands) { return useSyncExternalStore(hands.subscribe, () => hands.doing); }

/** The lattice, drawn in the pale blue that never prints. Only there while something is being placed. */
function Grid({ hands, near }: { hands: Hands; near: Rect }) {
  const { carry, group } = useDoing(hands);
  if (!carry && !group) return null;
  const r = grown(near, 1), x = Math.floor(r.x / UNIT) * UNIT, y = Math.floor(r.y / ROW) * ROW, m = carry?.drop.mark ?? group!.rect;
  return (
    <>
      <div className="grid" style={{ left: x, top: y, width: r.w + UNIT, height: r.h + ROW, backgroundSize: `${UNIT}px ${ROW}px` }} />
      <div className={`mark ${m.w && m.h ? "fill" : m.w ? "row" : "col"}`} style={{ translate: `${m.x}px ${m.y}px`, width: m.w || undefined, height: m.h || undefined }} />
    </>
  );
}

/** The name of whatever is under the pointer, while the windows are too small to carry their own. */
function Tip({ wall, hands }: { wall: Wall; hands: Hands }) {
  const h = useSyncExternalStore(hands.subscribe, () => hands.over), d = h && wall.docs.get(h.id);
  return d ? <div className="tip" style={{ left: Math.min(h.x + 14, wall.camera.w - 280 * looks.scale), top: Math.min(h.y + 18, wall.camera.h - 56 * looks.scale) }}><b>{titleOf(d.path)}</b>{d.path.includes("/") && <span>{d.path.slice(0, d.path.lastIndexOf("/")).split("/").join(" / ")}</span>}</div> : null;
}

/** What you are carrying, and the box you are drawing, in screen space. */
function Carry({ wall, hands }: { wall: Wall; hands: Hands }) {
  const { carry, lasso } = useDoing(hands), k = Math.max(0.09, Math.min(0.42, wall.camera.cam.k));
  return (
    <>
      {lasso && <div className={`lasso ${lasso.kind}`} style={{ left: lasso.rect.x, top: lasso.rect.y, width: lasso.rect.w, height: lasso.rect.h }} />}
      {carry && (
        <div className="carry" style={{ left: carry.x, top: carry.y }}>
          {carry.ids.slice(0, 3).reverse().map((id, i, all) => (
            <div key={id} style={{ width: PAGE_W * k, height: CELL_H * k, translate: `${(all.length - 1 - i) * 5}px ${(all.length - 1 - i) * 5}px` }}>{i === all.length - 1 && titleOf(wall.docs.get(id)?.path ?? "")}</div>
          ))}
          {carry.ids.length > 1 && <b>{carry.ids.length}</b>}
        </div>
      )}
    </>
  );
}

interface WinProps {
  wall: Wall; doc: Doc; x: number; y: number; h: number; rows: number; wide: number; pages: number; first: number; still: Still | undefined; look: string; /** Its outline, if it isn't an ordinary window. */ cut: string; /** What stands there in its place. */ thing: string; /** Where it is coming from, if a box was opened just now. */ born: string;
  /** Which rows of pages are near the screen, and which of them side by side. */
  from: number; to: number; left: number; right: number;
  /** Close enough to read, so pages are pictured in full. */
  fine: boolean;
  /** Which size of picture is sharp from here. */
  size: Size;
  /** Close enough for its buttons to be of any use. */
  close: boolean; selected: boolean; writing: boolean; held: boolean; renaming: boolean; reading: boolean; q: string; lit: boolean; dim: boolean; hot: number;
}

const Win = memo(function Win({ wall, doc, x, y, h, rows, wide, pages, first, still, look, cut, thing, born, from, to, left, right, fine, size, close, selected, writing, held, renaming, reading, q, lit, dim, hot }: WinProps) {
  const cells = Math.ceil(rows / ROWS_PER_PAGE), folded = !doc.min && rows * wide < pages * ROWS_PER_PAGE, title = titleOf(doc.path), kind = kindOf(doc.path), pagesUp = !doc.shut && kind !== "card" && kind !== "media" && !((kind === "image" || kind === "iwork") && still?.error) && (!!still || drawable(doc) || !!look);
  const list = [];
  for (let i = from * wide; i < to * wide && !doc.min && pagesUp && !thing; i++) {
    const n = first + i, page = still?.pages[n];
    if (wide > 1 && (n >= pages || i % wide < left || i % wide >= right)) continue;
    list.push(<Cell key={n} wall={wall} doc={doc} still={still} look={n ? "" : look} page={page} n={n} over={i % wide} down={Math.floor(i / wide)} fine={fine} q={q} hot={hot >= n * 100_000 && hot < (n + 1) * 100_000 ? hot - n * 100_000 : -1} />);
  }
  const inner = thing ? <ThingUp wall={wall} wants={wantsFor(thing, doc, look || (wall.lookOf(doc.id)?.look ?? ""), pages)} size={size} /> : <>{list}{!pagesUp && !doc.min && to > 0 && <Card wall={wall} doc={doc} look={isPicture(look) ? look : ""} close={close} />}</>;
  return (
    <article className={`win${doc.shut ? " shut" : ""}${reading ? " read" : ""}${selected ? " on" : ""}${writing ? " writing" : ""}${held ? " held" : ""}${dim ? " dim" : ""}${lit ? " lit" : ""}${doc.min ? " min" : ""}${wide > 1 ? " spread" : ""}${thing ? " shaped thing" : ""}${born ? " unpacked" : ""}${cut ? ` shaped${kind === "image" ? " pic" : ""}` : ""}`} data-win={doc.id} style={{ translate: `${x}px ${y}px`, height: h, width: wide > 1 ? wide * PAGE_W : undefined, ...(cut ? { "--h": `${h}px` } : {}), ...(born ? { "--fx": born.split(" ")[0], "--fy": born.split(" ")[1] } : {}) } as React.CSSProperties} aria-label={title}>
      {cut ? <><div className="trim" style={{ clipPath: `path("${cut}")` }}><div className="fill" />{inner}</div><svg className="rim" aria-hidden="true"><path d={cut} /></svg></> : inner}
      <header className="strip" data-title>
        {renaming ? <Rename was={title} done={(v) => (v === null ? ((wall.renaming = null), wall.bump()) : wall.rename(doc.id, v))} /> : <span className={`title${title ? "" : " none"}`}>{title || "You can’t open this one"}</span>}
        {close && <span className="kind">{extOf(doc.path)}</span>}
        {close && !doc.shut && <span className="tools" data-ui>
          {folded && cells === 1 && pages > 1 && (
            <span className="pager">
              <button type="button" title="Previous page" disabled={!first} onClick={() => wall.turn(doc.id, -1)}><Icon name="left" /></button>
              {first + 1} of {pages}
              <button type="button" title="Next page" disabled={first >= pages - 1} onClick={() => wall.turn(doc.id, 1)}><Icon name="right" /></button>
            </span>
          )}
          {!doc.min && pagesUp && !canEdit(doc.path) && <button type="button" title={wall.store.kind === "desktop" ? "Open it in its usual app, to change it" : "Download"} onClick={() => void wall.outside(doc.id)}><Icon name="out" /></button>}
          {!doc.min && pages > 1 && pagesUp && <button type="button" title={folded ? "Unfold every page (U)" : "Fold to one page (U)"} onClick={() => wall.unfold([doc.id], folded)}><Icon name={folded ? "unfold" : "fold"} /></button>}
          <button type="button" title={doc.min ? "Bring it back (M)" : "Minimize to its title (M)"} onClick={() => wall.minimize([doc.id], !doc.min)}><Icon name={doc.min ? "restore" : "minimize"} /></button>
        </span>}
      </header>
      {!doc.min && pagesUp && wide === 1 && <div className="edge" data-edge title="Drag to show more or fewer pages" />}
    </article>
  );
});

/** A film in its case, a book on a shelf. First with the small picture, and with the large one once somebody is near. */
function ThingUp({ wall, wants, size }: { wall: Wall; wants: Wants; size: Size }) {
  const box = useRef<HTMLCanvasElement>(null), shown = useRef({ what: "", width: 0 }), { thing, key, look, open, title, note } = wants, what = `${thing} ${key} ${wants.pages ?? 1} ${open} ${title} ${note} ${!!look}`;
  useLayoutEffect(() => {
    let on = true;
    const draw = (b: ImageBitmap | null | undefined) => { const c = box.current; if (!on || !b || !c || (shown.current.what === what && shown.current.width >= b.width)) return; shown.current = { what, width: b.width }; c.width = b.width; c.height = b.height; c.getContext("2d")!.drawImage(b, 0, 0); };
    const best = photoNow(wants, 2) ?? photoNow(wants, 1) ?? photoNow(wants, 0);
    draw(best);
    void (best ? Promise.resolve() : photo(wants, wall, 0, () => on).then(draw)).then(() => { if (on && size) void photo(wants, wall, size, () => on).then(draw); });
    return () => { on = false; };
  }, [wall, what, size]); // eslint-disable-line
  return <canvas ref={box} className="thing-up" width={1} height={1} />;
}
/** What stands behind each area. One bay that repeats, or one picture as large as the area. */
function Backdrops({ wall, near }: { wall: Wall; near: Rect }) {
  return <>{wall.l.bodies.flatMap((b) => {
    const r = wall.l.frame(b);
    if (r.x > near.x + near.w || near.x > r.x + r.w || r.y > near.y + near.h || near.y > r.y + r.h) return [];
    const set = setOf(b, wall), k = set && bayOf(b, wall);
    return set ? [<div key={b.id} className="set" style={{ left: r.x - SET_EDGE, top: r.y, width: r.w + SET_EDGE * 2, height: r.h, backgroundImage: `url(${set.url})`, backgroundSize: set.whole ? "cover" : `${PAGE_W * k!}px ${CELL_H * k!}px`, backgroundPosition: set.whole ? "center" : `${SET_EDGE}px 0` }} />] : [];
  })}</>;
}
/** Books are not all of one height. The same one is always the same. */
const tall = (d: Doc): number => { let n = 7; for (const c of d.id) n = (n * 31 + c.charCodeAt(0)) % 997; return 1 - (n % 5) * 0.018; };
/** A closed shelf: every document by its spine. The one under the pointer comes forward, and a click pulls it out. */
function Spines({ wall, id, w, size }: { wall: Wall; id: string; w: number; size: Size }) {
  const box = useRef<HTMLCanvasElement>(null), [at, setAt] = useState(-1), { find } = wall;
  const docs = wall.l.within(id).flatMap((d) => wall.docs.get(d.id) ?? []), wide = docs.map((d) => wall.l.spineOf(d.id)), shelves = onShelves(wide, w - SPINE_EDGE * 2), places: { x: number; y: number; w: number; lean: number }[] = [];
  shelves.forEach((row, y) => { let x = SPINE_EDGE; const used = row.reduce((s, i) => s + wide[i]!, 0), left = w - SPINE_EDGE * 2 - used; row.forEach((i, n) => { const last = n === row.length - 1 && row.length > 2 && left > 110; places[i] = { x: x + (last ? 58 : 0), y: y * CELL_H, w: wide[i]!, lean: last ? -0.062 : 0 }; x += wide[i]!; }); });
  const wants = docs.map((d): Wants => ({ ...wantsFor(wall.thingOf(d) || "paperback", d, wall.lookOf(d.id)?.look ?? "", wall.pagesOf(d.id)), back: true })), what = `${w} ${wants.map((q) => `${q.key}${q.thing}${q.look ? 1 : 0}${q.pages}`).join()}`, lit = find ? docs.map((d) => find.lit(d.id)).join() : "";
  useLayoutEffect(() => {
    const c = box.current!, g = c.getContext("2d")!, z = SCALE[size], h = shelves.length * CELL_H; let on = true, soon = 0;
    c.width = Math.round(w * z); c.height = Math.round(h * z);
    const draw = () => { soon = 0; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.scale(z, z); wants.forEach((q, i) => { const b = photoNow(q, size) ?? photoNow(q, 0), p = places[i]!; if (!b) return; g.save(); g.globalAlpha = find && !find.lit(docs[i]!.id) ? 0.25 : 1; const up = (i === at ? 1.03 : 1) * tall(docs[i]!); g.translate(p.x + p.w / 2, p.y + CELL_H * 0.93); g.rotate(p.lean); g.scale(i === at ? 1.03 : 1, q.thing.startsWith("book") || q.thing.startsWith("paperback") ? up : i === at ? 1.03 : 1); g.drawImage(b, -p.w / 2 - BACK, -CELL_H * 0.93, p.w + BACK * 2, CELL_H); g.restore(); }); };
    draw();
    wants.forEach((q) => { if (!photoNow(q, size)) void photo(q, wall, 0, () => on).then(() => (on && size ? photo(q, wall, size, () => on) : null)).then(() => { if (on && !soon) soon = requestAnimationFrame(draw); }); });
    return () => { on = false; cancelAnimationFrame(soon); };
  }, [wall, what, size, at, lit]); // eslint-disable-line
  const hit = (e: React.PointerEvent | React.MouseEvent) => { const r = e.currentTarget.getBoundingClientRect(), k = r.width / w, x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k; return places.findIndex((p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + CELL_H); }, p = places[at];
  return <div className="spines" data-spine={at >= 0 ? docs[at]?.id : undefined} onPointerMove={(e) => { if (e.pointerType === "mouse") setAt(hit(e)); }} onPointerDown={(e) => setAt(hit(e))} onPointerLeave={() => setAt(-1)}><canvas ref={box} />{p && docs[at] && <em style={{ left: p.x + p.w / 2, top: p.y + CELL_H }}>{titleOf(docs[at]!.path)}</em>}</div>;
}
/** Groups that are packed away. A click opens one, and dropping documents on it puts them in. */
function Boxes({ wall, near, size }: { wall: Wall; near: Rect; size: Size }) {
  const [over, setOver] = useState(""), find = wall.find;
  return <>{wall.l.bodies.flatMap((b) => {
    const r = wall.l.frame(b), g = wall.groups.get(b.id);
    if (!b.box || !g?.box || r.x > near.x + near.w || near.x > r.x + r.w || r.y > near.y + near.h || near.y > r.y + r.h) return [];
    const all = wall.l.within(b.id), n = all.length, thing = boxOf(g.box), from = thing === "box" || thing === "spines" ? undefined : wall.docs.get((thing === "deck" ? all.find((d) => /^back\b/i.test(titleOf(d.path))) : undefined)?.id ?? all.find((d) => kindOf(d.path) === "image")?.id ?? all[0]!.id), hits = find ? all.filter((d) => find.lit(d.id)).length : 0, title = g.name || "Box";
    const wants: Wants = { ...(from ? wantsFor(thing, from, wall.lookOf(from.id)?.look ?? "") : { thing, key: "", seed: 3 }), key: `${from?.id ?? ""}.${from?.stamp ?? ""}.${b.id}`, title, note: `${n.toLocaleString()} ${n === 1 ? "document" : "documents"}`, open: over === b.id };
    return [<button key={b.id} type="button" className={`packed${find ? (hits ? " lit" : " dim") : ""}`} data-group={b.id} aria-label={`${title}, closed, with ${n} documents. Press Enter to open it.`} style={{ translate: `${r.x}px ${r.y}px`, width: r.w, height: r.h }} onPointerEnter={(e) => { if (e.pointerType === "mouse") setOver(b.id); }} onPointerLeave={() => setOver("")} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); wall.openBox(b.id); } }}>
      {thing === "spines" ? <Spines wall={wall} id={b.id} w={r.w} size={size} /> : <ThingUp wall={wall} wants={wants} size={size} />}{hits > 0 && <b>{hits} in here</b>}
    </button>];
  })}</>;
}

/** For files the wall can only name. */
function Card({ wall, doc, look, close }: { wall: Wall; doc: Doc; look: string; close: boolean }) {
  if (doc.shut) return <div className="card none"><span>It may not be shared with you, or it was moved or deleted. Whoever made this view may know.</span></div>;
  const n = doc.size, size = n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : n >= 1000 ? `${Math.round(n / 1000)} KB` : n ? `${n} bytes` : "";
  const kind = kindOf(doc.path), big = kind !== "card" && kind !== "media" && !drawable(doc, true), online = onlineOf(doc.path);
  return <div className={`card${look ? " shown" : ""}`}>{look && <img src={look} alt="" draggable={false} />}<b>{online || extOf(doc.path) || "file"}</b><span>{online ? "Kept on the web. This file only says where." : [size, doc.at ? new Date(doc.at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "", big && n ? "too big to show here" : doc.away ? "still in the cloud, click to fetch it" : ""].filter(Boolean).join(", ")}</span>{close && <button type="button" data-ui onClick={() => void wall.outside(doc.id)}>{opens(wall, doc)}</button>}</div>;
}

const Cell = memo(function Cell({ wall, doc, still, look, page, n, over, down, fine, q, hot }: { wall: Wall; doc: Doc; still: Still | undefined; look: string; page: Page | undefined; n: number; over: number; down: number; fine: boolean; q: string; hot: number }) {
  const leaf = useRef<HTMLDivElement>(null), s = page ? Math.min(PAGE_W / page.w, PAGE_H / page.h) : 1;
  const html = useMemo(() => ({ __html: page?.html ?? "" }), [page]);
  return (
    <section className={`cell${over ? " over" : ""}`} style={{ top: down * CELL_H, left: over * PAGE_W }}>
      {(down > 0 || over > 0) && <span className="folio">{n + 1}</span>}
      <div className="paper">
        {!page && look && <Rough look={look} />}
        {page && still?.kind === "docx" && <div ref={leaf} className="docx-editor leaf" style={{ width: page.w, height: page.h, transform: `translateX(${(PAGE_W - page.w * s) / 2}px) scale(${s})` }} dangerouslySetInnerHTML={html} />}
        {page?.html && still?.kind !== "docx" && still?.kind !== "pdf" && <div ref={leaf} className="leaf" style={{ width: PAGE_W, height: PAGE_H }} dangerouslySetInnerHTML={html} />}
        {page && still?.kind === "pdf" && <Picture wall={wall} doc={doc} from={still.key} page={page} n={n} fine={fine} look={look}>{(fine || q) && <div ref={leaf} className="words" dangerouslySetInnerHTML={html} />}</Picture>}
        {page?.image && <Photo blob={page.image} />}
        {page?.frame && <iframe title="" tabIndex={-1} sandbox="" scrolling="no" srcDoc={page.frame.doc} style={{ height: page.frame.top + PAGE_H, top: -page.frame.top }} />}
        {still?.error && <p className="sorry">This file couldn't be drawn. {still.error}</p>}
        {q && page?.text && <Marks leaf={leaf} page={page} q={q} hot={hot} wall={wall} fine={fine} />}
      </div>
    </section>
  );
});

/** Yellow over every match. Marks never shrink below a few pixels, so they can be seen from far away. */
function Marks({ leaf, page, q, hot, wall, fine }: { leaf: React.RefObject<HTMLDivElement | null>; page: Page; q: string; hot: number; wall: Wall; fine: boolean }) {
  const [spots, setSpots] = useState<{ x: number; y: number; w: number; h: number; n: number }[]>([]);
  useLayoutEffect(() => {
    const el = leaf.current, query = wall.find?.query;
    if (!el || !query) { setSpots([]); return; }
    const { text, at } = textOf(el), base = el.parentElement!.closest(".paper")!.getBoundingClientRect(), k = base.width / PAGE_W, out: typeof spots = [];
    const spot = (i: number) => { let lo = 0, hi = at.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (at[m]!.from <= i) lo = m; else hi = m - 1; } return at[lo]!; };
    let n = 0;
    for (const [from, to] of query.spans(text)) {
      const a = spot(from), b = spot(to - 1), range = document.createRange();
      range.setStart(a.node, Math.min(a.node.length, from - a.from)); range.setEnd(b.node, Math.min(b.node.length, to - b.from));
      let last: DOMRect | null = null;
      for (const r of range.getClientRects()) {
        if (!r.width || (last && Math.abs(r.top - last.top) < 1 && Math.abs(r.left - last.left) < 1)) continue;
        last = r;
        out.push({ x: (r.left - base.left) / k, y: (r.top - base.top) / k, w: r.width / k, h: r.height / k, n });
      }
      n++;
    }
    setSpots(out);
  }, [leaf, page, q, wall, fine]);
  return <div className="marks">{spots.map((s, i) => <i key={i} className={s.n === hot ? "hot" : undefined} style={{ left: s.x + s.w / 2, top: s.y + s.h / 2, "--w": `${s.w + 2}px`, "--h": `${s.h}px` } as React.CSSProperties} />)}</div>;
}

/** An address for a picture that is let go of when it is no longer shown. Otherwise the browser keeps every one of them. */
function useUrl(blob: Blob | null | undefined): string {
  const [url, setUrl] = useState("");
  useLayoutEffect(() => { if (!blob) { setUrl(""); return; } const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return url;
}
function Photo({ blob }: { blob: Blob }) { const url = useUrl(blob); return url ? <img className="photo" src={url} alt="" draggable={false} /> : null; }

/** What a page looks like from afar, until the page itself is there. */
function Rough({ look }: { look: string }) { return isPicture(look) ? <img className="photo" src={look} alt="" draggable={false} /> : <div className="sketch" dangerouslySetInnerHTML={{ __html: sketchSvg(look) }} />; }

/** From far away a small picture will do. Hundreds of large ones would take gigabytes to hold. */
function Picture({ wall, doc, from, page, n, fine, look, children }: { wall: Wall; doc: Doc; from: string; page: Page; n: number; fine: boolean; look: string; children: React.ReactNode }) {
  const [blob, setBlob] = useState<Blob | null>(null), url = useUrl(blob);
  useEffect(() => {
    let on = true;
    pictureOf(from, n, !fine, () => wall.store.read(doc.id).then((r) => r.bytes), () => on).then((b) => { if (on && b) setBlob(b); }, () => {});
    return () => { on = false; };
  }, [wall, doc.id, from, n, fine]);
  return <div className="pdf" style={{ width: page.w, height: page.h, left: (PAGE_W - page.w) / 2 }}>{url ? <img src={url} alt="" draggable={false} /> : look && <Rough look={look} />}{children}</div>;
}

export function Rename({ was, done }: { was: string; done: (v: string | null) => void }) {
  const box = useRef<HTMLInputElement>(null), over = useRef(false);
  const end = (v: string | null) => { if (!over.current) { over.current = true; done(v); } };
  useEffect(() => { box.current?.focus({ preventScroll: true }); box.current?.select(); }, []);
  return <input ref={box} className="rename" data-ui defaultValue={was} aria-label="Name" onBlur={(e) => end(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") end(e.currentTarget.value); if (e.key === "Escape") end(null); }} />;
}
