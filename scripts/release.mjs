// Makes the downloads: node scripts/release.mjs, on a Mac, because only a Mac can sign for a Mac.
// Each one is packed, zipped and removed again before the next, so it never needs much room. Then it writes the checksums.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { check } from "./versions.mjs";

{ const bad = check(); if (bad.length) throw new Error(`Not everything names the same version:\n${bad.join("\n")}`); }
if (process.platform !== "darwin") throw new Error("Run this on a Mac.");
const { version } = JSON.parse(readFileSync("package.json", "utf8")), out = resolve("app/release"), sums = [];
const wanted = process.argv.slice(2), ALL = [["darwin", "arm64", "mac-apple-silicon"], ["darwin", "x64", "mac-intel"], ["win32", "x64", "windows"], ["linux", "x64", "linux"]].filter((t) => !wanted.length || wanted.includes(t[2]));
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"], ...o });
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
run("npm", ["run", "build:desktop"]);
for (const [platform, arch, name] of ALL) {
  run("node", ["scripts/package.mjs", platform, arch]);
  const folder = resolve(`app/FileWall-${platform}-${arch}`), file = join(out, `FileWall-${version}-${name}.${platform === "linux" ? "tar.gz" : "zip"}`);
  if (platform === "darwin") { const app = join(folder, "FileWall.app"); run("codesign", ["--force", "--deep", "--sign", "-", app]); run("codesign", ["--verify", "--deep", "--strict", app]); run("ditto", ["-c", "-k", "--keepParent", app, file]); }
  else {
    // Unpacks into one folder called FileWall.
    const nice = resolve("app/FileWall"); rmSync(nice, { recursive: true, force: true }); renameSync(folder, nice);
    if (platform === "win32") run("zip", ["-qry", file, "FileWall"], { cwd: resolve("app") }); else run("tar", ["--uid", "0", "--gid", "0", "--uname", "root", "--gname", "root", "-czf", file, "FileWall"], { cwd: resolve("app") });
    renameSync(nice, folder);
  }
  rmSync(folder, { recursive: true, force: true });
  const bytes = readFileSync(file), sum = createHash("sha256").update(bytes).digest("hex"); sums.push(`${sum}  ${file.split("/").pop()}`);
  console.log(`${name}: ${Math.round(statSync(file).size / 1e6)} MB, ${sum}`);
}
writeFileSync(join(out, "SHA256SUMS.txt"), `${sums.join("\n")}\n`);
// Which source they were made from. scripts/ship.mjs compares.
writeFileSync(join(out, "MADE.txt"), `${execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()}\n`);
