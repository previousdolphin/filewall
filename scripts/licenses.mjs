// Writes LICENSES.md: every part made by others that goes into the app, with its license in full.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const lock = JSON.parse(readFileSync("package-lock.json", "utf8")).packages, parts = [], texts = new Map();
for (const [path, p] of Object.entries(lock)) {
  if (!path || p.dev || p.optional || !existsSync(path)) continue;
  const name = path.replace(/^.*node_modules\//, ""), file = readdirSync(path).find((f) => /^(licen[cs]e|copying)/i.test(f)), text = file ? readFileSync(`${path}/${file}`, "utf8").trim() : "";
  parts.push([name, p.version, p.license ?? "see below"]); const all = texts.get(text) ?? []; all.push(name); texts.set(text, all);
}
parts.sort((a, b) => (a[0] < b[0] ? -1 : 1));
const none = texts.get("") ?? []; texts.delete("");
writeFileSync("LICENSES.md", `# Parts made by others\n\nFileWall itself is under the Apache License 2.0. These parts go into the app. The list is written by \`node scripts/licenses.mjs\`.\n\n| Part | Version | License |\n| --- | --- | --- |\n${parts.map((p) => `| ${p.join(" | ")} |`).join("\n")}\n\nElectron, the window the app runs in, is under the MIT license and brings its own list, \`LICENSES.chromium.html\`.\nThe language Blood and its packages are under the MIT license.\nThe textures behind the areas come from [Poly Haven](https://polyhaven.com) and are in the public domain (CC0).\n${none.length ? `\nWithout a license file of their own, under the license named above: ${none.join(", ")}.\n` : ""}\n## The licenses in full\n${[...texts].map(([t, names]) => `\n### ${names.join(", ")}\n\n\`\`\`text\n${t.replaceAll("```", "'''")}\n\`\`\`\n`).join("")}`);
console.log(parts.length, "parts,", texts.size, "different texts,", none.length, "without a file:", none.join(", "));
