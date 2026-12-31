// The cloud half on an ordinary computer. What it has in common with Cloudflare is tried in sync.test.ts, against either:
//   WALL_URL=http://127.0.0.1:5181 node --test test/sync.test.ts
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { type AddressInfo, connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { WebSocket } from "ws";
import { clear } from "../cloud/api.ts";
import { type Cell, Room } from "../cloud/room.ts";
import { keyFor, start } from "../cloud/server.ts";
import type { Changes, Version } from "../shared/types.ts";

const box = mkdtempSync(join(tmpdir(), "wall-server-")), data = join(box, "data"), app = join(box, "app"), KEY = "a-key-for-this-test-only-1234", WALL = "wallone12", sha = (b: string) => createHash("sha256").update(b).digest("hex");
let server: ReturnType<typeof start>, at = "";
const up = async (o: Partial<Parameters<typeof start>[0]> = {}) => { server = start({ data, app, key: KEY, ...o }); await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; };
const down = () => new Promise<void>((ok) => { (server as typeof server & { hangUp(): void }).hangUp(); server.close(() => ok()); server.closeAllConnections(); });
const ask = (method: string, path: string, body?: string, more: Record<string, string> = {}) => fetch(`${at}/api/${path}`, { method, body, headers: { authorization: `Bearer ${KEY}`, ...more } });
const put = (id: string, name: string, text: string, base = 0, hash = sha(text)) => ask("PUT", `w/${WALL}/docs/${id}?hash=${hash}&base=${base}`, text, { "x-wall-by": "Ann", "x-wall-meta": encodeURIComponent(JSON.stringify({ path: name, grp: "loose", col: "a0", ord: "a0", rows: 4, fit: false, min: false, lt: 1 })) });
/** A request exactly as written, which fetch wouldn't send. */
const raw = (text: string) => new Promise<string>((ok) => { let got = ""; const s = connect((server.address() as AddressInfo).port, "127.0.0.1", () => s.end(text.replaceAll("\n", "\r\n"))); s.on("data", (d) => (got += d)); s.on("close", () => ok(got)); });

before(async () => { mkdirSync(join(app, "assets"), { recursive: true }); writeFileSync(join(app, "index.html"), "<!doctype html><title>Wall</title>"); writeFileSync(join(app, "assets/a.js"), "let a = 1;"); writeFileSync(join(app, "_headers"), "/*\n  Content-Security-Policy: default-src 'none'\n\n/assets/*\n  Cache-Control: immutable\n"); writeFileSync(join(box, "secret.txt"), "not yours"); mkdirSync(join(data, "half"), { recursive: true }); writeFileSync(join(data, "half/left-over"), "cut off"); await up(); });
after(async () => { await down(); await rm(box, { recursive: true, force: true }); });

test("the pages come with their headers, and nothing outside of them can be fetched", async () => {
  const r = await fetch(at); assert.equal(r.headers.get("content-security-policy"), "default-src 'none'"); assert.match(await r.text(), /Wall/);
  const a = await fetch(`${at}/assets/a.js`); assert.equal(a.headers.get("cache-control"), "immutable"); assert.equal(await a.text(), "let a = 1;"); assert.equal((await fetch(`${at}/w/anything`)).status, 200, "an address inside the app is the app");
  for (const p of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/..%2f..%2fsecret.txt", "/assets/../../secret.txt", "//etc/passwd", "/%00", "/%zz"]) assert.doesNotMatch(await raw(`GET ${p} HTTP/1.1\nhost: x\nconnection: close\n\n`), /not yours|root:/, p);
  assert.equal((await fetch(at, { method: "POST", body: "x" })).status, 405); assert.deepEqual(readdirSync(join(data, "half")), [], "what a stop cut off is gone");
});

test("without the key there is nothing, and signing in works only from the site itself", async () => {
  for (const p of ["walls", "storages", `w/${WALL}/changes`, `w/${WALL}/files/${sha("x")}`]) { assert.equal((await fetch(`${at}/api/${p}`)).status, 401); assert.equal((await fetch(`${at}/api/${p}`, { headers: { authorization: `Bearer ${KEY}x` } })).status, 401); }
  const sign = (key: string, origin: string, more: Record<string, string> = {}) => fetch(`${at}/api/session`, { method: "POST", body: JSON.stringify({ key }), headers: { origin, ...more } });
  assert.equal((await sign(KEY, "https://elsewhere.example")).status, 403); assert.equal((await sign("wrong", at)).status, 401);
  const ok = await sign(KEY, at), cookie = ok.headers.get("set-cookie")!; assert.equal(ok.status, 204); assert.match(cookie, /HttpOnly; SameSite=Strict/); assert.doesNotMatch(cookie, /Secure/);
  assert.equal((await fetch(`${at}/api/walls`, { headers: { cookie: cookie.split(";")[0]! } })).status, 200); assert.equal((await fetch(`${at}/api/w/${WALL}`, { method: "PUT", body: "{}", headers: { cookie: cookie.split(";")[0]!, origin: "https://elsewhere.example" } })).status, 403);
  // Behind something that does the encryption, the address is the one the browser sees.
  const far = await sign(KEY, "https://wall.example", { "x-forwarded-proto": "https", "x-forwarded-host": "wall.example" }); assert.equal(far.status, 204); assert.match(far.headers.get("set-cookie")!, /; Secure/); assert.match((await sign(KEY, at.replace("http:", "https:"))).headers.get("set-cookie")!, /; Secure/, "also when only the browser knows that it is encrypted");
  assert.match(await raw(`POST /api/session HTTP/1.1\nhost: x\ntransfer-encoding: chunked\nconnection: close\n\n0\n\n`), /^HTTP\/1.1 411/); assert.equal((await ask("GET", "w/%zz")).status, 400);
});

test("a document goes up whole or not at all, and is there after a restart", async () => {
  assert.equal((await put("docone1", "Plan.md", "Bring salt.", 0, sha("something else"))).status, 400); assert.equal((await ask("GET", `w/${WALL}/files/${sha("something else")}`)).status, 404); assert.deepEqual(readdirSync(join(data, "half")), []);
  const one = await put("docone1", "Plan.md", "Bring salt."); assert.equal(one.status, 200); assert.equal((await put("docone1", "Plan.md", "Bring pepper.", 0)).status, 409, "somebody was quicker"); assert.equal((await put("docone1", "Plan.md", "Bring salt and pepper.", 1)).status, 200);
  assert.equal((await put("empty12", "Empty.txt", "")).status, 200); assert.equal((await (await ask("GET", `w/${WALL}/files/${sha("")}`)).text()), "");
  await ask("PUT", `w/${WALL}`, JSON.stringify({ name: "Harbour" })); await down(); await up();
  assert.deepEqual(((await (await ask("GET", "walls")).json()) as { name: string }[]).map((w) => w.name), ["Harbour"]); const got = (await (await ask("GET", `w/${WALL}/changes?since=0`)).json()) as { docs: { path: string; hash: string; rev: number }[] };
  assert.deepEqual(got.docs.map((d) => [d.path, d.rev]), [["Plan.md", 2], ["Empty.txt", 1]]); assert.equal(await (await ask("GET", `w/${WALL}/files/${got.docs[0]!.hash}`)).text(), "Bring salt and pepper."); assert.equal(((await (await ask("GET", `w/${WALL}/docs/docone1/versions`)).json()) as unknown[]).length, 2);
});

test("a document keeps the date it has where it comes from, and its versions the time they arrived", async () => {
  const old = Date.UTC(2019, 4, 6), send = async (text: string, base: number, at = "") => (await (await ask("PUT", `w/dates1234/docs/dated12?hash=${sha(text)}&base=${base}${at}`, text, { "x-wall-by": "Ann", "x-wall-meta": encodeURIComponent(JSON.stringify({ path: "Old.md", grp: "loose", col: "a0", ord: "a0", rows: 4, fit: false, min: false, lt: 1 })) })).json()) as { at: number; rev: number }, soon = (t: number) => Math.abs(t - Date.now()) < 5000;
  assert.equal((await send("one", 0, `&at=${old}`)).at, old); assert.equal((await send("two", 1, `&at=${old + 1000}`)).at, old + 1000); const got = (await (await ask("GET", "w/dates1234/changes?since=0")).json()) as { docs: { at: number }[] }; assert.equal(got.docs[0]!.at, old + 1000);
  // Devices that don't say, nonsense, and clocks that are wrong.
  assert.ok(soon((await send("three", 2)).at)); assert.ok(soon((await send("four", 3, "&at=yesterday")).at)); assert.equal((await send("five", 4, "&at=-99")).at, 0); const ahead = (await send("six", 5, `&at=${Date.now() + 9e9}`)).at - Date.now(); assert.ok(ahead > 200_000 && ahead <= 300_000);
  const versions = (await (await ask("GET", "w/dates1234/docs/dated12/versions")).json()) as { at: number }[]; assert.ok(versions.length > 1); assert.ok(versions.every((v) => soon(v.at)));
  // A month counts from when it was deleted, however old it is.
  await send("seven", 6, `&at=${old}`); assert.ok(soon(((await (await ask("DELETE", "w/dates1234/docs/dated12?base=7&there=1")).json()) as { at: number }).at));
});

test("a change rings at every device that listens, and at nobody without the key", async () => {
  const listen = (headers: Record<string, string>) => new Promise<{ ws: WebSocket; heard: string[] } | number>((ok) => { const heard: string[] = [], ws = new WebSocket(`${at.replace("http", "ws")}/api/w/${WALL}/ws`, { headers }); ws.on("message", (m) => { heard.push(String(m)); if (heard.length === 1) ok({ ws, heard }); }); ws.on("unexpected-response", (_, r) => ok(r.statusCode ?? 0)); ws.on("error", () => {}); });
  assert.equal(await listen({}), 401); assert.equal(await listen({ authorization: "Bearer nonsense" }), 401);
  const a = await listen({ authorization: `Bearer ${KEY}` }); assert.ok(typeof a === "object"); const first = JSON.parse(a.heard[0]!) as { seq: number };
  a.ws.send("ping"); await put("doctwo2", "Second.md", "More."); for (let i = 0; i < 50 && a.heard.length < 3; i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(a.heard.includes("pong")); assert.ok(a.heard.some((m) => m.startsWith("{") && (JSON.parse(m) as { seq: number }).seq > first.seq)); a.ws.close();
});

test("a new wall makes its own key once, and only its owner can read the file", () => {
  const was = process.env.WALL_KEY; delete process.env.WALL_KEY; const dir = join(box, "new"), a = keyFor(dir), b = keyFor(dir); if (was) process.env.WALL_KEY = was;
  assert.equal(a.made, true); assert.equal(b.made, false); assert.equal(a.key, b.key); assert.match(a.key, /^([a-z2-9]{4}-){6}[a-z2-9]{4}$/); assert.equal(readFileSync(join(dir, "key"), "utf8").trim(), a.key);
  const lock = keyFor(dir, "LOCK_KEY"); assert.notEqual(lock.key, a.key); assert.equal(keyFor(dir, "LOCK_KEY").key, lock.key); assert.equal(keyFor(dir).key, a.key);
});

// ── What the cloud keeps, and what it lets go ───────────────────────────────

const HOUR = 3_600_000, DAY = 24 * HOUR, tidy = () => (server as typeof server & { tidy(): Promise<void> }).tidy(), there = async (text: string) => (await ask("GET", `w/${WALL}/files/${sha(text)}`)).status === 200;
/** Does something to the rows from outside, as time would. */
const rows = <T = Cell>(q: string, ...v: (string | number)[]): T[] => { const d = new DatabaseSync(join(data, "walls", `${WALL}.db`)); try { d.exec("PRAGMA busy_timeout = 3000"); return d.prepare(q).all(...v) as T[]; } finally { d.close(); } };

test("the cloud keeps the versions it shows, and lets the others go a day later", async () => {
  await down(); await up({ clearing: true });
  const id = "longone1"; for (let i = 0; i < 60; i++) assert.equal((await put(id, "Long.md", `draft ${i}`, i)).status, 200);
  // Written yesterday, one a minute. Only the last of every ten minutes is still worth keeping.
  rows("UPDATE versions SET at = ? + rev * 60000 WHERE doc = ?", Date.now() - 20 * HOUR, id); await put(id, "Long.md", "draft 60", 60);
  const list = (await (await ask("GET", `w/${WALL}/docs/${id}/versions`)).json()) as Version[], kept = new Set(list.map((v) => v.hash)); assert.ok(list.length < 50, `${list.length} are shown`); assert.equal(rows("SELECT 1 FROM versions WHERE doc = ?", id).length, list.length); assert.ok(kept.has(sha("draft 0")) && kept.has(sha("draft 60")));
  await tidy(); for (let i = 0; i <= 60; i += 7) assert.ok(await there(`draft ${i}`), "nothing goes on the same day");
  rows("UPDATE loose SET at = at - ?", 25 * HOUR); await tidy(); for (let i = 0; i <= 60; i++) assert.equal(await there(`draft ${i}`), kept.has(sha(`draft ${i}`)), `draft ${i}`);
  assert.equal(rows("SELECT 1 FROM loose").length, 0); assert.ok(await there("Bring salt."), "other documents don't notice");
  // Even if something is noted as unused by mistake, it is looked at once more.
  rows("INSERT INTO loose VALUES (?, 0, 0)", sha("Bring salt.")); await tidy(); assert.ok(await there("Bring salt.")); assert.equal(rows("SELECT 1 FROM loose").length, 0);
});

test("a deleted document loses its versions after a month, unless something else has the same contents", async () => {
  await put("goner12", "Gone.md", "old words"); await put("goner12", "Gone.md", "shared words", 1); await put("stays12", "Stays.md", "shared words"); await ask("DELETE", `w/${WALL}/docs/goner12?base=2&there=1`);
  const later = (ms: number) => { rows("UPDATE docs SET at = at - ? WHERE id = 'goner12'", ms); rows("UPDATE loose SET at = at - ?", ms); };
  later(29 * DAY); await tidy(); await tidy(); assert.ok(await there("old words")); later(2 * DAY); await tidy(); assert.ok(await there("old words")); later(2 * DAY); await tidy(); assert.ok(!(await there("old words"))); assert.ok(await there("shared words"));
  assert.equal(((await (await ask("GET", `w/${WALL}/changes?since=0`)).json()) as Changes).docs.find((d) => d.id === "goner12")!.gone, true, "every device still hears that it is gone");
});

test("contents that come back while they are being cleared away are not lost", async () => {
  const text = "written, thrown away, and written again"; await put("again12", "A.md", text); await put("again12", "A.md", "something else", 1); rows("DELETE FROM versions WHERE doc = 'again12' AND rev = 1"); rows("INSERT INTO loose VALUES (?, ?, 0)", sha(text), Date.now() - 2 * DAY);
  // Just before: from the moment somebody brings them, they are safe.
  assert.equal((await put("again34", "B.md", text)).status, 200); await tidy(); assert.ok(await there(text));
  // In the middle of it: whoever brings them is asked to come back, and then they are stored anew.
  rows("DELETE FROM versions WHERE doc = 'again34'"); rows("UPDATE docs SET gone = 1 WHERE id = 'again34'"); rows("INSERT INTO loose VALUES (?, ?, ?)", sha(text), Date.now() - 2 * DAY, Date.now()); const r = await put("again56", "C.md", text); assert.equal(r.status, 425); assert.match(((await r.json()) as { error: string }).error, /tried again/);
  rows("UPDATE loose SET going = going - 660000"); assert.equal((await put("again56", "C.md", text)).status, 200); await tidy(); assert.ok(await there(text));
  // An upload that loses against another one leaves nothing behind for ever.
  assert.equal((await put("again56", "C.md", "too late", 0)).status, 409); assert.ok(await there("too late")); rows("UPDATE loose SET at = at - ?", 2 * DAY); await tidy(); assert.ok(!(await there("too late")));
});

/** A room of its own, without a server around it. */
function bare() {
  const db = new DatabaseSync(":memory:"), none = { toArray: () => [], [Symbol.iterator]: () => ([] as Cell[])[Symbol.iterator]() };
  return { db, room: new Room({ exec(q, ...v) { if (/CREATE TABLE/.test(q)) { db.exec(q); return none; } const all = db.prepare(q).all(...(v as string[])) as Cell[]; return { toArray: () => all, [Symbol.iterator]: () => all[Symbol.iterator]() }; } }, () => {}) };
}
test("whatever happens in whatever order, and if the computer sleeps in the middle, no row ever leads to contents that aren't there", async () => {
  const real = Date.now; let clock = 1.8e12, seed = 0; Date.now = () => clock; const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  // Clearing is sometimes quicker than the uploads, and sometimes slower.
  try { for (const [from, slow] of [[7, 2], [7, 9], [11, 2], [11, 9]] as const) {
    seed = from; const { db, room } = bare(), files = new Set<string>(); let dropped = 0, refused = 0, slept = 0, clearing = false, go: (() => void) | null = null, quiet = false;
    /** One upload in the steps that api.ts takes. Between any two of them, anything else can happen. */
    const upload = function* () { const id = `doc${rnd(6)}xxxxx`, hash = sha(`text ${rnd(60)}`), now = room.changes(0).docs.find((d) => d.id === id), base = rnd(9) ? now?.rev ?? 0 : 1; const claim = room.claim(hash); if (!claim) { refused++; return; } yield; const has = files.has(hash); yield; if (!has) files.add(hash); yield; if (rnd(8) === 0) return; /* The line drops. */ room.commit({ id, base, hash, size: 1, by: "A", claim, meta: { path: `${id}.md`, grp: "loose", col: "a0", ord: "a0", rows: 4, fit: false, min: false, lt: 1 } }); };
    // The clearing is the real one. It waits here and there, until it is its turn again.
    const turn = () => (quiet ? Promise.resolve() : new Promise<void>((ok) => { go = ok; })), sweeps = { spare: () => room.spare(), sweep: async () => { const l = room.sweep(12); await turn(); return l; }, swept: (l: string[]) => room.swept(l) }, drop = async (names: string[], until: number) => { for (const n of names) { if (clock > until) return; if (files.delete(n.slice(5))) dropped++; await turn(); } };
    const sweep = () => { clearing = true; void clear("wall", sweeps, drop, true).then(() => { clearing = false; }); }, step = () => new Promise((ok) => setImmediate(ok)), whole = () => { for (const { hash } of db.prepare("SELECT hash FROM versions UNION SELECT hash FROM docs WHERE gone = 0").all() as { hash: string }[]) if (!files.has(hash)) return false; return true; };
    const wake = () => { const next = go; go = null; next?.(); }; let ups: Generator[] = [];
    for (let k = 0; k < 6000; k++) {
      const what = rnd(10); clock += 500;
      if (what < 3 && ups.length < 4) ups.push(upload()); else if (what === 3 && !clearing) sweep(); else if (what === 4 && rnd(20) === 0) { const d = room.changes(0).docs[rnd(6)]; if (d) room.remove(d.id, d.rev, "A"); }
      if (ups.length) { const g = ups[rnd(ups.length)]!; if (g.next().done) ups = ups.filter((q) => q !== g); }
      if (clearing && rnd(slow) === 0) { wake(); await step(); }
      if (clearing && rnd(20) === 0) { clock += 11 * 60_000; slept++; }
      if (!clearing && rnd(60) === 0) clock += DAY + HOUR; // so that a lot has come together by the next time
      if (k % 4 === 0) assert.ok(whole(), `after ${k} steps`);
    }
    for (const g of ups) while (!g.next().done); quiet = true; wake(); while (clearing) await step(); assert.ok(whole());
    // First the month in which deleted documents keep their versions, and then the day that each content gets.
    clock += 31 * DAY; for (let i = 0; i < 4; i++) { clock += DAY + 1; await clear("wall", sweeps, drop, true); }
    assert.equal(room.untidy() && room.sweep(1).length > 0, false); for (const h of files) assert.ok(db.prepare("SELECT 1 FROM versions WHERE hash = ?").get(h), "what nothing uses doesn't stay for ever either");
    assert.ok(dropped > 20, `${dropped} were cleared away`); assert.ok(refused > 0, "somebody came in the middle of it"); assert.ok(slept > 20, `${slept} times asleep`);
  } } finally { Date.now = real; }
  await new Promise((r) => setTimeout(r, 100)); // Lines that ran out while this was counting are noticed now, and not by the next test.
});

test("clearing away goes in small lots, and stops without a word if a disk fails or too much time went by", async () => {
  const many = Array.from({ length: 120 }, (_, i) => `h${i}`), lots = [many, ["c"], []], done: string[] = [], sizes: number[] = [], spare = () => 0; assert.equal(await clear("wall", { spare, sweep: () => lots.shift()!, swept: (l) => { done.push(...l); } }, async (n) => { sizes.push(n.length); }, true), 121); assert.deepEqual(sizes, [50, 50, 20, 1]); assert.deepEqual(done, [...many, "c"]);
  let said = 0; const one = { spare, sweep: () => ["x"], swept: () => { said++; } }; await assert.rejects(clear("wall", one, async () => { throw new Error("no line"); }, true)); assert.equal(said, 0);
  const real = Date.now; try { let late = 0; Date.now = () => real() + late; assert.equal(await clear("wall", one, async () => { late += 6 * 60_000; }, true), 0); assert.equal(said, 0, "it may be somebody else's by now"); } finally { Date.now = real; }
});

test("unless it is switched on, the cloud keeps everything and only counts", async () => {
  await down(); await up(); const id = "keepall1", lines: string[] = [], log = console.log; for (let i = 0; i < 60; i++) await put(id, "All.md", `kept ${i}`, i); rows("UPDATE versions SET at = ? + rev * 60000 WHERE doc = ?", Date.now() - 20 * HOUR, id); await put(id, "All.md", "kept 60", 60);
  await put("gonebye1", "Bye.md", "bye"); await ask("DELETE", `w/${WALL}/docs/gonebye1?base=1&there=1`); rows("UPDATE docs SET at = at - ? WHERE id = 'gonebye1'", 40 * DAY); rows("UPDATE loose SET at = at - ?", 2 * DAY);
  const files = () => readdirSync(join(data, "files", WALL), { recursive: true }).length, was = [files(), JSON.stringify(rows("SELECT * FROM loose ORDER BY hash")), rows("SELECT 1 FROM versions").length]; assert.ok(rows("SELECT 1 FROM loose").length > 5);
  console.log = (t: string) => { lines.push(t); }; try { await tidy(); await tidy(); } finally { console.log = log; }
  assert.deepEqual([files(), JSON.stringify(rows("SELECT * FROM loose ORDER BY hash")), rows("SELECT 1 FROM versions").length], was); assert.equal(lines.length, 2); assert.deepEqual(JSON.parse(lines[0]!), { clearing: "off", wall: WALL, unused: rows("SELECT 1 FROM loose").length }); assert.ok(await there("bye")); for (let i = 0; i <= 60; i++) assert.ok(await there(`kept ${i}`));
  await down(); await up({ clearing: true });
});

test("a cloud says which one it is, and is another one after a backup was put back", async () => {
  const epoch = async () => ((await (await ask("GET", `w/${WALL}/changes?since=0&most=1`)).json()) as Changes).epoch, was = await epoch(); assert.match(was!, /^[a-z0-9]{8,}$/); await down(); await up(); assert.equal(await epoch(), was); await down(); await up({ restored: true }); const now = await epoch(); assert.notEqual(now, was); await down(); await up(); assert.equal(await epoch(), now);
  const r = await ask("PUT", `w/${WALL}/docs/neverseen1?hash=${sha("x")}&base=4`, "x"); assert.equal(r.status, 410, "a document it doesn't know, from somebody who thinks it does"); assert.match(((await r.json()) as { error: string }).error, /doesn't know this document/);
});

test("the key of the wall can be changed without losing the passwords of the storages", async () => {
  const bucket = createServer((q, a) => { a.writeHead(q.url!.includes("list-type") || q.url === "/b" || q.url!.startsWith("/b?") ? 200 : 404); a.end("<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>a.txt</Key><Size>1</Size><LastModified>2026-01-01T00:00:00Z</LastModified><ETag>\"e\"</ETag></Contents></ListBucketResult>"); }); await new Promise<void>((ok) => bucket.listen(0, "127.0.0.1", ok));
  const as = (key: string, method: string, path: string, body?: string, more = {}) => fetch(`${at}/api/${path}`, { method, body, headers: { authorization: `Bearer ${key}`, ...more } }), NEW = "another-key-for-this-test-5678", LOCK = "what-locks-the-passwords-9012", list = encodeURIComponent(JSON.stringify({ method: "GET", name: null, query: { "list-type": "2", prefix: "" }, headers: {} })), opens = async (key: string, id: string) => as(key, "POST", `storages/${id}`, undefined, { "x-wall-ask": list });
  const add = async (key: string, name: string) => { const r = await as(key, "POST", "storages", JSON.stringify({ kind: "bucket", address: `http://127.0.0.1:${(bucket.address() as AddressInfo).port}`, bucket: "b", id: "i", secret: "s", name })); assert.equal(r.status, 200, await r.clone().text()); return ((await r.json()) as { id: string }).id; };
  try {
    // As it was until now: one key for everything.
    const old = await add(KEY, "Old one"), second = await add(KEY, "Second"); assert.equal((await opens(KEY, old)).status, 200);
    await down(); await up({ lockKey: LOCK }); assert.equal((await opens(KEY, old)).status, 200); assert.deepEqual(((await (await as(KEY, "GET", "storages")).json()) as { name: string }[]).map((s) => s.name), ["Old one", "Second"], "in the order they were in");
    const third = await add(KEY, "Third"); await down(); await up({ key: NEW, lockKey: LOCK }); assert.equal((await as(KEY, "GET", "storages")).status, 401); for (const id of [old, second, third]) assert.equal((await opens(NEW, id)).status, 200);
    await down(); await up({ key: NEW, lockKey: "somebody-lost-the-first-one" }); const r = await opens(NEW, old); assert.equal(r.status, 409); assert.match(((await r.json()) as { error: string }).error, /Add the storage again/); assert.equal((await as(NEW, "GET", "storages")).status, 200);
  } finally { bucket.close(); await down(); await up(); }
});

test("what is written in the browser flows through to a bucket and to a server, whole and with its length", async () => {
  const got: { method: string; length: string | undefined; chunked: string | undefined; body: Buffer }[] = [], far = createServer((q, a) => { const parts: Buffer[] = []; q.on("data", (d: Buffer) => parts.push(d)); q.on("end", () => { got.push({ method: q.method!, length: q.headers["content-length"], chunked: q.headers["transfer-encoding"], body: Buffer.concat(parts) }); if (q.method === "PROPFIND") { a.writeHead(207); a.end('<d:multistatus xmlns:d="DAV:"><d:response><d:href>/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop></d:propstat></d:response></d:multistatus>'); return; } a.writeHead(200, { etag: '"new"' }); a.end(q.method === "GET" ? "<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>" : ""); }); });
  await new Promise<void>((ok) => far.listen(0, "127.0.0.1", ok)); const address = `http://127.0.0.1:${(far.address() as AddressInfo).port}`, big = Buffer.alloc(3_000_000, "paper ");
  try {
    for (const what of [{ kind: "bucket", address, bucket: "b", id: "i", secret: "s", name: "B" }, { kind: "server", address, user: "ann", password: "p", name: "S" }]) {
      const r = await ask("POST", "storages", JSON.stringify(what)); assert.equal(r.status, 200, await r.clone().text()); const { id } = (await r.json()) as { id: string };
      for (const body of [Buffer.from("two words"), big, Buffer.alloc(0)]) {
        got.length = 0; const p = await fetch(`${at}/api/storages/${id}`, { method: "POST", body, headers: { authorization: `Bearer ${KEY}`, "x-wall-ask": encodeURIComponent(JSON.stringify({ method: "PUT", name: "a.txt", query: {}, headers: {} })) } });
        assert.equal(p.status, 200, await p.clone().text()); assert.equal(p.headers.get("x-wall-status"), "200"); const one = got.find((g) => g.method === "PUT")!; assert.ok(one.body.equals(body), `${what.kind}, ${body.length}`); assert.equal(one.length, String(body.length)); assert.equal(one.chunked, undefined);
      }
    }
  } finally { far.close(); }
});

test("guessing keys gets slow, and the right key never waits", async () => {
  const time = async (key: string) => { const t = performance.now(), r = await fetch(`${at}/api/walls`, { headers: { authorization: `Bearer ${key}` } }); return [r.status, performance.now() - t] as const; };
  await Promise.all(Array.from({ length: 25 }, (_, i) => time(`wrong ${i}`))); const [wrong, right] = await Promise.all([time("wrong again"), time(KEY)]); assert.equal(wrong[0], 401); assert.ok(wrong[1] > 900, `${wrong[1]} ms`); assert.equal(right[0], 200); assert.ok(right[1] < 700, `${right[1]} ms`);
});

test("a room knows which wall it is, and forgets it neither when asked again nor when it starts anew", () => { const { room } = bare(); assert.equal(room.called(), ""); assert.equal(room.called("wallone12"), "wallone12"); assert.equal(room.called("another12"), "wallone12"); assert.equal(room.called(), "wallone12"); });

test("a newer question ends the one before it from the same tab, and not the ones of other tabs", async () => {
  const { room, db } = bare(), asking = () => (room as unknown as { asking: Map<string, unknown> }).asking.size, text = "salt and pepper and a little more of everything ".repeat(400);
  for (let i = 0; i < 400; i++) { const id = `document${i}`, hash = sha(id); room.commit({ id, base: 0, hash, size: 1, by: "A", meta: { path: `${id}.md`, grp: "loose", col: "a0", ord: "a0", rows: 4, fit: false, min: false, lt: 1 } }); room.lend([{ id, hash, pages: 1, look: "", text: `${text} number ${i}` }]); } assert.equal((db.prepare("SELECT count(*) AS n FROM words").get() as { n: number }).n, 400);
  const slow = "/zebr+a [0-9]+ nowhere/", first = [1, 2, 3, 4].map((n) => room.find(slow, [], "tab one", n)), other = room.find("/number 39[0-9]/", [], "tab two", 1), last = room.find("/number 1[0-9]$/", [], "tab one", 5), nobody = room.find("/number 7$/"); assert.equal(asking(), 2);
  assert.deepEqual(await Promise.all(first), [null, null, null, null]); assert.ok(await other, "another tab goes on"); assert.ok(await nobody); const found = await last; assert.ok(found); assert.equal(found.share, undefined, "all of it was looked through"); assert.equal(asking(), 0);
  const running = room.find(slow, [], "tab one", 9); assert.equal(await room.find(slow, [], "tab one", 8), null, "that one came too late"); assert.ok(await running); assert.equal(asking(), 0);
});
test("a question that was ended says so, and one from an older app is answered as before", async () => {
  const find = (json: object) => ask("POST", `w/${WALL}/find`, JSON.stringify(json)); assert.equal((await find({ q: "salt" })).status, 200); assert.equal((await find({ q: "salt", parts: [], by: "tab", n: 1 })).status, 200);
  const all = await Promise.all([5, 4, 3, 2, 1].map((n) => find({ q: "/sal+t/", parts: [], by: "tab", n }))), said = all.map((r) => r.status); assert.ok(said.every((c) => c === 200 || c === 409), said.join()); assert.equal(said[0], 200);
});
test("a cloud makes itself a new one only for somebody who knew it and has heard more than it has", () => {
  const { room } = bare(), epoch = room.changes(0).epoch!; for (let i = 0; i < 10; i++) assert.equal(room.changes(500, 0).epoch, epoch, "an older app, or an open tab"); assert.equal(room.changes(0, 0, epoch).epoch, epoch);
  const now = new Set(Array.from({ length: 10 }, () => room.changes(500, 0, epoch).epoch)); assert.equal(now.size, 1); assert.ok(!now.has(epoch));
});
