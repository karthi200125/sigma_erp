import {
  pgTable,
  uuid,
  integer,
  jsonb,
  text,
  unique,
  foreignKey,
  primaryKey,
} from 'drizzle-orm/pg-core'
import { branches, companies, instant } from './tenancy'
export const syncPolicies = pgTable('sync_policies', {
  companyId: uuid('company_id')
    .primaryKey()
    .references(() => companies.id),
  revision: integer('revision').notNull(),
  settings: jsonb('settings').notNull(),
})
const scope = () => ({
  companyId: uuid('company_id').notNull(),
  branchId: uuid('branch_id').notNull(),
})
export const syncReports = pgTable(
  'sync_reports',
  {
    ...scope(),
    databaseId: uuid('database_id'),
    head: integer('head').notNull().default(0),
    requestId: uuid('request_id'),
    reported: instant('reported'),
    success: instant('success'),
    pending: integer('pending'),
    files: integer('files'),
    issue: text('issue'),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.branchId] }),
    foreignKey({
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
  ],
)
export const syncJournal = pgTable(
  'sync_journal',
  {
    ...scope(),
    sequence: integer('sequence').notNull(),
    eventId: uuid('event_id').notNull(),
    transactionId: uuid('transaction_id').notNull(),
    idempotencyKey: uuid('idempotency_key').notNull(),
    stream: text('stream').notNull(),
    revision: integer('revision').notNull(),
    body: jsonb('body').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.branchId, t.sequence] }),
    foreignKey({
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
    ...[t.eventId, t.transactionId, t.idempotencyKey].map((id) =>
      unique().on(t.companyId, t.branchId, id),
    ),
    unique().on(t.companyId, t.branchId, t.stream, t.revision),
  ],
)

export const syncFeed = pgTable(
  'sync_feed',
  {
    ...scope(),
    sequence: integer('sequence').notNull(),
    key: text('key').notNull(),
    revision: integer('revision').notNull(),
    body: jsonb('body').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.branchId, t.sequence] }),
    unique().on(t.companyId, t.branchId, t.key, t.revision),
    foreignKey({
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
  ],
)
