import { sql } from 'drizzle-orm'
import {
  sqliteTable,
  integer,
  text,
  check,
  unique,
  foreignKey,
  index,
} from 'drizzle-orm/sqlite-core'

const scope = () => ({
  companyId: text('company_id').notNull(),
  branchId: text('branch_id').notNull(),
  serverId: text('server_id').notNull(),
})
export const authority = sqliteTable(
  'local_authority',
  {
    singleton: integer('singleton').primaryKey(),
    ...scope(),
    installationId: text('installation_id').notNull(),
    licenseId: text('license_id').notNull(),
    databaseId: text('database_id').notNull().unique(),
    denied: integer('denied').notNull().default(1),
    highWater: integer('high_water').notNull().default(0),
    issued: integer('issued').notNull().default(0),
    grantHash: text('grant_hash'),
  },
  (t) => [
    check('one_authority', sql`${t.singleton}=1`),
    unique('authority_scope').on(t.companyId, t.branchId, t.serverId),
  ],
)
export const outbox = sqliteTable(
  'local_outbox',
  {
    sequence: integer('sequence').primaryKey({ autoIncrement: true }),
    ...scope(),
    eventId: text('event_id').notNull().unique(),
    transactionId: text('transaction_id').notNull().unique(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    version: integer('version').notNull(),
    eventType: text('event_type').notNull(),
    payload: text('payload').notNull(),
    expectedRevision: integer('expected_revision').notNull(),
    createdAt: integer('created_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    retryAt: integer('retry_at'),
    acknowledgedAt: integer('acknowledged_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.companyId, t.branchId, t.serverId],
      foreignColumns: [authority.companyId, authority.branchId, authority.serverId],
    }),
    check(
      'outbox_valid',
      sql`${t.version}=1 and ${t.expectedRevision}>=0 and ${t.attempts}>=0 and json_valid(${t.payload})`,
    ),
    index('outbox_pending').on(t.acknowledgedAt, t.sequence),
  ],
)
