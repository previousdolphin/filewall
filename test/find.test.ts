// What counts as a match, for the index, for the pages in the window and for names. And a pattern can't freeze anything.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import test from "node:test";
import { SqliteKeeper } from "../desktop/keep.ts";
import { Lookers } from "../desktop/lookers.ts";
import { finder, inWords, NO_SIEVE } from "../src/find.ts";
import { type Answer, byName, everywhere, fold, INDEX, inName, lines, lookThrough, lookUp, looksFor, type Left, named, Names, NOTHING, parse, passes, Stopped, worth } from "../shared/find.ts";
import { Regex, TooLong, within } from "../shared/regex.ts";
import { skim } from "../shared/skim.ts";

const DOCS: Record<string, string> = {
  "Harbour/Plan.md": "The boat leaves the north quay on Monday.\nBring salt, and pepper for the crew.",
  "Harbour/Old draft.md": "The boat leaves the south quay. Salt is short.",
  "Kitchen/Résumé.docx": "A résumé of the kitchen. Peppercorns, salted fish, café.",
  "Orders/PO-88213.pdf": "Order PO-88213 for 214 barrels. Order PO-90001 was cancelled.",
  "Orders/Letter.txt": "Dear Ann, about order po-7: it isn't here yet.",
  "Tokyo/潮.txt": "東京の塩は高い。塩を買う。",
  "Acme/Contract 2024.docx": "Between the parties. The harbour fee is due in March.",
};
const at = (y: number, m = 0, d = 1) => new Date(y, m, d).getTime(), AT: Record<string, number> = { "Harbour/Plan.md": at(2026, 11, 20), "Harbour/Old draft.md": at(2025, 2, 9), "Orders/Letter.txt": at(2024, 6, 1) };
const filed = Object.keys(DOCS).map((p) => ({ id: p, path: p, name: named(p), at: AT[p] ?? at(2023, 5, 15) })), NOW = at(2026, 11, 31);
const db = new DatabaseSync(":memory:"); db.exec(INDEX);
Object.entries(DOCS).forEach(([id, text], i) => { db.prepare("INSERT INTO skims VALUES (?, ?, 's', 1, 1, '')").run(i + 1, id); db.prepare("INSERT INTO words (rowid, text) VALUES (?, ?)").run(i + 1, text); });
const ask = (sql: string, ...a: (string | number)[]) => db.prepare(sql).iterate(...a), index = (q: string, parts?: Left[]) => lookUp(q, ask, { exact: 4000, rest: async () => {} }, parts), all = (a: Answer) => [...new Set([...a.best.map((f) => f.id), ...lines(a.all)])], good = (a: Answer) => all(a).sort();
/** What the index says, and what looking through every text says, has to be the same. */
async function found(q: string): Promise<string[]> {
  const a = good(await index(q)), b = good(await lookThrough(q, [], Object.entries(DOCS)));
  assert.deepEqual(a, b, `the index and the texts agree about ${q}`);
  const drawn = finder(parse(q), Object.entries(DOCS).map(([id, text]) => ({ id, path: "x", pages: [{ w: 1, h: 1, html: "", text }] })), { found: new Map(), no: new Set(), share: null }, new Set(), [], (i) => [...i], null);
  assert.deepEqual([...drawn.on.keys()].sort(), a, `and so do the pages that are drawn, about ${q}`);
  return a.map((p) => p.split("/")[1]!);
}

test("words in any order, exact phrases, either, and without", async () => {
  assert.deepEqual(await found("salt"), ["Old draft.md", "Plan.md", "Résumé.docx"], "a word is found by its beginning");
  assert.deepEqual(await found("pepper salt"), ["Plan.md", "Résumé.docx"]);
  assert.deepEqual(await found("\"salt\""), ["Old draft.md", "Plan.md"], "in quotes, whole words");
  assert.deepEqual(await found("“the north quay”"), ["Plan.md"]); assert.deepEqual(await found("\"north the quay\""), []);
  assert.deepEqual(await found("north OR barrels"), ["Plan.md", "PO-88213.pdf"]); assert.deepEqual(await found("salt -pepper"), ["Old draft.md"]); assert.deepEqual(await found("salt -\"north quay\" -caf"), ["Old draft.md"]);
  assert.deepEqual(await found("resume"), ["Résumé.docx"]); assert.deepEqual(await found("RÉSUMÉ cafe"), ["Résumé.docx"]); assert.deepEqual(await found("resume case:yes"), [], "unless accents and capitals matter"); assert.deepEqual(await found("Order case:yes"), ["PO-88213.pdf"]);
  assert.deepEqual(await found("isn’t"), ["Letter.txt"]); assert.deepEqual(await found("塩"), ["潮.txt"]); assert.deepEqual(await found("塩 東京"), ["潮.txt"]); assert.deepEqual(await found("PO-88213"), ["PO-88213.pdf"]);
  assert.deepEqual(await found("salt words:whole"), ["Old draft.md", "Plan.md"]); assert.deepEqual(await found("!!"), []); assert.deepEqual(await found("AND ( ) * \" NEAR"), []);
  const [plan] = (await index("leaves boat quay")).best; assert.ok(plan!.bit!.includes("boat leaves")); assert.equal((await index("boat leaves")).best.every((f) => f.near), true); assert.equal((await index("leaves boat")).best[0]!.near, undefined);
  assert.equal(looksFor("s"), false); assert.equal(looksFor("塩"), true); assert.deepEqual(parse("salt p").any.map((r) => r.map((t) => t.text)), [["salt"]], "a letter at the end is still being typed"); assert.equal(parse("salt p ").any[0]!.length, 2);
});

test("regular expressions, over everything and with something to go by", async () => {
  assert.deepEqual(await found("/PO-\\d{4,6}/"), ["PO-88213.pdf"]); assert.deepEqual(await found("/po-\\d+/i"), ["Letter.txt", "PO-88213.pdf"]); assert.equal((await index("/PO-\\d{4,6}/")).best[0]!.n, 2);
  assert.deepEqual(await found("/^bring\\b/i"), ["Plan.md"], "^ is the beginning of a line"); assert.deepEqual(await found("/quay|barrels/ monday"), ["Plan.md"]); assert.deepEqual(await found("salt -/south|café/"), ["Plan.md"]);
  assert.match(parse("/(salt/").wrong, /without its \)/); assert.match(parse("/a(?=b)/").wrong, /ahead/); assert.match(parse("/(a)\\1/").wrong, /earlier group/); assert.equal(parse("/Users/ann/x").wrong, ""); assert.equal(parse("and/or").wrong, "");
  assert.equal(inWords("a/b\\d", { ...NO_SIEVE, how: "pattern", in: "Orders/Old", kind: "pdf", when: "changed:30d" }), "/a\\/b\\d/i in:\"/Orders/Old\" kind:pdf changed:30d"); assert.equal(inWords("salt ", NO_SIEVE), "salt ");
  // Many texts, and no time at all.
  const big = new DatabaseSync(":memory:"); big.exec(INDEX); for (let i = 1; i <= 300; i++) { big.prepare("INSERT INTO skims VALUES (?, ?, 's', 1, 1, '')").run(i, `d${i}`); big.prepare("INSERT INTO words (rowid, text) VALUES (?, ?)").run(i, i % 50 ? "nothing" : "a zebra, zzz"); }
  const some = (most: number, q: string) => lookUp(q, (sql, ...a) => big.prepare(sql).iterate(...a), { exact: 9, most, rest: async () => {} });
  assert.deepEqual((await some(Infinity, "/z{2,}/")).best.map((f) => f.id), ["d50", "d100", "d150", "d200", "d250", "d300"]); assert.equal(good(await some(Infinity, "/zebra/")).length, 6); assert.equal(good(await some(Infinity, "zebra")).length, 6);
  const part = await some(-1, "/z{2,}/"); assert.ok(part.share! > 0 && part.share! < 100, `it says how far it came when time ran out: ${part.share}`);
  await assert.rejects(lookUp("/z{2,}/", (sql, ...a) => big.prepare(sql).iterate(...a), { exact: 9, stop: () => true, rest: async () => {} }), Stopped, "and that it was stopped is not the same as nothing");
});

test("a pattern takes as long as the text is, however it is written", () => {
  for (const [p, t] of [["(a+)+$", `${"a".repeat(60_000)}!`], ["(a|a)*b", "a".repeat(60_000)], ["(.*)*x", "b".repeat(60_000)], ["(\\w+\\s?)+$", `${"word ".repeat(20_000)}\0`], ["a.*b.*c.*d", "abc".repeat(30_000)], ["(?:|x[^]*y)", "x".repeat(40_000)]] as const) { const from = performance.now(); assert.equal(new Regex(p, false).count(t), 0); assert.ok(performance.now() - from < 700, `${p} took ${performance.now() - from} ms`); }
  assert.throws(() => new Regex("((a{900}){900})", false), /repeats too much/); assert.throws(() => new Regex("[b-a]", false), /backwards/); assert.throws(() => new Regex("a**", false), /nothing to repeat/);
  // The same matches as the browser's own, for patterns made up on the spot.
  let seed = 11; const R = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff, pick = (a: string[]) => a[Math.floor(R() * a.length)]!;
  const atom = (d: number): string => (R() < 0.6 ? pick(["a", "b", "c", "A", " ", "1", "."]) : R() < 0.6 ? pick(["\\d", "\\w", "\\s", "\\W", "[ab]", "[^a]", "[a-c1]"]) : d < 3 ? `(${row(d + 1)}|${row(d + 1)})` : "a"), row = (d: number): string => Array.from({ length: 1 + Math.floor(R() * 3) }, () => (R() < 0.08 ? pick(["^", "$", "\\b"]) : atom(d) + (R() < 0.3 ? pick(["*", "+", "?", "{2}", "{1,3}", "*?"]) : ""))).join("");
  for (let i = 0; i < 8000; i++) for (const most of [3000, 1]) { const p = row(0), t = Array.from({ length: 24 }, () => pick(["a", "b", "c", "A", " ", "1", "\n", "-"])).join(""), i_ = R() < 0.5; if (/\)[*+{]|\)\?/.test(p)) continue; assert.deepEqual(new Regex(p, i_, most).spans(t), [...t.matchAll(new RegExp(p, i_ ? "gim" : "gm"))].map((m) => [m.index, m.index + m[0].length]).filter(([a, b]) => b! > a!), `${p} in ${JSON.stringify(t)}`); }
});

test("folders, kinds, names and times", async () => {
  const which = (q: string) => filed.filter((d) => passes(parse(q, NOW), d.path, d.at)).map((d) => d.path.split("/")[1]);
  assert.deepEqual(which("in:harb"), ["Plan.md", "Old draft.md"]); assert.deepEqual(which("in:\"/Harbour\" name:draft"), ["Old draft.md"]); assert.deepEqual(which("in:/arbour"), []); assert.deepEqual(which("in:\"/Orders\" kind:pdf"), ["PO-88213.pdf"]); assert.deepEqual(which("kind:docx"), ["Résumé.docx", "Contract 2024.docx"]);
  assert.deepEqual(which("changed:30d"), ["Plan.md"]); assert.deepEqual(which("changed:2025-03"), ["Old draft.md"]); assert.deepEqual(which("after:2024 before:2026"), ["Old draft.md", "Letter.txt"]); assert.equal(which("before:1y").length, 6); assert.equal(which("changed:soon").length, 7, "what isn't a time doesn't rule anything out");
  assert.equal(inName(parse("acme contract"), "Acme/Contract 2024.docx").all, true); assert.equal(inName(parse("contract -2024"), "Acme/Contract 2024.docx").no, true); assert.equal(inName(parse("acme"), "Acme/Contract 2024.docx").all, false, "a folder's name alone doesn't light up all that is in it"); assert.equal(inName(parse("dra"), "Harbour/Old draft.md").all, true); assert.equal(inName(parse("raft"), "Harbour/Old draft.md").all, true, "in a name also from the middle of a word"); assert.equal(inName(parse("/^old/i"), "Harbour/Old draft.md").all, true);
  const all = async (q: string) => { const by = byName(parse(q, NOW), filed), o = await everywhere(by, async (t, parts) => [await index(t, parts)]); return [...o.found.keys()].filter((id) => !o.no.has(id)).sort().map((p) => p.split("/")[1]); };
  assert.deepEqual(await all("acme harbour"), ["Contract 2024.docx"], "one word in the folder, the other in the text"); assert.deepEqual(await all("salt in:kitchen"), ["Résumé.docx"]); assert.deepEqual(await all("salt changed:30d"), ["Plan.md"]); assert.deepEqual(await all("quay -draft"), ["Plan.md"], "what isn't wanted isn't wanted in the name either"); assert.deepEqual(await all("in:orders"), []);
});

test("every script is found, by the index, in the texts and in names", async () => {
  const say: [string, string][] = [["первый", "это первый день"], ["ещё", "и ещё раз"], ["Київ", "місто Київ"], ["συμφωνία", "η συμφωνία μας"], ["계약서", "새 계약서 초안"], ["データ", "新しいデータです"], ["がある", "本がある"], ["हिन्दी", "यह हिन्दी है"], ["ที่อยู่", "ที่อยู่ของฉัน"], ["أول", "أول يوم"], ["বাংলা", "এটা বাংলা"], ["தமிழ்", "இது தமிழ்"], ["İzmir", "İzmir limanı"], ["izmir", "İzmir limanı"], ["Łódź", "miasto Łódź"], ["東京都", "東京都庁"], ["Straße", "die Straße dort"]];
  const texts = say.map(([, t], i) => [`t${i}`, t] as const), d = new DatabaseSync(":memory:"); d.exec(INDEX);
  texts.forEach(([id, t], i) => { d.prepare("INSERT INTO skims VALUES (?, ?, 's', 1, 1, '')").run(i + 1, id); d.prepare("INSERT INTO words (rowid, text) VALUES (?, ?)").run(i + 1, t); });
  for (const [i, [q]] of say.entries()) for (const typed of [q, q.normalize("NFD"), q.toUpperCase()]) {
    if (typed === "STRASSE") continue; // that one is another word here
    assert.ok(all(await lookUp(typed, (sql, ...a) => d.prepare(sql).iterate(...a), { exact: 9 })).includes(`t${i}`), `the index finds ${typed}`);
    assert.ok(all(await lookThrough(typed, [], texts)).includes(`t${i}`), `the texts have ${typed}`); assert.ok(all(await lookThrough(typed, [], texts.map(([id, t]) => [id, t.normalize("NFD")] as const))).includes(`t${i}`), `also written in two pieces: ${typed}`);
    assert.equal(inName(parse(typed), `Ordner/${say[i]![1]}.md`).all, true, `the name has ${typed}`); assert.equal(inName(parse(typed), `Ordner/${say[i]![1]}.md`.normalize("NFD")).all, true);
  }
  assert.equal(fold("Résumé ŁÓDŹ"), "resume łodz"); assert.equal(inName(parse("resume"), "Résumé.docx").all, true);
});

test("words split between names and texts, however many ways", async () => {
  const W = ["harbour", "contract", "lease", "invoice"], files = Array.from({ length: 16 }, (_, m) => ({ id: `s${m}`, path: `Files/${W.filter((_, k) => (m >> k) & 1).join(" ") || "none"} ${m}.md`, text: `x ${W.filter((_, k) => !((m >> k) & 1)).join(" ")} y` }));
  const d = new DatabaseSync(":memory:"); d.exec(INDEX); files.forEach((f, i) => { d.prepare("INSERT INTO skims VALUES (?, ?, 's', 1, 1, '')").run(i + 1, f.id); d.prepare("INSERT INTO words (rowid, text) VALUES (?, ?)").run(i + 1, f.text); });
  let asked = 0; const names = new Names(), by = byName(parse(W.join(" ")), files.map((f) => ({ id: f.id, name: names.of(f.id, f.path), at: 1 })));
  const o = await everywhere(by, async (q, parts) => { asked++; return [await lookUp(q, (sql, ...a) => d.prepare(sql).iterate(...a), { exact: 99 }, parts)]; });
  assert.equal(new Set([...by.all, ...o.found.keys()]).size, 16, "every way of splitting them is found"); assert.equal(asked, 1, "with one question");
  // A long list of documents is compared here instead of being sent along.
  const many = Array.from({ length: 700 }, (_, i) => ({ id: `m${i}`, name: named(`Acme/letter ${i}.md`), at: 1 })), sent: Left[][] = [], far = await everywhere(byName(parse("acme harbour"), many), (_, parts) => { sent.push(parts); return [{ ...NOTHING, parts: ["m3\nelse\nm9"] }]; });
  assert.equal(sent[0]![0]!.ids, undefined); assert.deepEqual([...far.found.keys()], ["m3", "m9"]);
});

test("the best come first, and nobody has to count everything for that", async () => {
  const d = new DatabaseSync(":memory:"); d.exec(INDEX); const put = (i: number, t: string) => { d.prepare("INSERT INTO skims VALUES (?, ?, 's', 1, 1, '')").run(i, `d${i}`); d.prepare("INSERT INTO words (rowid, text) VALUES (?, ?)").run(i, t); };
  for (let i = 1; i <= 500; i++) put(i, `letter ${i} about the harbour and other things of that week, ${"and so on ".repeat(20)}`);
  put(501, "harbour harbour harbour harbour, all about the harbour"); put(502, `${"the ".repeat(3000)} harbour`); put(503, "the salt harbour"); put(504, "harbour of salt");
  const find = (q: string, exact = 50) => lookUp(q, (sql, ...a) => d.prepare(sql).iterate(...a), { exact }), a = await find("harbour");
  assert.equal(a.best[0]!.id, "d501", "what was written last isn't last"); assert.equal(a.best.length, 50); assert.equal(lines(a.all).length, 504, "the others are there as well"); assert.ok(a.best[0]!.bit);
  assert.notEqual((await find("harbour the")).best[0]!.id, "d502", "a common word many times doesn't make it the best"); assert.equal((await find("salt harbour")).best[0]!.id, "d503", "words that stand together come first");
  assert.ok(worth(true, undefined) > worth(false, { id: "", n: 9, near: true, score: 20 })); assert.ok(worth(false, { id: "", n: 1, near: true }) > worth(false, { id: "", n: 900, score: 30 }));
  // Cloudflare takes no pattern for LIKE that is longer than 50 bytes.
  const sizes: number[] = []; await lookUp(`/${"The quick brown fox jumps over the lazy dog near the harbour".replace(/ /g, "\\ ")}\\d/ `, (sql, ...a) => { for (const v of a) if (typeof v === "string" && v.startsWith("%")) sizes.push(new TextEncoder().encode(v).length); return d.prepare(sql).iterate(...a); }, { exact: 9 }); await lookUp("東京都庁舎展望室案内所前広場地下鉄駅出口", (sql, ...a) => { for (const v of a) if (typeof v === "string" && v.startsWith("%")) sizes.push(new TextEncoder().encode(v).length); return d.prepare(sql).iterate(...a); }, { exact: 9 });
  assert.ok(sizes.length >= 2 && sizes.every((n) => n <= 50), String(sizes));
});

test("on the desktop a thread of its own looks for words, for several who ask at once", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "wall-find-")), file = path.join(dir, "a.db"), keeper = new SqliteKeeper(file), lookers = new Lookers(path.resolve("desktop/looker.ts")), here = () => Promise.reject(new Error("the thread didn't answer"));
  try {
    const skims = Array.from({ length: 6000 }, (_, i) => ({ id: `d${i}`, stamp: "s", skim: { text: `the harbour letter ${i} ${i % 3 ? "" : `PO-${10_000 + i}`} ${"word ".repeat(60)}`, pages: 1, look: "" } })); keeper.keepSkims(skims, 1);
    const [a, b, c] = await Promise.all([lookers.find(file, "/PO-\\d{5}/", [], undefined, here), lookers.find(file, "/harbour\\s\\w+/", [], undefined, here), lookers.find(file, "harbour", [], undefined, here)]);
    assert.deepEqual([a, b, c].map((x) => good(x).length), [2000, 6000, 6000], "nobody takes away somebody else's answer");
    const stop = new AbortController(), late = lookers.find(file, "/w.{40}q/", [], stop.signal, here); stop.abort(); await assert.rejects(late, Stopped);
    keeper.keepSkims([{ id: "new", stamp: "s", skim: { text: "a zeppelin", pages: 1, look: "" } }], 1); assert.deepEqual(good(await lookers.find(file, "zeppelin", [], undefined, here)), ["new"], "what was just read is found");
    await assert.rejects(lookers.find(path.join(dir, "none.db"), "x1", [], undefined, here), /open|unable/, "what can't be asked is an error, not an empty answer");
  } finally { lookers.stop(); keeper.close(); rmSync(dir, { recursive: true, force: true }); }
});

test("a minus turns any part of a question around, also when nothing else is asked", async () => {
  // As the wall and an agent ask: names, folders and dates by what is known here, words by the index or by the texts.
  const ask_ = async (q: string) => { const by = byName(parse(q, NOW), filed), out: string[][] = []; for (const find of [async (t: string, p: Left[]) => [await index(t, p)], async (t: string, p: Left[]) => [await lookThrough(t, p, Object.entries(DOCS))]]) { const { found, no } = await everywhere(by, find); out.push([...new Set([...by.all, ...found.keys()])].filter((id) => !no.has(id)).sort()); } assert.deepEqual(out[0], out[1], `the index and the texts agree about ${q}`); return out[0]!; };
  assert.deepEqual(await ask_("in:Harbour -draft"), ["Harbour/Plan.md"]); assert.deepEqual(await ask_("in:Harbour -monday"), ["Harbour/Old draft.md"]); assert.deepEqual(await ask_("in:Harbour -/north \\w+/"), ["Harbour/Old draft.md"]); assert.deepEqual(await ask_("in:Harbour -\"north quay\""), ["Harbour/Old draft.md"]);
  assert.deepEqual(await ask_("salt -in:Harbour"), ["Kitchen/Résumé.docx"]); assert.deepEqual(await ask_("-kind:writing"), ["Orders/PO-88213.pdf"]); assert.deepEqual(await ask_("salt -name:draft"), ["Harbour/Plan.md", "Kitchen/Résumé.docx"]);
  assert.deepEqual(await ask_("quay -changed:2025"), ["Harbour/Plan.md"]); assert.deepEqual(await ask_("quay -after:2026"), ["Harbour/Old draft.md"]);
  // Its name fits, and its text has what isn't wanted.
  assert.deepEqual(await ask_("contract -harbour"), []); assert.deepEqual(await ask_("contract -Harbour case:yes"), []); assert.deepEqual(await ask_("contract -/fee is/"), []); assert.deepEqual(await ask_("Contract -\"harbour feet\""), ["Acme/Contract 2024.docx"]);
  // Where one phrase ends and the next begins, the index sees no difference.
  assert.deepEqual(await ask_("salt -\"monday bring\""), ["Harbour/Old draft.md", "Harbour/Plan.md", "Kitchen/Résumé.docx"]); assert.deepEqual(await ask_("order -PO-90001"), ["Orders/Letter.txt"]);
});

test("all the words may be folders, if one of them is in the text", async () => {
  const docs = [{ id: "1", name: named("Acme/Harbour/Letter.md"), at: 1 }, { id: "2", name: named("Acme/Harbour/Bill.md"), at: 1 }], by = byName(parse("acme harbour"), docs), out = await everywhere(by, async (t, p) => [await lookThrough(t, p, [["1", "about the harbour"], ["2", "a bill"]])]); assert.deepEqual([...out.found.keys()], ["1"]);
});

test("what is chosen in the menus is read back as what it was, whatever a folder is called", () => {
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, signs = [..."ab \"“”„\\/:-|()'’é東.OR"], name = () => Array.from({ length: 1 + Math.floor(rnd() * 12) }, () => signs[Math.floor(rnd() * signs.length)]).join("").trim().replace(/^\/+|\/+$/g, "");
  for (let i = 0; i < 3000; i++) { const dir = name(); if (!dir || dir.includes("//")) continue; const q = parse(inWords("", { ...NO_SIEVE, in: dir })); assert.deepEqual([q.in, q.any.length], [[fold(`/${dir.normalize("NFC")}`).replace(/\/+$/, "")], 0], dir); }
  assert.ok(passes(parse(inWords("", { ...NO_SIEVE, in: "The “Blue” Project" })), "The “Blue” Project/a.md", 1)); assert.deepEqual(parse("“north quay”").any[0]!.map((t) => [t.text, t.how]), [["north quay", "whole"]], "as a phone writes it");
  assert.equal(parse("/“[^”]+”/").count("he said “hi” to me"), 1); assert.deepEqual(parse("case:2024-113").any[0]!.map((t) => t.text), ["case:2024-113"]); assert.deepEqual(parse("after:lunch").any[0]!.map((t) => t.text), ["after:lunch"]); assert.equal(parse("salt case:yes").strict, true);
});

test("a slow pattern never holds up the window: neither for the names nor for the pages", () => {
  const W = "the harbour of contract lease and salt barrel quay ledger north boat crew order invoice paper 4".split(" "), prose = (n: number, k: number) => Array.from({ length: n }, (_, i) => W[(i * 7 + k * 13) % W.length]).join(" "), took = (fn: () => void) => { const t = performance.now(); fn(); return performance.now() - t; };
  const pages = Array.from({ length: 60 }, (_, k) => ({ w: 1, h: 1, html: "", text: prose(500, k) })), slow = parse("/[aeiou].{0,300}[aeiou].{300}\\dzz?q/"), docs = Array.from({ length: 60_000 }, (_, i) => ({ id: String(i), name: named(`${prose(4, i)}/${prose(9, i)}.md`), at: 1 }));
  const f = finder(slow, [{ id: "1", path: "x", pages }], null, new Set(), [], (i) => [...i], null); assert.ok(took(() => finder(slow, [{ id: "1", path: "x", pages }], null, new Set(), [], (i) => [...i], null)) < 400); assert.equal(f.slow, true); assert.equal(f.busy, true, "and the index is asked instead");
  let by = byName(slow, [], undefined); const ms = took(() => { by = byName(parse("/[aeiou].{30}\\dq/"), docs, new Set(docs.map((d) => d.id)), 150); }); assert.ok(ms < 1500, `${ms.toFixed(0)} ms`); assert.equal(by.ok.size, 60_000, "the others can still have it in their texts");
  // A new letter costs something as well, and so does every new state on a short page.
  const odd = Array.from({ length: 20_000 }, (_, i) => String.fromCharCode(0x4e00 + i)).join(""), t = took(() => { try { within({ ms: 200 }, () => new Regex("\\w{1900}\\d", false).test(odd)); } catch (e) { assert.ok(e instanceof TooLong); } }); assert.ok(t < 1200, `${t.toFixed(0)} ms`);
});

test("an accent written as a sign of its own, as Macs do, is found like any other", async () => {
  const apart = "The cafe\u0301 on Rue Se\u0301guier, re\u0301sume\u0301 enclosed.", { text } = await skim("Paris/Note.txt", new TextEncoder().encode(apart));
  assert.equal(text, apart.normalize("NFC"));
  // The browser keeps what skim gives it and looks through it line by line, without an index of its own.
  const kept = async (q: string) => all(await lookThrough(q, [], [["a", text]])).length;
  for (const q of ["caf\u00e9", "cafe\u0301", "cafe", "case:yes caf\u00e9", '"rue s\u00e9guier"', "/caf\u00e9\\b/"]) assert.equal(await kept(q), 1, q);
  assert.equal(await kept("case:yes cafe words:whole"), 0);
});
