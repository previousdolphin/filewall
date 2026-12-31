// Rich Text Format: what TextEdit, WordPad, Scrivener and Word save. Read with its own fonts, sizes, colours,
// tables, notes, pictures and pages.
import { type Blip, headed } from "./blips.ts";
import { roman } from "./doc.ts";
import { ALPHABETS, type Bit, bit, bounded, type CellDef, Composer, decoder, escape, FLAT, hex, hung, lineCss, type Look, mix, type OldWord, PLAIN, type RowDef, signs, type Stand, type Stretch } from "./word.ts";

const words = (s: string) => new Set(s.split(" "));
/** Parts that aren't meant to be seen. */
const HIDE = words("stylesheet info listtable listoverridetable revtbl rsidtbl generator themedata colorschememapping latentstyles datastore xmlnstbl mmathPr bkmkstart bkmkend expandedcolortbl nonshppict atnid atnauthor annotation atndate atnref atnparent atrfstart atrfend picprop objdata objclass objname falt panose filetbl private xe tc tcn txe rxe pntxta pntxtb pnseclvl ftnsep ftnsepc ftncn aftnsep aftnsepc aftncn nonesttables background do template userprops blipuid pgptbl listpicture leveltext levelnumbers listname liststylename listlevel listoverride lfolevel oldcprops oldpprops oldtprops oldsprops");
/** Parts that may be skipped by programs that don't know them. This one does. */
const KNOWN = words("shppict shpinst nesttableprops footnote fldinst fonttbl colortbl header headerr headerl headerf footer footerr footerl footerf shptxt sn sv sp cs");
const CHARS: Record<string, string> = { tab: "\t", emdash: "—", endash: "–", lquote: "‘", rquote: "’", ldblquote: "“", rdblquote: "”", bullet: "•", enspace: "\u2002", emspace: "\u2003", qmspace: "\u2005", "~": "\u00a0", "_": "\u2011", "-": "\u00ad", ":": "" };
const LINES: Record<string, number> = { brdrs: 1, brdrth: 2, brdrsh: 1, brdrdb: 3, brdrdot: 6, brdrdash: 7, brdrdashsm: 22, brdrdashd: 8, brdrdashdd: 9, brdrhair: 5, brdrtriple: 10, brdrnone: 0, brdrnil: 0 };
const pageName = (n: number) => (n === 10000 ? "macintosh" : n === 932 ? "shift_jis" : n === 936 ? "gbk" : n === 949 ? "euc-kr" : n === 950 ? "big5" : n === 65001 ? "utf-8" : n === 874 ? "windows-874" : `windows-${n}`);

interface State { look: Look; font: number; hidden: boolean; to: string; uc: number; stand: Stand; table: boolean; deep: number }
interface Shape { x: number; y: number; r: number; b: number; across: number; down: number; wrap: number; behind: boolean; name: string; set: Map<string, string>; html: string; pic: string }
interface Tale { out: Composer; bits: Bit[]; turn: boolean; rest: boolean; self: string; beside: string }

/** `beside` are the pictures that lie next to the text in an RTFD, by name, ready to be shown. */
export function readRtf(bytes: Uint8Array, beside?: Map<string, string>): OldWord {
  const s = new TextDecoder("latin1").decode(bytes);
  if (!s.startsWith("{\\rtf")) throw new Error("It isn't an RTF file.");
  const head = s.slice(0, 2000), usual = pageName(Number(/\\ansicpg(\d+)/.exec(head)?.[1] ?? (/\\mac\b/.test(head) ? 10000 : 1252))), deff = Number(/\\deff(\d+)/.exec(head)?.[1] ?? -1), fonts = new Map<number, string>(), alphabets = new Map<number, string>(), colours: string[] = [], pictures: Blip[] = [], notes = new Map<string, string>(), parts: Stretch[] = [];
  let plain: Look = { ...PLAIN, font: "", size: 16 }, st: State = { look: plain, font: deff, hidden: false, to: "", uc: 1, stand: FLAT, table: false, deep: 0 };
  let skip = 0, high: number[] = [], star = false, font = -1, rgb = [0, 0, 0], pic: { type: Blip["type"] | ""; w: number; h: number; gw: number; gh: number; kx: number; ky: number; hex: string[]; raw: Uint8Array | null } | null = null, attached = false;
  const tale = (self = ""): Tale => ({ out: new Composer(), bits: [], turn: false, rest: false, self, beside: "" }), stack: { st: State; sec: ReturnType<typeof section>; done?: () => void }[] = [], fields: { code: string; live: boolean }[] = [];
  let now = tale(), foot = 0, last = 0, closing = "", shape: Shape | null = null, sized = false;
  // ── Pages ──
  const paper = { w: 816, h: 1056, top: 96, right: 120, bottom: 96, left: 120, head: 48, foot: 48 }, section = () => ({ ...paper, flows: false, title: false, columns: 1, gap: 48, first: 1, again: false, numbers: 0 }), edges = new Map<string, string>();
  let sec = section(), facing = false;
  const page = (p: Partial<typeof sec>) => { sec = { ...sec, ...p }; }, size = (p: Partial<typeof paper>) => { Object.assign(paper, p); page(p); sized = true; };
  const turnPage = (): void => {
    const html = now.out.take(), all = sized ? sec : { ...sec, right: 96, left: 96 }, many = sec.columns > 1 && sec.columns < 7, top = (n: string) => edges.get(n) || undefined;
    if (sec.flows && parts.length) { parts.at(-1)!.html += many ? `<div style="column-count:${sec.columns};column-gap:${sec.gap}px">${html}</div>` : html; return; }
    parts.push({ html, sheet: { w: all.w, h: all.h, top: all.top, right: all.right, bottom: all.bottom, left: all.left }, headTop: sec.head, footEnd: sec.foot, heads: [sec.title ? top("headerf") ?? "" : top("header"), top("header"), facing ? top("headerl") : top("header")], feet: [sec.title ? top("footerf") ?? "" : top("footer"), top("footer"), facing ? top("footerl") : top("footer")], numbers: sec.numbers, ...(sec.again ? { first: sec.first } : {}), ...(many ? { columns: sec.columns, gap: sec.gap } : {}) });
  };

  // ── Letters ──
  const put = (html: string, n = 1): void => { if (st.hidden || st.to) return; const b = now.bits.at(-1); if (b && b.look === st.look) { b.html += html; b.n += n; } else now.bits.push({ html, look: st.look, n }); };
  const say = (t: string): void => { if (st.hidden || st.to || !t) return; const font = st.look.font, seen = signs(font, t); if (seen !== t && /^(symbol|.*dings)/i.test(font)) { const was = st.look; st = { ...st, look: { ...was, font: plain.font } }; put(escape(seen), t.length); st = { ...st, look: was }; } else put(bit(seen, st.look).html, seen.length); };
  const alphabet = () => decoder(alphabets.get(st.font) ?? usual), pairs = () => /shift|euc|gb|big5/.test(alphabet().encoding);
  /** Letters that came as numbers. In some alphabets two of them make one letter, and the second can look like plain text. */
  const letters = (next = ""): string => {
    if (!high.length) return next;
    if (next && pairs()) { let open = false; for (const n of high) open = !open && (alphabet().encoding === "shift_jis" ? (n >= 0x81 && n <= 0x9f) || n >= 0xe0 : n >= 0x81); if (open) { high.push(next.charCodeAt(0)); next = next.slice(1); } }
    const b = new Uint8Array(high); high = [];
    const t = alphabet().decode(b);
    // Dots from picture fonts often come with the wrong alphabet.
    say(t.includes("\ufffd") && pairs() ? decoder("windows-1252").decode(b) : t);
    return next;
  };
  const set = (l: Partial<Look>) => { st = { ...st, look: { ...st.look, ...l } }; }, lay = (p: Partial<Stand>) => { st = { ...st, stand: { ...st.stand, ...p } }; };
  const end = (deep = st.table ? Math.max(1, st.deep) : 0): void => {
    const empty = !now.bits.length && !now.beside;
    if (empty && now.rest && !deep) { now.rest = false; return; }
    now.out.para(now.bits, now.turn && !deep ? { ...st.stand, turn: true } : st.stand, st.look, deep, now.beside);
    now.bits = []; now.beside = ""; now.turn = now.rest = false;
  };
  const colour = (n = 0) => colours[n] ?? "", ink = (n = 0) => { const c = colour(n); return c && parseInt(c.slice(1, 3), 16) * 0.3 + parseInt(c.slice(3, 5), 16) * 0.59 + parseInt(c.slice(5, 7), 16) * 0.11 > 243 ? "" : c; }, ground = (n = 0) => { const c = colour(n); return c === "#ffffff" ? "" : c; };
  // ── Tables ──
  const fresh = (): RowDef & { next: CellDef } => ({ edges: [0], cells: [], height: 0, pad: [0, 2, 0, 2], next: {} });
  let row = fresh(), pen = { kind: 0, wide: 1, colour: "" }, aim: ((css: string) => void) | null = null, tab = { kind: "l", lead: "" };
  const aimAt = (to: (css: string) => void) => { aim = to; pen = { kind: 0, wide: 1, colour: "" }; }, trace = () => aim?.(pen.kind ? lineCss(pen.wide, pen.kind, pen.colour) : "none"), four = (was: string[] | undefined, i: number, css: string) => (was ?? ["", "", "", ""]).with(i, css);

  const showPicture = (): void => {
    const p = pic; pic = null;
    if (!p?.type) return;
    let b = p.raw ?? fromHex(p.hex.join(""));
    if (b.length < 20) return;
    if (p.type === "bmp") b = headed(b);
    const mm = p.type === "wmf", w = ((p.gw ? p.gw / 15 : mm ? (p.w / 2540) * 96 : p.w) * p.kx) / 100, h = ((p.gh ? p.gh / 15 : mm ? (p.h / 2540) * 96 : p.h) * p.ky) / 100, src = `pic:${pictures.push({ type: p.type, bytes: b }) - 1}`;
    if (shape && st.to !== "") shape.pic = src; else { const was = st; st = { ...st, to: "" }; put(`<img src="${src}" alt=""${w > 0 && h > 0 ? ` style="width:${w.toFixed(1)}px;height:${h.toFixed(1)}px"` : ""}>`, 0); st = was; }
  };
  /** Goes on somewhere else until the group ends: in a header, a note, a box. */
  const aside = (self: string, then: (html: string) => void): void => { const was = now, at = st, mark = fields.length; now = tale(self); st = { ...st, look: plain, stand: FLAT, table: false, deep: 0, hidden: false, to: "" }; stack.at(-1)!.done = () => { if (now.bits.length) end(); const html = now.out.take(); now = was; fields.length = mark; if (!at.hidden) then(html); }; };

  const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|([^\\{}\r\n]+)/gi;
  re.lastIndex = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const [, word, num, code, sign, brace, chars] = m;
    if (code) { if (attached) attached = false; else if (skip) skip--; else if (!st.to || st.to === "fldinst") high.push(parseInt(code, 16)); continue; }
    if (chars === undefined) letters();
    if (brace === "{") { stack.push({ st, sec }); star = false; }
    else if (brace) {
      const was = stack.pop();
      was?.done?.();
      // The first font of the list is the one that everything else goes back to.
      if (st.to === "fonttbl" && was?.st.to !== "fonttbl") { const old = plain; plain = { ...plain, font: fonts.get(deff) ?? fonts.values().next().value ?? "" }; if (was?.st.look === old) was.st = { ...was.st, look: plain }; for (const q of stack) if (q.st.look === old) q.st = { ...q.st, look: plain }; }
      if (st.to === "pict" && was?.st.to !== "pict") { const p = st; st = was!.st; if (!p.hidden) showPicture(); }
      if (was) { st = was.st; if (stack.length) sec = was.sec; }
      if (!stack.length) break;
    } else if (chars !== undefined) {
      if (st.to === "fonttbl") { const n = chars.indexOf(";"); if (font >= 0) fonts.set(font, (fonts.get(font) ?? "") + (n < 0 ? chars : chars.slice(0, n))); if (n >= 0) font = -1; continue; }
      if (st.to === "colortbl") { for (const c of chars) if (c === ";") { colours.push(colours.length ? hex(rgb[0]!, rgb[1]!, rgb[2]!) : ""); rgb = [0, 0, 0]; } continue; }
      if (st.to === "pict") { pic?.hex.push(chars.replace(/[^0-9a-f]/gi, "")); continue; }
      if (st.to === "graphic") { const src = beside?.get(chars.trim().normalize("NFC")); st = { ...st, to: "", hidden: false }; if (src) put(`<img src="${src}" alt="">`, 0); st = { ...st, to: "after" }; continue; }
      if (st.to === "fldinst") { if (fields.length) fields.at(-1)!.code += chars; continue; }
      if (st.to === "sn") { if (shape) shape.name = chars.trim(); continue; }
      if (st.to === "sv") { shape?.set.set(shape.name, chars.trim()); continue; }
      let t = letters(chars);
      const n = Math.min(skip, t.length); skip -= n; t = t.slice(n);
      if (/[\x80-\xff]/.test(t)) t = alphabet().decode(Uint8Array.from(t, (c) => c.charCodeAt(0)));
      say(t.includes("$Scr_") ? t.replace(/<!?\$Scr_\w+::\d+>/g, "") : t);
    } else if (sign !== undefined) { if (sign === "*") star = true; else if (sign === "\n" || sign === "\r") { if (!st.hidden && !st.to) end(); } else say(CHARS[sign] ?? sign); }
    else if (word) {
      const n = num === undefined ? undefined : Number(num), on = n !== 0, px = (n ?? 0) / 15, ignore = star;
      star = false;
      if (word === "bin") { const from = re.lastIndex, long = Math.max(0, n ?? 0); re.lastIndex = from + long; if (pic && st.to === "pict") pic.raw = bytes.subarray(from, from + long); continue; }
      if (HIDE.has(word) || (ignore && !KNOWN.has(word))) { st = { ...st, hidden: true, to: st.to === "pict" || st.to === "fonttbl" ? "skip" : st.to }; continue; }
      if (word === "fonttbl" || word === "colortbl") { st = { ...st, to: word }; continue; }
      if (st.to === "fonttbl") { if (word === "f") { font = n ?? 0; fonts.set(font, ""); } else if (word === "fcharset" && font >= 0 && ALPHABETS[n ?? 0]) alphabets.set(font, ALPHABETS[n ?? 0]!); else if (word === "cpg" && font >= 0 && n) alphabets.set(font, pageName(n)); continue; }
      if (st.to === "colortbl") { const at = ["red", "green", "blue"].indexOf(word); if (at >= 0) rgb[at] = n ?? 0; continue; }
      if (st.to === "skip") continue;
      if (word === "shppict") continue;
      if (word === "pict") { st = { ...st, to: "pict" }; pic = { type: "", w: 0, h: 0, gw: 0, gh: 0, kx: 100, ky: 100, hex: [], raw: null }; continue; }
      if (st.to === "pict") { if (pic) { if (word === "pngblip") pic.type = "png"; else if (word === "jpegblip") pic.type = "jpeg"; else if (word === "emfblip") pic.type = "emf"; else if (word === "wmetafile") pic.type = "wmf"; else if (word === "dibitmap") pic.type = "bmp"; else if (word === "picw") pic.w = n ?? 0; else if (word === "pich") pic.h = n ?? 0; else if (word === "picwgoal") pic.gw = n ?? 0; else if (word === "pichgoal") pic.gh = n ?? 0; else if (word === "picscalex") pic.kx = n || 100; else if (word === "picscaley") pic.ky = n || 100; } continue; }
      if (word === "NeXTGraphic") { st = { ...st, to: "graphic" }; attached = true; continue; }
      if (word === "u") { say(String.fromCharCode((n! + 65536) % 65536)); skip = st.uc; continue; }
      if (word === "uc") { st = { ...st, uc: n ?? 1 }; continue; }
      // ── Fields, notes, headers and boxes ──
      if (word === "field") { fields.push({ code: "", live: false }); const deep = fields.length; const own = stack.at(-1)!, before = own.done; own.done = () => { before?.(); fields.length = Math.min(fields.length, deep - 1); }; continue; }
      if (word === "fldinst") { const was = st; st = { ...st, to: "fldinst" }; stack.at(-1)!.done = () => { const f = fields.at(-1), page = /^\s*(PAGE|NUMPAGES|SECTIONPAGES)\b/i.exec(f?.code ?? "")?.[1]?.toUpperCase(), symbol = /^\s*SYMBOL\s+(\d+)\s+.*?\\f\s*"?([^"\\]+)/i.exec(f?.code ?? ""); const now = st; st = was; if (f && page) { f.live = true; put(`<span data-page="${page === "PAGE" ? "" : "all"}">1</span>`); } else if (symbol) put(escape(signs(symbol[2]!.trim(), String.fromCharCode(Number(symbol[1]))))); else if (/^\s*FORMCHECKBOX/i.test(f?.code ?? "")) put("☐"); st = now; }; continue; }
      if (word === "fldrslt") { if (fields.at(-1)?.live) st = { ...st, hidden: true }; continue; }
      if (word === "chpgn") { put('<span data-page="">1</span>'); continue; }
      if (/^(head|foot)er[lrf]?$/.test(word)) { const key = word.replace(/r$/, "").replace(/^(head|foot)e$/, "$1er"); aside("", (html) => edges.set(key, html.replace(/<[^>]*>/g, "").trim() || html.includes("<img") ? html : "")); continue; }
      if (word === "footnote") { const n = ++foot, was = now, key = `f${n}`; aside(String(n), (html) => { if (/\\ftnalt/.test(s.slice(m!.index, m!.index + 30))) { foot--; last++; closing += html.replace(new RegExp(`>${n}<`), `>${roman(last)}<`); return; } notes.set(key, html); was.bits.push({ html: `<span data-note="${key}"></span>`, look: st.look, n: 0 }); }); continue; }
      if (word === "chftn") { put(now.self || (/\\ftnalt/.test(s.slice(re.lastIndex, re.lastIndex + 60)) ? roman(last + 1) : String(foot + 1))); continue; }
      if (word === "shpinst") { const was = shape, home = now, own: Shape = { x: 0, y: 0, r: 0, b: 0, across: 2, down: 2, wrap: 3, behind: false, name: "", set: new Map(), html: "", pic: "" }; shape = own; st = { ...st, to: "shape" }; stack.at(-1)!.done = () => { shape = was; if (!was) home.beside += boxHtml(own, sec.w - sec.left - sec.right, sec.left); }; continue; }
      if (word === "shprslt") { st = { ...st, hidden: true }; continue; }
      if (st.to === "shape") {
        if (word === "shptxt") { const own = shape; aside("", (html) => { if (own) own.html = html; }); }
        else if (word === "sn" || word === "sv") st = { ...st, to: word };
        else if (shape) { if (word === "shpleft") shape.x = px; else if (word === "shptop") shape.y = px; else if (word === "shpright") shape.r = px; else if (word === "shpbottom") shape.b = px; else if (word === "shpwr") shape.wrap = n ?? 3; else if (word === "shpfblwtxt") shape.behind = n === 1; else if (word === "shpbxpage") shape.across = 1; else if (word === "shpbxmargin") shape.across = 0; else if (word === "shpbypage") shape.down = 1; else if (word === "shpbymargin") shape.down = 0; }
        continue;
      }
      if (st.to === "sv" || st.to === "sn") continue;
      if (word === "nesttableprops") { const outer = row; stack.at(-1)!.done = () => { row = outer; }; continue; }
      if (word in CHARS) { say(CHARS[word]!); continue; }
      if (st.hidden) continue;
      switch (word) {
        // ── Letters ──
        case "plain": st = { ...st, look: plain, font: deff }; break; case "f": st = { ...st, font: n ?? -1 }; set({ font: fonts.get(n ?? -1) ?? "" }); break; case "fs": set({ size: (n || 24) / 1.5 }); break;
        case "b": set({ bold: on }); break; case "i": set({ italic: on }); break; case "strike": case "striked": set({ strike: on }); break; case "caps": set({ caps: on }); break; case "scaps": set({ small: on }); break;
        case "ulnone": set({ under: false }); break; case "ul": case "uld": case "uldash": case "uldashd": case "uldb": case "ulw": case "ulth": case "ulwave": case "ulhair": set({ under: on }); break;
        case "super": set({ up: on ? 1 : 0 }); break; case "sub": set({ up: on ? -1 : 0 }); break; case "nosupersub": set({ up: 0 }); break;
        case "cf": set({ colour: ink(n) }); break; case "cb": case "highlight": case "chcbpat": set({ back: ground(n) }); break; case "v": case "deleted": if (on) st = { ...st, hidden: true }; break;
        // ── Paragraphs ──
        case "par": end(); break; case "line": case "lbr": put("<br>", 0); break;
        case "page": if (now.bits.length || now.beside) end(); now.turn = now.rest = true; break; case "pagebb": lay({ turn: on }); break;
        case "pard": st = { ...st, stand: FLAT, table: false, deep: 0 }; break; case "s": lay({ style: n ?? 0 }); break;
        case "ql": lay({ align: "" }); break; case "qc": lay({ align: "center" }); break; case "qr": lay({ align: "right" }); break; case "qj": lay({ align: "justify" }); break;
        case "li": case "lin": lay({ left: px }); break; case "ri": case "rin": lay({ right: Math.max(0, px) }); break; case "fi": lay({ first: px }); break; case "sb": lay({ before: px }); break; case "sa": lay({ after: px }); break; case "contextualspace": lay({ tight: true }); break; case "keepn": lay({ keep: on }); break;
        case "sl": lay(n ? (/^\s*\\slmult1/.test(s.slice(re.lastIndex, re.lastIndex + 12)) ? { line: Math.abs(n) / 240, high: 0 } : { line: 1, high: Math.abs(n) > 1200 ? 0 : px }) : { line: 1, high: 0 }); break;
        case "cbpat": lay({ back: ground(n) }); break; case "shading": if (n && !st.stand.back) lay({ back: mix("", "", n / 10000) }); break;
        case "tqr": tab.kind = "r"; break; case "tqc": tab.kind = "c"; break; case "tqdec": tab.kind = "d"; break; case "tldot": case "tlmdot": tab.lead = "."; break; case "tlhyph": tab.lead = "-"; break; case "tlul": case "tlth": case "tleq": tab.lead = "_"; break;
        case "tx": if (st.stand.tabs.length < 200) lay({ tabs: [...st.stand.tabs, { at: px, ...tab }].sort((a, b) => a.at - b.at) }); tab = { kind: "l", lead: "" }; break;
        case "brdrt": case "brdrl": case "brdrb": case "brdrr": { const i = "tlbr".indexOf(word[4]!); aimAt((css) => lay({ lines: four(st.stand.lines, i, css === "none" ? "" : css) })); break; }
        case "box": aimAt((css) => lay({ lines: Array(4).fill(css === "none" ? "" : css) as string[] })); break; case "brdrbtw": case "brdrbar": case "chbrdr": aim = null; break;
        case "brdrw": pen.wide = Math.max(0.7, px); trace(); break; case "brdrcf": pen.colour = colour(n); trace(); break;
        // ── Tables ──
        case "intbl": st = { ...st, table: true }; break; case "itap": st = { ...st, deep: n ?? 1, table: (n ?? 1) > 0 }; break;
        case "trowd": row = fresh(); break; case "trleft": row.edges[0] = px; break; case "trgaph": row.pad = [0, px, 0, px]; break; case "trpaddl": row.pad = row.pad.with(3, px); break; case "trpaddr": row.pad = row.pad.with(1, px); break; case "trpaddt": row.pad = row.pad.with(0, px); break; case "trpaddb": row.pad = row.pad.with(2, px); break;
        case "trrh": row.height = Math.abs(px); break; case "trqc": row.align = "center"; break; case "trqr": row.align = "right"; break; case "trhdr": row.head = true; break;
        case "clvmrg": row.next.up = true; break; case "clmrg": row.next.side = true; break; case "clvertalc": row.next.stand = "middle"; break; case "clvertalb": row.next.stand = "bottom"; break; case "clcbpat": row.next.back = ground(n) || undefined; break; case "clshdng": if (n && !row.next.back) row.next.back = mix("", "", n / 10000); break;
        case "clbrdrt": case "clbrdrl": case "clbrdrb": case "clbrdrr": { const i = "tlbr".indexOf(word[6]!), c = row.next; aimAt((css) => { c.lines = four(c.lines, i, css); }); break; }
        case "trbrdrt": case "trbrdrl": case "trbrdrb": case "trbrdrr": case "trbrdrh": case "trbrdrv": { const i = "tlbrhv".indexOf(word[6]!), r = row; aimAt((css) => { r.around = (r.around ?? ["", "", "", "", "", ""]).with(i, css); }); break; }
        case "cellx": if (row.edges.length < 1000) row.edges.push(px); row.cells.push(row.next); row.next = {}; break;
        case "cell": end(1); now.out.cell(1); break; case "nestcell": { const d = Math.max(2, st.deep); end(d); now.out.cell(d); break; } case "row": now.bits = []; now.out.row(row.edges.length > 1 ? { ...row } : null, 1); break; case "nestrow": now.bits = []; now.out.row(row.edges.length > 1 ? { ...row } : null, Math.max(2, st.deep)); break;
        // ── Pages ──
        case "paperw": size({ w: px }); break; case "paperh": size({ h: px }); break; case "margl": size({ left: px }); break; case "margr": size({ right: px }); break; case "margt": size({ top: Math.abs(px) }); break; case "margb": size({ bottom: Math.abs(px) }); break;
        case "facingp": facing = true; break; case "sectd": sec = section(); break; case "sect": if (now.bits.length) end(); now.turn = now.rest = false; turnPage(); break;
        case "sbknone": page({ flows: true }); break; case "titlepg": page({ title: true }); break; case "cols": page({ columns: n ?? 1 }); break; case "colsx": page({ gap: px }); break; case "headery": page({ head: px }); break; case "footery": page({ foot: px }); break; case "pgnstarts": page({ first: n ?? 1 }); break; case "pgnrestart": page({ again: true }); break; case "pgnucrm": page({ numbers: 1 }); break; case "pgnlcrm": page({ numbers: 2 }); break; case "pgnucltr": page({ numbers: 3 }); break; case "pgnlcltr": page({ numbers: 4 }); break;
        case "pgwsxn": page({ w: px }); break; case "pghsxn": page({ h: px }); break; case "marglsxn": page({ left: px }); break; case "margrsxn": page({ right: px }); break; case "margtsxn": page({ top: Math.abs(px) }); break; case "margbsxn": page({ bottom: Math.abs(px) }); break;
        default: if (word in LINES) { pen.kind = LINES[word]!; trace(); }
      }
    }
  }
  letters();
  if (now.bits.length) end();
  if (closing) now.out.raw(`<p style="border-top:1px solid #000;width:192px;margin-top:24px;line-height:8px"><br></p>${closing}`);
  turnPage();
  return bounded({ parts: parts.filter((p, i) => p.html || !i), notes, pictures });
}

function boxHtml(s: Shape, room: number, margin: number): string {
  const w = s.r - s.x, h = s.b - s.y, tint = (n: string, usual: string) => { const v = Number(s.set.get(n) ?? -1); return v < 0 ? usual : hex(v & 255, (v >> 8) & 255, (v >> 16) & 255); };
  if (w <= 0 && h <= 0 || (!s.html && !s.pic && s.set.get("shapeType") === undefined)) return "";
  const { css, fixed } = hung({ x: s.x, y: s.y, w, h, across: s.across, down: s.down, wrap: s.wrap, behind: s.behind }, room, margin), filled = !s.pic && s.set.get("fFilled") !== "0", lined = !s.pic && s.set.get("fLine") !== "0", thick = Math.max(1, Number(s.set.get("lineWidth") ?? 9525) / 9525);
  if (s.set.get("shapeType") === "20") return `<div${fixed ? ' data-fixed=""' : ""} style="${css}width:${Math.max(1, w)}px;height:${Math.max(1, h)}px;${h > w ? "border-left" : "border-top"}:${thick}px solid ${tint("lineColor", "#000000")}"></div>`;
  return `<div${fixed ? ' data-fixed=""' : ""} style="${css}box-sizing:border-box;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;${s.html ? "padding:4.8px 9.6px;overflow:hidden;" : ""}${filled ? `background:${tint("fillColor", "#ffffff")};` : ""}${lined ? `border:${thick.toFixed(1)}px solid ${tint("lineColor", "#000000")};` : ""}${s.set.get("shapeType") === "3" ? "border-radius:50%;" : ""}">${s.pic ? `<img src="${s.pic}" alt="" style="width:100%;height:100%;max-width:none">` : ""}${s.html}</div>`;
}
/** Pictures inside the text are written out as digits. */
function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length > 80e6 ? 0 : hex.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
