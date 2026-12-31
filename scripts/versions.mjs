// The version is decided in package.json. Everything else that names it is listed here, checked, and set in one go.
//   node scripts/versions.mjs            checks every place, and says what is out of step
//   node scripts/versions.mjs set 0.4.0  changes the version everywhere
//   node scripts/versions.mjs record     writes VERSIONS.md, the list of all these places
//   node scripts/versions.mjs live       compares what people can download right now with this folder
import { execFileSync } from "node:child_process"; import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path"; import { fileURLToPath } from "node:url";

const ROOT = process.env.VERSIONS_ROOT ?? fileURLToPath(new URL("..", import.meta.url)), at = (f) => join(ROOT, f), has = (f) => existsSync(at(f)), read = (f) => readFileSync(at(f), "utf8").replaceAll("\r\n", "\n");
const json = (f) => JSON.parse(read(f)), V = String.raw`\d+\.\d+\.\d+`;
export const REPO = new URL("https://github.com/previousdolphin/filewall").pathname.slice(1), SITE = "https://filewall.placeright.now";
export const versionNow = () => json("package.json").version;
const guides = () => (has("site/guides") ? readdirSync(at("site/guides")).filter((f) => f.endsWith(".html")).sort().map((f) => `site/guides/${f}`) : []);

/** Where the version of today stands. `find` has the number in its middle group, `n` is how often it is there. */
const HEAD = { what: "The number beside the name, twice", find: new RegExp(String.raw`(aria-label="Version |, releases">)(${V})()`, "g"), n: 2 }, SH = { what: "The version that the one-line install gets", find: new RegExp(String.raw`(^version=")(${V})(")`, "gm"), n: 1 };
const DOWNLOAD = new RegExp(String.raw`(FileWall-)(${V})(-(?:mac|windows|linux))`, "g");
export const NOW = () => [
  { file: "package-lock.json", what: "The package itself, twice", find: new RegExp(String.raw`("name": "filewall",\n\s+"version": ")(${V})(")`, "g"), n: 2 },
  { file: "CHANGELOG.md", what: "The first heading. A release takes its text from there", find: new RegExp(String.raw`(^# .*\n(?:(?!## ).*\n)*## )(${V})(\n)`, "g"), n: 1 },
  { file: "docs/install.md", what: "The names of the downloads, six times", find: DOWNLOAD, n: 6 },
  { file: "site/install.sh", ...SH }, { file: "scripts/install.sh", ...SH, what: `${SH.what}. A copy of the one on the site` },
  { file: "site/index.html", ...HEAD }, { file: "site/index.html", what: "The name of the Windows download", find: DOWNLOAD, n: 1 }, { file: "site/design.html", ...HEAD }, { file: "site/uses.html", ...HEAD },
  ...guides().map((file) => ({ file, ...HEAD, made: "site/guides.mjs" })),
].filter((p) => has(p.file));

/** Other programs we depend on, and the places that name the same number again. The first place decides. */
const major = (s) => s.replace(/^\D*(\d+).*/, "$1"), need = (n) => { const p = json("package.json"); return { ...p.dependencies, ...p.devDependencies }[n]; };
const NODE = /Node\.js(?:\]\([^)]*\))? (\d+\.\d+)/g;
const OTHERS = () => [
  { name: "Node.js, at least", from: "package.json", is: json("package.json").engines.node.replace(/^\D+/, ""), in: [["README.md", NODE], ["docs/install.md", NODE], ["docs/server.md", NODE], ["AGENTS.md", NODE], ["CONTRIBUTING.md", /builds with (\d+\.\d+)/g], ["open/CONTRIBUTING.md", /builds with (\d+\.\d+)/g], ["site/index.html", NODE]] },
  { name: "Node.js, for the tests and the server", from: "Dockerfile", is: /node:(\d+)/.exec(read("Dockerfile"))[1], in: [["Dockerfile", /node:(\d+)/g], [".github/workflows/check.yml", /node-version: (\d+)/g], ["open/.github/workflows/check.yml", /node-version: (\d+)/g], ["CONTRIBUTING.md", /Node\.js (\d+) for the tests/g], ["open/CONTRIBUTING.md", /Node\.js (\d+) for the tests/g], ["site/design.html", /with Node (\d+)/g]] },
  { name: "Blood", from: "blood/workspace.blood", is: /toolchain: "([\d.]+)"/.exec(read("blood/workspace.blood"))[1], in: [["blood/Dockerfile", /VERSION=([\d.]+)/g], ["blood/package.lock", /refs\/tags\/v([\d.]+)/g], ["AGENTS.md", /(?:pins version |\*\*Blood\*\* )([\d.]+\d)/g]] },
  ...[["Electron", "electron"], ["Vite", "vite"], ["React", "react"], ["TypeScript", "typescript"]].filter(([, p]) => need(p)).map(([name, p]) => ({ name, from: "package.json", is: major(need(p)), in: [["AGENTS.md", new RegExp(`\\b${name} (\\d+)`, "g")]] })),
];

/** Sentences about what an older version did. They stay as they are when the version changes. */
const SKIP = /^(HISTORY|PLAN|VERSIONS|CHANGELOG|LICENSES)\.md$|^package-lock\.json$|^blood\/|^site\/(guides|img|cards|live|demo)\/|^sample\/|\.(png|jpe?g|webp|gz|woff2|mp3|ic[ons]+|pdf|docx|pptx|xlsx|od[tsp]|epub|wasm|svg)$/;
const files = () => { try { return execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 26 }).toString().split("\0").filter((f) => f && has(f)); } catch { return null; } };
function past() {
  const out = new Map(), now = NOW(), list = files(); if (!list) return null;
  for (const f of [...new Set(list)].sort()) {
    if (SKIP.test(f)) continue;
    let t; try { t = read(f); } catch { continue; } // a link to a folder
    for (const p of now) if (p.file === f) t = t.replace(p.find, "");
    if (f === "package.json" || f === "scripts/versions.mjs" || f === "test/versions.test.ts") continue;
    for (const [, v] of t.matchAll(/(?:\b[Vv]ersion |\bv)(0\.[1-9]\d*(?:\.\d+)?)(?![\d.]*\d)/g)) { const m = out.get(f) ?? out.set(f, new Map()).get(f); m.set(v, (m.get(v) ?? 0) + 1); }
  }
  return out;
}
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

function record() {
  const row = (...c) => `| ${c.join(" | ")} |`, old = past();
  return `${["# Where versions are named", "", "Made by `node scripts/versions.mjs record`. Don't change it by hand.", "",
    "`package.json` decides which version this is. `node scripts/versions.mjs set 0.4.0` changes it there and in every place in the first list. The tests, the web site and a release all stop if one place is out of step, or if a version is named somewhere that isn't listed here.", "",
    "## The version of today", "", row("Place", "What it is"), row("---", "---"), row("`package.json`", "**Decides it**"),
    ...NOW().filter((p) => !p.made).map((p) => row(`\`${p.file}\``, p.what)), ...(guides().length ? [row(`\`site/guides/\`, ${guides().length} pages`, "The number beside the name. `node site/guides.mjs` makes these pages")] : []),
    row("The app, its files and the names of the downloads", "Taken from `package.json` when they are built"), row(`Releases on GitHub, and ${SITE.slice(8)}`, "Compared by `node scripts/versions.mjs live`"), "",
    "## What we build on", "", row("What", "Decided in", "Named again in"), row("---", "---", "---"), ...OTHERS().map((o) => row(o.name, `\`${o.from}\``, o.in.filter(([f, re]) => has(f) && f !== o.from && read(f).search(re) >= 0).map(([f]) => `\`${f}\``).join(", ") || "nowhere else")), "",
    "The packages have their exact versions in `package-lock.json` and `blood/package.lock`, and `LICENSES.md` lists them.", "",
    "## About older versions", "", "These sentences say what used to be so. They keep their number.", "", row("Place", "Versions"), row("---", "---"), ...[...(old ?? [])].map(([f, m]) => row(`\`${f}\``, [...m].sort(([a], [b]) => (newer(a, b) ? 1 : -1)).map(([v, n]) => (n > 1 ? `${v} (${n} times)` : v)).join(", ")))].join("\n")}\n`;
}

/** Everything that is out of step, in words. The public copy has a page of its own for agents, and that one names no other programs. */
export function check() {
  const v = versionNow(), bad = [];
  for (const p of NOW()) {
    const got = [...read(p.file).matchAll(p.find)].map((m) => m[2]);
    if (got.length !== p.n) bad.push(`${p.file}: ${p.what}: found ${got.length} times instead of ${p.n}`);
    for (const g of new Set(got)) if (g !== v) bad.push(`${p.file} names ${g}, and this is ${v}`);
  }
  for (const o of OTHERS()) for (const [f, re] of o.in) if (has(f)) { const got = [...read(f).matchAll(re)].map((m) => m[1]); if (!got.length && !(f === "AGENTS.md" && !has("open"))) bad.push(`${f} doesn't name ${o.name} any more, or in other words`); for (const g of new Set(got)) if (g !== o.is) bad.push(`${f} names ${o.name} ${g}, and ${o.from} says ${o.is}`); }
  for (const [f, m] of past() ?? []) for (const p of m.keys()) if (newer(p, v)) bad.push(`${f} speaks of version ${p}, and this is ${v}`);
  if (!bad.length && files() && (!has("VERSIONS.md") || read("VERSIONS.md") !== record())) bad.push("VERSIONS.md isn't up to date. Look at what changed with: node scripts/versions.mjs record && git diff VERSIONS.md");
  return bad;
}

/** What it says in CHANGELOG.md about one version. */
export function notes(v = versionNow()) { const t = read("CHANGELOG.md"), i = t.indexOf(`\n## ${v}\n`); if (i < 0) throw new Error(`CHANGELOG.md has nothing about ${v}`); const from = i + `\n## ${v}\n`.length, to = t.indexOf("\n## ", from), s = t.slice(from, to < 0 ? undefined : to).trim(); if (!s || s === TODO) throw new Error(`CHANGELOG.md doesn't say yet what ${v} brings`); return s; }
const TODO = "To be written.";

function set(v) {
  if (!new RegExp(`^${V}$`).test(v ?? "")) throw new Error("Name a version, such as 0.4.0.");
  if (newer(versionNow(), v)) throw new Error(`This is ${versionNow()} already.`);
  if (!read("CHANGELOG.md").includes(`\n## ${v}\n`)) writeFileSync(at("CHANGELOG.md"), read("CHANGELOG.md").replace("\n## ", `\n## ${v}\n\n${TODO}\n\n## `));
  writeFileSync(at("package.json"), read("package.json").replace(new RegExp(`("version": ")${V}`), `$1${v}`));
  for (const p of NOW()) writeFileSync(at(p.file), read(p.file).replace(p.find, `$1${v}$3`));
  if (has("site/guides.mjs")) execFileSync("node", ["site/guides.mjs"], { cwd: ROOT, stdio: "ignore" });
  writeFileSync(at("VERSIONS.md"), record());
}

/** What people get at this moment. */
export async function live() {
  const v = versionNow(), bad = [], get = async (u) => { const r = await fetch(u, { headers: { "user-agent": "version-check" }, signal: AbortSignal.timeout(30_000) }); if (!r.ok) throw new Error(`${u} answers ${r.status}`); return r; };
  const say = (what, got) => { if (got !== v) bad.push(`${what}: ${got ?? "nothing"} instead of ${v}`); };
  const r = await (await get(`https://api.github.com/repos/${REPO}/releases/latest`)).json(); say("The newest release on GitHub", r.tag_name?.replace(/^v/, ""));
  say("The source on GitHub", (await (await get(`https://raw.githubusercontent.com/${REPO}/main/package.json`)).json()).version);
  say("The one-line install", /^version="(.*)"/m.exec(await (await get(`${SITE}/install.sh`)).text())?.[1]);
  for (const p of ["/", "/design", "/uses", ...guides().map((g) => `/${g.slice(5, -5).replace(/index$/, "")}`)]) say(`${SITE}${p}`, /aria-label="Version ([\d.]+)/.exec(await (await get(SITE + p)).text())?.[1]);
  const names = new Set((r.assets ?? []).map((a) => a.name));
  for (const [n] of read("docs/install.md").matchAll(new RegExp(String.raw`FileWall-${V}-[a-z-]+(?:\.[a-z]+)+`, "g"))) if (!names.has(n)) bad.push(`${n} isn't among the downloads`);
  return bad;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what = "check", v] = process.argv.slice(2);
  if (what === "set") set(v); else if (what === "record") writeFileSync(at("VERSIONS.md"), record()); else if (what !== "check" && what !== "live") throw new Error("Say check, set, record or live.");
  const bad = what === "live" ? await live() : check();
  if (bad.length) { console.error(`${bad.join("\n")}`); process.exit(1); }
  console.log(what === "live" ? `Everybody gets ${versionNow()}.` : `${versionNow()} everywhere.`);
}
