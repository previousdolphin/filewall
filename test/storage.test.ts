// Bringing in storage people already have: folders, a bucket and a server, in the desktop app and on the web.
// Needs "npm run build:desktop", and for the servers rclone, as described in place.test.ts.
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { _electron, type Browser, chromium, type ElectronApplication, type Page } from "playwright-core";
import { S3Disk, s3From } from "../shared/s3.ts";
import { DavDisk } from "../shared/webdav.ts";

const HOME = fileURLToPath(new URL("..", import.meta.url)), WEB = process.env.WALL_URL ?? "http://127.0.0.1:5178", KEY = process.env.WALL_KEY ?? "local-test-key-000000000000", S3 = process.env.WALL_S3 ?? "http://127.0.0.1:9101", DAV = process.env.WALL_DAV ?? "http://127.0.0.1:9102";
const up = (url: string) => fetch(url).then(() => true, () => false), exe = createRequire(import.meta.url)("electron") as unknown as string, servers = (await up(S3)) && (await up(DAV)), cloud = await up(`${WEB}/api/session`);
/** The keys a person would press on this computer. */
const mac = process.platform === "darwin", KEYS = (k: string) => (mac ? `Meta+${({ Home: "ArrowUp", End: "ArrowDown" } as Record<string, string>)[k] ?? k}` : `Control+${k}`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), bytes = (s: string) => new TextEncoder().encode(s), str = (b: Uint8Array) => new TextDecoder().decode(b);
const until = async (what: string, fn: () => unknown, ms = 20_000) => { for (const end = Date.now() + ms; ; await wait(100)) { if (await fn()) return; if (Date.now() > end) assert.fail(`waited too long for: ${what}`); } };
const errors: string[] = [], listen = (page: Page, who: string) => { page.on("pageerror", (e) => errors.push(`${who}: ${e.stack ?? e}`)); page.on("console", (m) => { if (m.type() === "error" && !/40[01]|Autofill|dictionar/i.test(m.text())) errors.push(`${who}: ${m.text()}`); }); };

const box = mkdtempSync(join(tmpdir(), "wall-storage-")), root = join(box, "Drive"), bucket = `shelf-${Date.now()}`, shelf = () => new S3Disk(s3From({ address: S3, bucket, id: "test-id", secret: "test-secret" })), papers = `Papers ${Date.now()}`, desk = () => new DavDisk({ url: `${DAV}/${encodeURIComponent(papers)}`, user: "ann", password: "secret" });
let app: ElectronApplication, p: Page, web: Browser;
const start = async (dir: string | null, data: string) => { app = await _electron.launch({ executablePath: exe, args: [...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"] : []), HOME, ...(dir ? [dir] : [])], env: { ...process.env, WALL_DATA: join(box, data) } as Record<string, string> }); p = await app.firstWindow(); listen(p, "desktop"); };
const count = (g: Page) => g.locator(".win").count(), states = (g: Page) => g.locator(".storages .state").allTextContents(), win = (g: Page, title: string) => g.locator(".win", { has: g.locator(".title", { hasText: title }) }).first();
const panel = async (g: Page) => { if (!(await g.locator(".panel h2", { hasText: "Storage" }).count())) { await g.locator(".bar .name").click(); await g.locator(".menu button", { hasText: "Storage on this wall" }).click(); } };
const connect = async (g: Page, what: string, fields: Record<string, string>) => { await g.locator(".places button", { hasText: what }).click(); if (what === "A bucket") await g.selectOption("select", "other"); for (const [k, v] of Object.entries(fields)) await g.fill(`[name=${k}]`, v); await g.locator("form .main").click(); };
const enter = async (g: Page, title: string) => { await g.keyboard.press("0"); await wait(1200); const b = (await win(g, title).boundingBox())!; await g.mouse.click(b.x + b.width / 2, b.y + b.height * 0.6); await g.waitForSelector(".sheet.shown", { timeout: 20_000 }); await wait(250); };

before(async () => {
  // A drive with far more on it than fits on a screen, and a bit of everything.
  for (let i = 0; i < 900; i++) { const dir = join(root, ["Letters", "Letters/2023", "Tax", "Tax/2024/Receipts", "Photos", "Work/Notes", "Work/Old/Older"][i % 7]!); mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, `Paper ${i}.${["md", "txt", "csv", "zip"][i % 4]}`), i % 4 === 2 ? `Day,Sum\nMon,${i}` : `# Paper ${i}\n\n${i === 700 ? "The only mention of a cormorant." : "Nothing much."}\n`); }
  cpSync(join(HOME, "sample/Chapters"), join(root, "Novel"), { recursive: true });
  if (servers) {
    const s = shelf(); await (s as unknown as { call(m: string, k: null): Promise<unknown> }).call("PUT", null); for (let i = 0; i < 12; i++) await s.write(`Essays/Essay ${i}.md`, bytes(`# Essay ${i}\n\nAbout tides and a cormorant.\n`), null);
    await (new DavDisk({ url: DAV, user: "ann", password: "secret" }) as unknown as { call(m: string, p: string): Promise<unknown> }).call("MKCOL", papers); for (let i = 0; i < 6; i++) await desk().write(`Memos/Memo ${i}.txt`, bytes(`Memo ${i}\n`), null);
  }
});
after(async () => { await app?.close().catch(() => {}); await web?.close().catch(() => {}); rmSync(box, { recursive: true, force: true }); });

test("a whole drive goes up as a map, and turns into pages when you come closer", async () => {
  await start(root, "one"); await until("the map", async () => (await p.locator(".label").count()) > 5); assert.equal(await count(p), 0, "far away, nothing is put up as a page"); assert.ok(await p.locator(".map").isVisible());
  for (const name of ["Letters", "Novel", "Photos", "Tax", "Work"]) assert.ok(await p.locator(".label", { hasText: name }).count(), `${name} is on the map`);
  await p.locator(".label .group", { hasText: "Novel" }).click(); await until("the chapters", async () => (await p.locator(".win .leaf").count()) >= 8); assert.ok(await win(p, "Chapter 1").count()); assert.ok(!(await p.locator(".map").isVisible()));
  await p.keyboard.press("0"); await until("the map again", () => p.locator(".map").isVisible());
});

test("find reaches files that were never drawn, by their words, names and folders", async () => {
  await panel(p); await until("everything to be read", async () => !/read for Find/.test((await states(p)).join()) && /908 files/.test((await states(p)).join()), 30_000); await p.locator(".panel h2 button").click();
  await p.keyboard.press(KEYS("f")); await p.keyboard.type("cormorant"); await until("one match", async () => (await p.locator(".find output").textContent()) === "1 in 1 document"); await p.keyboard.press("Enter"); await until("the page with it", () => win(p, "Paper 700").locator(".marks i").count());
  await p.fill(".find input", "paper 70"); await until("the names", async () => /name/.test((await p.locator(".find output").textContent()) ?? "")); await p.keyboard.press("Enter"); await until("the one at the top of the list", () => p.locator('.win[aria-label="Paper 70"]').count()); assert.equal(await p.locator(".results").count(), 0, "the list is out of the way");
  await p.fill(".find input", "receipts"); await until("the folder", async () => /folder/.test((await p.locator(".find output").textContent()) ?? "")); assert.match((await p.locator(".results").textContent())!, /Folders.*Receipts/); await p.keyboard.press("ArrowDown"); await p.keyboard.press("Enter"); await wait(1200); assert.equal(await p.locator(".find.on").count(), 0, "the lights are back on");
  await p.keyboard.press("0"); await wait(1200);
});

test("a click far away goes closer instead of opening something by accident", async () => { const k = () => p.locator(".zoom .pct").textContent().then((t) => parseFloat(t!)), was = await k(); await p.mouse.click(720, 300); await wait(1300); const now = await k(); assert.ok(now > was * 1.5, `${was}% to ${now}%`); assert.equal(await p.locator(".sheet").count(), 0); await p.keyboard.press("0"); await wait(1200); });

test("a bucket and a server join the same wall, and their files are edited where they are", { skip: !servers && "no servers are running" }, async () => {
  const small = join(box, "Small"); cpSync(join(HOME, "sample/Letters"), small, { recursive: true }); await app.close(); await start(small, "two"); await p.waitForSelector(".win"); assert.equal(await count(p), 3);
  await panel(p); await p.locator(".panel .main", { hasText: "Add storage" }).click(); await connect(p, "A bucket", { address: S3, bucket, id: "test-id", secret: "wrong", name: "My bucket" }); await until("a clear message", async () => /secret key is wrong/.test((await p.locator(".wrong").textContent().catch(() => "")) ?? "")); await p.fill("[name=secret]", "test-secret"); await p.locator(".panel form .main").click(); await until("the bucket", async () => (await count(p)) === 15);
  await p.locator(".panel .main", { hasText: "Add storage" }).click(); await connect(p, "A server", { address: `${DAV}/${encodeURIComponent(papers)}`, user: "ann", password: "secret", name: "Office" }); await until("the server", async () => (await count(p)) === 21); await until("everything to be read", async () => (await states(p)).join() === "3 files,12 files,6 files"); await p.locator(".panel h2 button").click();
  await enter(p, "Essay 3"); await p.keyboard.press(KEYS("Home")); await p.keyboard.type("Typed at the desk. "); await p.keyboard.press("Escape"); await until("the bucket to have it", async () => str((await shelf().read("Essays/Essay 3.md")).bytes).startsWith("Typed at the desk. "));
  await enter(p, "Memo 2"); await p.keyboard.press(KEYS("End")); await p.keyboard.type("And more."); await p.keyboard.press("Escape"); await until("the server to have it", async () => /And more\./.test(str((await desk().read("Memos/Memo 2.txt")).bytes)));
  // Windows from three storages in one group. The files don't move.
  await p.keyboard.press("0"); await wait(1200); await win(p, "Essay 1").locator(".title").click(); await p.keyboard.down("Shift"); await win(p, "Memo 1").locator(".title").click(); await win(p, "To an agent").locator(".title").click(); await p.keyboard.up("Shift"); await p.keyboard.press(KEYS("g")); await wait(300); await p.keyboard.type("Together"); await p.keyboard.press("Enter"); await wait(600); assert.equal(await p.locator(".label", { hasText: "Together" }).count(), 1); assert.ok(existsSync(join(small, "To an agent.docx"))); assert.ok(await desk().stat("Memos/Memo 1.txt"));
  await panel(p); await p.locator(".storages li", { hasText: "Office" }).locator("button", { hasText: "Take off" }).click(); await p.locator("button", { hasText: "Take it off this wall" }).click(); await until("the server's files to go", async () => (await count(p)) === 15); assert.ok(await desk().stat("Memos/Memo 1.txt"), "taking it off deletes nothing");
});

test("the web app opens the same bucket, with the same wall", { skip: !(servers && cloud) && "no cloud or no servers are running" }, async () => {
  web = await chromium.launch({ channel: "chrome", args: process.platform === "linux" ? ["--no-sandbox"] : [] }); const q = await (await web.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); listen(q, "web");
  await q.goto(WEB); await q.fill("input[type=password]", KEY); await q.click("button.main"); await wait(800); await q.goto(`${WEB}/#all`); await connect(q, "A bucket", { address: S3, bucket, id: "test-id", secret: "test-secret", name: "My bucket" }); await until("the essays", async () => (await count(q)) === 12);
  await until("what was typed at the desk", () => win(q, "Essay 3").locator(".leaf", { hasText: "Typed at the desk." }).count()); await enter(q, "Essay 5"); await q.keyboard.press(KEYS("Home")); await q.keyboard.type("From the web. "); await q.keyboard.press("Escape"); await until("the bucket to have it", async () => str((await shelf().read("Essays/Essay 5.md")).bytes).startsWith("From the web. "));
  await q.reload(); await until("the same after a reload", async () => (await count(q)) === 12); const list = await q.evaluate(async () => JSON.stringify(await (await fetch("/api/storages")).json())); assert.match(list, /My bucket/); assert.doesNotMatch(list, /test-secret|test-id/, "the key stays in the cloud");
});

test("the web app opens a folder on this computer", { skip: !cloud && "no cloud is running" }, async () => {
  web ??= await chromium.launch({ channel: "chrome", args: process.platform === "linux" ? ["--no-sandbox"] : [] }); const q = await (await web.newContext({ viewport: { width: 1280, height: 800 } })).newPage(); listen(q, "folder");
  // Nobody can click through the browser's own dialog here, so a private folder stands in for the one that would be picked.
  await q.addInitScript(() => { (window as unknown as { showDirectoryPicker: unknown }).showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle("Docs", { create: true }); });
  await q.goto(WEB); await q.fill("input[type=password]", KEY); await q.click("button.main"); await wait(800); await q.evaluate(async () => { const d = await (await (await navigator.storage.getDirectory()).getDirectoryHandle("Docs", { create: true })).getDirectoryHandle("Notes", { create: true }); for (let i = 0; i < 10; i++) { const w = await (await d.getFileHandle(`Note ${i}.md`, { create: true })).createWritable(); await w.write(`# Note ${i}\n`); await w.close(); } });
  await q.goto(`${WEB}/#all`); await q.locator(".places button", { hasText: /^(A|Another) folder/ }).click(); await until("the notes", async () => (await count(q)) === 10); await enter(q, "Note 4"); await q.keyboard.press(KEYS("End")); await q.keyboard.type("Kept."); await q.keyboard.press("Escape");
  await until("the file to change", () => q.evaluate(async () => (await (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle("Docs")).getDirectoryHandle("Notes")).getFileHandle("Note 4.md")).getFile()).text()).then((t) => t.includes("Kept.")));
});

test("nothing went wrong behind the scenes", () => { assert.deepEqual(errors, []); assert.ok(readdirSync(box).length && readFileSync(join(root, "Novel", readdirSync(join(root, "Novel"))[0]!)).length); });
