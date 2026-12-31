// Things as real objects: a slim case with a printed sleeve under clear film, a book with boards and pages, a record
// half out of its sleeve. Each is lit and photographed once, small or large, and from then on it is only a picture.
import * as T from "three";

export type Finish = "gloss" | "matte" | "satin" | "metal" | "foil";
export interface Art { title: string; year: string; note: string; cover: ImageBitmap | null; seed: number; open?: boolean; /** In millimeters. */ thick?: number; /** Only its back, seen from straight ahead. */ back?: boolean }
export const SOLIDS = ["case", "steel", "tape", "book", "paperback", "sleeve", "frame", "box", "card", "deck"] as const;
export type Solid = (typeof SOLIDS)[number];

/** The angle everything is seen from, and how far above the bottom of its place a thing stands. The same as in scripts/sets. */
const TIP = (9 * Math.PI) / 180, FOOT = 0.0693;
const W = 816, H = 1096, FACE = '"Archivo Variable", Archivo, "Helvetica Neue", Arial, sans-serif', SERIF = '"Iowan Old Style", Palatino, Georgia, serif';
const INKS: [string, string][] = [["#b3261e", "#f6d13c"], ["#1c3f95", "#f2f2f2"], ["#0f6b4a", "#f4e3b2"], ["#5b2a86", "#ffd1e8"], ["#1b1b1f", "#ff6a3d"], ["#c65b12", "#fff3dc"], ["#0b6e7f", "#ffe08a"], ["#7a1f3d", "#f7e7ce"]];

let gl: T.WebGLRenderer | null = null, room: T.Texture | null = null, ripple: T.Texture | null = null, grain: T.Texture | null = null;
const pad = (w: number, h: number): [OffscreenCanvas, OffscreenCanvasRenderingContext2D] => { const c = new OffscreenCanvas(Math.round(w), Math.round(h)); return [c, c.getContext("2d")!]; };
const texture = (c: OffscreenCanvas, colour = true): T.Texture => { const t = new T.CanvasTexture(c as unknown as HTMLCanvasElement); if (colour) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; return t; };

/** The studio: a dark room with a large soft light on the left, a narrow one on the right and a pale floor. */
function studio(r: T.WebGLRenderer): T.Texture {
  const s = new T.Scene(), box = (x: number, y: number, z: number, w: number, h: number, bright: number, turn = 0, tip = 0) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(bright, bright, bright), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); m.rotateZ(turn); m.rotateX(tip); s.add(m); };
  s.background = new T.Color(0.34, 0.345, 0.36);
  box(-6, 4, 6, 5, 8, 5.5); box(7, 2, 3, 1.4, 9, 5); box(0, 9, 1, 9, 5, 3.2); box(0, -6, 2, 14, 10, 0.75); box(3.2, 2.6, 9, 2.2, 7, 2.1, 0.5);
  const p = new T.PMREMGenerator(r), t = p.fromScene(s, 0.018).texture;
  p.dispose();
  return t;
}
/** Hills and valleys as a normal map: film is never quite flat, and cloth never smooth. */
function bumps(size: number, waves: number, deep: number, fine: boolean): T.Texture {
  const [c, g] = pad(size, size), d = g.createImageData(size, size), hgt = new Float32Array(size * size);
  let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, sums = Array.from({ length: waves }, () => [Math.round((rnd() - 0.5) * (fine ? 90 : 9)), Math.round((rnd() - 0.5) * (fine ? 90 : 9)), rnd() * 6.28, 0.4 + rnd()] as const);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { let v = 0; for (const [a, b, p, k] of sums) v += k * Math.sin(((a * x + b * y) / size) * 6.2832 + p); hgt[y * size + x] = v / waves; }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const at = (i: number, j: number) => hgt[((j + size) % size) * size + ((i + size) % size)]!, nx = (at(x - 1, y) - at(x + 1, y)) * deep, ny = (at(x, y - 1) - at(x, y + 1)) * deep, l = Math.hypot(nx, ny, 1), i = (y * size + x) * 4; d.data[i] = (nx / l / 2 + 0.5) * 255; d.data[i + 1] = (ny / l / 2 + 0.5) * 255; d.data[i + 2] = (1 / l / 2 + 0.5) * 255; d.data[i + 3] = 255; }
  g.putImageData(d, 0, 0);
  const t = texture(c, false); t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}
function studioOn(): T.WebGLRenderer {
  if (gl) return gl;
  gl = new T.WebGLRenderer({ canvas: new OffscreenCanvas(W, H) as unknown as HTMLCanvasElement, antialias: true, alpha: true, preserveDrawingBuffer: true });
  gl.toneMapping = T.NoToneMapping; gl.setClearColor(0, 0);
  room = studio(gl); ripple = bumps(256, 14, 5, false); grain = bumps(256, 60, 3.5, true); grain.repeat.set(3, 4);
  return gl;
}

// ── What is printed ─────────────────────────────────────────────────────────

const light = (r: number, g: number, b: number) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
/** The colour a designer would carry over from the front to the back: whatever fills the left edge of the picture. */
function edgeOf(cover: ImageBitmap): [number, number, number] {
  const [, g] = pad(8, 24); g.drawImage(cover, cover.width * 0.02, cover.height * 0.05, cover.width * 0.14, cover.height * 0.9, 0, 0, 8, 24);
  const d = g.getImageData(0, 0, 8, 24).data; let r = 0, q = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) { const hi = Math.max(d[i]!, d[i + 1]!, d[i + 2]!), lo = Math.min(d[i]!, d[i + 1]!, d[i + 2]!), k = 0.15 + (hi - lo) / 255; r += d[i]! * k; q += d[i + 1]! * k; b += d[i + 2]! * k; n += k; }
  return [r / n, q / n, b / n];
}
const css = (c: [number, number, number], k = 1) => `rgb(${c.map((v) => Math.round(Math.min(255, v * k))).join(",")})`;
function lines(g: OffscreenCanvasRenderingContext2D, text: string, room: number): string[] { const out: string[] = []; let l = ""; for (const w of text.split(/\s+/)) { const n = l ? `${l} ${w}` : w; if (l && g.measureText(n).width > room) { out.push(l); l = w; } else l = n; } if (l) out.push(l); return out; }

/** Print is twice as fine when somebody stands right in front of it. */
let sharp = 1;
function front(a: Art, w: number, h: number, serif = false): OffscreenCanvas {
  w *= sharp; h *= sharp;
  if (a.back) return pad(8, 8)[0];
  const [c, g] = pad(w, h), { cover } = a;
  if (cover) {
    const over = Math.max(w / cover.width, h / cover.height), whole = Math.min(w / cover.width, h / cover.height), crop = over / whole;
    g.imageSmoothingQuality = "high";
    // A picture that nearly fits is trimmed, the way a printer would. One of another shape is shown whole, on its own colours.
    if (crop < 1.09) g.drawImage(cover, (w - cover.width * over) / 2, (h - cover.height * over) / 2, cover.width * over, cover.height * over);
    else { g.fillStyle = css(edgeOf(cover), 0.92); g.fillRect(0, 0, w, h); const k = Math.min(over, whole * 1.05); g.drawImage(cover, (w - cover.width * k) / 2, (h - cover.height * k) / 2, cover.width * k, cover.height * k); }
    return c;
  }
  const [paper, ink] = INKS[a.seed % INKS.length]!;
  g.fillStyle = paper; g.fillRect(0, 0, w, h);
  let size = w * 0.16; g.font = `${serif ? 600 : 850} ${size}px ${serif ? SERIF : FACE}`;
  const longest = Math.max(...a.title.split(/\s+/).map((q) => g.measureText(q).width)); if (longest > w * 0.84) size *= (w * 0.84) / longest;
  g.font = `${serif ? 600 : 850} ${size}px ${serif ? SERIF : FACE}`; g.fillStyle = ink; g.textBaseline = "top";
  if (serif) { g.strokeStyle = ink; g.lineWidth = w * 0.006; g.strokeRect(w * 0.06, w * 0.06, w * 0.88, h - w * 0.12); g.textAlign = "center"; lines(g, a.title, w * 0.76).slice(0, 5).forEach((t, i) => g.fillText(t, w / 2, h * 0.2 + i * size * 1.14)); g.font = `500 ${w * 0.07}px ${SERIF}`; g.fillText(a.year, w / 2, h * 0.82); }
  else { const some = lines(g, a.title, w * 0.86).slice(0, 6); some.forEach((t, i) => g.fillText(t, w * 0.07, h * 0.055 + i * size * 1.02)); g.save(); g.beginPath(); const top = h * 0.1 + some.length * size * 1.02; g.rect(0, top, w, h - top); g.clip(); g.beginPath(); g.arc(w * (a.seed % 3 === 0 ? 0.3 : 0.72), h * 0.86, w * 0.5, 0, 7); g.fill(); g.restore(); g.fillStyle = paper; g.font = `800 ${w * 0.1}px ${FACE}`; g.textAlign = "center"; g.fillText(a.year, w * (a.seed % 3 === 0 ? 0.3 : 0.72), h * 0.87); }
  return c;
}
function spine(a: Art, w: number, h: number, serif = false): OffscreenCanvas {
  const [c, g] = pad(w, h), base = a.cover ? edgeOf(a.cover) : null, dark = base ? light(...base) < 0.55 : true, [paper, ink] = INKS[a.seed % INKS.length]!;
  g.fillStyle = base ? css(base, dark ? 0.82 : 1) : paper; g.fillRect(0, 0, w, h);
  const tone = base ? (dark ? "#fff" : "#15161a") : ink; g.fillStyle = tone;
  if (serif) for (const y of [0.05, 0.058, 0.93, 0.938]) g.fillRect(0, h * y, w, h * 0.0028);
  let size = Math.min(w * 0.62, h * 0.062); const font = () => { g.font = `${serif ? 650 : 800} ${size}px ${serif ? SERIF : FACE}`; }, room = h * (a.year && !serif ? 0.72 : 0.8);
  font(); g.fontStretch = "condensed"; const wide = g.measureText(a.title).width; if (wide > room) { size *= Math.max(0.52, room / wide); font(); }
  g.save(); g.translate(w / 2, h * 0.075); g.rotate(Math.PI / 2); g.textBaseline = "middle"; let t = a.title; while (t.length > 3 && g.measureText(t).width > room) t = `${t.slice(0, -2).trimEnd()}…`; g.fillText(t, 0, w * 0.03); g.restore();
  if (a.year && !serif) { g.save(); g.translate(w / 2, h * 0.955); g.rotate(Math.PI / 2); g.textAlign = "right"; g.textBaseline = "middle"; g.globalAlpha = 0.8; g.font = `600 ${Math.min(w * 0.42, h * 0.036)}px ${FACE}`; g.fillText(a.year, 0, w * 0.03); g.restore(); }
  return c;
}

// ── What it is made of ──────────────────────────────────────────────────────

const slabShape = (w: number, h: number, r: number): T.Shape => { const s = new T.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y); return s; };
/** A block with round corners and soft edges all around. */
function slab(w: number, h: number, d: number, r: number, soft: number): T.BufferGeometry { const g = new T.ExtrudeGeometry(slabShape(w - soft * 2, h - soft * 2, Math.max(0.01, r - soft)), { depth: Math.max(0.01, d - soft * 2), bevelEnabled: true, bevelThickness: soft, bevelSize: soft, bevelSegments: 6, curveSegments: 12 }); g.translate(0, 0, -(d - soft * 2) / 2); return g; }
/** A flat piece with round corners, its picture filling it. */
function flat(w: number, h: number, r: number): T.BufferGeometry { const g = new T.ShapeGeometry(slabShape(w, h, r), 10), p = g.attributes.position!, uv = g.attributes.uv!; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5); return g; }

function coat(map: T.Texture | null, finish: Finish, more: T.MeshPhysicalMaterialParameters = {}): T.MeshPhysicalMaterial {
  const by: Record<Finish, T.MeshPhysicalMaterialParameters> = {
    gloss: { roughness: 0.62, clearcoat: 1, clearcoatRoughness: 0.09, clearcoatNormalMap: ripple!, clearcoatNormalScale: new T.Vector2(0.1, 0.1) },
    satin: { roughness: 0.5, clearcoat: 0.45, clearcoatRoughness: 0.38 },
    matte: { roughness: 0.94, normalMap: grain!, normalScale: new T.Vector2(0.16, 0.16), specularIntensity: 0.35 },
    metal: { roughness: 0.3, metalness: 0.82, clearcoat: 0.35, clearcoatRoughness: 0.3 },
    foil: { roughness: 0.42, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12, clearcoatNormalMap: ripple!, clearcoatNormalScale: new T.Vector2(0.08, 0.08) },
  };
  return new T.MeshPhysicalMaterial({ map, envMapIntensity: 1, ...by[finish], ...more });
}
const put = (g: T.Group, geo: T.BufferGeometry, mat: T.Material, x = 0, y = 0, z = 0, turnY = 0): T.Mesh => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = turnY; g.add(m); return m; };

/** What a window and a lamp leave on clear film: soft bands that run across it, bent where the film isn't flat. */
let gleam: T.Texture | null = null;
function shine(g: T.Group, w: number, h: number, r: number, x: number, z: number, much: number): void {
  if (!gleam) {
    const [c, q] = pad(512, 768), d = q.createImageData(512, 768), step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let y = 0; y < 768; y++) for (let i = 0; i < 512; i++) {
      const u = i / 512, v = y / 768, bend = Math.sin(v * 9 + u * 3) * 0.008 + Math.sin(v * 23 - u * 11) * 0.004, t = u + v * 0.42 + bend;
      const big = step(0.02, 0.05, t - 0.05) * (1 - step(0.33, 0.52, t)) * (1 - v * 0.75), thin = step(0, 0.012, t - 0.98) * (1 - step(1.03, 1.05, t)) * 0.55, rim = Math.exp(-u * 42) * 0.55 + Math.exp(-(1 - u) * 60) * 0.3 + Math.exp(-v * 60) * 0.4;
      const n = (y * 512 + i) * 4; d.data[n] = d.data[n + 1] = d.data[n + 2] = 255; d.data[n + 3] = Math.min(1, big * 0.62 + thin + rim) * 255;
    }
    q.putImageData(d, 0, 0); gleam = texture(c);
  }
  put(g, flat(w, h, r), new T.MeshBasicMaterial({ map: gleam, transparent: true, opacity: much, depthWrite: false }), x, 0, z);
}

/** Light broken into colours, in slanting bands with a fine glitter, laid over what is printed. */
function foil(c: OffscreenCanvas, seed: number): void {
  const g = c.getContext("2d")!, w = c.width, h = c.height, turn = 0.5 + (seed % 7) * 0.09, dx = Math.cos(turn) * w * 1.5, dy = Math.sin(turn) * h * 1.2, band = g.createLinearGradient(w / 2 - dx / 2, h / 2 - dy / 2, w / 2 + dx / 2, h / 2 + dy / 2);
  for (let i = 0; i <= 36; i++) band.addColorStop(i / 36, `hsl(${(i * 40 + (seed % 360)) % 360} 95% ${i % 3 ? 58 : 74}%)`);
  g.save(); g.globalCompositeOperation = "overlay"; g.globalAlpha = 0.3; g.fillStyle = band; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = "color-dodge"; g.globalAlpha = 0.11; g.fillRect(0, 0, w, h);
  let s = (seed % 9973) + 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; g.globalAlpha = 1;
  for (let i = 0; i < 900; i++) { g.fillStyle = `hsl(${rnd() * 360} 100% 82% / ${0.08 + rnd() * 0.3})`; const x = rnd() * w, y = rnd() * h, r = 1 + rnd() ** 4 * 9; g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r * 0.5, y); g.lineTo(x, y + r); g.lineTo(x - r * 0.5, y); g.fill(); }
  g.restore();
}
/** The back of cards that have none of their own. */
function cardBack(a: Art): OffscreenCanvas {
  const [c, g] = pad(756, 1056), [paper, ink] = INKS[a.seed % INKS.length]!; g.fillStyle = "#f6f1e6"; g.fillRect(0, 0, 756, 1056); g.beginPath(); g.roundRect(44, 44, 668, 968, 26); g.fillStyle = paper; g.fill(); g.clip(); g.strokeStyle = ink; g.globalAlpha = 0.55; g.lineWidth = 5;
  for (let x = -1100; x < 1800; x += 46) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 1056, 1056); g.moveTo(x + 1056, 0); g.lineTo(x, 1056); g.stroke(); } g.globalAlpha = 1; g.fillStyle = paper; g.beginPath(); g.ellipse(378, 528, 190, 250, 0, 0, 7); g.fill(); g.lineWidth = 9; g.stroke();
  g.fillStyle = ink; g.textAlign = "center"; g.textBaseline = "middle"; let size = 96; g.font = `850 ${size}px ${FACE}`; const some = lines(g, a.title, 320).slice(0, 3), wide = Math.max(...some.map((t) => g.measureText(t).width)); if (wide > 320) { size *= 320 / wide; g.font = `850 ${size}px ${FACE}`; } some.forEach((t, i) => g.fillText(t, 378, 528 + (i - (some.length - 1) / 2) * size * 1.05)); return c;
}
interface Made { group: T.Group; w: number; h: number; d: number; turn: number; /** How much of the frame its height may take. */ high: number }
/** Sizes are in millimetres. The spine is on the left, and everything stands on y = 0 minus half its height. */
function make(kind: Solid, a: Art, finish: Finish | undefined): Made {
  const g = new T.Group(), f = finish ?? ({ case: "gloss", steel: "metal", tape: "satin", book: "satin", paperback: "matte", sleeve: "satin", frame: "matte", box: "matte", card: "gloss", deck: "satin" } as const)[kind];
  if (kind === "case" || kind === "tape" || kind === "steel") {
    const [w, h, d, r, soft] = kind === "tape" ? [128, 204, 25, 7, 2.6] : kind === "steel" ? [130, 184, 12, 4.5, 1.8] : [130, 190, 14, 3.4, 1.5], shell = kind === "tape" ? "#e9e6dd" : kind === "steel" ? "#b9bdc4" : "#101114";
    put(g, slab(w, h, d, r, soft), new T.MeshPhysicalMaterial({ color: shell, roughness: kind === "steel" ? 0.28 : f === "matte" ? 0.6 : 0.3, metalness: kind === "steel" ? 1 : 0, clearcoat: kind === "tape" ? 0.2 : 0 }));
    const edge = kind === "steel" ? soft : kind === "tape" ? 5 : 2.6, fw = w - edge * 2 + (kind === "steel" ? 0 : edge * 0.7), fh = h - edge * 2, shift = kind === "steel" ? 0 : -edge * 0.35;
    put(g, flat(fw, fh, Math.max(0.6, r - soft)), coat(texture(front(a, 760, (760 * fh) / fw)), f), shift, 0, d / 2 + 0.06);
    if (f === "gloss" || f === "foil" || f === "metal" || f === "satin") shine(g, fw, fh, Math.max(0.6, r - soft), shift, d / 2 + 0.12, f === "gloss" || f === "foil" ? 0.62 : f === "metal" ? 0.34 : 0.26);
    const sw = d - soft * 1.5, sh = h - edge * 2;
    put(g, flat(sw, sh, 0.5), coat(texture(spine(a, 150, (150 * sh) / sw)), f), -w / 2 - 0.06, 0, 0, -Math.PI / 2);
    return { group: g, w, h, d, turn: 0.42, high: kind === "tape" ? 0.91 : 0.895 };
  }
  if (kind === "book" || kind === "paperback") {
    const hard = kind === "book", w = hard ? 136 : 126, h = hard ? 208 : 196, d = a.thick ?? (hard ? 24 : 15), cov = front(a, 760, (760 * h) / w, hard), q = cov.getContext("2d")!, hinge = q.createLinearGradient(0, 0, 90 * sharp, 0);
    // The groove where the cover folds, or the crease of a paperback that has been read.
    for (const [at, dark, k] of hard ? ([[0, 0, 0.12], [0.45, 0, 0.05], [0.66, 0, 0.4], [0.78, 1, 0.2], [1, 1, 0]] as const) : ([[0, 0, 0.1], [0.5, 0, 0], [0.62, 0, 0.16], [0.7, 1, 0.12], [1, 1, 0]] as const)) hinge.addColorStop(at, dark ? `rgba(255,255,255,${k})` : `rgba(0,0,0,${k})`);
    q.fillStyle = hinge; q.fillRect(0, 0, 90 * sharp, cov.height);
    const [pc, pg] = pad(64, 512); pg.fillStyle = "#efe7d6"; pg.fillRect(0, 0, 64, 512); for (let i = 0; i < 64; i += 2) { pg.fillStyle = `rgba(90,70,40,${0.08 + ((i * 7) % 5) * 0.035})`; pg.fillRect(i, 0, 1, 512); }
    const paper = new T.MeshStandardMaterial({ map: texture(pc), roughness: 1 }), inset = hard ? 3.2 : 0;
    put(g, new T.BoxGeometry(w - 4 - inset, h - inset * 2, d - (hard ? 4.4 : 0.8)), paper, hard ? 0 : 1);
    const board = coat(texture(cov), f), edge = new T.MeshStandardMaterial({ color: a.cover ? css(edgeOf(a.cover), 0.7) : INKS[a.seed % INKS.length]![0], roughness: 0.8 });
    if (hard) { put(g, slab(w, h, 2.4, 1.2, 0.8), edge, 0, 0, d / 2 - 1.2); put(g, slab(w, h, 2.4, 1.2, 0.8), edge, 0, 0, -d / 2 + 1.2); }
    put(g, flat(w - (hard ? 0.8 : 0), h - (hard ? 0.8 : 0), hard ? 0.8 : 0.3), board, 0, 0, d / 2 + 0.06);
    // A rounded back for boards, a flat one for paper.
    const round = hard ? 5 : 0.6, back = new T.CylinderGeometry(1, 1, h, 28, 1, true, Math.PI, Math.PI), p = back.attributes.position!, uv = back.attributes.uv!;
    for (let i = 0; i < p.count; i++) { p.setXYZ(i, p.getX(i) * round, p.getY(i), p.getZ(i) * (d / 2)); uv.setX(i, p.getZ(i) / d + 0.5); }
    back.computeVertexNormals();
    put(g, back, coat(texture(spine(a, 190, (190 * h) / d, hard)), f, { side: T.DoubleSide }), -w / 2 + 0.3);
    return { group: g, w: w + round, h, d, turn: 0.44, high: hard ? 0.89 : 0.85 };
  }
  if (kind === "card") {
    // Straight ahead, the way it lies in the pocket of a binder.
    const k = a.cover ? a.cover.width / a.cover.height : 0.716, h = k > 0.92 ? 66 / Math.min(1.6, k) : 88, w = Math.abs(k - 0.716) < 0.03 ? 63 : h * Math.max(0.45, Math.min(1.6, k)), r = 3.1, art = front(a, Math.round(w * 13), h * 13); if (f === "foil") foil(art, a.seed);
    put(g, slab(w + 1.6, h + 1.6, 0.9, r, 0.25), new T.MeshPhysicalMaterial({ color: "#eef2f5", transparent: true, opacity: 0.3, roughness: 0.15, clearcoat: 1 }));
    // Straight on, film would throw the whole room back at you and wash the print out.
    put(g, flat(w, h, r), coat(texture(art), f, { envMapIntensity: f === "foil" ? 0.5 : 0.22, specularIntensity: 0.3 }), 0, 0, 0.5);
    if (f !== "matte") shine(g, w, h, r, 0, 0.56, 0.13);
    return { group: g, w, h, d: 1, turn: 0, high: h < 80 ? 0.5 : 0.88 };
  }
  if (kind === "deck") {
    const k = a.cover ? a.cover.width / a.cover.height : 0.716, h = 88, w = Math.abs(k - 0.716) < 0.03 ? 63 : h * Math.max(0.5, Math.min(0.9, k)), many = 26, thin = 0.86, art = a.cover ? front(a, Math.round(w * 12), 1056) : cardBack(a), rnd = (n: number) => (((a.seed % 997) * 31 + n * 7919) % 101) / 101 - 0.5;
    for (let i = 0; i < many; i++) { const m = put(g, slab(w, h, thin - 0.1, 3.1, 0.16), new T.MeshStandardMaterial({ color: i % 5 === 2 ? "#cfcac0" : i % 2 ? "#f3efe6" : "#e4dfd4", roughness: 0.8 }), rnd(i) * 0.9, rnd(i + 50) * 0.3, (i - many / 2) * thin); m.rotation.z = rnd(i + 99) * 0.012; }
    put(g, flat(w, h, 3.1), coat(texture(art), f), rnd(many - 1) * 0.9, rnd(many + 49) * 0.3, (many / 2 - 0.5) * thin + 0.06);
    return { group: g, w, h, d: many * thin, turn: 0.5, high: 0.62 };
  }
  if (kind === "sleeve") {
    const s = 200, [vc, v] = pad(1024, 1024), ring = v.createConicGradient(0.5, 512, 512);
    for (let i = 0; i <= 24; i++) ring.addColorStop(i / 24, i % 6 === 2 ? "#5d5f66" : i % 6 === 3 ? "#2b2c30" : "#131316");
    v.fillStyle = ring; v.beginPath(); v.arc(512, 512, 510, 0, 7); v.fill(); for (let r = 180; r < 505; r += 3) { v.strokeStyle = `rgba(0,0,0,${0.18 + ((r * 13) % 7) * 0.05})`; v.lineWidth = r % 61 < 3 ? 5 : 1.2; v.beginPath(); v.arc(512, 512, r, 0, 7); v.stroke(); }
    v.fillStyle = INKS[a.seed % INKS.length]![0]; v.beginPath(); v.arc(512, 512, 168, 0, 7); v.fill(); v.fillStyle = "#0c0c0e"; v.beginPath(); v.arc(512, 512, 12, 0, 7); v.fill();
    put(g, new T.CircleGeometry(s * 0.475, 96), new T.MeshPhysicalMaterial({ map: texture(vc), transparent: true, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 }), s * 0.3, 0, -0.4);
    const d = a.back ? (a.thick ?? 10) : 3;
    put(g, slab(s, s, d, 1.1, 0.7), new T.MeshStandardMaterial({ color: "#ded8ca", roughness: 0.9 }), 0, 0, d / 2 - 0.3);
    if (a.back) put(g, flat(d - 0.6, s - 0.6, 0.4), coat(texture(spine(a, 120, (120 * s) / d)), f), -s / 2 - 0.06, 0, d / 2 - 0.3, -Math.PI / 2);
    put(g, flat(s - 1, s - 1, 0.8), coat(texture(front(a, 900, 900)), f), 0, 0, 2.8);
    return { group: g, w: s * 1.42, h: s, d: 4, turn: 0.26, high: 0.62 };
  }
  if (kind === "frame") {
    const ratio = a.cover ? Math.max(0.55, Math.min(1.5, a.cover.width / a.cover.height)) : 0.72, h = ratio > 0.8 ? 190 / ratio * 0.8 : 190, w = h * ratio, bar = 9, matW = 17, wood = new T.MeshPhysicalMaterial({ color: ["#2a1c14", "#15161a", "#8b6237", "#e9e5da"][a.seed % 4], roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.35 }), W2 = w + (matW + bar) * 2, H2 = h + (matW + bar) * 2;
    for (const [len, x, y, z] of [[W2, 0, H2 / 2 - bar / 2, 0], [W2, 0, -H2 / 2 + bar / 2, 0], [H2 - bar * 2, -W2 / 2 + bar / 2, 0, 1], [H2 - bar * 2, W2 / 2 - bar / 2, 0, 1]] as const) put(g, z ? slab(bar, len, 13, 1.4, 1.3) : slab(len, bar, 13, 1.4, 1.3), wood, x, y);
    put(g, new T.PlaneGeometry(W2 - bar * 2, H2 - bar * 2), new T.MeshStandardMaterial({ color: "#f7f5ef", roughness: 1 }), 0, 0, -1);
    put(g, new T.PlaneGeometry(w, h), coat(texture(front(a, 800, 800 / ratio)), "gloss", { clearcoatRoughness: 0.03, clearcoatNormalScale: new T.Vector2(0.02, 0.02) }), 0, 0, -0.6);
    shine(g, W2 - bar * 2, H2 - bar * 2, 0.2, 0, -0.3, 0.42);
    return { group: g, w: W2, h: H2, d: 13, turn: 0.2, high: 0.84 };
  }
  // A box for papers, with a lid that lifts.
  const w = 200, h = 128, d = 150, [bc, b] = pad(1024, 660), card = (c: string) => new T.MeshStandardMaterial({ color: c, roughness: 0.95, normalMap: grain!, normalScale: new T.Vector2(0.35, 0.35) });
  b.fillStyle = "#c49a66"; b.fillRect(0, 0, 1024, 660); for (let i = 0; i < 1024; i += 6) { b.fillStyle = `rgba(80,50,20,${0.03 + ((i * 11) % 5) * 0.012})`; b.fillRect(i, 0, 2, 660); }
  b.fillStyle = "#3d2a17"; b.beginPath(); b.roundRect(422, 168, 180, 50, 25); b.fill();
  b.fillStyle = "#fffdf6"; b.fillRect(212, 270, 600, 310); b.strokeStyle = "#a93a2c"; b.lineWidth = 6; b.strokeRect(226, 284, 572, 282); b.fillStyle = "#22201c"; b.textBaseline = "top"; b.font = `750 74px ${FACE}`; lines(b, a.title, 530).slice(0, 2).forEach((t, i) => b.fillText(t, 250, 312 + i * 80)); b.font = `600 38px ${FACE}`; b.fillStyle = "#6d675c"; b.fillText(a.note, 250, 500);
  put(g, slab(w, h, d, 1.6, 1), card("#b98e5a")); put(g, flat(w - 2, h - 2, 1), new T.MeshStandardMaterial({ map: texture(bc), roughness: 0.95 }), 0, 0, d / 2 + 0.06);
  const lid = new T.Group(); put(lid, slab(w + 7, 34, d + 7, 1.8, 1.2), card("#cda471")); lid.position.set(0, h / 2 - 13, 0);
  if (a.open) { lid.position.set(-10, h / 2 + 40, -34); lid.rotation.set(-0.34, 0, 0.1); [["#ffffff", -36, 0.05, 40], ["#f3eee0", 22, -0.04, 18], ["#ffffff", 0, 0.015, -8]].forEach(([c, x, z, deep]) => { const m = put(g, new T.BoxGeometry(118, 92, 0.6), new T.MeshStandardMaterial({ color: c as string, roughness: 1 }), x as number, h / 2 + 6, deep as number); m.rotation.z = z as number; }); }
  g.add(lid);
  return { group: g, w: w + 40, h: a.open ? h + 100 : h + 8, d, turn: 0.4, high: a.open ? 0.78 : 0.52 };
}

const shadows = new Map<string, OffscreenCanvas>();
/** The back of one, cut to its own width, `room` pixels of the wall on each side left for the shadow. */
export function photographBack(kind: Solid, a: Art, finish: Finish | undefined, scale: number, wide: number, room: number): OffscreenCanvas {
  const all = photograph(kind, { ...a, back: true }, finish, scale), [c, g] = pad((wide + room * 2) * scale, H * scale);
  g.drawImage(all, -(W / 2 - wide / 2 - room) * scale, 0);
  return c;
}
/** Photographs one. The picture is as wide and high as a page on the wall, `scale` times its size. */
export function photograph(kind: Solid, a: Art, finish: Finish | undefined, scale: number): OffscreenCanvas {
  sharp = scale > 1.5 ? 2 : 1;
  const r = studioOn(), m = make(kind, a, finish), s = new T.Scene(), pw = Math.round(W * scale), ph = Math.round(H * scale);
  s.environment = room; s.environmentIntensity = 0.86;
  const key = new T.DirectionalLight("#fff", 1.05); key.position.set(-3, 5, 7); s.add(key);
  m.group.rotation.y = a.back ? Math.PI / 2 : m.turn; s.add(m.group);
  const box = new T.Box3().setFromObject(m.group), size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3());
  // Seen from nine degrees above, like the shelves in scripts/sets, but with a shifted lens, so that what stands upright stays upright.
  const tall = Math.max(size.y / m.high, size.x / 0.9 / (W / H)), far = tall * 3.8, up = Math.tan(TIP) * far, y0 = box.min.y, close = far * 0.6, cam = new T.PerspectiveCamera(15, W / H, close, far * 3), n = close / far, half = (tall * W) / H / 2, low = y0 - FOOT * tall;
  cam.position.set(mid.x, y0 + up, mid.z + far); cam.near = close; cam.far = far * 3;
  cam.projectionMatrix.makePerspective(-half * n, half * n, (low + tall - y0 - up) * n, (low - y0 - up) * n, close, far * 3); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  r.setSize(pw, ph, false); r.setRenderTarget(null);
  const [c, g] = pad(pw, ph), pic = r.domElement as unknown as OffscreenCanvas;
  // Its shadow is its own outline, thrown on what it stands on and on the wall behind. Many small lamps next to each other make one large one: sharp where it touches, soft further away.
  // Two cases throw the same shadow, so each kind is worked out once.
  const like = `${kind} ${a.open ? 1 : 0} ${a.back ? 1 : 0} ${a.thick ?? 0} ${scale} ${m.w.toFixed(0)} ${m.h.toFixed(0)}`, had = shadows.get(like), wall = mid.z - Math.max(size.z / 2 + tall * 0.012, tall * 0.042), many = scale < 0.4 ? 8 : 20, ink = new T.MeshBasicMaterial({ color: 0, side: T.DoubleSide }), away = [new T.Plane(new T.Vector3(0, 1, 0), -y0), new T.Plane(new T.Vector3(0, 0, 1), -wall)], [soft, q] = had ? [had, null] : pad(pw, ph);
  if (q) {
  s.overrideMaterial = ink; s.matrixAutoUpdate = false; const flatOut = new T.Matrix4(); q.globalCompositeOperation = "lighter";
  for (let i = 0; i < many; i++) {
    const t = i * 2.39996, e = Math.sqrt((i + 0.5) / many), lx = -0.5 + Math.cos(t) * e * 0.3, ly = 0.95 + Math.sin(t) * e * 0.3, lz = 0.95;
    for (const side of [0, 1]) {
      if (side) flatOut.set(1, 0, -lx / lz, (lx / lz) * wall, 0, 1, -ly / lz, (ly / lz) * wall, 0, 0, 0, wall + 0.02, 0, 0, 0, 1); else flatOut.set(1, -lx / ly, 0, (lx / ly) * y0, 0, 0, 0, y0 + 0.02, 0, -lz / ly, 1, (lz / ly) * y0, 0, 0, 0, 1);
      m.group.updateMatrix(); m.group.matrixAutoUpdate = false; const own = m.group.matrix.clone(); m.group.matrix.premultiply(flatOut); r.clippingPlanes = [away[1 - side]!]; r.render(s, cam); m.group.matrix.copy(own); m.group.matrixWorldNeedsUpdate = true;
      q.globalAlpha = (side ? 0.5 : 0.62) / many; q.drawImage(pic, 0, 0);
    }
  }
  // And the dark line under it, where no light gets in at all.
  for (const [d, k] of [[0.004, 0.5], [0.014, 0.28]] as const) { flatOut.set(1, 0, 0, 0, 0, 0, 0, y0 + 0.02, 0, 0, 1, 0, 0, 0, 0, 1); const own = m.group.matrix.clone(); m.group.matrix.premultiply(flatOut); r.clippingPlanes = []; r.render(s, cam); m.group.matrix.copy(own); q.globalAlpha = k; q.filter = `blur(${ph * d}px)`; q.drawImage(pic, 0, 0); q.filter = "none"; }
  const [out, o] = pad(pw, ph); o.filter = `blur(${4 * scale}px)`; o.drawImage(soft, 0, 0); shadows.set(like, out); if (shadows.size > 24) shadows.delete(shadows.keys().next().value!);
  }
  g.drawImage(shadows.get(like)!, 0, 0);
  s.overrideMaterial = null; r.clippingPlanes = []; m.group.matrixWorldNeedsUpdate = true; ink.dispose(); r.render(s, cam);
  g.drawImage(r.domElement as unknown as OffscreenCanvas, 0, 0);
  const seen = new Set<T.Texture>(); m.group.traverse((o) => { const q = o as T.Mesh; if (!q.isMesh) return; q.geometry.dispose(); const mat = q.material as T.MeshPhysicalMaterial; if (mat.map && mat.map !== gleam) seen.add(mat.map); mat.dispose(); }); for (const t of seen) t.dispose();
  return c;
}

/** For computers without 3D: the front, with a soft shadow. */
export function plainly(a: Art, scale: number): OffscreenCanvas {
  const [c, g] = pad(W * scale, H * scale), w = 640 * scale, h = 930 * scale, x = (W * scale - w) / 2, y = 90 * scale;
  g.shadowColor = "rgba(0,0,0,.5)"; g.shadowBlur = 26 * scale; g.shadowOffsetY = 8 * scale; g.fillStyle = "#15161a"; g.beginPath(); g.roundRect(x - 9 * scale, y - 9 * scale, w + 18 * scale, h + 18 * scale, 16 * scale); g.fill(); g.shadowColor = "transparent";
  g.drawImage(front(a, w, h), x, y);
  return c;
}
/** The same for the back of one, as wide as `photographBack` makes it. */
export function plainlyBack(a: Art, scale: number, wide: number, room: number, serif: boolean): OffscreenCanvas {
  const [c, g] = pad((wide + room * 2) * scale, H * scale), w = Math.max(1, wide * scale), h = 930 * scale, x = room * scale, y = 90 * scale;
  g.shadowColor = "rgba(0,0,0,.4)"; g.shadowBlur = 12 * scale; g.shadowOffsetY = 6 * scale; g.fillStyle = "#15161a"; g.fillRect(x, y, w, h); g.shadowColor = "transparent";
  g.drawImage(spine(a, w, h, serif), x, y);
  return c;
}
