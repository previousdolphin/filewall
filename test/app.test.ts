// Drives the real desktop app, and the web app when a cloud is running (npm run web in another window).
// Run "npm run build:desktop" first.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { gunzipSync, inflateRawSync } from "node:zlib";
import { idOf } from "../shared/disk.ts";
import { _electron, type Browser, chromium, devices, type ElectronApplication, type Page } from "playwright-core";

const HOME = fileURLToPath(new URL("..", import.meta.url)), URL_ = process.env.WALL_URL ?? "http://127.0.0.1:5178", KEY = process.env.WALL_KEY ?? "local-test-key-000000000000";
const exe = createRequire(import.meta.url)("electron") as unknown as string, cloud = await fetch(`${URL_}/api/session`).then(() => true, () => false);
/** The keys a person would press on this computer. */
const mac = process.platform === "darwin", KEYS = (k: string) => (mac ? `Meta+${({ Home: "ArrowUp", End: "ArrowDown" } as Record<string, string>)[k] ?? k}` : `Control+${k}`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (what: string, fn: () => unknown, ms = 15_000) => { for (const end = Date.now() + ms; ; await wait(80)) { if (await fn()) return; if (Date.now() > end) assert.fail(`waited too long for: ${what}`); } };

/** The words in a Word file on disk. */
function words(file: string): string {
  const b = readFileSync(file);
  for (let at = b.readUInt32LE(b.lastIndexOf("PK\x05\x06") + 16); b.readUInt32LE(at) === 0x02014b50; ) {
    const n = b.readUInt16LE(at + 28), name = b.toString("utf8", at + 46, at + 46 + n), size = b.readUInt32LE(at + 20), head = b.readUInt32LE(at + 42);
    if (name === "word/document.xml") { const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28), raw = b.subarray(from, from + size); return (b.readUInt16LE(at + 10) ? inflateRawSync(raw) : raw).toString("utf8").replace(/<\/w:p>/g, "\n").replace(/<[^>]*>/g, ""); }
    at += 46 + n + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return "";
}

const box = mkdtempSync(join(tmpdir(), "wall-test-")), root = join(box, "The Salt Ledger"), data = join(box, "data"), ch = (n: number) => join(root, "Chapters", readdirSync(join(root, "Chapters")).find((f) => f.startsWith(`Chapter ${n}.`) && !f.includes("("))!);
let app: ElectronApplication, p: Page, web: Browser, q: Page;
const errors: string[] = [];
const listen = (page: Page, who: string) => { page.on("pageerror", (e) => errors.push(`${who}: ${e.stack ?? e}`)); page.on("console", (m) => { if (m.type() === "error" && !/401|Autofill|dictionar|INTERNET_DISCONNECTED/i.test(m.text())) errors.push(`${who}: ${m.text()}`); }); };
const start = async (dir = root) => { app = await _electron.launch({ executablePath: exe, args: [...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : []), HOME, dir], env: { ...process.env, WALL_DATA: data } as Record<string, string> }); p = await app.firstWindow(); listen(p, "desktop"); await p.waitForSelector(".win"); };

const win = (g: Page, title: string) => g.locator(".win", { has: g.locator(".title", { hasText: title }) }).first();
const spot = async (g: Page, title: string, fx = 0.5, fy = 0.5) => { const b = (await win(g, title).boundingBox())!; return { x: b.x + b.width * fx, y: b.y + b.height * fy }; };
const drawn = (g: Page) => until("every page drawn", () => g.evaluate(() => [...document.querySelectorAll(".win:not(.min)")].every((w) => w.querySelector(".leaf, .pdf, .photo, iframe, .sorry"))), 60_000);
const whole = async (g: Page) => { await g.keyboard.press("0"); await wait(1100); };
const enter = async (g: Page, title: string, fx = 0.5, fy = 0.6) => { const s = await spot(g, title, fx, fy); await g.mouse.click(s.x, s.y); await g.waitForSelector(".sheet.shown", { timeout: 20_000 }); await wait(250); };
const leave = async (g: Page) => { await g.keyboard.press("Escape"); await until("the editor to go", async () => !(await g.locator(".sheet").count()), 20_000); };
const title = async (g: Page, name: string) => { await win(g, name).locator(".title").click(); await wait(80); };
/** The pairs of windows that lie on top of each other: there should be none. */
const overlaps = async () => {
  const r = await p.locator(".win").evaluateAll((l) => l.map((w) => { const [x = 0, y = 0] = (w as HTMLElement).style.translate.split(" ").map(parseFloat); return { x, y, w: 816, h: parseFloat((w as HTMLElement).style.height), name: w.getAttribute("aria-label") }; })), bad: string[] = [];
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i]!, b = r[j]!; if (!(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)) bad.push(`${a.name} and ${b.name}`); }
  return bad;
};
const names = (g: Page) => g.locator(".win").evaluateAll((l) => l.map((w) => w.getAttribute("aria-label")).sort());

before(async () => { cpSync(join(HOME, "sample"), root, { recursive: true }); mkdirSync(data); await start(); await drawn(p); });
after(async () => { await app?.close().catch(() => {}); await web?.close().catch(() => {}); });

test("every file in the folder is on the wall, in its own formatting", async () => {
  assert.equal((await names(p)).length, 19);
  assert.equal(await p.locator(".sorry").count(), 0);
  const fonts = await p.evaluate(() => new Set([...document.querySelectorAll(".leaf .layout-run-text")].map((e) => getComputedStyle(e).fontFamily.split(",")[0])).size);
  assert.ok(fonts >= 5, `only ${fonts} typefaces`);
});

test("typing into a Word file changes the file, and an earlier version is kept", async () => {
  await enter(p, "Chapter 2");
  await p.keyboard.press(KEYS("Home")); await p.keyboard.type("Typed at the desk. ");
  await until("the file to change", () => words(ch(2)).includes("Typed at the desk."));
  await p.keyboard.press(KEYS("b")); await p.keyboard.type("Bold too. "); await leave(p);
  assert.match(words(ch(2)), /Bold too\./);
  await until("the wall to show it", () => win(p, "Chapter 2").locator(".leaf", { hasText: "Typed at the desk." }).count());
  await whole(p);
});

test("close up, nothing jumps: the editor's lines lie exactly on the page, and the caret is where you clicked", async () => {
  await whole(p); await enter(p, "Chapter 3"); await leave(p); await wait(400);
  // From here on the wall doesn't have to move, so nothing hides a jump.
  const topOf = (sel: string, word: string) => p.evaluate(([sel, word]) => { for (const root of document.querySelectorAll(sel!)) { const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let n = it.nextNode(); n; n = it.nextNode()) { const i = n.textContent!.indexOf(word!); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + word!.length); const b = r.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; } } } return null; }, [sel, word]);
  const id = await win(p, "Chapter 3").getAttribute("data-win"), still = (await topOf(`[data-win="${id}"] .cell`, "miscounted"))!, view = () => p.evaluate(() => getComputedStyle(document.querySelector(".world")!).transform), was = await view();
  await p.mouse.click(still.x + still.w - 1, still.y + still.h / 2); await p.waitForSelector(".sheet.shown"); await wait(500);
  const now = (await topOf(".sheet .docx-page", "miscounted"))!; assert.ok(Math.abs(now.y - still.y) < 1.5 && Math.abs(now.x - still.x) < 1.5, `the text moved from ${still.x},${still.y} to ${now.x},${now.y}`); assert.equal(await view(), was);
  await p.keyboard.type("XYZ"); await until("the letters where the click was", async () => (await topOf(".sheet .docx-page", "miscountedXYZ")) !== null || (await topOf(".sheet .docx-page", "miscounteXYZd")) !== null, 5000);
  await p.keyboard.press(KEYS("z")); await leave(p); await until("the file without them", () => !words(ch(3)).includes("XYZ"));
});

test("a document that is only shown is read like anywhere else: the wheel scrolls, then turns the page, and there is a way back", async () => {
  await whole(p); const at = async () => (await win(p, "How a harbour").boundingBox())!, home = await at(), bar = () => p.locator(".bar").innerText();
  await win(p, "How a harbour").click(); await wait(1300); assert.match(await bar(), /1 of 2/); assert.match(await bar(), /Open in its usual app/); const near = await at(), size = p.viewportSize() ?? (await p.evaluate(() => ({ width: innerWidth, height: innerHeight })));
  await p.mouse.move(near.x + near.width / 2, size.height / 2);
  for (let i = 0; i < 30 && !/2 of 2/.test(await bar()); i++) { await p.mouse.wheel(0, 120); await wait(60); }
  const there = await at(); assert.match(await bar(), /2 of 2/); assert.equal(there.width, near.width, "it didn't zoom"); assert.ok(there.y > 0, "at the top of the next page");
  await p.keyboard.press("Escape"); await wait(1200); const back = await at(); assert.ok(Math.abs(back.x - home.x) < 1 && Math.abs(back.width - home.width) < 1); assert.match(await bar(), /By folder/);
  // A click beside it lets go of it as well, and the wall stays where it is.
  await win(p, "How a harbour").click(); await wait(1300); assert.match(await bar(), /of 2/); const read = await at();
  const beside = await p.evaluate(() => { for (let x = 8; x < innerWidth; x += 12) for (let y = 70; y < innerHeight - 70; y += 12) { const e = document.elementFromPoint(x, y); if (e?.closest(".board") && !e.closest(".win, .grp, [data-win], [data-region], button")) return [x, y]; } return null; });
  assert.ok(beside, "there is wall beside it"); await p.mouse.click(beside[0]!, beside[1]!); await until("the page to be let go", async () => /By folder/.test(await bar())); assert.ok(Math.abs((await at()).x - read.x) < 1); await whole(p); await wait(1200);
});

test("what is typed over an open page never makes, moves or removes a file", async () => {
  const files = () => readdirSync(root, { recursive: true }).map(String).filter((f) => !f.startsWith(".wall")).sort(), were = files();
  await whole(p); await win(p, "How a harbour").click(); await wait(1300); await p.keyboard.type("banner mug"); await p.keyboard.press("Backspace"); await p.keyboard.press("Delete"); await wait(600);
  assert.match(await p.locator(".bar").innerText(), /of 2/, "still the page that was open"); assert.deepEqual(files(), were);
  await p.keyboard.press("Escape"); await wait(1200);
  // Before its editor is there, too.
  const s = await spot(p, "Chapter 7"); await p.mouse.click(s.x, s.y); await p.keyboard.type("n0n"); await p.waitForSelector(".sheet.shown", { timeout: 20_000 }); await leave(p); assert.deepEqual(files(), were); await whole(p);
});

test("leaving in the middle of a word loses nothing", async () => {
  await enter(p, "Chapter 3"); await p.keyboard.press(KEYS("End")); await p.keyboard.type("Last words"); await p.keyboard.press("Escape");
  await until("the file to change", () => words(ch(3)).includes("Last words")); await until("the editor to go", async () => !(await p.locator(".sheet").count())); await whole(p);
});

test("going straight from one document to another saves the first", async () => {
  await enter(p, "Chapter 5"); await p.keyboard.press(KEYS("Home")); await p.keyboard.type("First stop. ");
  const s = await spot(p, "Chapter 6", 0.1, 0.5); await p.mouse.click(s.x, s.y);
  await until("the second document", () => p.locator(".bar .now", { hasText: "Chapter 6" }).count()); await until("the first to be saved", () => words(ch(5)).includes("First stop."));
  await wait(1500); await p.keyboard.press(KEYS("Home")); await p.keyboard.type("Second stop. "); await leave(p); assert.match(words(ch(6)), /Second stop\./); await whole(p);
});

test("Markdown and text are edited in place, and keep their line endings", async () => {
  writeFileSync(join(root, "Windows.txt"), "one\r\ntwo\r\n"); await until("the new file", () => win(p, "Windows").count()); await drawn(p); await whole(p);
  await enter(p, "Windows", 0.5, 0.3); await p.keyboard.press(KEYS("End")); await p.keyboard.type("three\nfour"); await leave(p);
  assert.equal(readFileSync(join(root, "Windows.txt"), "utf8"), "one\r\ntwo\r\nthree\r\nfour");
  await whole(p); await enter(p, "Notes"); await p.keyboard.press(KEYS("Home")); await p.keyboard.type("Hello. "); await leave(p); assert.match(readFileSync(join(root, "Notes.md"), "utf8"), /^Hello\. # Notes to self\n/); await whole(p);
});

test("a file changed in another program updates here, even while it is open", async () => {
  await enter(p, "Chapter 4");
  cpSync(ch(7), ch(4)); await until("the new text in the editor", () => p.locator(".sheet .docx-page", { hasText: "On the lowest tide" }).count()); await leave(p); await whole(p);
});

test("when it changes elsewhere while you type, both versions are kept", async () => {
  await enter(p, "Chapter 8"); await p.keyboard.press(KEYS("Home")); await p.keyboard.type("My words. "); cpSync(ch(7), ch(8)); await wait(4500);
  assert.match(words(ch(8)), /On the lowest tide/);
  const copy = readdirSync(join(root, "Chapters")).find((f) => /your edits/.test(f)); assert.ok(copy, "no copy was kept"); assert.match(words(join(root, "Chapters", copy)), /My words\./);
  await p.keyboard.type("Still typing. "); await leave(p); assert.match(words(join(root, "Chapters", copy)), /Still typing\./); await whole(p);
});

test("windows move, fold, minimize, group and come back with undo", async () => {
  const at = () => p.locator(".win").evaluateAll((l) => l.map((w) => `${w.getAttribute("aria-label")} ${(w as HTMLElement).style.translate} ${(w as HTMLElement).style.height}`).sort().join("\n")), was = await at();
  const a = await spot(p, "Cast", 0.2, 0.04), b = await spot(p, "Tides", 0.5, 0.9); await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + 30, a.y + 30, { steps: 3 }); await p.mouse.move(b.x, b.y, { steps: 8 }); await p.mouse.up(); await wait(400);
  assert.notEqual(await at(), was); await p.keyboard.press(KEYS("z")); await wait(400); assert.equal(await at(), was);
  await title(p, "Outline"); await p.keyboard.press("m"); await wait(400); assert.equal(await win(p, "Outline").evaluate((e) => (e as HTMLElement).offsetHeight), 274); await p.keyboard.press(KEYS("z")); await wait(300); assert.equal(await at(), was);
  await title(p, "Outline"); await p.keyboard.down("Shift"); await win(p, "Cast").locator(".title").click(); await p.keyboard.up("Shift"); await p.keyboard.press(KEYS("g")); await wait(300); await p.keyboard.type("Plan"); await p.keyboard.press("Enter"); await wait(400);
  assert.equal(await p.locator(".group", { hasText: "Plan" }).count(), 1); await p.keyboard.press(KEYS("z")); await p.keyboard.press(KEYS("z")); await wait(400); assert.equal(await at(), was);
});

test("no two windows overlap", async () => assert.deepEqual(await overlaps(), []));

test("by kind, by date, or only some of it: your own arrangement is still there afterwards", async () => {
  await whole(p);
  const places = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll<HTMLElement>(".win")].map((w) => [w.dataset.win, w.style.translate]))), mine = await places(), all = Object.keys(mine).length;
  const view = async (label: string) => { await p.locator(".bar .view").click(); await p.locator(".menu button", { hasText: label }).first().click(); await wait(500); }, labels = async () => (await p.locator(".label span").allTextContents()).map((t) => t.replace(/\/$/, ""));
  await view("By kind"); assert.equal(await p.locator(".win").count(), all); assert.ok((await labels()).includes("Writing"), (await labels()).join(", ")); assert.ok((await labels()).includes("Pictures")); assert.notDeepEqual(await places(), mine);
  assert.deepEqual(await overlaps(), []);
  // Nothing can be moved in a view, and it says why.
  const before = await places(), s = await spot(p, "Chapter 3", 0.4, 0.02); await p.mouse.move(s.x, s.y); await p.mouse.down(); await p.mouse.move(s.x + 90, s.y + 60, { steps: 4 }); await p.mouse.up(); await p.waitForSelector(".notices >> text=only a way of looking"); assert.deepEqual(await places(), before);
  await view("Only pictures"); assert.equal(await p.locator(".win").count(), 1);
  await view("Everything"); await view("By date"); assert.equal(await p.locator(".win").count(), all); assert.ok((await labels()).some((t) => /^\d{4}$|January|February|March|April|May|June|July|August|September|October|November|December/.test(t)));
  await view("By folder"); assert.deepEqual(await places(), mine, "every window is back where it was");
});

test("a long document unfolds into a sheet of pages, and a click deep inside it puts the caret on that very word", async () => {
  const file = join(root, "Log of the lamp.txt"), before = await p.locator(".win").count(); writeFileSync(file, Array.from({ length: 500 }, (_, i) => `Entry ${i + 1}: the lamp was lit at ${5 + (i % 7)}.`).join("\n"));
  await until("the log on the wall", async () => (await p.locator(".win").count()) === before + 1); await until("its pages", () => win(p, "Log of the lamp").locator(".leaf").count()); await whole(p); await title(p, "Log of the lamp"); await p.keyboard.press("u"); await wait(500);
  const box = () => win(p, "Log of the lamp").evaluate((e) => [(e as HTMLElement).offsetWidth / 816, (e as HTMLElement).offsetHeight / 1096]), [wide, high] = (await box()) as [number, number]; assert.ok(wide > 2 && high > 1 && wide >= high, `${wide} by ${high} pages`); assert.deepEqual(await overlaps(), []);
  await whole(p); const id = await win(p, "Log of the lamp").getAttribute("data-win"), spot = await p.evaluate((id) => { for (const c of [...document.querySelectorAll(`[data-win="${id}"] .cell`)].slice(5)) { const it = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); for (let t = it.nextNode() as Text | null; t; t = it.nextNode() as Text | null) { const m = /Entry (\d+)/.exec(t.data); if (!m || t.data.length < 20) continue; const r = document.createRange(); r.setStart(t, m.index + m[0].length); r.setEnd(t, m.index + m[0].length + 1); const b = r.getBoundingClientRect(), q = c.getBoundingClientRect(); if (b.top > q.top + q.height * 0.15 && b.bottom < q.bottom - q.height * 0.15) return { x: b.left, y: b.top + b.height / 2, n: m[1]! }; } } return null; }, id);
  assert.ok(spot); await p.mouse.click(spot.x, spot.y); await p.waitForSelector(".sheet.shown", { timeout: 20_000 }); await wait(300); await p.keyboard.type("<here>"); await leave(p);
  await until("the words in the file", () => readFileSync(file, "utf8").includes("<here>")); const line = readFileSync(file, "utf8").split("\n").findIndex((l) => l.includes("<here>")) + 1; assert.ok(Math.abs(line - Number(spot.n)) <= 1, `typed at entry ${line} instead of ${spot.n}`);
  await whole(p); await title(p, "Log of the lamp"); await p.keyboard.press("u"); await wait(400); assert.deepEqual(await box(), [1, 1]); unlinkSync(file); await until("it to go", async () => (await p.locator(".win").count()) === before);
});

test("renaming a window renames the file; renaming the file renames the window", async () => {
  await win(p, "Cast").locator(".title").dblclick(); await p.waitForSelector(".rename"); await p.keyboard.press(KEYS("a")); await p.keyboard.type("People"); await p.keyboard.press("Enter"); await until("the file to be renamed", () => existsSync(join(root, "People.docx")));
  // A slash in a name is no new folder.
  await win(p, "People").locator(".title").dblclick(); await p.waitForSelector(".rename"); await p.keyboard.press(KEYS("a")); await p.keyboard.type("Cast 3/14"); await p.keyboard.press("Enter"); await until("the slash to become a dash", () => existsSync(join(root, "Cast 3-14.docx"))); assert.ok(!existsSync(join(root, "Cast 3")));
  renameSync(join(root, "Cast 3-14.docx"), join(root, "Cast list.docx")); await until("the window to follow", () => win(p, "Cast list").count()); assert.equal(await win(p, "Cast 3-14").count(), 0);
});

test("find lights up every page a name is on", async () => {
  await p.keyboard.press(KEYS("f")); await p.keyboard.type("Tolliver"); await wait(700);
  assert.match((await p.locator(".find output").textContent())!, /^\d+ in \d+ documents, 1 name$/); assert.ok((await p.locator(".marks i").count()) > 10); assert.ok((await p.locator(".win.dim").count()) > 2);
  await p.keyboard.press("Enter"); await wait(1200); assert.equal(await p.locator(".marks .hot").count(), 1); await p.keyboard.press("Escape"); await wait(200); assert.equal(await p.locator(".win.dim").count(), 0); await whole(p);
});

test("a new document starts as a real Word file you can write in", async () => {
  await p.keyboard.press("n"); await p.waitForSelector(".sheet.shown", { timeout: 20_000 }); await wait(400); await p.keyboard.type("A clean page."); await leave(p); assert.match(words(join(root, "Untitled.docx")), /A clean page\./); await whole(p);
});

test("an earlier version can be put back", async () => {
  const s = await spot(p, "Chapter 2"); await p.mouse.click(s.x, s.y, { button: "right" }); await p.locator(".menu button", { hasText: "Earlier versions" }).click(); await p.waitForSelector(".versions button:enabled");
  await p.locator(".versions button").last().click(); await p.waitForSelector(".look .leaf"); await p.locator(".look .main").click(); await until("the old text", () => !words(ch(2)).includes("Typed at the desk.")); assert.match(words(ch(2)), /Nobody in Skerry Mouth/); await p.locator(".panel h2 button").click();
});

test("a damaged file is shown as damaged, and nothing else breaks", async () => {
  writeFileSync(join(root, "Broken.docx"), "this is not a Word file"); await until("the damaged file", () => win(p, "Broken").locator(".sorry").count(), 20_000);
});

test("quitting while typing saves first, and the wall comes back as it was", async () => {
  await whole(p); await enter(p, "Outline", 0.4, 0.2); await p.keyboard.press(KEYS("Home")); await p.keyboard.type("Quit now. "); await app.close(); assert.match(words(join(root, "Outline.docx")), /Quit now\./);
  await start(); await whole(p); await drawn(p); assert.ok((await names(p)).includes("Cast list"));
});

test("the wall syncs with the web app, both ways", { skip: !cloud && "no cloud is running" }, async () => {
  await p.click(".sync"); await p.fill(".panel input >> nth=0", URL_); await p.fill(".panel input >> nth=1", KEY); await p.click(".panel button.main"); await until("the first sync", async () => (await p.locator(".bar .sync").textContent()) === "Synced", 60_000); await p.locator(".panel h2 button").click();
  web = await chromium.launch({ channel: "chrome", args: process.platform === "linux" ? ["--no-sandbox"] : [] }); q = await (await web.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); listen(q, "web");
  await q.goto(URL_); await q.fill("input[type=password]", KEY); await q.click("button.main"); const pick = q.locator(".recent button", { hasText: "The Salt Ledger" }); await until("the wall", async () => (await q.locator(".win").count()) || (await pick.count())); if (await pick.count()) await pick.first().click(); await q.waitForSelector(".win"); await drawn(q); await whole(q);
  assert.deepEqual(await names(q), await names(p));
  await enter(q, "Chapter 1"); await q.keyboard.press(KEYS("Home")); await q.keyboard.type("From the web. "); await until("the edit to reach this computer", () => words(ch(1)).includes("From the web."), 20_000); await leave(q); await whole(q);
  await enter(p, "Chapter 7"); await p.keyboard.press(KEYS("Home")); await p.keyboard.type("From the desk. "); await leave(p); await until("the edit to reach the web", () => win(q, "Chapter 7").locator(".leaf", { hasText: "From the desk." }).count(), 25_000);
  await title(q, "Notes"); await q.keyboard.press("m"); await until("the move to reach this computer", () => p.locator(".win.min").count());
});

test("the web keeps your words when the connection drops, and sends them when it is back", { skip: !cloud && "no cloud is running" }, async () => {
  await whole(q); await enter(q, "Chapter 6"); await q.context().setOffline(true); await q.keyboard.press(KEYS("Home")); await q.keyboard.type("Written offline. "); await wait(2500); assert.equal(await q.locator(".bar .sync").textContent(), "Offline"); assert.ok(!words(ch(6)).includes("Written offline."));
  await q.context().setOffline(false); await until("the words to arrive", () => words(ch(6)).includes("Written offline."), 40_000); await leave(q);
});

test("on a phone the keyboard leaves the line you are writing in sight, and the bar above it", { skip: !cloud && "no cloud is running" }, async () => {
  const f = await (await web.newContext(devices["iPhone 15"])).newPage(); listen(f, "phone"); await f.goto(q.url()); await f.fill("input[type=password]", KEY); await f.tap("button.main"); await f.waitForSelector(".win"); await drawn(f); await whole(f);
  const keys = (left: number) => f.evaluate((left) => { const v = visualViewport!; Object.defineProperty(v, "height", { get: () => left || innerHeight, configurable: true }); v.dispatchEvent(new Event("resize")); }, left);
  const open = async (name: string) => { const s = await spot(f, name, 0.5, 0.5); await f.touchscreen.tap(s.x, s.y); await f.waitForSelector(".sheet.shown", { timeout: 20_000 }); await wait(700); await f.keyboard.press(KEYS("End")); await wait(200); await keys(320); await wait(500); assert.equal((await f.locator(".bar").boundingBox())!.y, 0); const b = (await f.locator(".sheet").boundingBox())!; assert.ok(b.y + b.height <= 321, `the page ends at ${b.y + b.height}`); };
  await open("Chapter 3"); const c = await f.evaluate(() => { const r = getSelection()!.getRangeAt(0), line = (r.startContainer instanceof Element ? r.startContainer : r.startContainer.parentElement!).closest(".docx-line")!.getBoundingClientRect(); return { top: line.top, bottom: line.bottom }; }); assert.ok(c.top > 60 && c.bottom < 320, `the line is at ${c.top}`); await keys(0); await wait(300); assert.ok((await f.locator(".sheet").boundingBox())!.height > 320); await leave(f); await whole(f);
  await open("Notes"); assert.ok(await f.locator(".sheet textarea").evaluate((t) => t.scrollHeight - t.scrollTop - t.clientHeight < 60), "the end of the text is out of sight"); await keys(0); await leave(f);
  // The open search field ends before the edge of the screen.
  await f.locator(".find input").fill("salt"); await wait(500); const free = await f.locator(".find").evaluate((e) => Math.min(e.getBoundingClientRect().left, innerWidth - e.getBoundingClientRect().right)); assert.ok(free >= 4, `the search field leaves only ${free}`); await f.context().close();
});

test("a wall can be brought down to another computer", { skip: !cloud && "no cloud is running" }, async () => {
  const to = join(box, "Second computer"); mkdirSync(to); const other = await _electron.launch({ executablePath: exe, args: [...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : []), HOME], env: { ...process.env, WALL_DATA: join(box, "data2") } as Record<string, string> });
  try {
    const o = await other.firstWindow(); listen(o, "second"); await other.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [dir] })) as typeof dialog.showOpenDialog; }, to);
    await o.locator("button", { hasText: "Bring one down" }).click(); await o.fill("input >> nth=0", URL_); await o.fill("input >> nth=1", KEY); await o.click("button.main"); await o.locator(".recent button", { hasText: "The Salt Ledger" }).first().click();
    await until("every file", () => existsSync(join(to, "Chapters")) && readdirSync(join(to, "Chapters")).filter((f) => f.endsWith(".docx")).length === readdirSync(join(root, "Chapters")).filter((f) => f.endsWith(".docx")).length, 40_000); await o.waitForSelector(".win"); await until("the same names", async () => JSON.stringify(await names(o)) === JSON.stringify(await names(p)), 20_000);
  } finally { await other.close(); }
});

test("a suggestion from another computer waits in the bar, and the file changes only once it is accepted", async () => {
  const sha = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex"), dir = join(box, "Shared"), at = join(dir, ".wall/proposals"), was = "# Plan\n\nThe boat leaves on Monday.\n\nBring salt.\n";
  mkdirSync(at, { recursive: true }); writeFileSync(join(dir, "Plan.md"), was); writeFileSync(join(dir, "Old list.txt"), "one\ntwo\n");
  const idIn = (file: string) => idOf(`${(JSON.parse(readFileSync(join(dir, ".wall/place.json"), "utf8")) as { id: string }).id}/${file}`); // as any computer names it
  const drop = (say: string, ops: object[]) => { const b = JSON.stringify({ format: 1, by: "Claude Code", agent: true, device: "Laptop", at: Date.now() - 6e5, salt: say, say, ops }); writeFileSync(join(at, `${sha(b)}.json`), b); }, edit = (find: string, put: string) => ({ do: "edit", doc: idIn("Plan.md"), path: "Plan.md", base: sha(was), after: sha(was.replace(find, put)), edits: [[find, put, 1]] });
  const other = await _electron.launch({ executablePath: exe, args: [...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : []), HOME, dir], env: { ...process.env, WALL_DATA: join(box, "data4") } as Record<string, string> });
  try {
    const r = await other.firstWindow(), text = () => readFileSync(join(dir, "Plan.md"), "utf8"); listen(r, "suggestions"); await r.waitForSelector(".win"); assert.equal(await r.locator(".bar .waiting").count(), 0);
    drop("edit Shared/Plan.md", [edit("Monday", "Tuesday")]); await until("the suggestion to show", () => r.locator(".bar .waiting").count());
    drop("set aside Old list", [{ do: "move", doc: idIn("Old list.txt"), path: "Old list.txt", to: "Set aside/Old list.txt" }]); await until("both to show", async () => (await r.locator(".bar .waiting b").textContent()) === "2");
    await r.locator(".bar .waiting").click(); const one = r.locator(".offer", { hasText: "Plan" }); await until("what would change", async () => /Monday[^]*Tuesday/.test((await one.locator(".diff").textContent()) ?? "")); assert.equal(text(), was);
    if (process.env.SHOTS) { await r.locator(".offer", { hasText: "Old list" }).locator(".to").waitFor(); await wait(900); await r.screenshot({ path: join(process.env.SHOTS, "offers.png") }); }
    writeFileSync(join(dir, "Plan.md"), was.replace("Bring salt", "Bring sugar")); await until("the change beside it to be seen", async () => /changed since/.test((await one.textContent()) ?? ""));
    await one.getByRole("button", { name: "Accept" }).click(); await until("the file to change", () => text() === was.replace("Bring salt", "Bring sugar").replace("Monday", "Tuesday"));
    await r.locator(".offer", { hasText: "Old list" }).getByRole("button", { name: "Turn down" }).click(); await until("the list to be empty", async () => !(await r.locator(".bar .waiting").count())); assert.ok(existsSync(join(dir, "Old list.txt")));
    await r.locator(".notices button", { hasText: "Undo" }).first().click(); await until("the old text again", () => text() === was.replace("Bring salt", "Bring sugar"));
    assert.deepEqual(readdirSync(at).map((f) => f.split("~")[1] ?? "").filter(Boolean).sort(), ["no", "undone", "yes"]);
  } finally { await other.close(); }
});

test("what is only shown keeps its shapes, tables and charts, from whatever program it is", async () => {
  const dir = join(box, "Harbour office"); mkdirSync(dir); for (const f of ["Harbour.pptx", "Harbour.odp", "Slides.odp", "Slides.ppt.gz", "Barrels.xlsx", "Barrels.xls.gz", "Barrels.ods", "Ledger.rtf", "Ledger.doc.gz"]) { const b = readFileSync(join(HOME, "test/files", f)); writeFileSync(join(dir, f.replace(".gz", "")), f.endsWith(".gz") ? gunzipSync(b) : b); }
  writeFileSync(join(dir, "Half.odp"), readFileSync(join(dir, "Harbour.odp")).subarray(0, 9000));
  const other = await _electron.launch({ executablePath: exe, args: [...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : []), HOME, dir], env: { ...process.env, WALL_DATA: join(box, "data3") } as Record<string, string> });
  try {
    const o = await other.firstWindow(); listen(o, "harbour"); await o.waitForSelector(".win"); await drawn(o); const seen = await o.locator(".win").evaluateAll((l) => l.map((w) => ({ name: w.getAttribute("aria-label")!, text: w.textContent ?? "", shapes: w.querySelectorAll(".slide svg path").length, cells: w.querySelectorAll(".slide td").length, bars: w.querySelectorAll(".cells svg rect").length, sorry: !!w.querySelector(".sorry") })));
    assert.equal(seen.length, 10); assert.deepEqual(seen.filter((w) => w.sorry).map((w) => w.name), ["Half"]);
    for (const w of seen.filter((w) => w.name.startsWith("Harbour") && !w.sorry)) { assert.match(w.text, /The north quay/); assert.match(w.text, /Scale/); assert.match(w.text, /Tolliver/); assert.ok(w.shapes >= 5, `${w.shapes} shapes`); assert.equal(w.cells, 9); }
    for (const w of seen.filter((w) => w.name.startsWith("Barrels"))) assert.ok(w.bars >= 6, `${w.name}: ${w.bars} bars`);
  } finally { await other.close(); }
});

test("two people with one folder: each has a wall of their own, and a view shows one of them how the other laid things out", { skip: (process.getuid?.() === 0 || process.platform === "win32") && "this account can open everything" }, async () => {
  const dir = join(box, "Company"), put = (f: string, t: string) => { mkdirSync(join(dir, f, ".."), { recursive: true }); writeFileSync(join(dir, f), t); }, view = join(dir, "Board pack.wall");
  put("Plan.md", "# Plan"); put("Legal/Offer.md", "# Offer"); put("Payroll/Salaries.md", "# Salaries");
  const come = async (who: string) => { const a = await _electron.launch({ executablePath: exe, args: [...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : []), HOME, dir], env: { ...process.env, WALL_DATA: join(box, `data ${who}`) } as Record<string, string> }), g = await a.firstWindow(); listen(g, who); await g.waitForSelector(".win"); await drawn(g); return { a, g, menu: async (t: string) => { await g.locator(".bar .view").click(); await g.locator(".menu button", { hasText: t }).first().click(); await wait(300); } }; };
  const ann = await come("ann");
  try {
    assert.equal(await ann.g.locator(".panel").count(), 0, "the first one here isn't asked anything");
    await ann.menu("Share a view"); const f = ann.g.locator(".share"); await f.locator("input").first().fill("Board pack"); await f.getByLabel("Your name, for the others").fill("Ann"); await f.locator("button.main").click(); await ann.g.waitForSelector(".bar .name.shared"); assert.ok(existsSync(view)); assert.doesNotMatch(readFileSync(view, "utf8"), /Salaries|Offer/);
    // In a view, Delete takes a document out. The file stays.
    await title(ann.g, "Offer"); await ann.g.keyboard.press("Delete"); await until("it to be out of the view", async () => !(await names(ann.g)).includes("Offer")); assert.ok(existsSync(join(dir, "Legal/Offer.md"))); await until("the view to be saved", () => /,1\][,\n]/.test(readFileSync(view, "utf8")));
    await ann.g.locator(".bar .back").click(); await until("the own wall again", async () => (await names(ann.g)).includes("Offer")); await wait(2500);
  } finally { await ann.a.close(); }
  chmodSync(join(dir, "Payroll"), 0o000);
  const ben = await come("ben");
  try {
    await ben.g.waitForSelector(".people button"); assert.match((await ben.g.locator(".people").textContent())!, /Ann/); await ben.g.getByRole("button", { name: "Start my own wall" }).click(); await until("the question to be gone", async () => !(await ben.g.locator(".people").count()));
    await ben.menu("Board pack"); await ben.g.waitForSelector(".win.shut"); assert.deepEqual(await names(ben.g), ["", "Plan"].sort()); assert.doesNotMatch((await ben.g.locator("body").textContent())!, /Salaries/);
    const was = readFileSync(view, "utf8"); await title(ben.g, "Plan"); await ben.g.keyboard.press("m"); await ben.g.waitForSelector(".bar .tell"); await wait(1200); assert.equal(readFileSync(view, "utf8"), was, "nobody else sees it so far");
    await ben.g.locator(".bar .tell").click(); await until("everybody to have it", () => readFileSync(view, "utf8") !== was); assert.equal(await ben.g.locator(".bar .tell").count(), 0);
    await ben.g.locator(".bar .back").click(); await until("the own wall", async () => (await names(ben.g)).includes("Offer"));
  } finally { chmodSync(join(dir, "Payroll"), 0o755); await ben.a.close(); }
});

test("what cannot be changed says so once, and the words go into a file of their own", { skip: (process.getuid?.() === 0 || process.platform === "win32") && "this account can change everything" }, async () => {
  const dir = join(box, "To read"); mkdirSync(dir); writeFileSync(join(dir, "Rules.md"), "Wash your hands.\n"); chmodSync(join(dir, "Rules.md"), 0o444);
  const other = await _electron.launch({ executablePath: exe, args: [...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : []), HOME, dir], env: { ...process.env, WALL_DATA: join(box, "data read") } as Record<string, string> });
  try {
    const r = await other.firstWindow(); listen(r, "read only"); await r.waitForSelector(".win"); await drawn(r); await enter(r, "Rules", 0.5, 0.1); await until("the bar to say so", async () => (await r.locator(".bar .saved").textContent()) === "Only reading");
    await r.keyboard.type("Twice. "); const say = r.locator(".notices button", { hasText: "Save as a new file" }); await say.waitFor(); assert.equal(readFileSync(join(dir, "Rules.md"), "utf8"), "Wash your hands.\n");
    await say.click(); await until("the new file", () => existsSync(join(dir, "Rules, my version.md"))); assert.match(readFileSync(join(dir, "Rules, my version.md"), "utf8"), /Twice\. /); assert.equal(readFileSync(join(dir, "Rules.md"), "utf8"), "Wash your hands.\n");
    await r.keyboard.type("Dry them. "); await until("the writing to go on in it", () => /Dry them\. /.test(readFileSync(join(dir, "Rules, my version.md"), "utf8")));
  } finally { await other.close(); }
});

/** The smallest PDF there is, with one line on it. */
function onePage(line: string): string {
  const draw = `BT /F 24 Tf 72 700 Td (${line}) Tj ET`, parts = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>", `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n"; const at = parts.map((x, i) => { const from = out.length; out += `${i + 1} 0 obj\n${x}\nendobj\n`; return from; }), table = out.length;
  return `${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`;
}

test("find can be narrowed, read a pattern and be shown as a list, and several documents are handled at once", async () => {
  const dir = join(box, "Office"); mkdirSync(join(dir, "Bills/2025"), { recursive: true }); mkdirSync(join(dir, "Letters")); mkdirSync(join(dir, "Old"));
  const put = (p: string, text: string, day: number) => { writeFileSync(join(dir, p), text); utimesSync(join(dir, p), day, day); }, now = Date.now() / 1000;
  put("Bills/2025/Rope.md", "Order PO-88213, rope and tar.\n", now - 86400); put("Bills/2025/Sail.txt", "Order PO-90417, canvas.\n", now - 90 * 86400); put("Letters/Ann.md", "Ann asks about rope, and about po-7.\n", now - 86400); put("Old/Tar.md", "Tar, in barrels.\n", now - 900 * 86400); writeFileSync(join(dir, "Letters/Report.pdf"), onePage("Twelve barrels came in"));
  const other = await _electron.launch({ executablePath: exe, args: [...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : []), HOME, dir], env: { ...process.env, WALL_DATA: join(box, "data office") } as Record<string, string> });
  try {
    const g = await other.firstWindow(); listen(g, "office"); await g.waitForSelector(".win"); await drawn(g);
    const find = g.locator(".find input"), said = (re: RegExp) => until(`Find to say ${re}`, async () => re.test((await g.locator(".find output").textContent().catch(() => "")) ?? "")), rows = () => g.locator(".list .line b").allTextContents(), pressed = (n: string) => g.getByRole("button", { name: n, exact: true });
    await find.fill("rope order"); await said(/in 1 document/); await find.fill("rope OR canvas"); await said(/in 3 documents/); await find.fill("rope -order"); await said(/in 1 document/);
    await g.getByRole("button", { name: "Narrow it down" }).click(); await find.fill("rope"); await said(/in 2 documents/); await g.getByLabel("Folder", { exact: true }).selectOption("Letters"); await said(/in 1 document/); await g.getByLabel("Folder", { exact: true }).selectOption("");
    await pressed("Regular expression").click(); await find.fill("PO-\\d{5}"); await said(/in 2 documents/); await find.fill("(PO"); await said(/Not a pattern yet/); assert.match((await g.locator(".results [role=alert]").textContent())!, /without its \)/); await pressed("Regular expression").click();
    // Without any words, only what it narrows down to. Then the same as a list.
    await find.fill(""); await g.getByLabel("When it was changed").selectOption("before:1y"); await said(/^1 document$/); await g.getByLabel("When it was changed").selectOption(""); await find.fill("rope"); await said(/in 2 documents/); await g.locator(".with button", { hasText: "As a list" }).click(); await until("the list", async () => (await rows()).length === 2); assert.ok(await g.locator(".list mark").count());
    await g.keyboard.press("Escape"); await until("all of them", async () => (await rows()).length === 5); await g.locator(".list .heads button", { hasText: "Name" }).click(); await until("them by name", async () => (await rows())[0]!.startsWith("Tar") || (await rows())[0]!.startsWith("Ann"));
    if (!(await rows())[0]!.startsWith("Ann")) await g.locator(".list .heads button", { hasText: "Name" }).click(); await until("from A to Z", async () => /^Ann.*Report.*Rope.*Sail.*Tar/.test((await rows()).join(" "))); await g.locator(".list .rows").focus(); await g.keyboard.press("Home"); await g.keyboard.press("ArrowDown"); await g.keyboard.press("Enter");
    // Opened from the list, back to the list. In between, the text of a PDF can be selected and copied.
    const line = g.locator(".win.read .words span").first(); await line.waitFor(); await wait(900); const b = (await line.boundingBox())!, text = (await line.textContent())!.trim(); await g.mouse.move(b.x + 1, b.y + b.height / 2); await g.mouse.down(); await g.mouse.move(b.x + b.width + 6, b.y + b.height / 2, { steps: 5 }); await g.mouse.up();
    await g.keyboard.press(KEYS("c")); await until("the words to be on the clipboard", async () => (await other.evaluate(({ clipboard }) => clipboard.readText())) === text); await g.locator(".bar .back").click(); await g.waitForSelector(".list");
    // Two at once, into a group. The files stay where they are.
    await g.locator(".list .line", { hasText: "Rope" }).click(); await g.locator(".list .line", { hasText: "Sail" }).click({ modifiers: [mac ? "Meta" : "Control"] }); assert.match((await g.locator(".chosen b").textContent())!, /^2/); await g.locator(".chosen button", { hasText: "Group" }).click(); await until("them to be on the wall, grouped", async () => !(await g.locator(".list").count()) && (await g.locator("[data-group]").count()) > 0); assert.ok(existsSync(join(dir, "Bills/2025/Rope.md")) && existsSync(join(dir, "Bills/2025/Sail.txt")));
  } finally { await other.close(); }
});

test("nothing went wrong behind the scenes", () => assert.deepEqual(errors, []));
