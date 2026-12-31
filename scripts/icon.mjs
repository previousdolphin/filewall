// Draws the icon and saves it in every shape the desktop app, the web app and the website need.
// It is what a search looks like: the wall goes dark, and the files with the word stay lit, with the word in yellow.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const YELLOW = "#ffd21f", f = (n) => +n.toFixed(1);
const box = (x, y, w, h, fill, r = 0) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${fill}"${r ? ` rx="${f(r)}"` : ""}/>`;

/** One file. What it is, whether it is lit, and where the word stands in it: the line, where it starts, how long it is. */
function file(x, y, w, kind, lit = false, words = []) {
  const h = w * 1.294, m = w * 0.13, in_ = w - 2 * m, c = (on, off) => (lit ? on : off), ink = c("#a9b5bb", "#4b5e69"), end = y + h * 0.9;
  let s = box(x, y, w, h, c("#fff", "#33454f"), 3), top = y + m;
  if (kind === "bill") { s += box(x, y, w, h * 0.17, c("#3f5560", "#45575f")) + box(x + m, y + h * 0.065, in_ * 0.5, h * 0.04, c("#fff", "#74868f")); top = y + h * 0.26; }
  if (kind === "letter") { s += box(x + m, y + m, in_ * 0.42, h * 0.05, c("#2f7d87", "#4f767e")); top = y + h * 0.27; }
  if (kind === "titled") { s += box(x + m, y + m, in_ * 0.78, h * 0.055, c("#33444d", "#5b6f7a")); top = y + h * 0.24; }
  if (kind === "photo") { const b = y + m + h * 0.42; s += box(x + m, y + m, in_, h * 0.42, "#4d6f7e") + `<path d="M${f(x + m)} ${f(b)}l${f(in_ * 0.34)} ${f(-h * 0.24)}l${f(in_ * 0.24)} ${f(h * 0.14)}l${f(in_ * 0.16)} ${f(-h * 0.09)}l${f(in_ * 0.26)} ${f(h * 0.19)}z" fill="#3d6157"/>`; top = b + h * 0.09; }
  if (kind === "chart") { [0.45, 0.7, 0.55, 1, 0.8].forEach((v, i) => { s += box(x + m + i * in_ * 0.21, y + m + h * 0.34 * (1 - v), in_ * 0.15, h * 0.34 * v, "#5f737e"); }); top = y + m + h * 0.43; }
  const step = (y + h * 0.91 - top) / Math.max(1, Math.round((6 * (y + h * 0.91 - top)) / (h * 0.78))), thick = step * 0.36;
  for (let i = 0, at = top; at < end; at += step, i++) {
    const long = kind === "script" ? [0.5, 0.36, 0.56, 0.3, 0.5][i % 5] : [1, 0.94, 1, 0.62, 1, 0.97, 0.9][i % 7], from = kind === "script" ? 0.24 : 0, word = words.find((q) => q[0] === i);
    if (word) s += box(x + m + in_ * word[1] - w * 0.03, at - step * 0.36, in_ * word[2] + w * 0.06, step * 1.08, YELLOW, 4);
    s += kind === "bill" && i ? box(x + m, at, in_ * 0.55, thick, ink) + box(x + m + in_ * 0.78, at, in_ * 0.22, thick, ink) : box(x + m + in_ * from, at, in_ * long, thick, ink);
    if (word) s += box(x + m + in_ * word[1], at, in_ * word[2], thick, "#b98f00");
  }
  return s;
}

/** The board it hangs on. The wall goes on past every edge. */
const board = (inset, radius, body) => {
  const s = 1024 - inset * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3a43"/><stop offset="1" stop-color="#17232a"/></linearGradient><linearGradient id="l" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient><filter id="s" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="16" flood-opacity=".45"/></filter><clipPath id="c"><rect x="${inset}" y="${inset}" width="${s}" height="${s}" rx="${radius}"/></clipPath></defs><g clip-path="url(#c)"><rect width="1024" height="1024" fill="url(#b)"/><g transform="translate(${inset} ${inset}) scale(${s / 1024})">${body}</g><rect width="1024" height="1024" fill="url(#l)"/></g></svg>`;
};
const DARK = ["text letter text script titled", "titled - bill - letter", "photo photo - bill titled", "text chart text letter text"].map((r) => r.split(" "));
const LIT = [[1, 1, "text", [[1, 0.22, 0.6], [4, 0, 0.62]]], [3, 1, "bill", [[2, 0, 0.55]]], [2, 2, "titled", [[1, 0.08, 0.66], [4, 0.3, 0.6]]]];
/** From 64 pixels up, with what is on the pages. */
const art = (inset, radius) => {
  const w = 252, x = (c) => c * (w + 15) - 148, y = (r) => r * (w * 1.294 + 15) - 196;
  return board(inset, radius, DARK.map((row, r) => row.map((k, c) => (k === "-" ? "" : file(x(c), y(r), w, k))).join("")).join("") + LIT.map(([c, r, k, words]) => `<g filter="url(#s)">${file(x(c), y(r), w, k, true, words)}</g>`).join(""));
};
/** The same six files from the middle, for where there are only a few pixels: 32 units wide, each file with one bold mark. */
const small = (lines = true) => {
  const lit = { "0,0": 4.8, "2,0": 2.6, "1,1": 3.6 };
  let s = "";
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const x = 3 + c * 9, y = 4 + r * 12.5, at = lit[`${c},${r}`];
    s += box(x, y, 8, 11.5, at ? "#fff" : "#4a606d", 0.4);
    if (at && lines) for (const l of [1.3, 8, 9.6]) s += box(x + 1.1, y + l, l > 9 ? 3.6 : 5.8, 0.7, "#9aa8af");
    if (at) s += box(x + 1.1, y + at, 5.8, 2.6, YELLOW, 0.2);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6.4" fill="#1f2d35"/>${s}</svg>`;
};

const browser = await chromium.launch({ channel: "chrome" }), page = await browser.newPage();
async function png(svg, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  return page.screenshot({ omitBackground: true });
}
mkdirSync("public", { recursive: true });
const app = art(100, 185), full = art(0, 0);
writeFileSync("public/icon.svg", small());
writeFileSync("public/apple-touch-icon.png", await png(full, 180));
for (const n of [192, 512]) writeFileSync(`public/icon-${n}.png`, await png(full, n));
writeFileSync("scripts/icon.png", await png(app, 512));

// Both formats are a small header in front of ordinary PNGs.
const parts = [];
for (const [type, size] of [["ic07", 128], ["ic08", 256], ["ic09", 512], ["ic10", 1024], ["ic11", 32], ["ic12", 64]]) {
  const body = await png(size < 64 ? small() : app, size), head = Buffer.alloc(8);
  head.write(type); head.writeUInt32BE(body.length + 8, 4);
  parts.push(head, body);
}
const icns = Buffer.concat(parts), top = Buffer.alloc(8);
top.write("icns"); top.writeUInt32BE(icns.length + 8, 4);
writeFileSync("scripts/icon.icns", Buffer.concat([top, icns]));

const sizes = [16, 32, 48, 256], images = [];
for (const n of sizes) images.push(await png(n < 64 ? small(n > 16) : art(20, 170), n));
const dir = Buffer.alloc(6 + 16 * sizes.length);
dir.writeUInt16LE(1, 2); dir.writeUInt16LE(sizes.length, 4);
let at = dir.length;
sizes.forEach((n, i) => { const o = 6 + i * 16; dir[o] = dir[o + 1] = n % 256; dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6); dir.writeUInt32LE(images[i].length, o + 8); dir.writeUInt32LE(at, o + 12); at += images[i].length; });
writeFileSync("scripts/icon.ico", Buffer.concat([dir, ...images]));
await browser.close();

// The website carries it in its pages: in the tab, and beside the name.
const tab = `data:image/svg+xml,${small().replaceAll('"', "'").replace(/[%#<>]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`, inner = small().replace(/^<svg[^>]*>|<\/svg>$/g, "");
for (const page of ["index", "uses", "design"].map((n) => `site/${n}.html`).filter((p) => existsSync(p)))
  writeFileSync(page, readFileSync(page, "utf8").replace(/(<link rel="icon" href=")[^"]*/, (_, a) => a + tab).replace(/(class="brand"[^>]*><svg viewBox="0 0 32 32" aria-hidden="true">).*?(<\/svg>)/, (_, a, b) => a + inner + b));
