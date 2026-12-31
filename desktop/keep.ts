// What the app remembers about a storage between runs: where each window hangs, and what it has read so far.
// One small database per storage, kept with the app's own files.
import { existsSync, mkdirSync, renameSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { Facts, GroupRow, Keeper, Row } from "../shared/place.ts";
import { type Answer, INDEX, lookUp, type Left } from "../shared/find.ts";
import type { Skim } from "../shared/skim.ts";

const TABLES = `
  PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS facts (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
  CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
  -- Files that are only in the cloud. A version from before 0.3.1 would take them for files that somebody has just deleted here, and pass that on.
  CREATE TABLE IF NOT EXISTS apart (id TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
  ${INDEX}`;

/** Whether it is the database itself that is broken. A full disk, a file that is in use or one that may not be opened passes. */
const broken = (e: unknown): boolean => { const code = ((e as { errcode?: number }).errcode ?? 0) & 255; return code === 11 || code === 26 || e instanceof SyntaxError; };

export class SqliteKeeper implements Keeper {
  private db: DatabaseSync;
  /** Where the old database is, if it was broken and had to be put aside. */
  damaged = "";
  private say = new Map<string, StatementSync>();

  readonly file: string;
  constructor(file: string) {
    this.file = file;
    mkdirSync(dirname(file), { recursive: true });
    try { this.db = this.open(); } catch (e) { if (!broken(e)) throw new Error(`what the app remembers about it can't be opened right now (${e instanceof Error ? e.message : String(e)}). Nothing of it is lost, so try again in a moment`); this.db = this.anew(); }
  }
  private open(): DatabaseSync { const db = new DatabaseSync(this.file); try { db.exec(TABLES); return db; } catch (e) { db.close(); throw e; } }
  /** A damaged database is put aside. Positions also live beside the documents, so little is lost. */
  private anew(): DatabaseSync {
    this.damaged = `${this.file}.damaged-${Date.now()}`;
    for (const part of ["", "-wal", "-shm"]) if (existsSync(this.file + part)) renameSync(this.file + part, this.damaged + part);
    return this.open();
  }
  private q(sql: string): StatementSync { return this.say.get(sql) ?? this.say.set(sql, this.db.prepare(sql)).get(sql)!; }
  private all<T>(sql: string): T[] { return JSON.parse(`[${(this.q(sql).all() as { v: string }[]).map((r) => r.v).join(",")}]`) as T[]; }
  /** Several changes that count as one, and take the time of one. */
  private together(fn: () => void): void { this.db.exec("BEGIN"); try { fn(); this.db.exec("COMMIT"); } catch (e) { this.db.exec("ROLLBACK"); throw e; } }

  load(): Promise<{ facts: Facts; docs: Row[]; groups: GroupRow[] } | null> {
    const all = () => { const facts = this.all<Facts>("SELECT v FROM facts WHERE k = 'place'")[0]; return facts ? { facts, docs: [...this.all<Row>("SELECT v FROM docs"), ...this.all<Row>("SELECT v FROM apart")], groups: this.all<GroupRow>("SELECT v FROM groups") } : null; };
    // Some damage shows only once everything is read.
    try { return Promise.resolve(all()); } catch (e) { if (!broken(e)) return Promise.reject(e as Error); this.say.clear(); this.db.close(); this.db = this.anew(); return Promise.resolve(null); }
  }
  save({ facts, docs, gone, groups }: { facts?: Facts; docs: Row[]; gone: string[]; groups: GroupRow[] }): void {
    this.together(() => {
      if (facts) this.q("INSERT OR REPLACE INTO facts VALUES ('place', ?)").run(JSON.stringify(facts));
      for (const id of gone) { this.q("DELETE FROM docs WHERE id = ?").run(id); this.q("DELETE FROM apart WHERE id = ?").run(id); this.unskim(id); }
      for (const d of docs) { const [to, from] = d.apart ? ["apart", "docs"] : ["docs", "apart"]; this.q(`INSERT OR REPLACE INTO ${to} VALUES (?, ?)`).run(d.id, JSON.stringify(d)); this.q(`DELETE FROM ${from} WHERE id = ?`).run(d.id); if (d.apart) this.unskim(d.id); }
      for (const g of groups) this.q("INSERT OR REPLACE INTO groups VALUES (?, ?)").run(g.id, JSON.stringify(g));
    });
  }
  close(): void { this.db.close(); }

  // ── What was read ─────────────────────────────────────────────────────────

  /** Which documents have been read, and which contents were read. */
  skimmed(how: number): Map<string, string> { return new Map((this.q("SELECT id, stamp FROM skims WHERE how = ?").all(how) as { id: string; stamp: string }[]).map((r) => [r.id, r.stamp])); }
  private unskim(id: string): void { const r = this.q("SELECT n FROM skims WHERE id = ?").get(id) as { n: number } | undefined; if (r) { this.q("DELETE FROM words WHERE rowid = ?").run(r.n); this.q("DELETE FROM skims WHERE n = ?").run(r.n); } }
  keepSkims(list: { id: string; stamp: string; skim: Skim }[], how: number): void {
    this.together(() => {
      for (const { id, stamp, skim } of list) {
        this.unskim(id);
        const n = this.q("INSERT INTO skims (id, stamp, how, pages, look) VALUES (?, ?, ?, ?, ?)").run(id, stamp, how, skim.pages, skim.look).lastInsertRowid;
        if (skim.text) this.q("INSERT INTO words (rowid, text) VALUES (?, ?)").run(n, skim.text.normalize("NFC"));
      }
    });
  }
  looks(ids: string[]): { id: string; pages: number; look: string }[] { const out = []; for (const id of ids) { const r = this.q("SELECT id, pages, look FROM skims WHERE id = ?").get(id); if (r) out.push(r as { id: string; pages: number; look: string }); } return out; }

  /** The same with the words, for handing it on. */
  skimOf(id: string): { stamp: string; pages: number; look: string; text: string } | undefined { return this.q("SELECT s.stamp, s.pages, s.look, coalesce(w.text, '') AS text FROM skims s LEFT JOIN words w ON w.rowid = s.n WHERE s.id = ?").get(id) as ReturnType<SqliteKeeper["skimOf"]>; }
  /** Words and how many documents they are in. Only the ones that a few documents share. */
  terms(): { term: string; doc: number; cnt: number }[] {
    this.db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS temp.terms USING fts5vocab(main, 'words', 'row')");
    const { n } = this.q("SELECT count(*) AS n FROM words").get() as { n: number };
    return this.q("SELECT term, doc, cnt FROM temp.terms WHERE doc BETWEEN 2 AND ? AND length(term) BETWEEN 5 AND 20 ORDER BY cnt DESC LIMIT 4000").all(Math.max(3, Math.ceil(n * 0.35))) as { term: string; doc: number; cnt: number }[];
  }
  find(q: string, parts: Left[] = []): Promise<Answer> { return lookUp(q, (sql, ...given) => this.q(sql).iterate(...given), { exact: 4000 }, parts); }
}
