// Runs the web app and the cloud half on this computer, without anybody's cloud: npm run serve
//   npm run serve              builds what is missing or old, then starts
//   npm run serve -- --build   only builds, into dist-server/: server.mjs and the web app, which is all a server needs
import { spawnSync } from "node:child_process";
import { build } from "esbuild";

const root = new URL("..", import.meta.url), run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32" }); if (r.status) process.exit(r.status); };
run(process.platform === "win32" ? "npx.cmd" : "npx", ["vite", "build", "--config", "vite.server.config.ts", "--logLevel", "warn"]);
await build({ entryPoints: ["cloud/run.ts"], outfile: "dist-server/server.mjs", absWorkingDir: root.pathname.replace(/^\/([A-Z]:)/i, "$1"), bundle: true, platform: "node", target: "node22", format: "esm", logLevel: "warning", banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' }, external: ["bufferutil", "utf-8-validate"] });
if (process.argv.includes("--build")) process.exit(0);
await import("../dist-server/server.mjs");
