// Bundles the desktop app's own code. Electron and Node's modules stay outside.
import { cpSync } from "node:fs";
import { build } from "esbuild";
const common = { bundle: true, platform: "node", target: "node24", external: ["electron"], logLevel: "warning" };
const cjs = { ...common, format: "cjs", define: { "import.meta.dirname": "__dirname" } };
await build({ ...cjs, entryPoints: ["desktop/main.ts"], outfile: "dist-desktop/main.cjs" });
await build({ ...cjs, entryPoints: ["desktop/bridge-alone.ts"], outfile: "dist-desktop/bridge.cjs" });
await build({ ...cjs, entryPoints: ["desktop/preload.ts"], outfile: "dist-desktop/preload.cjs" });
await build({ ...common, format: "esm", entryPoints: ["desktop/reader.ts"], outfile: "dist-desktop/reader.mjs", banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }, external: ["@napi-rs/canvas"] });
await build({ ...common, format: "esm", entryPoints: ["desktop/looker.ts"], outfile: "dist-desktop/looker.mjs" });
// The parts written in Blood. "npm run blood" makes them again from blood/.
for (const f of ["gate.wasm", "read.wasm"]) cpSync(`blood/built/${f}`, `dist-desktop/${f}`);
