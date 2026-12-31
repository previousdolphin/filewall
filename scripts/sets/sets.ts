// Builds the sets that come with FileWall: shelves and walls, one bay each, that repeat without a seam in both
// directions. Run by scripts/sets/make.mjs, and only when a set is added or changed. The pictures are kept in src/sets.
import * as T from "three";

const W = 816, H = 1096, TIP = (9 * Math.PI) / 180, B = H / Math.cos(TIP), DEEP = 380;
type Mat = { map?: string; tint?: string; rough?: number; metal?: number; u?: number; v?: number; bump?: number; glow?: string; /** Only its weave or relief, not its colour. */ plain?: boolean; coat?: number };
interface SetPlan { back: Mat; board?: Mat; lip?: Mat; high?: number; grooves?: number; pegs?: boolean; folds?: boolean; lamp?: string; rail?: string; bead?: boolean; brackets?: boolean; bright?: number; low?: number; cork?: boolean; pocket?: boolean }
export const PLANS: Record<string, SetPlan> = {
  shop: { back: { tint: "#f1f2f4", rough: 0.5, map: "white_plaster_02", plain: true, u: 2, v: 3, bump: 0.15 }, grooves: 8, board: { tint: "#fbfbfc", rough: 0.35 }, lip: { tint: "#0c8f86", rough: 0.3, coat: 0.6 }, high: 50, bright: 1.55 },
  oak: { back: { map: "oak_veneer_01", u: 1, v: 1, rough: 0.7 }, board: { map: "oak_veneer_01", u: 1, v: 1 }, lip: { map: "oak_veneer_01", u: 1, v: 1, tint: "#fff3df" }, high: 46, bright: 1.75 },
  walnut: { back: { map: "smoked_walnut_veneer", u: 1, v: 1, tint: "#b9a294" }, board: { map: "smoked_walnut_veneer", u: 1, v: 1, tint: "#e6cbb5" }, lip: { map: "smoked_walnut_veneer", u: 1, v: 1, tint: "#ffe2c9", coat: 0.5 }, bead: true, high: 54, bright: 1.95 },
  rosewood: { back: { map: "rosewood_veneer1", u: 1, v: 1, tint: "#a88a80" }, board: { map: "rosewood_veneer1", u: 1, v: 1 }, lip: { map: "rosewood_veneer1", u: 1, v: 1, coat: 0.9 }, bead: true, lamp: "#ffcf94", high: 50, bright: 2.5 },
  ply: { back: { map: "plywood", u: 1, v: 1, tint: "#fff7ea" }, pegs: true, board: { map: "plywood", u: 1, v: 1 }, lip: { map: "plywood", u: 1, v: 6 }, high: 34, bright: 2.0 },
  loft: { back: { map: "red_brick_03", u: 1, v: 1, bump: 1.6 }, board: { map: "weathered_brown_planks", u: 1, v: 1 }, lip: { map: "weathered_brown_planks", u: 1, v: 1 }, brackets: true, high: 52, bright: 1.9 },
  concrete: { back: { map: "grey_plaster", u: 1, v: 1, bump: 1.2 }, board: { map: "grey_plaster", u: 1, v: 1 }, lip: { map: "grey_plaster", u: 1, v: 1, tint: "#f3f3f3" }, lamp: "#fff1dc", high: 62, bright: 1.75 },
  marble: { back: { map: "marble_01", u: 1, v: 1, rough: 0.25, coat: 0.6 }, board: { map: "marble_01", u: 1, v: 1, rough: 0.2, coat: 0.8 }, lip: { tint: "#d9a94f", metal: 1, rough: 0.26 }, high: 26, bright: 1.6 },
  steel: { back: { map: "painted_metal_shutter", u: 1, v: 1, tint: "#c7cfd6" }, board: { map: "blue_metal_plate", u: 1, v: 1, tint: "#cfd8df" }, lip: { map: "blue_metal_plate", u: 1, v: 1 }, high: 44, bright: 1.75 },
  velvet: { back: { map: "crepe_satin", tint: "#8e0f22", u: 2, v: 3, rough: 0.75 }, folds: true, board: { map: "dark_wood", u: 1, v: 1 }, lip: { tint: "#d6a642", metal: 1, rough: 0.3 }, lamp: "#ffd9a0", high: 30, bright: 2.1 },
  night: { back: { tint: "#23232d", rough: 0.55, map: "white_plaster_02", plain: true, u: 2, v: 3, bump: 0.3 }, board: { tint: "#17171d", rough: 0.25, coat: 0.8 }, lip: { tint: "#ff3fa4", glow: "#ff3fa4" }, lamp: "#ff4fb0", high: 16, bright: 1.6 },
  brick: { back: { map: "red_brick_03", u: 1, v: 1, bump: 2 }, low: 1, bright: 1.75 }, plaster: { back: { map: "painted_plaster_wall", tint: "#f4f2ee", plain: true, u: 1, v: 1, bump: 1 }, low: 1, bright: 1.6 },
  linen: { back: { map: "rough_linen", plain: true, tint: "#d8cdb6", u: 2, v: 3, bump: 1.2 }, low: 1, bright: 1.5 }, desk: { back: { map: "dark_wood", u: 1, v: 1, bump: 1.2, coat: 0.3 }, low: 1, bright: 1.8 }, leather: { back: { map: "leather_red_02", u: 2, v: 3, bump: 1.4, rough: 0.6 }, low: 1, bright: 2.2 },
  binder: { back: { map: "rough_linen", plain: true, tint: "#24262c", u: 3, v: 4, bump: 0.7, rough: 0.8 }, pocket: true, low: 1, bright: 1.7 },
  cork: { back: { rough: 1, bump: 1.4 }, cork: true, low: 1, bright: 1.3 },
};

const loader = new T.TextureLoader(), had = new Map<string, Promise<T.Texture>>();
const load = (n: string, colour: boolean) => { let t = had.get(n); if (!t) had.set(n, (t = loader.loadAsync(`/tex/${n}.jpg`).then((q) => { q.wrapS = q.wrapT = T.RepeatWrapping; q.anisotropy = 16; if (colour) q.colorSpace = T.SRGBColorSpace; return q; }))); return t; };
async function mat(m: Mat, turned = false): Promise<T.MeshPhysicalMaterial> {
  const out = new T.MeshPhysicalMaterial({ color: m.tint ?? "#fff", roughness: m.rough ?? (m.map ? 1 : 0.5), metalness: m.metal ?? 0, clearcoat: m.coat ?? 0, clearcoatRoughness: 0.25 });
  if (m.glow) { out.emissive.set(m.glow); out.emissiveIntensity = 1.6; }
  if (m.map) { const all = await Promise.all([load(`${m.map}_d`, true), load(`${m.map}_n`, false), load(`${m.map}_r`, false)]), [d, n, r] = all.map((t) => { const q = t.clone(); q.repeat.set(m.u ?? 1, m.v ?? 1); if (turned) { q.rotation = Math.PI / 2; } q.needsUpdate = true; return q; }); if (!m.plain) out.map = d!; out.normalMap = n!; out.normalScale.set(m.bump ?? 1, m.bump ?? 1); if (m.rough === undefined) out.roughnessMap = r!; }
  return out;
}
function corkboard(): { d: T.Texture; n: T.Texture } {
  const S = 1024, mk = () => { const c = document.createElement("canvas"); c.width = c.height = S; return [c, c.getContext("2d")!] as const; }, [a, g] = mk(), [b, q] = mk(); let s = 77; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = "#b98550"; g.fillRect(0, 0, S, S); q.fillStyle = "#808080"; q.fillRect(0, 0, S, S);
  for (let i = 0; i < 15000; i++) { const x = rnd() * S, y = rnd() * S, r = 2 + rnd() ** 3 * 11, t = rnd(), n = 5 + Math.floor(rnd() * 4), turn = rnd() * 6, col = `hsl(${26 + rnd() * 9} ${38 + rnd() * 22}% ${t < 0.12 ? 22 + rnd() * 12 : 46 + rnd() * 24}%)`, high = `rgb(${Array(3).fill(Math.round(t < 0.12 ? 60 : 110 + rnd() * 90)).join()})`; for (const [c, f] of [[g, col], [q, high]] as const) { c.fillStyle = f; for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { if (x + dx < -20 || x + dx > S + 20 || y + dy < -20 || y + dy > S + 20) continue; c.beginPath(); for (let k = 0; k < n; k++) { const w = turn + (k / n) * 6.28, l = r * (0.7 + ((k * 37 + i) % 10) / 20); c.lineTo(x + dx + Math.cos(w) * l, y + dy + Math.sin(w) * l * 0.8); } c.fill(); } } }
  const wrap = (c: HTMLCanvasElement, col: boolean) => { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; if (col) t.colorSpace = T.SRGBColorSpace; return t; }; return { d: wrap(a, true), n: wrap(b, false) };
}

export async function build(name: string, px: number, lights: number): Promise<HTMLCanvasElement> {
  const p = PLANS[name]!, s = new T.Scene(), r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }), w = Math.round(W * px), h = Math.round(H * px);
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFShadowMap; r.setSize(w, h, false); r.toneMapping = T.NoToneMapping;
  const add = (g: T.BufferGeometry, m: T.Material, x: number, y: number, z: number) => { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; s.add(o); return o; };
  // Whatever a surface is made of is laid on by its place in the room, so it goes on over the edge of the bay.
  const by = (g: T.BufferGeometry, ox: number, oy: number, oz: number, way: "wall" | "floor") => { const q = g.attributes.position!, uv = g.attributes.uv!, nn = g.attributes.normal!; for (let i = 0; i < q.count; i++) { const x = q.getX(i) + ox, y = q.getY(i) + oy, z = q.getZ(i) + oz; uv.setXY(i, x / W, Math.abs(nn.getY(i)) > 0.7 ? z / W : y / (way === "wall" ? B : W)); } return g; };
  const back = await mat(p.back);
  if (p.cork) { const c = corkboard(); c.d.repeat.set(1, 1); back.map = c.d; back.bumpMap = c.n; back.bumpScale = 3; back.color.set("#fff"); }
  if (p.folds) { const g = new T.PlaneGeometry(W * 5, B * 5, 1600, 1), q = g.attributes.position!; for (let i = 0; i < q.count; i++) { const x = (q.getX(i) / W) * Math.PI * 2; q.setZ(i, Math.sin(x * 9) * 13 + Math.sin(x * 5 + 1) * 9 + Math.sin(x * 14 + 2) * 4); } g.computeVertexNormals(); add(by(g, 0, 0, 0, "wall"), back, 0, 0, -DEEP - 26); }
  else if (p.grooves) { const step = B / p.grooves; for (let i = -p.grooves * 2; i < p.grooves * 2; i++) add(by(new T.BoxGeometry(W * 5, step - 7, 26), 0, (i + 0.5) * step, 0, "wall"), back, 0, (i + 0.5) * step, -DEEP - 13); add(new T.PlaneGeometry(W * 5, B * 5), new T.MeshStandardMaterial({ color: "#c3c5ca" }), 0, 0, -DEEP - 24); }
  else add(by(new T.PlaneGeometry(W * 5, B * 5), 0, 0, 0, "wall"), back, 0, 0, -DEEP);
  if (p.pegs) { const hole = new T.CircleGeometry(7, 24), dark = new T.MeshBasicMaterial({ color: "#2a1d10" }), many = new T.InstancedMesh(hole, dark, 40 * 40), m = new T.Matrix4(); let n = 0; for (let i = -16; i < 16; i++) for (let j = -20; j < 20; j++) many.setMatrixAt(n++, m.makeTranslation((i + 0.5) * (W / 8), (j + 0.5) * (B / 11), -DEEP + 0.6)); many.count = n; s.add(many); }
  if (p.board) {
    const board = await mat(p.board), lip = await mat(p.lip!), high = p.high!;
    for (let i = -2; i <= 2; i++) {
      const top = i * B - B / 2 + 82, y = top - high / 2;
      add(by(new T.BoxGeometry(W * 5, high - 2, DEEP), 0, y, 0, "floor"), board, 0, y, -DEEP / 2 - 3);
      const front = new T.ExtrudeGeometry((() => { const q = new T.Shape(), e = 5; q.moveTo(-8, 0); q.lineTo(-e, 0); q.quadraticCurveTo(0, 0, 0, e); q.lineTo(0, high - e); q.quadraticCurveTo(0, high, -e, high); q.lineTo(-8, high); return q; })(), { depth: W * 5, bevelEnabled: false, curveSegments: 6 }); front.rotateY(-Math.PI / 2); front.translate(W * 2.5, 0, 0);
      const at = front.attributes.position!; { const x = new Float32Array(at.count); for (let k = 0; k < at.count; k++) x[k] = at.getZ(k); } front.rotateY(0);
      const lipBox = new T.BoxGeometry(W * 5, high, 10, 1, 6, 1); add(by(lipBox, 0, y, 0, "floor"), lip, 0, y, 1);
      if (p.bead) for (const dy of [6, high - 6]) add(new T.CylinderGeometry(4.5, 4.5, W * 5, 14).rotateZ(Math.PI / 2), lip, 0, top - dy, 7);
      if (p.rail) { add(new T.BoxGeometry(W * 5, 30, 4), new T.MeshPhysicalMaterial({ color: p.rail, roughness: 0.2, clearcoat: 1 }), 0, y - 2, 8); add(new T.BoxGeometry(W * 5, 3, 9), new T.MeshPhysicalMaterial({ color: "#dfe4e8", roughness: 0.2 }), 0, y - 19, 9); add(new T.BoxGeometry(W * 5, 3, 9), new T.MeshPhysicalMaterial({ color: "#dfe4e8", roughness: 0.2 }), 0, y + 15, 9); }
      if (p.brackets) for (const x of [-W * 1.5, -W / 2, W / 2, W * 1.5]) { const iron = new T.MeshPhysicalMaterial({ color: "#1d1d20", roughness: 0.5, metalness: 0.7 }); add(new T.BoxGeometry(24, high + 26, 7), iron, x, y + 6, 9); add(new T.BoxGeometry(24, 7, DEEP), iron, x, top - high - 4, -DEEP / 2 + 6); add(new T.BoxGeometry(24, 170, 8), iron, x, top - high - 85, -DEEP + 6); add(new T.SphereGeometry(5, 14, 10), iron, x, y, 14); }
      if (p.lamp) { const strip = new T.Mesh(new T.BoxGeometry(W * 5, 5, 8), new T.MeshBasicMaterial({ color: p.lamp })); strip.position.set(0, top - high - 3, -26); s.add(strip); }
    }
  }
  const cam = new T.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 10, 6000), dir = new T.Vector3(0, Math.sin(TIP), Math.cos(TIP)); cam.position.copy(dir.multiplyScalar(2400)); cam.lookAt(0, 0, 0);
  // Light from all sides, one lamp at a time, and added up: that is what gives corners their darkness and shadows their soft edges.
  const sum = new Float64Array(w * h * 3), buf = new Uint8Array(w * h * 4), lamp = new T.DirectionalLight("#fff", 1); lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); Object.assign(lamp.shadow.camera, { left: -2300, right: 2300, top: 2300, bottom: -2300, near: 10, far: 9000 }); lamp.shadow.normalBias = 2.2; lamp.shadow.bias = -0.0006; s.add(lamp, lamp.target);
  const flood = new T.AmbientLight("#fff", 0.16); s.add(flood);
  const glow = p.lamp ? new T.Color(p.lamp) : null; let k = 0;
  const target = new T.WebGLRenderTarget(w, h, { samples: 4, type: T.UnsignedByteType, colorSpace: T.LinearSRGBColorSpace });
  for (let i = 0; i < lights; i++) {
    const u = (i + 0.5) / lights, v = (i * 0.61803) % 1, key = i % 5 === 0, up = key ? 0.62 + 0.13 * u : Math.asin(Math.min(0.98, 0.02 + 0.93 * u)), side = key ? -0.42 + 0.26 * v : (v - 0.5) * 2.9; let l = new T.Vector3(Math.sin(side) * Math.cos(up), Math.sin(up), Math.cos(side) * Math.cos(up)), tone = "#ffffff", much = key ? 3.0 : 2.5;
    if (p.low) { const a = v * 6.28; l = key ? new T.Vector3(-0.72 + u * 0.1, 0.62, 0.42) : new T.Vector3(Math.cos(a) * 0.8, Math.sin(a) * 0.8, 0.75); }
    lamp.position.copy(l.normalize().multiplyScalar(4500)); lamp.color.set(tone); lamp.intensity = much; r.setRenderTarget(target); r.render(s, cam); r.readRenderTargetPixels(target, 0, 0, w, h, buf); k++;
    for (let a = 0, b = 0; a < buf.length; a += 4, b += 3) { sum[b]! += buf[a]!; sum[b + 1]! += buf[a + 1]!; sum[b + 2]! += buf[a + 2]!; }
  }
  const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d")!, d = g.createImageData(w, h), enc = (x: number) => { const y = Math.max(0, x); const t = y < 0.75 ? y : 0.75 + 0.25 * (1 - Math.exp(-(y - 0.75) / 0.25)); return 255 * (t <= 0.0031308 ? t * 12.92 : 1.055 * t ** (1 / 2.4) - 0.055); };
  const lampY = p.lamp ? h * 0.045 : 0; // where the strip under the shelf above hangs
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = ((h - 1 - y) * w + x) * 3, o = (y * w + x) * 4, f = (p.bright ?? 1) / k / 255, fall = glow ? 1.5 * Math.exp(-Math.max(0, y - lampY * 0.2) / (h * 0.2)) * (y < h * 0.93 ? 1 : 0) + 0.1 : 0, dim = glow ? 0.72 : 1;
    for (let j = 0; j < 3; j++) { const v = sum[a + j]! * f, q = glow ? [glow.r, glow.g, glow.b][j]! : 0; d.data[o + j] = enc(v * dim + v * q * fall + q * fall * 0.02) + ((x * 31 + y * 17 + j * 7) % 3) * 0.5 - 0.5; } d.data[o + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  if (p.pocket) {
    // One clear pocket: film with a soft light on it, welded all around, open at the top.
    g.scale(w / W, h / H); const film = g.createLinearGradient(0, 0, W, H); film.addColorStop(0, "#ffffff20"); film.addColorStop(0.3, "#ffffff08"); film.addColorStop(0.52, "#ffffff16"); film.addColorStop(1, "#ffffff05"); g.fillStyle = film; g.fillRect(14, 14, W - 28, H - 28);
    for (const [o, c2, lw] of [[14, "#00000066", 7], [12, "#ffffff2e", 2], [22, "#ffffff1c", 1.5]] as const) { g.strokeStyle = c2; g.lineWidth = lw; g.beginPath(); g.roundRect(o, o, W - o * 2, H - o * 2, 14); g.stroke(); }
    g.fillStyle = "#ffffff30"; for (let x = 22; x < W - 18; x += 12) for (const y of [6, H - 6]) g.fillRect(x, y - 1.5, 6, 3); for (let y = 22; y < H - 18; y += 12) for (const x of [6, W - 6]) g.fillRect(x - 1.5, y, 3, 6);
    g.fillStyle = "#0000008c"; g.beginPath(); g.ellipse(W / 2, 14, 120, 30, 0, 0, Math.PI); g.fill(); g.strokeStyle = "#ffffff3a"; g.lineWidth = 2; g.stroke();
  }
  r.dispose(); target.dispose();
  return c;
}
