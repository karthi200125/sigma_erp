import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'
import { authority } from './foundation'
export const restoration = sqliteTable('restoration', {
  databaseId: text('database_id')
    .primaryKey()
    .references(() => authority.databaseId),
  manifest: text('manifest').notNull(),
  verified: integer('verified').notNull().default(0),
})
export const recoveredEvents = sqliteTable('recovered_events', {
  sequence: integer('sequence').primaryKey(),
  eventId: text('event_id').notNull().unique(),
  transactionId: text('transaction_id').notNull().unique(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  body: text('body').notNull(),
})
export const recoveredFiles = sqliteTable('recovered_files', {
  sequence: integer('sequence').primaryKey(),
  digest: text('digest').notNull().unique(),
  metadata: text('metadata').notNull(),
  ciphertext: text('ciphertext').notNull(),
})
