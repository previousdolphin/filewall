// Every test, also those that need a bucket, a server and the app itself: node scripts/test-all.mjs
// Needs rclone (on the path, in ~/.cache/filewall, or named in WALL_RCLONE) and Chrome.
import { execFileSync, spawn } from "node:child_process"; import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"; import { createRequire } from "node:module"; import { connect } from "node:net"; import { homedir, tmpdir } from "node:os"; import { join } from "node:path";
const own = join(homedir(), ".cache/filewall/rclone"), rclone = process.env.WALL_RCLONE ?? (existsSync(own) ? own : "rclone"), electron = createRequire(import.meta.url)("electron"), box = mkdtempSync(join(tmpdir(), "test-all-")), KEY = "local-test-key-000000000000", web = "http://127.0.0.1:5190", kids = [];
for (const d of ["s3/one", "dav", "data"]) mkdirSync(join(box, d), { recursive: true });
const open = (port) => new Promise((ok) => { const s = connect(port, "127.0.0.1", () => { s.destroy(); ok(true); }).on("error", () => ok(false)); });
async function up(name, port, cmd, args, env = {}) {
  if (await open(port)) throw new Error(`Something else is using port ${port} already.`);
  kids.push(spawn(cmd, args, { stdio: "ignore", env: { ...process.env, ...env } }).on("error", () => {}));
  for (let i = 0; !(await open(port)); i++) { if (i > 100) throw new Error(`${name} didn't start.`); await new Promise((ok) => setTimeout(ok, 200)); }
}
/** Runs some test files, and says how many passed. */
const run = (name, cmd, files, env = {}) => new Promise((ok) => {
  let out = ""; const p = spawn(cmd, ["--test", "--test-timeout=300000", "--test-concurrency=2", "--test-reporter=tap", ...files], { env: { ...process.env, WALL_URL: web, WALL_KEY: KEY, WALL_RCLONE: rclone, ...env } });
  p.stdout.on("data", (b) => { out += b; }); p.stderr.resume(); p.on("close", (code) => {
    const n = (k) => Number(new RegExp(`^# ${k} (\\d+)`, "m").exec(out)?.[1] ?? -1), r = { name, pass: n("pass"), fail: n("fail"), skipped: n("skipped"), ok: code === 0 && n("fail") === 0 && n("pass") > 0 };
    console.log(`${name}: ${r.pass} pass, ${r.fail} fail, ${r.skipped} left out`);
    for (const [, why] of out.matchAll(/^\s*ok .*?# SKIP ?(.*)$/gm)) console.log(`  left out: ${why || "no reason given"}`);
    if (!r.ok) console.log(out.split("\n").filter((l, i, all) => all.slice(Math.max(0, i - 9), i + 1).some((q) => /^\s*not ok/.test(q))).slice(0, 80).join("\n")); ok(r);
  });
});
let results = [];
try {
  for (const a of [["npm", ["run", "build:desktop"]], ["node", ["scripts/serve.mjs", "--build"]]]) execFileSync(...a, { stdio: "ignore" });
  await up("The bucket", 9101, rclone, ["serve", "s3", join(box, "s3"), "--addr", "127.0.0.1:9101", "--auth-key", "test-id,test-secret"]);
  await up("The server for files", 9102, rclone, ["serve", "webdav", join(box, "dav"), "--addr", "127.0.0.1:9102", "--user", "ann", "--pass", "secret"]);
  await up("The cloud", 5190, "node", ["dist-server/server.mjs"], { PORT: "5190", HOST: "127.0.0.1", WALL_KEY: KEY, WALL_DATA: join(box, "data") });
  // The quick ones start their own clouds and make their own keys, so they aren't told about this one. Two lines at once. Storage uses the same bucket as place, so it waits for that.
  const slow = ["test/place.test.ts", "test/rclone.test.ts"], quick = JSON.parse(readFileSync("package.json", "utf8")).scripts.test.split(" ").filter((f) => f.startsWith("test/") && !slow.includes(f)), as = { ELECTRON_RUN_AS_NODE: "1", WALL_URL: undefined, WALL_KEY: undefined };
  const places = run("Bucket, server and rclone", electron, slow, as), app = run("The app", process.execPath, ["test/app.test.ts"]);
  results = await Promise.all([places, places.then(() => run("Quick tests", electron, quick, as)), app, Promise.all([places, app]).then(() => run("Storage in the app", process.execPath, ["test/storage.test.ts"]))]);
} finally { for (const k of kids) k.kill(); rmSync(box, { recursive: true, force: true }); }
const sum = (k) => results.reduce((n, r) => n + r[k], 0);
console.log(`${sum("pass")} tests pass, ${sum("fail")} fail, ${sum("skipped")} left out`); if (!results.every((r) => r.ok)) process.exit(1);
