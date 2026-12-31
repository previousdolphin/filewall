// The wall itself without a window: what draws has a stand-in, everything else is the real thing. Import this before anything from src/.
import { registerHooks } from "node:module";
import type { Doc, Group } from "../shared/types.ts";
import type { Answer, Left, StoreEvent } from "../src/stores/store.ts";

const kept = new Map<string, string>();
const element = () => ({ style: {}, dataset: {}, append() {}, getContext: () => null });
Object.assign(globalThis, {
  window: globalThis, innerWidth: 1400, innerHeight: 900, devicePixelRatio: 1, addEventListener() {}, removeEventListener() {},
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  requestAnimationFrame: (f: (t: number) => void) => setTimeout(() => f(performance.now()), 16), cancelAnimationFrame: clearTimeout, matchMedia: () => ({ matches: false, addEventListener() {} }),
  document: { addEventListener() {}, documentElement: { ...element(), style: { setProperty() {} } }, querySelector: () => null, createElement: element, head: element() },
});
// Nobody waits for a message to go away by itself.
const { setTimeout: later } = globalThis; globalThis.setTimeout = ((f: () => void, ms?: number, ...a: []) => { const t = later(f, ms, ...a); if ((ms ?? 0) > 2000) t.unref(); return t; }) as typeof setTimeout;
const INSTEAD: Record<string, string> = {
  "/src/pages/shelf.ts": "let on = () => {}; const stills = new Map(); export const drawable = () => true, drawing = () => 0, dropStill = () => {}, editable = () => false, evict = () => [], keyOf = (d) => `${d.id}.${d.stamp}`, onStill = (f) => { on = f; }, only = () => {}, setUrgency = () => {}, stillKeys = () => [...stills.keys()], stillOf = (k) => stills.get(k), sweep = () => {}, want = () => {}, draw = (k, texts) => { stills.set(k, { key: k, pages: texts.map((text) => ({ w: 1, h: 1, html: '', text })) }); on(k); };",
  "/src/pages/thumbs.ts": "export const thumb = () => {}, waitWhile = () => {};", "/src/made.ts": "export const madeHere = () => [];", "/src/stores/drafts.ts": "export const drafts = {};", "/src/stores/writing.ts": "export const offerDrafts = () => {};",
  "/src/ui/look.ts": "export const looks = { now: { rules: null, set: '', closed: '', shape: '', near: '' }, subscribe: () => () => {} };",
};
registerHooks({ load: (url, ctx, next) => { const it = Object.entries(INSTEAD).find(([end]) => url.endsWith(end)); return it ? { format: "module", shortCircuit: true, source: it[1] } : next(url, ctx); } });

const { Wall } = await import("../src/wall.ts");
export const draw = ((await import("../src/pages/shelf.ts")) as unknown as { draw(key: string, texts: string[]): void }).draw;
export type TheWall = InstanceType<typeof Wall>;
export const doc = (id: string, path: string, more: Partial<Doc> = {}): Doc => ({ id, path, part: "p", grp: "g", col: "a0", ord: `a${id}`, rows: 6, fit: false, min: false, lt: 1, stamp: "s", hash: "", size: 1000, rev: 1, by: "", at: Date.now(), gone: false, ...more });
/** A wall over a store that has only what is needed. `say` is what the store would tell it. */
export function open(docs: Doc[], find: (q: string, parts: Left[], stop?: AbortSignal) => Promise<Answer[]>, groups: Group[] = [{ id: "g", name: "G", x: 0, y: 0, lt: 1, gone: false }]) {
  let tell: (e: StoreEvent) => void = () => {};
  const store = { kind: "own", on: (f: typeof tell) => { tell = f; return () => {}; }, find, looks: async () => [], patch: async () => {}, remove: async () => {}, read: async () => ({ bytes: new Uint8Array(), stamp: "s" }), picture: async () => "" };
  const wall = new Wall(store as never, { id: "w", name: "W", parts: [{ id: "p", name: "P", kind: "folder" }], docs, groups } as never);
  return { wall, say: (e: StoreEvent) => tell(e) };
}
