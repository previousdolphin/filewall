// Runs the reader in Cloudflare’s own runtime and compares it with the native program:
//   in code/blood:  blood build wall.door.main -o wall-door, then blood build web --target wasm32-unknown-unknown --emit cdylib -o web/try/engine.wasm
//   in web/try:     ../../../node_modules/workerd/bin/workerd serve config.capnp
//   and then:       node try.mjs ../../../sample
import { readFileSync, readdirSync, statSync } from "node:fs"; import { execFileSync } from "node:child_process"; import { join } from "node:path"; import { fileURLToPath } from "node:url";
const all = []; const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n.endsWith(".docx")) all.push(p); } }; for (const d of process.argv.slice(2)) walk(d);
let same = 0, other = 0, failed = 0, mem = 0; const times = [];
for (const p of all) {
  const bytes = readFileSync(p); let native = null; try { native = execFileSync(fileURLToPath(new URL("../../wall-door", import.meta.url)), [p], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1e8 }).toString(); } catch {}
  const t = performance.now(), r = await fetch("http://127.0.0.1:8791/", { method: "POST", body: bytes }), s = await r.text(); times.push(performance.now() - t); mem = Math.max(mem, Number(r.headers.get("x-memory") ?? 0));
  if (!r.ok && native === null) failed++; else if (s === native) same++; else { other++; console.log("different:", p, r.status, s.slice(0, 80)); }
}
times.sort((a, b) => a - b); console.log({ files: all.length, same, other, bothRefuse: failed, middle: +times[times.length >> 1].toFixed(1), slowest: +times.at(-1).toFixed(1), memoryMB: +(mem / 1e6).toFixed(1) });
