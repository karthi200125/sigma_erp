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
import { branches, instant } from './tenancy'
import { devices } from './devices'
const scope = () => ({
  companyId: uuid('company_id').notNull(),
  branchId: uuid('branch_id').notNull(),
})
export const recoveryPoints = pgTable(
  'recovery_points',
  {
    ...scope(),
    databaseId: uuid('database_id').notNull(),
    proof: jsonb('proof').notNull(),
    completed: instant('completed').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.branchId] }),
    foreignKey({
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
  ],
)
export const recoveryFiles = pgTable(
  'recovery_files',
  {
    ...scope(),
    sequence: integer('sequence').notNull(),
    digest: text('digest').notNull(),
    checksum: text('checksum').notNull(),
    identity: text('identity').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.branchId, t.sequence] }),
    unique().on(t.companyId, t.branchId, t.digest),
    foreignKey({
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
  ],
)
export const recoveries = pgTable(
  'recoveries',
  {
    ...scope(),
    deviceId: uuid('device_id')
      .primaryKey()
      .references(() => devices.id),
    previous: uuid('previous')
      .notNull()
      .references(() => devices.id),
    databaseId: uuid('database_id').notNull().unique(),
    source: uuid('source').notNull(),
    proof: jsonb('proof').notNull(),
    checkpoint: instant('checkpoint').notNull(),
    updated: instant('updated').notNull(),
    status: text('status').notNull(),
    received: integer('received').notNull().default(0),
  },
  (t) => [
    foreignKey({
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
  ],
)
