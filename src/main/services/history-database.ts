import { DatabaseSync, type StatementSync } from 'node:sqlite'

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  -- Deleted history should be gone from the file, not just unlinked.
  PRAGMA secure_delete = ON;

  CREATE TABLE IF NOT EXISTS pages (
    id INTEGER PRIMARY KEY,
    url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    search_text TEXT NOT NULL,
    visit_count INTEGER NOT NULL,
    last_visit INTEGER NOT NULL,
    score REAL NOT NULL
  );
  DROP INDEX IF EXISTS pages_by_score;
  -- With the text in the index, a search that finds little does not have to look up every page.
  CREATE INDEX IF NOT EXISTS pages_by_rank ON pages (score DESC, last_visit DESC, search_text);
  CREATE INDEX IF NOT EXISTS pages_by_last_visit ON pages (last_visit DESC);

  CREATE TABLE IF NOT EXISTS visits (
    id INTEGER PRIMARY KEY,
    page_id INTEGER NOT NULL REFERENCES pages (id) ON DELETE CASCADE,
    visited_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS visits_by_page ON visits (page_id, visited_at);
  CREATE INDEX IF NOT EXISTS visits_by_time ON visits (visited_at);

  CREATE TABLE IF NOT EXISTS icons (
    host TEXT PRIMARY KEY,
    icon TEXT NOT NULL,
    saved_at INTEGER NOT NULL
  );
`

/** An open history file with its statements prepared once and reused. */
export class HistoryDatabase {
  private readonly db: DatabaseSync
  private readonly statements = new Map<string, StatementSync>()

  constructor(file: string) {
    this.db = new DatabaseSync(file, { timeout: 1000 })
    try {
      this.db.exec(SCHEMA)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  prepare(sql: string): StatementSync {
    let statement = this.statements.get(sql)
    if (!statement) {
      statement = this.db.prepare(sql)
      this.statements.set(sql, statement)
    }
    return statement
  }

  transaction(run: () => void): void {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      run()
      this.db.exec('COMMIT')
    } catch (error) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK')
      throw error
    }
  }

  /** Empties the write-ahead log, which can still hold rows that were just deleted. */
  truncateLog(): void {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
  }

  close(): void {
    this.db.close()
  }
}

const SQLITE_CORRUPT = 11
const SQLITE_NOTADB = 26

export function isCorruption(error: unknown): boolean {
  const code = (error as { errcode?: unknown } | null)?.errcode
  // The low byte is the primary result code; the rest says more about the same problem.
  return typeof code === 'number' && [SQLITE_CORRUPT, SQLITE_NOTADB].includes(code & 0xff)
}
