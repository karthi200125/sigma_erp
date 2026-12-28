import { it, expect } from 'vitest'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import Database from 'better-sqlite3'
import { readdirSync } from 'node:fs'
import { openStorage } from './storage'

it('snapshots known history, preserves original data, rejects another writer and unexpected migrations', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sigma-upgrade-'))
  const file = join(folder, 'branch.sqlite')
  try {
    const history = readMigrationFiles({
      migrationsFolder: join(import.meta.dirname, '../../../packages/db-sqlite/migrations'),
    })
    const old = new Database(file)
    try {
      old.exec(
        'CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)',
      )
      for (const step of history.slice(0, 2)) {
        for (const sql of step.sql) old.exec(sql)
        old
          .prepare('INSERT INTO __drizzle_migrations(hash,created_at) VALUES(?,?)')
          .run(step.hash, step.folderMillis)
      }
      old.exec("CREATE TABLE test_state(id TEXT);INSERT INTO test_state VALUES('preserved')")
    } finally {
      old.close()
    }
    const db = openStorage(folder)
    try {
      expect(db.db.$client.pragma('synchronous', { simple: true })).toBe(2)
      expect(db.db.$client.prepare('select * from test_state').get()).toEqual({ id: 'preserved' })
      expect(() => openStorage(folder)).toThrow()
      expect(readdirSync(join(folder, 'snapshots'))).toHaveLength(1)
      db.db.$client.exec("UPDATE __drizzle_migrations SET hash='unexpected'")
    } finally {
      db.close()
    }
    expect(() => openStorage(folder)).toThrow('UNKNOWN_DATABASE')
    const check = new Database(file, { readonly: true })
    try {
      expect(check.prepare('select * from test_state').get()).toEqual({ id: 'preserved' })
    } finally {
      check.close()
    }
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 4 })
  }
}, 60000)
