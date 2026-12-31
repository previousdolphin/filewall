// One place decides the version. The others have to say the same, and none may be forgotten.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const HOME = fileURLToPath(new URL("..", import.meta.url)), node = (args: string[], root = HOME) => spawnSync(process.execPath, [path.join(HOME, "scripts/versions.mjs"), ...args], { cwd: HOME, encoding: "utf8", env: { ...process.env, VERSIONS_ROOT: root } });
let git = true; try { execFileSync("git", ["rev-parse"], { cwd: HOME, stdio: "ignore" }); } catch { git = false; }

test("every place names the version of today, and the list of places is up to date", () => { const r = node([]); assert.equal(r.status, 0, r.stderr); });

test("one place that is left behind is found, and all of them change together", { skip: !git && "this copy has no history" }, () => {
  const to = mkdtempSync(path.join(os.tmpdir(), "versions-")), at = (f: string) => path.join(to, f), read = (f: string) => readFileSync(at(f), "utf8"), list = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: HOME, encoding: "utf8" }).split("\0").filter((f) => f && /\.(md|mjs|ts|tsx|json|ya?ml|sh|html|js|blood|lock)$|Dockerfile$/.test(f) && !/^(sample|site\/(demo|img|cards))\/|^site\/guides\.mjs$/.test(f));
  try {
    for (const f of list) try { mkdirSync(path.dirname(at(f)), { recursive: true }); cpSync(path.join(HOME, f), at(f)); } catch { /* deleted and not committed yet */ }
    execFileSync("git", ["init", "-q"], { cwd: to }); assert.equal(node(["record"], to).status, 0); assert.equal(node([], to).status, 0, node([], to).stderr);
    const now = JSON.parse(read("package.json")).version as string, sh = list.find((f) => f.endsWith("install.sh"))!;
    writeFileSync(at(sh), read(sh).replace(`version="${now}"`, 'version="0.0.9"')); assert.match(node([], to).stderr, /install\.sh names 0\.0\.9/);
    assert.equal(node(["set", "9.8.7"], to).status, 0, node(["set", "9.8.7"], to).stderr); assert.equal(node([], to).status, 0, node([], to).stderr); assert.match(read(sh), /version="9\.8\.7"/); assert.match(read("docs/install.md"), /FileWall-9\.8\.7-windows/); assert.match(read("CHANGELOG.md"), /## 9\.8\.7\n\nTo be written/);
    writeFileSync(at("docs/start.md"), `${read("docs/start.md")}\nSince version 0.2.7 this is new.\n`); assert.match(node([], to).stderr, /VERSIONS\.md isn't up to date/, "a place that nobody has written down");
  } finally { rmSync(to, { recursive: true, force: true }); }
});
