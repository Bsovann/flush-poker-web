import { closeSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { TableState } from './table.ts'

export class TableStore {
  private readonly db: DatabaseSync

  constructor(path: string) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
      closeSync(openSync(path, 'a', 0o600))
    }
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS rooms (
        id TEXT PRIMARY KEY,
        expires INTEGER NOT NULL,
        snapshot TEXT NOT NULL
      );
    `)
  }

  load(): TableState[] {
    this.removeExpired()
    return this.db
      .prepare('SELECT snapshot FROM rooms')
      .all()
      .map((row) => {
        const state = JSON.parse(String(row.snapshot)) as TableState
        if (state.format !== 1) throw new Error('Unsupported room storage format')
        return state
      })
  }

  save(state: TableState) {
    this.db
      .prepare(
        `
      INSERT INTO rooms (id, expires, snapshot) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET expires = excluded.expires, snapshot = excluded.snapshot
    `,
      )
      .run(state.id, state.expires, JSON.stringify(state))
  }

  removeExpired() {
    this.db.prepare('DELETE FROM rooms WHERE expires <= ?').run(Date.now())
  }

  close() {
    this.db.close()
  }
}
