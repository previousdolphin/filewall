// Draws the icon and saves it in every shape the desktop app and the web app need.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

/** A dark board, pages butted together, and one name lit up on two of them. */
const art = (inset, radius) => {
  const s = 1024 - inset * 2, w = s * 0.24, h = w * 1.3, x0 = inset + (s - w * 3) / 2, y0 = inset + (s - h * 2) / 2;
  let pages = "";
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const x = x0 + c * w, y = y0 + r * h, short = [[0.62, 0.8, 0.5], [0.8, 0.46, 0.7]][r][c];
    pages += `<rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" fill="#fff"/>`;
    for (let l = 0; l < 5; l++) pages += `<rect x="${x + w * 0.16}" y="${y + h * (0.2 + l * 0.13)}" width="${w * 0.68 * (l === 4 ? short : 1)}" height="${h * 0.045}" fill="#9fb2ba"/>`;
  }
  const lit = (c, r, l, at, len) => `<rect x="${x0 + c * w + w * at}" y="${y0 + r * h + h * (0.2 + l * 0.13) - h * 0.03}" width="${w * len}" height="${h * 0.105}" fill="#ffdc3d"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect x="${inset}" y="${inset}" width="${s}" height="${s}" rx="${radius}" fill="#14303d"/>${pages}${lit(0, 0, 1, 0.3, 0.42)}${lit(2, 0, 3, 0.12, 0.42)}${lit(1, 1, 2, 0.4, 0.42)}</svg>`;
};

const browser = await chromium.launch({ channel: "chrome" }), page = await browser.newPage();
async function png(svg, size) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  return page.screenshot({ omitBackground: true });
}
mkdirSync("public", { recursive: true });
const app = art(100, 185), full = art(0, 0);
writeFileSync("public/icon.svg", art(0, 180));
writeFileSync("public/apple-touch-icon.png", await png(full, 180));
for (const n of [192, 512]) writeFileSync(`public/icon-${n}.png`, await png(full, n));
writeFileSync("scripts/icon.png", await png(app, 512));

// Both formats are a small header in front of ordinary PNGs.
const parts = [];
for (const [type, size] of [["ic07", 128], ["ic08", 256], ["ic09", 512], ["ic10", 1024], ["ic11", 32], ["ic12", 64]]) {
  const body = await png(app, size), head = Buffer.alloc(8);
  head.write(type); head.writeUInt32BE(body.length + 8, 4);
  parts.push(head, body);
}
const icns = Buffer.concat(parts), top = Buffer.alloc(8);
top.write("icns"); top.writeUInt32BE(icns.length + 8, 4);
writeFileSync("scripts/icon.icns", Buffer.concat([top, icns]));

const sizes = [16, 32, 48, 256], images = [];
for (const n of sizes) images.push(await png(art(20, 170), n));
const dir = Buffer.alloc(6 + 16 * sizes.length);
dir.writeUInt16LE(1, 2); dir.writeUInt16LE(sizes.length, 4);
let at = dir.length;
sizes.forEach((n, i) => { const o = 6 + i * 16; dir[o] = dir[o + 1] = n % 256; dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6); dir.writeUInt32LE(images[i].length, o + 8); dir.writeUInt32LE(at, o + 12); at += images[i].length; });
writeFileSync("scripts/icon.ico", Buffer.concat([dir, ...images]));
await browser.close();
