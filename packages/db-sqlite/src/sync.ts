import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'
import { authority } from './foundation'
export const syncCheckpoint = sqliteTable('sync_checkpoint', {
  databaseId: text('database_id')
    .primaryKey()
    .references(() => authority.databaseId),
  revision: integer('revision').notNull().default(0),
  settings: text('settings'),
  success: integer('success'),
  issue: text('issue'),
  retry: integer('retry'),
  attempts: integer('attempts').notNull().default(0),
  manual: integer('manual').notNull().default(0),
})
export const syncFiles = sqliteTable('sync_files', {
  identity: text('identity'),
  digest: text('digest').primaryKey(),
  body: text('body').notNull(),
})

export const syncInbox = sqliteTable('sync_inbox', {
  sequence: integer('sequence').primaryKey(),
  key: text('key').notNull(),
  revision: integer('revision').notNull(),
  body: text('body').notNull(),
})
