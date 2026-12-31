// Starts the cloud half on this computer. PORT, HOST, WALL_DATA, WALL_KEY and LOCK_KEY can be set; everything else looks after itself.
import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { keyFor, start } from "./server.ts";

const data = process.env.WALL_DATA ?? join(process.cwd(), "filewall-data"), restored = process.argv.includes("--restored"), user = process.env.WALL_USER;
// In a container: the disk may belong to root, and so may a backup that was put back. Root hands both over and steps down.
if (user && process.getuid?.() === 0) {
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const id = Number(execFileSync("id", ["-u", user]).toString());
  if (restored || [".", ...readdirSync(data)].some((f) => lstatSync(join(data, f)).uid !== id)) execFileSync("chown", ["-R", `${user}:${user}`, data]);
  (process as unknown as { initgroups(user: string, group: string): void }).initgroups(user, user); process.setgid!(user); process.setuid!(user);
}
const port = Number(process.env.PORT ?? 5180), { key, made } = keyFor(data), lockKey = keyFor(data, "LOCK_KEY").key;
// npm run serve -- --restored, once after a backup was put back.
// Whoever sets a port, as hosts do, wants to be reached from outside. Otherwise only this computer can.
const host = process.env.HOST ?? (process.env.PORT ? "0.0.0.0" : "127.0.0.1"), server = start({ data, app: process.env.WALL_APP ?? join(import.meta.dirname, "client"), key, lockKey, restored, clearing: process.env.WALL_CLEARING === "yes" });
server.listen(port, host, () => {
  console.log(`FileWall is running on http://${host === "0.0.0.0" ? "localhost" : host}:${port}\nEverything is kept in ${data}`);
  if (made) console.log(`\n  Key  ${key}\n\nEnter it in the browser, and in the desktop app together with the address. Keep it in your password manager:\nanyone who has it can read and change your wall. It is also in ${join(data, "key")}`);
});
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => { (server as typeof server & { hangUp(): void }).hangUp(); server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 8000).unref(); });
