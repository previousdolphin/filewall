import { DurableObject } from "cloudflare:workers";
import { type Found, INDEX, lookUp } from "../shared/find.ts";
import type { Changes, Doc, Group, Lent, Meta, Version } from "../shared/types.ts";
import { isKey, shaped, toSpot } from "../shared/lattice.ts";
import { dressed } from "../shared/things.ts";
import { cleanPath, isId, isPath } from "../shared/paths.ts";
import { worthKeeping } from "../shared/versions.ts";

type Cell = Record<string, SqlStorageValue>;
export type CommitInput = { id: string; base: number; hash: string; size: number; by: string; meta: Omit<Meta, "id"> | null };
export type CommitResult = { ok: true; doc: Doc } | { ok: false; doc: Doc };

const MINUTES_AHEAD = 5 * 60_000;

/**
 * One wall. It decides which version of a document is current and hands out the order of events (`seq`).
 * File contents live in R2; this holds only the rows. Sockets are a doorbell: they say "something
 * changed", and each device then asks for what it is missing.
 */
export class Room extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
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
      CREATE TABLE IF NOT EXISTS walls (id TEXT PRIMARY KEY, name TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS storages (id TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL);
      ${INDEX}
    `);
    // Walls that were made before windows had shapes. Null means that nobody has said anything about it.
    if (!this.sql.exec("PRAGMA table_info(groups)").toArray().some((c) => c.name === "box")) { this.sql.exec("ALTER TABLE groups ADD COLUMN behind TEXT"); this.sql.exec("ALTER TABLE groups ADD COLUMN box TEXT"); }
    if (!this.sql.exec("PRAGMA table_info(docs)").toArray().some((c) => c.name === "shape")) this.sql.exec("ALTER TABLE docs ADD COLUMN shape TEXT");
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // ── Rows ──────────────────────────────────────────────────────────────────

  changes(since: number): Changes {
    const docs = this.sql.exec("SELECT * FROM docs WHERE seq > ? ORDER BY seq", since).toArray().map(toDoc);
    const groups = this.sql.exec("SELECT * FROM groups WHERE seq > ? ORDER BY seq", since).toArray().map(toGroup);
    return { seq: this.seq(), name: this.fact("name") ?? "", docs, groups };
  }

  /** Accepts new contents only when they were made from the current version. */
  commit(input: CommitInput): CommitResult {
    const now = this.doc(input.id);
    const at = Date.now();
    if (!now) {
      const m = input.meta && sound(input.meta);
      if (!m) throw new Error("A new document needs a name and a place.");
      const seq = this.next();
      this.sql.exec(
        "INSERT INTO docs VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)",
        input.id, m.path, m.grp, m.col, m.ord, m.rows, +m.fit, +m.min, this.stamp(m.lt), input.hash, input.size, 1, input.by, at, seq, m.shape ?? null,
      );
      this.keep(input, 1, at);
      this.ring(seq);
      return { ok: true, doc: this.doc(input.id)! };
    }
    if (now.hash === input.hash && !now.gone) return { ok: true, doc: now };
    if (now.rev !== input.base || now.gone) return { ok: false, doc: now };
    const seq = this.next();
    this.sql.exec("UPDATE docs SET hash = ?, size = ?, rev = rev + 1, who = ?, at = ?, seq = ? WHERE id = ?", input.hash, input.size, input.by, at, seq, input.id);
    this.keep(input, now.rev + 1, at);
    this.ring(seq);
    return { ok: true, doc: this.doc(input.id)! };
  }

  /** Names and places. The most recent change to each row wins. */
  meta(docs: Meta[], groups: Group[]): number {
    let seq = 0;
    for (const sent of docs) {
      const m = sound(sent), now = this.doc(m.id), lt = this.stamp(m.lt);
      if (!now || lt <= now.lt) continue;
      seq = this.next();
      this.sql.exec(
        "UPDATE docs SET path = ?, grp = ?, col = ?, ord = ?, n_rows = ?, fit = ?, folded = ?, lt = ?, seq = ?, shape = coalesce(?, shape) WHERE id = ?",
        m.path, m.grp, m.col, m.ord, m.rows, +m.fit, +m.min, lt, seq, m.shape ?? null, m.id,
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

  /** The row stays, marked gone, so that every device hears about it. The file stays in R2. */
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

  versions(id: string): Version[] {
    // All of them are kept. The list gets sparser the further back it goes, but it always reaches the first one.
    const all = this.sql.exec("SELECT hash, size, who, at FROM versions WHERE doc = ? ORDER BY rev DESC", id).toArray(), keep = worthKeeping(all.map((v) => Number(v.at)), Date.now(), all.length - 1);
    return all.filter((_, i) => keep.has(i)).map((v) => ({ hash: String(v.hash), size: Number(v.size), by: String(v.who), at: Number(v.at) }));
  }

  has(hash: string): boolean {
    return this.sql.exec("SELECT 1 FROM versions WHERE hash = ? LIMIT 1", hash).toArray().length > 0;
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
      const { n } = this.sql.exec("INSERT INTO skims (id, stamp, how, pages, look) VALUES (?, ?, 0, ?, ?) RETURNING n", now.id, now.hash, Math.max(1, Math.floor(Number(l.pages)) || 1), String(l.look ?? "").slice(0, 200_000)).one();
      if (l.text) this.sql.exec("INSERT INTO words (rowid, text) VALUES (?, ?)", Number(n), String(l.text).slice(0, 1_500_000));
    }
  }
  private unskim(id: string): void { const r = this.sql.exec("SELECT n FROM skims WHERE id = ?", id).toArray()[0]; if (r) { this.sql.exec("DELETE FROM words WHERE rowid = ?", r.n); this.sql.exec("DELETE FROM skims WHERE n = ?", r.n); } }
  looks(ids: string[]): { id: string; pages: number; look: string }[] { return ids.slice(0, 2000).flatMap((id) => this.sql.exec("SELECT id, pages, look FROM skims WHERE id = ?", String(id)).toArray().map((r) => ({ id: String(r.id), pages: Number(r.pages), look: String(r.look) }))); }
  find(q: string): Found[] { return lookUp(q, (sql, ...given) => this.sql.exec(sql, ...given), 600); }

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
  keepStorage(id: string, v: string): void { this.sql.exec("INSERT OR REPLACE INTO storages VALUES (?,?,?)", id, v, Date.now()); }
  dropStorage(id: string): void { this.sql.exec("DELETE FROM storages WHERE id = ?", id); }

  // ── Doorbell ──────────────────────────────────────────────────────────────

  async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ seq: this.seq() }));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(): void {}
  webSocketClose(ws: WebSocket, code: number): void { ws.close(code === 1005 || code === 1006 ? 1000 : code); }

  private ring(seq: number): void {
    const text = JSON.stringify({ seq });
    for (const ws of this.ctx.getWebSockets()) try { ws.send(text); } catch { /* it is closing */ }
  }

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
  }
}

/** What a device sends about a document, with anything that can't be right put right. Names stay as they are, as long as they can't lead anywhere: the file is called that on someone's disk. */
const sound = <M extends Omit<Meta, "id">>(m: M): M => ({ ...m, path: isPath(m.path) ? m.path : cleanPath(String(m.path ?? "")), grp: isId(m.grp) ? m.grp : "loose", col: isKey(m.col) ? m.col : "a0", ord: isKey(m.ord) ? m.ord : "a0", rows: Math.max(1, toSpot(m.rows)), fit: !!m.fit, min: !!m.min, ...shaped(m) });
const toDoc = (r: Cell): Doc => ({
  id: String(r.id), path: String(r.path), grp: String(r.grp), col: String(r.col), ord: String(r.ord), rows: Number(r.n_rows), fit: !!r.fit, min: !!r.folded, ...shaped(r),
  lt: Number(r.lt), stamp: String(r.hash), hash: String(r.hash), size: Number(r.size), rev: Number(r.rev), by: String(r.who), at: Number(r.at), gone: !!r.gone,
});
const toGroup = (r: Cell): Group => ({ id: String(r.id), name: String(r.name), x: Number(r.x), y: Number(r.y), lt: Number(r.lt), gone: !!r.gone, ...dressed({ set: r.behind, box: r.box }) });
