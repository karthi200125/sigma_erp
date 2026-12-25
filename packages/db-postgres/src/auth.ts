import { sql } from 'drizzle-orm'
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  foreignKey,
  unique,
  check,
  index,
} from 'drizzle-orm/pg-core'
import { branches, companyMemberships, users, instant } from './tenancy'
export const employees = pgTable(
  'employee_credentials',
  {
    membershipId: uuid('membership_id').primaryKey(),
    companyId: uuid('company_id').notNull(),
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    mustChange: boolean('must_change').notNull().default(true),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    unique('employee_login').on(t.companyId, t.username),
    foreignKey({
      name: 'employee_membership_fk',
      columns: [t.companyId, t.membershipId],
      foreignColumns: [companyMemberships.companyId, companyMemberships.id],
    }),
    check('employee_username', sql`${t.username} ~ '^[a-z0-9._-]{1,128}$'`),
  ],
)
export const loginLimits = pgTable(
  'login_limits',
  {
    key: text('key').primaryKey(),
    attempts: integer('attempts').notNull(),
    resetAt: instant('reset_at').notNull(),
  },
  (t) => [index('login_limit_expiry').on(t.resetAt)],
)
export const authEvents = pgTable(
  'auth_events',
  {
    id: uuid('id').primaryKey(),
    target: text(),
    reason: text(),
    outcome: text().default('success').notNull(),
    event: text('event').notNull(),
    userId: uuid('user_id').references(() => users.id),
    companyId: uuid('company_id'),
    branchId: uuid('branch_id'),
    createdAt: instant('created_at').notNull(),
  },
  (t) => [
    foreignKey({
      name: 'event_branch_fk',
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
    index('event_time').on(t.createdAt),
    index('branch_events').on(t.companyId, t.branchId, t.createdAt),
    index('auth_history').on(t.userId, t.createdAt),
  ],
)
