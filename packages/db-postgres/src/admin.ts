import {
  pgTable,
  text,
  uuid,
  integer,
  boolean,
  jsonb,
  index,
  unique,
  check,
  foreignKey,
} from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'
import { instant, users, companies, companyMemberships } from './tenancy'
const user = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id)
const tenant = () =>
  uuid('company_id')
    .notNull()
    .references(() => companies.id)
const id = () =>
  uuid('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())
const created = () => instant('created_at').notNull().defaultNow()
export const factors = pgTable('admin_factors', {
  userId: user().primaryKey(),
  secret: text().notNull(),
  lastStep: integer('last_step').notNull(),
  recovery: text().array().notNull(),
  keyId: text('key_id').unique(),
  publicKey: text('public_key'),
  counter: integer().default(0).notNull(),
})
export const challenges = pgTable(
  'admin_challenges',
  {
    hash: text().primaryKey(),
    userId: user(),
    version: integer().notNull(),
    challenge: text().notNull(),
    secret: text(),
    createdAt: created(),
  },
  (t) => [index('challenge_time').on(t.createdAt)],
)
export const settings = pgTable('platform_settings', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
})
export const plans = pgTable(
  'plans',
  {
    id: id(),
    name: text().unique().notNull(),
    version: integer().notNull().default(1),
    generation: integer().notNull().default(1),
    draftTerms: jsonb('draft_terms'),
    publishedAt: instant('published_at'),
    archivedFrom: text('archived_from', { enum: ['PUBLISHED', 'DRAFT'] }),
    status: text({ enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'] }).notNull(),
    terms: jsonb().notNull(),
    createdAt: created(),
  },
  (t) => [check('plan_state', sql`${t.status} in ('DRAFT','PUBLISHED','ARCHIVED')`)],
)
export const planVersions = pgTable(
  'plan_versions',
  {
    id: id(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    version: integer().notNull(),
    terms: jsonb().notNull(),
    publishedAt: instant('published_at'),
    createdAt: created(),
  },
  (t) => [unique('plan_version').on(t.planId, t.version)],
)
export const subscriptions = pgTable(
  'subscriptions',
  {
    id: id(),
    companyId: tenant().unique(),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    terms: jsonb().notNull(),
    planVersion: integer('plan_version').notNull().default(1),
    nextPlanVersion: integer('next_plan_version'),
    suspended: boolean().notNull().default(false),
    cancelAtEnd: boolean('cancel_at_end').notNull().default(false),
    trialUsed: boolean('trial_used').notNull().default(false),
    nextPlanId: uuid('next_plan_id').references(() => plans.id),
    nextTerms: jsonb('next_terms'),
    nextEnds: instant('next_ends'),
    revision: integer().notNull().default(1),
    status: text({ enum: ['TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED'] }).notNull(),
    starts: instant('starts'),
    ends: instant('ends'),
    updatedAt: instant('updated_at').notNull().defaultNow(),
  },
  (t) => [
    check(
      'scheduled_terms',
      sql`num_nonnulls(${t.nextPlanId},${t.nextTerms},${t.nextEnds}) in (0,3) and (${t.nextEnds} is null or (${t.nextEnds}>${t.ends} and not ${t.cancelAtEnd}))`,
    ),
    check(
      'term_dates',
      sql`(starts is not null and ends is not null and ends>starts) or (starts is null and ends is null and status='TRIAL' and next_plan_id is null and not cancel_at_end)`,
    ),
    check('subscription_state', sql`${t.status} in ('TRIAL','ACTIVE','SUSPENDED','CANCELLED')`),
    index('renewal').on(t.ends),
    unique('subscription_scope').on(t.companyId, t.id),
  ],
)
export const history = pgTable(
  'subscription_history',
  { id: id(), companyId: tenant(), snapshot: jsonb().notNull(), createdAt: created() },
  (t) => [index('history_company').on(t.companyId, t.createdAt)],
)
export const payments = pgTable(
  'manual_payments',
  {
    id: id(),
    companyId: tenant(),
    subscriptionId: uuid('subscription_id').notNull(),
    amount: text().notNull(),
    currency: text().notNull(),
    method: text().notNull(),
    reference: text().notNull(),
    paid: instant('paid').notNull(),
    createdAt: created(),
  },
  (t) => [
    unique('payment_reference').on(t.companyId, t.reference),
    foreignKey({
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [subscriptions.companyId, subscriptions.id],
    }),
    check(
      'payment_positive',
      sql`${t.amount} ~ '^[0-9]+([.][0-9]{1,2})?$' and ${t.amount} ~ '[1-9]'`,
    ),
  ],
)
export const invitations = pgTable(
  'setup_invitations',
  {
    hash: text().primaryKey(),
    userId: user(),
    companyId: uuid('company_id'),
    membershipId: uuid('membership_id').unique(),
    kind: text({ enum: ['platform', 'owner', 'staff'] }).notNull(),
    createdAt: created(),
  },
  (t) => [
    foreignKey({
      columns: [t.companyId, t.membershipId],
      foreignColumns: [companyMemberships.companyId, companyMemberships.id],
    }),
    check(
      'invite_scope',
      sql`(${t.kind}='platform' and ${t.companyId} is null and ${t.membershipId} is null) or (${t.kind} in ('owner','staff') and ${t.companyId} is not null and ${t.membershipId} is not null)`,
    ),
  ],
)
