// Puts the cloud half of FileWall on your own Cloudflare account, or updates it. Safe to run again.
//   npm run cloud              set up or update
//   npm run cloud -- --new-key change the key (every device has to enter the new one, connected storages stay as they are)
import { spawn, spawnSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("..", import.meta.url), cli = process.platform === "win32" ? "npx.cmd" : "npx", shell = process.platform === "win32";
const cf = (args, o = {}) => spawnSync(cli, ["cf", ...args], { cwd: root, encoding: "utf8", shell, ...o });
const stop = (text) => { console.error(`\n${text}\n`); process.exit(1); };

// 1. Signed in?
if (!/"authenticated":\s*true/.test(cf(["auth", "whoami"]).stdout ?? "")) {
  console.log("Sign in to Cloudflare in the browser window that opens. A free account is enough.\n");
  if (cf(["auth", "login"], { stdio: "inherit" }).status) stop("Sign-in didn't finish. Run npm run cloud again when you're ready.");
}

// 2. A place for the files. Making it twice is harmless.
console.log("Making a place for your files…");
const made = cf(["r2", "buckets", "create", "--name", "filewall-files"]), said = `${made.stdout}${made.stderr}`;
if (made.status && !/already (exists|own)/i.test(said)) {
  if (/enable R2|not enabled|10042|subscription/i.test(said)) stop("Your Cloudflare account doesn't have R2 file storage switched on yet. Open https://dash.cloudflare.com/?to=/:account/r2/overview and complete the short sign-up there (10 GB a month are free, it asks for a payment method), then run npm run cloud again.");
  stop(`Cloudflare couldn't make the storage:\n${said.trim()}`);
}

// 3. The keys. They stay in .wall-key and .lock-key on this computer, which are never uploaded with the code. The first
// lets devices in and can be changed. The second only locks the passwords of connected storages, and stays.
const keyFile = new URL(".wall-key", root), lockFile = new URL(".lock-key", root), LETTERS = "abcdefghjkmnpqrstuvwxyz23456789", fresh = process.argv.includes("--new-key");
const kept = (file) => (existsSync(file) ? readFileSync(file, "utf8").trim() : ""), make = () => Array.from({ length: 7 }, () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("")).join("-");
const before = kept(keyFile), key = (!fresh && before) || make();
// Until version 0.3 there was one key for both. If that one is changed right now, it goes on as the one that locks.
const lockKey = kept(lockFile) || (fresh && before) || make();
for (const [file, k] of [[lockFile, lockKey], [keyFile, key]]) if (kept(file) !== k) writeFileSync(file, `${k}\n`, { mode: 0o600 });

// 4. Build and deploy.
const box = mkdtempSync(join(tmpdir(), "wall-")), secrets = join(box, "secrets.json");
writeFileSync(secrets, JSON.stringify({ WALL_KEY: key, LOCK_KEY: lockKey }), { mode: 0o600 });
let out = "";
const code = await new Promise((done) => {
  const p = spawn(cli, ["cf", "deploy", "--secrets-file", secrets], { cwd: root, shell, stdio: ["inherit", "pipe", "pipe"] });
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; process.stdout.write(d); });
  p.on("close", done);
});
rmSync(box, { recursive: true, force: true });
if (code) stop("The deploy didn't go through. The message above says why.");

const url = /https:\/\/[a-z0-9.-]+\.workers\.dev/i.exec(out)?.[0];
console.log(`
Your cloud is ready.

  Address   ${url ?? "shown above, it ends in workers.dev"}
  Key       ${key}

In the desktop app, click "Only on this computer" at the top right and enter both.
On your phone or in any browser, open the address and enter the key.
Keep the key in your password manager: anyone who has it can read and change your wall.
`);
