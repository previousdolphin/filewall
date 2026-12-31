// Puts a look on the screen, and remembers it. A look that comes from somewhere else, an agent or a file, is only
// tried on: it stays when the person keeps it, and is gone without a trace when they don't.
import { type Colours, coloursOf, contrast, fontOf, hardToRead, isDark, LOOKS, readTheme, type Theme } from "../../shared/theme.ts";

export type Mode = "auto" | "light" | "dark";
export interface Trial { theme: Theme; by: string; notes: string[] }
export interface Tried { ok: boolean; notes: string[] }
interface Kept { now: Theme; from: string; mode: Mode; own: Record<string, Theme> }

const KEY = "filewall-look", first = (): Kept => ({ now: LOOKS.pasteup!, from: "pasteup", mode: "auto", own: {} });
const night = matchMedia("(prefers-color-scheme: dark)");

class Looks {
  kept: Kept = first();
  trial: Trial | null = null;
  /** The colours that are on the screen right now, for everything that is drawn and not styled. */
  colours: Colours = coloursOf(LOOKS.pasteup!, false);
  dark = false;
  font = fontOf(LOOKS.pasteup!);
  /** How large the text is next to the usual 13 pixels, and how wide a letter is next to its height. */
  scale = 1;
  wide = 0.5;
  rev = 0;
  private fns = new Set<() => void>();
  private values = tag("look-values");
  private own = tag("look-css");

  subscribe = (fn: () => void) => { this.fns.add(fn); return () => { this.fns.delete(fn); }; };
  version = () => this.rev;
  get now(): Theme { return this.trial?.theme ?? this.kept.now; }

  start(): void {
    try {
      const was = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Kept> | null;
      if (was?.now) this.kept = { now: readTheme(was.now).theme, from: String(was.from ?? ""), mode: was.mode === "light" || was.mode === "dark" ? was.mode : "auto", own: Object.fromEntries(Object.entries(was.own ?? {}).map(([k, t]) => [k, readTheme(t).theme])) };
      // The ones that come with FileWall get better from version to version.
      if (LOOKS[this.kept.from]) this.kept.now = LOOKS[this.kept.from]!;
    } catch { /* nothing kept, or nothing that can be read */ }
    this.show();
    night.addEventListener("change", () => this.show());
    window.addEventListener("storage", (e) => { if (e.key === KEY && !this.trial) { this.kept = first(); try { this.kept = { ...this.kept, ...(JSON.parse(e.newValue ?? "{}") as Kept) }; } catch { /* as it was */ } this.show(); } });
    // The way out of a look that can't be used, whatever its CSS does.
    window.addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "l") { e.preventDefault(); e.stopPropagation(); this.plain(); } }, true);
  }

  // ── Choosing ──────────────────────────────────────────────────────────────

  pick(id: string): void { const t = LOOKS[id] ?? this.kept.own[id]; if (t) { this.trial = null; this.kept = { ...this.kept, now: t, from: id }; this.save(); } }
  /** One thing about it is different now. */
  change(patch: Partial<Theme>): void {
    const from = this.kept.from, theme = { ...this.now, ...patch };
    this.trial = null;
    // A look of one's own changes in place. One that came with FileWall stays as it is, and a copy is made.
    if (this.kept.own[from]) this.kept = { ...this.kept, now: theme, own: { ...this.kept.own, [from]: theme } };
    else { const name = `My ${theme.name}`.slice(0, 60), id = this.free(name); this.kept = { ...this.kept, now: { ...theme, name }, from: id, own: { ...this.kept.own, [id]: { ...theme, name } } }; }
    this.save();
  }
  drop(id: string): void { const own = { ...this.kept.own }; delete own[id]; this.kept = { ...this.kept, own }; if (this.kept.from === id) this.pick("pasteup"); else this.save(); }
  mode(mode: Mode): void { this.kept = { ...this.kept, mode }; this.save(); }
  plain(): void { this.trial = null; this.kept = { ...this.kept, now: LOOKS.pasteup!, from: "pasteup" }; this.save(); }

  // ── Trying ────────────────────────────────────────────────────────────────

  /** Shows a look without keeping it. Says what was wrong with it, so that whoever made it can do better. */
  try(from: unknown, by = ""): Tried {
    const { theme, notes } = readTheme(from), was = this.trial;
    // CSS by itself goes on top of the look that is on.
    const full = typeof from === "string" && !from.trim().replace(/^```\w*\s*/, "").startsWith("{") ? { ...this.kept.now, name: `My ${this.kept.now.name}`.replace(/^My My /, "My "), css: [this.kept.now.css, theme.css].filter(Boolean).join("\n") } : theme;
    if (full.css) notes.push(...cleanCss(full.css).notes);
    notes.push(...hardToRead(full));
    this.trial = { theme: full, by, notes };
    this.show();
    const lost = blocked();
    if (lost) { this.trial = was; this.show(); return { ok: false, notes: [`It wasn't shown, because ${lost}.`, ...notes] }; }
    return { ok: true, notes };
  }
  keep(): void {
    if (!this.trial) return;
    const { theme } = this.trial, id = this.free(theme.name);
    this.trial = null;
    this.kept = { ...this.kept, now: theme, from: id, own: { ...this.kept.own, [id]: theme } };
    this.save();
  }
  undo(): void { this.trial = null; this.show(); }

  private free(name: string): string { const base = `own-${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40)}`; for (let n = 1; ; n++) { const id = n > 1 ? `${base}-${n}` : base; if (!this.kept.own[id]) return id; } }
  private save(): void { try { localStorage.setItem(KEY, JSON.stringify(this.kept)); } catch { /* private window */ } this.show(); }

  // ── Showing ───────────────────────────────────────────────────────────────

  private show(): void {
    const t = this.now, root = document.documentElement, dark = this.kept.mode === "auto" ? night.matches : this.kept.mode === "dark", c = (this.colours = coloursOf(t, dark));
    this.dark = isDark(c.bar); this.font = fontOf(t); this.scale = (t.size ?? 13) / 13;
    const px = (n: number) => `${+n.toFixed(4)}px`, s = t.shadow ?? 0.4;
    this.values.textContent = `:root{${[
      ...Object.entries(c).map(([k, v]) => `--${k.replace(/[A-Z]/g, (l) => `-${l.toLowerCase()}`)}:${v}`),
      `--chip:${contrast(c.paper, c.board) > 1.2 ? (isDark(c.board) ? c.slipOther : c.paper) : c.hair}`, `--font:${this.font}`, `--t:${px(this.scale)}`, `--corner:${px(t.corner ?? 0)}`, `--rule:${px(t.line ?? 1)}`,
      `--shade:${s ? `0 ${px(2 + s * 10)} ${px(6 + s * 40)} rgb(0 0 0 / ${(0.08 + s * 0.25).toFixed(2)})` : "none"}`, `color-scheme:${this.dark ? "dark" : "light"}`,
    ].join(";")}}`;
    this.own.textContent = t.css ? cleanCss(t.css).css : "";
    root.dataset.pattern = t.pattern ?? "plain"; root.dataset.bar = t.bar ?? "top";
    this.wide = letter(this.font);
    this.rev++;
    for (const f of [...this.fns]) f();
    void window.wallDesktop?.call("tone", c.board, this.dark).catch(() => {});
  }
}
function tag(id: string): HTMLStyleElement { const el = document.createElement("style"); el.id = id; document.head.append(el); return el; }
let pen: CanvasRenderingContext2D | null = null;
/** How wide a letter of a name is, on average. The names on the wall have to know how much room they take. */
function letter(font: string): number { pen ??= document.createElement("canvas").getContext("2d"); if (!pen) return 0.5; pen.font = `640 100px ${font}`; pen.fontStretch = "semi-condensed"; const some = "Letters and Contracts 2026"; return Math.max(0.42, Math.min(0.7, pen.measureText(some).width / some.length / 100)); }

/** Whether the person could still find their way with this look. Its CSS might have hidden or covered what they need. */
function blocked(): string {
  const bar = document.querySelector<HTMLElement>(".bar");
  if (!bar) return "";
  const r = bar.getBoundingClientRect(), there = (el: Element | null) => !!el && (bar.contains(el) || el.closest(".menu, .panel, .results") !== null);
  if (bar.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false || r.width < innerWidth * 0.3 || r.height < 24) return "its CSS hides the bar";
  if (r.bottom < 12 || r.top > innerHeight - 12) return "its CSS moves the bar off the screen";
  const hits = [0.1, 0.5, 0.9].filter((q) => there(document.elementFromPoint(r.left + r.width * q, r.top + r.height / 2))).length;
  return hits < 2 ? "its CSS covers the bar, or makes its buttons impossible to press" : "";
}

// ── CSS from other people ───────────────────────────────────────────────────

/** The pages of the documents. A look ends where they begin. */
const PAGES = ".leaf, .paper, .sheet, .flow, .docx-editor";
/** Reads the CSS the way the browser does and writes out what is allowed, so nothing gets past by being written oddly. */
export function cleanCss(text: string): { css: string; notes: string[] } {
  const sheet = new CSSStyleSheet(), notes = new Set<string>(), keep: string[] = [];
  if (/@import/i.test(text)) notes.add("@import was left out: nothing is loaded from the internet");
  sheet.replaceSync(text);
  // Only pictures and fonts that are in the text itself. A backslash can spell out url in ways that are hard to see.
  const loads = (v: string) => /(?:url|src|image|image-set)\s*\(/i.test(v.replace(/url\(\s*(["']?)data:(?:image\/(?:png|jpeg|gif|webp|svg\+xml|avif)|font\/\w+)[^"')]*\1\s*\)/gi, "")) || (v.includes("\\") && v.includes("("));
  const tidy = (style: CSSStyleDeclaration) => { for (const p of [...style]) if (loads(style.getPropertyValue(p))) { style.removeProperty(p); notes.add(`${p} was left out: it loads something, and only small data: pictures are allowed`); }
    // Next to a var(), a browser reports the parts of a shorthand as empty. The whole of it still says what it loads.
    if (loads(style.cssText)) { notes.add("something that loads from elsewhere was left out: only small data: pictures are allowed"); for (const p of [...style]) if (!style.getPropertyValue(p)) style.removeProperty(p); if (loads(style.cssText)) style.cssText = ""; }
  };
  const walk = (rules: CSSRuleList): void => {
    for (const r of [...rules]) {
      if (r instanceof CSSFontFaceRule) { if (loads((r.style as unknown as CSSStyleDeclaration).getPropertyValue("src"))) { (r.style as unknown as CSSStyleDeclaration).removeProperty("src"); notes.add("@font-face was left out: only fonts written as data: are allowed"); } continue; }
      if ("style" in r) tidy(r.style as CSSStyleDeclaration);
      if ("cssRules" in r) walk(r.cssRules as CSSRuleList);
    }
  };
  walk(sheet.cssRules);
  for (const r of [...sheet.cssRules]) if (!(r instanceof CSSImportRule) && !(r instanceof CSSNamespaceRule)) keep.push(r.cssText);
  if (text.trim() && !keep.length) notes.add("There was no CSS in it that a browser understands");
  const css = keep.join("\n");
  return { css: !css ? "" : "CSSScopeRule" in window ? `@scope (:root) to (${PAGES}) {\n${css}\n}` : css, notes: [...notes] };
}

export const looks = new Looks();
