import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import * as schema from '@saree/db-sqlite'
export function openStorage(root: string) {
  const files = join(root, 'files')
  mkdirSync(files, { recursive: true })
  const sqlite = new Database(join(root, 'branch.sqlite'))
  try {
    sqlite.pragma('journal_mode = WAL')
    sqlite.pragma('foreign_keys = ON')
    const db = drizzle(sqlite, { schema })
    const migrationsFolder = join(
      import.meta.dirname,
      basename(import.meta.dirname) === 'dist'
        ? 'migrations'
        : '../../../packages/db-sqlite/migrations',
    )
    migrate(db, { migrationsFolder })
    return { files, db, close: () => sqlite.close() }
  } catch (error) {
    sqlite.close()
    throw error
  }
}
