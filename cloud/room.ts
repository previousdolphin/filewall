import { type Answer, INDEX, type Left, lookUp, Stopped } from "../shared/find.ts";
import type { Changes, Doc, Group, Holding, Lent, Meta, Version, Where } from "../shared/types.ts";
import { isKey, shaped, toSpot } from "../shared/lattice.ts";
import { named } from "../shared/merge.ts";
import { dressed } from "../shared/things.ts";
import { cleanPath, isId, isPath } from "../shared/paths.ts";
import { randomId } from "../shared/disk.ts";
import { worthKeeping } from "../shared/versions.ts";

/** One row, as it comes out of the database. */
export type Cell = Record<string, unknown>;
/** The little of SQLite that a wall needs. Cloudflare has it in this form, server.ts makes it from Node's. */
export interface Sql { exec(query: string, ...given: unknown[]): { toArray(): Cell[]; [Symbol.iterator](): Iterator<Cell> } }
export type CommitInput = { id: string; base: number; hash: string; size: number; by: string; meta: Omit<Meta, "id"> | null; /** What `claim` answered. */ claim?: number; /** The date the contents have where they come from. Older devices don't say, and then it is now. */ at?: number | undefined; /** It was deleted in here, and somebody wants it back. */ back?: boolean; /** The contents it had in here when whoever sends it last heard of it. */ was?: string | undefined };
/** Without a document, this wall has never heard of it, although the other side thinks it has. */
export type CommitResult = { ok: true; doc: Doc } | { ok: false; doc: Doc | null; /** The contents may have been cleared away since they were claimed, so they have to come once more. */ again?: true };

const MINUTES_AHEAD = 5 * 60_000, DAY = 86_400_000;
/** How long the versions of a deleted document are kept, and how long clearing something away may take. */
const MONTH = 30 * DAY, CLEARING = 10 * 60_000;

/**
 * One wall. It decides which version of a document is current and hands out the order of events (`seq`).
 * File contents live elsewhere; this holds only the rows. It doesn't know what it runs on. `tell` is a
 * doorbell: it says "something changed", and each device then asks for what it is missing.
 *
 * It also decides which contents nobody needs any more: earlier versions get sparser with time, and a deleted
 * document loses its versions after a month. What nothing uses is noted in `loose`, and only what has been in there
 * for a day is really cleared away. Whoever is about to use some contents says so first (`claim`).
 */
export class Room {
  private sql: Sql;
  private tell: (text: string) => void;

  constructor(sql: Sql, tell: (text: string) => void) {
    this.sql = sql; this.tell = tell;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS facts (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS docs (
        id TEXT PRIMARY KEY, path TEXT NOT NULL, grp TEXT NOT NULL, col TEXT NOT NULL, ord TEXT NOT NULL,
        n_rows INTEGER NOT NULL, fit INTEGER NOT NULL, folded INTEGER NOT NULL, lt INTEGER NOT NULL,
        hash TEXT NOT NULL, size INTEGER NOT NULL, rev INTEGER NOT NULL, who TEXT NOT NULL, at INTEGER NOT NULL,
        gone INTEGER NOT NULL, seq INTEGER NOT NULL, shape TEXT);
      CREATE INDEX IF NOT EXISTS docs_seq ON docs (seq);
      CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL, lt INTEGER NOT NULL,
        gone INTEGER NOT NULL, seq INTEGER NOT NULL, behind TEXT, box TEXT);
      CREATE INDEX IF NOT EXISTS groups_seq ON groups (seq);
      CREATE TABLE IF NOT EXISTS versions (
        doc TEXT NOT NULL, rev INTEGER NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, who TEXT NOT NULL,
        at INTEGER NOT NULL, PRIMARY KEY (doc, rev));
      CREATE INDEX IF NOT EXISTS versions_hash ON versions (hash);
      CREATE INDEX IF NOT EXISTS docs_hash ON docs (hash);
      CREATE TABLE IF NOT EXISTS loose (hash TEXT PRIMARY KEY, at INTEGER NOT NULL, going INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS walls (id TEXT PRIMARY KEY, name TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS storages (id TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS holders (id TEXT PRIMARY KEY, name TEXT NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL, sum TEXT NOT NULL, same TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS says (what TEXT NOT NULL, holder TEXT NOT NULL, PRIMARY KEY (what, holder)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS came (doc TEXT PRIMARY KEY, seq INTEGER NOT NULL, rev INTEGER NOT NULL) WITHOUT ROWID;
      ${INDEX}
    `);
    // Walls that were made before windows had shapes. Null means that nobody has said anything about it.
    if (!this.sql.exec("PRAGMA table_info(groups)").toArray().some((c) => c.name === "box")) { this.sql.exec("ALTER TABLE groups ADD COLUMN behind TEXT"); this.sql.exec("ALTER TABLE groups ADD COLUMN box TEXT"); }
    if (!this.sql.exec("PRAGMA table_info(docs)").toArray().some((c) => c.name === "shape")) this.sql.exec("ALTER TABLE docs ADD COLUMN shape TEXT");
    this.sql.exec("INSERT OR IGNORE INTO facts VALUES ('epoch', ?)", randomId());
  }

  // ── Rows ──────────────────────────────────────────────────────────────────

  /**
   * What is new since then. Somebody who asks for at most so many documents gets them in portions, each with the groups its
   * documents hang in. `old` is the name of a computer with version 0.3.0 or older. That one deletes whatever was deleted in
   * here, so it isn't told. And it doesn't say what it deletes itself, so its copies don't count.
   */
  changes(since: number, most = 0, epoch = "", old = ""): Changes {
    // Somebody has heard more from this very cloud than ever happened in it. So an older copy of it was put back, and from now on it is another one: everybody compares everything again.
    if (epoch && since > this.seq() && epoch === this.fact("epoch")) this.renew();
    const docs = this.sql.exec("SELECT * FROM docs WHERE seq > ? ORDER BY seq LIMIT ?", since, most || -1).toArray(), name = this.fact("name") ?? "", more = most > 0 && docs.length === most;
    const upto = more ? Number(docs.at(-1)!.seq) : this.seq();
    const groups = more
      ? this.sql.exec("SELECT * FROM groups WHERE seq > ? AND (seq <= ? OR id IN (SELECT grp FROM docs WHERE seq > ? AND seq <= ?)) ORDER BY seq", since, upto, since, upto)
      : this.sql.exec("SELECT * FROM groups WHERE seq > ? ORDER BY seq", since);
    if (old) for (const { id } of this.sql.exec("SELECT id FROM holders WHERE name = ?", old).toArray()) this.dismiss(String(id));
    return { epoch: this.fact("epoch") ?? "", seq: upto, name, docs: docs.filter((d) => !old || !d.gone).map(toDoc), groups: groups.toArray().map(toGroup), ...(more ? { more } : {}) };
  }

  /** Accepts new contents only when they were made from the current version. */
  commit(input: CommitInput): CommitResult {
    // A computer that went to sleep in the middle of this, for more than a day.
    if (input.claim !== undefined && input.claim !== this.sweeps() + 1 && !this.used(input.hash)) { this.release(input.hash, Date.now()); return { ok: false, doc: null, again: true }; }
    const now = this.doc(input.id);
    // Two times: when it arrived, which is what the versions go by, and the date of the document, which may be years ago.
    const at = Date.now(), dated = input.at === undefined ? at : this.stamp(input.at);
    if (!now) {
      const m = input.meta && sound(input.meta);
      if (!m) { this.release(input.hash, at); return { ok: false, doc: null }; }
      const seq = this.next();
      this.sql.exec(
        "INSERT INTO docs (id, path, grp, col, ord, n_rows, fit, folded, lt, hash, size, rev, who, at, gone, seq, shape) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)",
        input.id, m.path, m.grp, m.col, m.ord, m.rows, +m.fit, +m.min, this.stamp(m.lt), input.hash, input.size, 1, input.by, dated, seq, m.shape ?? null,
      );
      this.arrived(input.id, seq, 1);
      this.keep(input, 1, at);
      this.ring(seq);
      return { ok: true, doc: this.doc(input.id)! };
    }
    if (now.hash === input.hash && !now.gone) { this.sql.exec("DELETE FROM loose WHERE hash = ?", input.hash); return { ok: true, doc: now }; }
    // One that was deleted here comes back only if somebody asks for just that.
    if (now.gone ? !input.back : now.rev !== input.base) { this.release(input.hash, at); return { ok: false, doc: now }; }
    // It is wanted again by somebody who never saw its last version. That one comes back, and they compare. Unless it was cleared away in the meantime.
    if (now.gone && (input.was ? input.was !== now.hash : input.base !== now.rev) && this.sql.exec("SELECT 1 FROM versions WHERE doc = ? AND hash = ?", input.id, now.hash).toArray().length) { const seq = this.next(); this.sql.exec("UPDATE docs SET gone = 0, seq = ? WHERE id = ?", seq, input.id); this.sql.exec("UPDATE groups SET gone = 0, lt = lt + 1, seq = ? WHERE id = ? AND gone = 1", seq, now.grp); this.arrived(input.id, seq, now.rev); this.release(input.hash, at); this.ring(seq); return { ok: false, doc: this.doc(input.id)! }; }
    const seq = this.next();
    this.sql.exec("UPDATE docs SET hash = ?, size = ?, rev = rev + 1, who = ?, at = ?, seq = ?, gone = 0 WHERE id = ?", input.hash, input.size, input.by, dated, seq, input.id);
    this.arrived(input.id, seq, now.rev + 1);
    if (now.gone) this.sql.exec("UPDATE groups SET gone = 0, lt = lt + 1, seq = ? WHERE id = ? AND gone = 1", seq, now.grp);
    this.keep(input, now.rev + 1, at);
    this.ring(seq);
    // It may have got another name or place where it was kept.
    if (now.gone && input.meta) this.meta([{ ...input.meta, id: input.id }], []);
    return { ok: true, doc: this.doc(input.id)! };
  }

  /** When its contents came, as a number like `seq`. In a table of its own, so that an older version can still work with the others. Before version 0.3.1 nobody noted it, and then `seq` stands in. */
  private arrived(id: string, seq: number, rev: number): void { this.sql.exec("INSERT OR REPLACE INTO came VALUES (?, ?, ?)", id, seq, rev); }

  /** Names and places. The most recent change to each row wins, but a new name isn't lost because somebody moved the window. */
  meta(docs: Meta[], groups: Group[]): number {
    let seq = 0;
    for (const sent of docs) {
      const m = sound(sent), now = this.doc(m.id), lt = this.stamp(m.lt);
      if (!now) continue;
      const later = lt > now.lt, path = named(typeof sent.was === "string" ? sent.was : undefined, m.path, now.path, later);
      if (!later && path === now.path) continue;
      seq = this.next();
      if (!later) { this.sql.exec("UPDATE docs SET path = ?, seq = ? WHERE id = ?", path, seq, m.id); continue; }
      this.sql.exec(
        "UPDATE docs SET path = ?, grp = ?, col = ?, ord = ?, n_rows = ?, fit = ?, folded = ?, lt = ?, seq = ?, shape = coalesce(?, shape) WHERE id = ?",
        path, m.grp, m.col, m.ord, m.rows, +m.fit, +m.min, lt, seq, m.shape ?? null, m.id,
      );
    }
    for (const g of groups) {
      if (!isId(g.id)) continue;
      const now = this.sql.exec("SELECT lt FROM groups WHERE id = ?", g.id).toArray()[0], lt = this.stamp(g.lt);
      if (now && lt <= Number(now.lt)) continue;
      seq = this.next();
      this.sql.exec(
        "INSERT INTO groups (id, name, x, y, lt, gone, seq, behind, box) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, x = excluded.x, y = excluded.y, lt = excluded.lt, gone = excluded.gone, seq = excluded.seq, behind = coalesce(excluded.behind, behind), box = coalesce(excluded.box, box)",
        g.id, String(g.name ?? "").slice(0, 300), toSpot(g.x), toSpot(g.y), lt, +!!g.gone, seq, dressed(g).set ?? null, dressed(g).box ?? null,
      );
    }
    if (seq) this.ring(seq);
    return this.seq();
  }

  /** Only the copy that is in here goes. The row stays, marked gone, so that every computer hears about it and stops sending its own. The file stays for a month. */
  remove(id: string, base: number, by: string): CommitResult | null {
    const now = this.doc(id);
    if (!now) return null;
    if (now.gone) return { ok: true, doc: now };
    if (now.rev !== base) return { ok: false, doc: now };
    const seq = this.next();
    this.unskim(id);
    this.sql.exec("UPDATE docs SET gone = 1, who = ?, at = ?, seq = ? WHERE id = ?", by, Date.now(), seq, id);
    this.ring(seq);
    return { ok: true, doc: this.doc(id)! };
  }

  // ── Which computers have a copy ───────────────────────────────────────────

  /** One of them says how far it has followed and what is different there. If that doesn't fit what it said before, it has to send the whole list. `other` means that somebody else speaks under its id. */
  holds(h: Holding): { ok: boolean; other?: boolean } {
    const id = String(h.id ?? "").slice(0, 64), sum = String(h.sum ?? "").slice(0, 80), seq = Math.min(this.seq(), Math.max(0, Math.floor(Number(h.seq)) || 0)), was = this.sql.exec("SELECT sum FROM holders WHERE id = ?", id).toArray()[0], list = (v: unknown) => (Array.isArray(v) ? v.map(String).filter((s) => (s[0] === "-" && isId(s.slice(1))) || (s[0] === "+" && isId(s.slice(1, -65)) && /^ [0-9a-f]{64}$/.test(s.slice(-65)))) : []);
    if (!id || !sum) return { ok: true };
    // It goes by another id now, and must not count twice.
    const old = String(h.was ?? "").slice(0, 64);
    if (old && old !== id) this.dismiss(old);
    if (h.leaves) { this.dismiss(id); return { ok: true }; }
    if (h.all) {
      const have = new Set(this.sql.exec("SELECT what FROM says WHERE holder = ?", id).toArray().map((r) => String(r.what))), all = new Set(list(h.all));
      for (const d of all) if (!have.has(d)) this.sql.exec("INSERT OR IGNORE INTO says VALUES (?, ?)", d, id);
      for (const d of have) if (!all.has(d)) this.sql.exec("DELETE FROM says WHERE what = ? AND holder = ?", d, id);
    } else if (String(was?.sum) !== (h.from ?? sum)) return { ok: false, ...(was ? { other: true } : {}) };
    else {
      for (const d of list(h.adds)) this.sql.exec("INSERT OR IGNORE INTO says VALUES (?, ?)", d, id);
      for (const d of list(h.drops)) this.sql.exec("DELETE FROM says WHERE what = ? AND holder = ?", d, id);
    }
    this.sql.exec("INSERT INTO holders (id, name, seq, at, sum, same) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, seq = excluded.seq, at = excluded.at, sum = excluded.sum, same = excluded.same", id, String(h.name ?? "").slice(0, 80) || "A computer", seq, Date.now(), sum, JSON.stringify((Array.isArray(h.same) ? h.same : []).map(String).slice(0, 100)));
    return { ok: true };
  }
  /** Its copies don't count any more, until it says again what it has. */
  private dismiss(id: string): void { this.sql.exec("DELETE FROM holders WHERE id = ?", id); this.sql.exec("DELETE FROM says WHERE holder = ?", id); }
  /** Where there are copies of these, in the state they are in here. */
  where(ids: string[]): Where {
    const holders = this.sql.exec("SELECT id, name, seq, at, same FROM holders ORDER BY at DESC LIMIT 100").toArray().map((h) => ({ id: String(h.id), name: String(h.name), seq: Number(h.seq), at: Number(h.at), same: JSON.parse(String(h.same)) as string[] })), docs: Where["docs"] = [];
    // A folder that several computers share, through Dropbox for example, is one copy. What one of them deletes is about to go on the others.
    const one = new Map(holders.map((h) => [h.id, new Set([h.id, ...h.same, ...holders.filter((o) => o.same.includes(h.id)).map((o) => o.id)])]));
    for (const id of ids.slice(0, 1000)) {
      const d = this.sql.exec("SELECT d.id, d.rev, d.hash, d.gone, d.seq, coalesce(c.seq, d.seq) AS came FROM docs d LEFT JOIN came c ON c.doc = d.id AND c.rev = d.rev WHERE d.id = ?", String(id)).toArray()[0];
      if (!d) continue;
      const row = { id: String(d.id), rev: Number(d.rev), hash: String(d.hash), gone: !!d.gone };
      if (row.gone) {
        // Only who says so has one. And of those that share a folder, everybody who has heard of it by now has to say it.
        const said = this.sql.exec("SELECT what, holder FROM says WHERE what >= ? AND what < ?", `+${row.id} `, `+${row.id}!`).toArray().map((r): [string, string] => [String(r.holder), String(r.what).slice(-64)]);
        const kept = said.filter(([id, hash]) => holders.some((h) => h.id === id && h.seq > 0) && holders.every((o) => !one.get(id)!.has(o.id) || o.seq < Number(d.seq) || said.some(([i, h]) => i === o.id && h === hash)));
        docs.push({ ...row, on: kept.filter(([, h]) => h === row.hash).map(([id]) => id), kept });
        continue;
      }
      const lacks = this.sql.exec("SELECT holder FROM says WHERE what = ?", `-${row.id}`).toArray().map((r) => String(r.holder));
      docs.push({ ...row, on: holders.filter((h) => h.seq > 0 && h.seq >= Number(d.came) && !lacks.some((l) => one.get(h.id)!.has(l))).map((h) => h.id) });
    }
    return { docs, holders: holders.map(({ id, name, at }) => ({ id, name, at, same: [...one.get(id)!] })) };
  }
  /** One document, whether it is still here or not. */
  one(id: string): Doc | null { return this.doc(id) ?? null; }

  versions(id: string): Version[] {
    // The list gets sparser the further back it goes, but it always reaches the first one.
    const all = this.sql.exec("SELECT hash, size, who, at FROM versions WHERE doc = ? ORDER BY rev DESC", id).toArray(), keep = worthKeeping(all.map((v) => Number(v.at)), Date.now(), all.length - 1);
    return all.filter((_, i) => keep.has(i)).map((v) => ({ hash: String(v.hash), size: Number(v.size), by: String(v.who), at: Number(v.at) }));
  }

  // ── Clearing away ─────────────────────────────────────────────────────────
  // The only part of the cloud that destroys contents, and it is switched off unless somebody asks for it (see clear in
  // api.ts). Nothing goes that a row still leads to, nothing that was needed
  // within the last day, and nothing that somebody is bringing at this moment.

  /** Somebody is about to bring these contents, or to use the ones that are there. For a day they are safe. The answer goes with the commit. 0 if they are being cleared away right now. */
  claim(hash: string): number {
    const now = Date.now(), r = this.sql.exec("SELECT going FROM loose WHERE hash = ?", hash).toArray()[0];
    if (r && Number(r.going) > now - CLEARING) return 0;
    if (r) this.sql.exec("DELETE FROM loose WHERE hash = ?", hash);
    this.release(hash, now);
    return this.sweeps() + 1;
  }
  private sweeps(): number { return Number(this.fact("sweeps") ?? 0); }
  /** Contents that nothing has used for a day, at most so many. They are looked at once more, and from here on they count as going. */
  sweep(most = 500): string[] {
    const now = Date.now(), out: string[] = [];
    for (const { id } of this.sql.exec("SELECT id FROM docs d WHERE gone = 1 AND at < ? AND EXISTS (SELECT 1 FROM versions WHERE doc = d.id) LIMIT 200", now - MONTH).toArray()) {
      const all = this.sql.exec("SELECT DISTINCT hash FROM versions WHERE doc = ?", id).toArray();
      this.sql.exec("DELETE FROM versions WHERE doc = ?", id);
      for (const v of all) this.release(String(v.hash), now);
    }
    for (const { hash } of this.sql.exec("SELECT hash FROM loose WHERE at < ? AND going <= ? ORDER BY at LIMIT ?", now - DAY, now - CLEARING, most).toArray()) {
      if (this.used(String(hash))) { this.sql.exec("DELETE FROM loose WHERE hash = ?", hash); continue; }
      this.sql.exec("UPDATE loose SET going = ? WHERE hash = ?", now, hash); out.push(String(hash));
    }
    if (out.length) this.sql.exec("INSERT OR REPLACE INTO facts VALUES ('sweeps', ?)", String(this.sweeps() + 1));
    return out;
  }
  /** How many contents nothing has used for a day. Only counts. */
  spare(): number { return Number(this.sql.exec("SELECT count(*) AS n FROM loose l WHERE at < ? AND NOT EXISTS (SELECT 1 FROM versions WHERE hash = l.hash) AND NOT EXISTS (SELECT 1 FROM docs WHERE hash = l.hash AND gone = 0)", Date.now() - DAY).toArray()[0]!.n); }
  /** Those are gone now. */
  swept(list: string[]): void { for (const h of list) this.sql.exec("DELETE FROM loose WHERE hash = ? AND going > 0", h); }
  /** Whether there will be something to clear away. */
  untidy(): boolean { return this.sql.exec("SELECT 1 FROM loose LIMIT 1").toArray().length > 0 || this.sql.exec("SELECT 1 FROM docs d WHERE gone = 1 AND EXISTS (SELECT 1 FROM versions WHERE doc = d.id) LIMIT 1").toArray().length > 0; }

  /** The id of the wall this is, which is a part of the names of its files. It is told once and written down. */
  called(id?: string): string { if (id && !this.wall) { this.wall = this.fact("wall") ?? ""; if (!this.wall) { this.sql.exec("INSERT INTO facts VALUES ('wall', ?)", id); this.wall = id; } } return this.wall || (this.fact("wall") ?? ""); }
  private wall = "";

  private used(hash: string): boolean { return this.sql.exec("SELECT 1 FROM versions WHERE hash = ? LIMIT 1", hash).toArray().length > 0 || this.sql.exec("SELECT 1 FROM docs WHERE hash = ? AND gone = 0 LIMIT 1", hash).toArray().length > 0; }
  private release(hash: string, now: number): void { if (!this.used(hash)) this.sql.exec("INSERT INTO loose VALUES (?, ?, 0) ON CONFLICT (hash) DO UPDATE SET at = excluded.at", hash, now); }
  /** Lets go of the versions of one document that the list doesn't show any more. */
  private thin(id: string, now: number): void {
    const all = this.sql.exec("SELECT rev, hash, at FROM versions WHERE doc = ? ORDER BY rev DESC", id).toArray(), keep = worthKeeping(all.map((v) => Number(v.at)), now, all.length - 1), old = all.filter((_, i) => !keep.has(i)).slice(0, 2000);
    for (const v of old) this.sql.exec("DELETE FROM versions WHERE doc = ? AND rev = ?", id, v.rev);
    for (const v of old) this.release(String(v.hash), now);
  }

  setName(name: string): void {
    if (this.fact("name") === name) return;
    this.sql.exec("INSERT INTO facts VALUES ('name', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", name);
    this.ring(this.next());
  }

  // ── What the documents say ────────────────────────────────────────────────
  // Nothing is read here. Whoever has a document open or on their disk reads it, and leaves the words and a
  // rough picture, so that a phone can find a name in ten thousand files without fetching any of them.

  /** Documents that nobody has read in their current state. */
  unread(): string[] { return this.sql.exec("SELECT d.id FROM docs d LEFT JOIN skims s ON s.id = d.id AND s.stamp = d.hash WHERE d.gone = 0 AND s.id IS NULL LIMIT 20000").toArray().map((r) => String(r.id)); }
  lend(list: Lent[]): void {
    for (const l of list.slice(0, 500)) {
      const now = this.doc(String(l.id));
      if (!now || now.gone || now.hash !== l.hash) continue;
      this.unskim(now.id);
      const { n } = this.sql.exec("INSERT INTO skims (id, stamp, how, pages, look) VALUES (?, ?, 0, ?, ?) RETURNING n", now.id, now.hash, Math.max(1, Math.floor(Number(l.pages)) || 1), String(l.look ?? "").slice(0, 200_000)).toArray()[0]!;
      if (l.text) this.sql.exec("INSERT INTO words (rowid, text) VALUES (?, ?)", Number(n), String(l.text).normalize("NFC").slice(0, 1_500_000));
    }
  }
  private unskim(id: string): void { const r = this.sql.exec("SELECT n FROM skims WHERE id = ?", id).toArray()[0]; if (r) { this.sql.exec("DELETE FROM words WHERE rowid = ?", r.n); this.sql.exec("DELETE FROM skims WHERE n = ?", r.n); } }
  looks(ids: string[]): { id: string; pages: number; look: string }[] { return ids.slice(0, 2000).flatMap((id) => this.sql.exec("SELECT id, pages, look FROM skims WHERE id = ?", String(id)).toArray().map((r) => ({ id: String(r.id), pages: Number(r.pages), look: String(r.look) }))); }
  /** What is being looked for right now, by who asks. */
  private asking = new Map<string, { n: number; stop: boolean }>();
  /** `by` is one tab, and `n` counts its questions. A newer one ends the one before it, so that the last word somebody types gets all the time there is. Null if it was ended, or came too late. */
  async find(q: string, parts: Left[] = [], by = "", n = 0): Promise<Answer | null> {
    const who = String(by).slice(0, 64), before = this.asking.get(who), mine = { n: Number(n) || 0, stop: false };
    if (who && before) { if (before.n > mine.n) return null; before.stop = true; }
    if (who) this.asking.set(who, mine);
    try { return await this.lookFor(q, parts, () => mine.stop); }
    catch (e) { if (e instanceof Stopped) return null; throw e; }
    finally { if (this.asking.get(who) === mine) this.asking.delete(who); }
  }
  private lookFor(q: string, parts: Left[], stop: () => boolean): Promise<Answer> {
    const sound = (Array.isArray(parts) ? parts : []).slice(0, 60).map((p): Left => ({ row: Number(p?.row) || 0, left: Number(p?.left) || 0, ...(Array.isArray(p?.ids) ? { ids: p.ids.slice(0, 500).map(String) } : {}) }));
    return lookUp(String(q).slice(0, 1400), (sql, ...given) => this.sql.exec(sql, ...given) as Iterable<Record<string, unknown>>, { exact: 600, most: 8000, stop }, sound);
  }

  // ── The list of walls (one extra room, called "~walls") ───────────────────

  walls(): { id: string; name: string; at: number }[] {
    return this.sql.exec("SELECT * FROM walls ORDER BY at DESC, name COLLATE NOCASE").toArray().map((w) => ({ id: String(w.id), name: String(w.name), at: Number(w.at) }));
  }

  noteWall(id: string, name: string): void {
    this.sql.exec("INSERT INTO walls VALUES (?,?,?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, at = excluded.at", id, name, Date.now());
  }

  // Buckets and servers opened from the web app. What is secret in them is locked before it comes here.
  storages(): string[] { return this.sql.exec("SELECT v FROM storages ORDER BY at").toArray().map((r) => String(r.v)); }
  storage(id: string): string | null { const r = this.sql.exec("SELECT v FROM storages WHERE id = ?", id).toArray()[0]; return r ? String(r.v) : null; }
  keepStorage(id: string, v: string): void { this.sql.exec("INSERT INTO storages VALUES (?,?,?) ON CONFLICT (id) DO UPDATE SET v = excluded.v", id, v, Date.now()); }
  dropStorage(id: string): void { this.sql.exec("DELETE FROM storages WHERE id = ?", id); }

  /** Forgets who it is, so that every device compares everything with it again. For a wall that was put back from a backup. */
  renew(): void { this.sql.exec("UPDATE facts SET v = ? WHERE k = 'epoch'", randomId()); this.sql.exec("UPDATE holders SET seq = 0"); }

  // ── Doorbell ──────────────────────────────────────────────────────────────

  /** What a device hears first when it starts to listen. */
  hello(): string { return JSON.stringify({ seq: this.seq() }); }
  private ring(seq: number): void { this.tell(JSON.stringify({ seq })); }

  // ── Small helpers ─────────────────────────────────────────────────────────

  private fact(k: string): string | null {
    const r = this.sql.exec("SELECT v FROM facts WHERE k = ?", k).toArray()[0];
    return r ? String(r.v) : null;
  }
  private seq(): number { return Number(this.fact("seq") ?? 0); }
  private next(): number {
    const n = this.seq() + 1;
    this.sql.exec("INSERT INTO facts VALUES ('seq', ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", String(n));
    return n;
  }
  /** A device whose clock runs fast can't lock everyone else out of a row. */
  private stamp(lt: number): number { return Math.min(Math.max(0, Math.floor(lt) || 0), Date.now() + MINUTES_AHEAD); }
  private doc(id: string): Doc | null {
    const r = this.sql.exec("SELECT * FROM docs WHERE id = ?", id).toArray()[0];
    return r ? toDoc(r) : null;
  }
  private keep(input: CommitInput, rev: number, at: number): void {
    this.sql.exec("INSERT OR REPLACE INTO versions VALUES (?,?,?,?,?,?)", input.id, rev, input.hash, input.size, input.by, at);
    this.sql.exec("DELETE FROM loose WHERE hash = ?", input.hash);
    this.thin(input.id, at);
  }
}

/** What a device sends about a document, with anything that can't be right put right. Names stay as they are, as long as they can't lead anywhere: the file is called that on someone's disk. */
const sound = <M extends Omit<Meta, "id">>(m: M): M => ({ ...m, path: isPath(m.path) ? m.path : cleanPath(String(m.path ?? "")), grp: isId(m.grp) ? m.grp : "loose", col: isKey(m.col) ? m.col : "a0", ord: isKey(m.ord) ? m.ord : "a0", rows: Math.max(1, toSpot(m.rows)), fit: !!m.fit, min: !!m.min, ...shaped(m) });
const toDoc = (r: Cell): Doc => ({
  id: String(r.id), path: String(r.path), grp: String(r.grp), col: String(r.col), ord: String(r.ord), rows: Number(r.n_rows), fit: !!r.fit, min: !!r.folded, ...shaped(r),
  lt: Number(r.lt), stamp: String(r.hash), hash: String(r.hash), size: Number(r.size), rev: Number(r.rev), by: String(r.who), at: Number(r.at), gone: !!r.gone,
});
const toGroup = (r: Cell): Group => ({ id: String(r.id), name: String(r.name), x: Number(r.x), y: Number(r.y), lt: Number(r.lt), gone: !!r.gone, ...dressed({ set: r.behind, box: r.box }) });
