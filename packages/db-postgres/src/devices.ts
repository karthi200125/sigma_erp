import { sql } from 'drizzle-orm'
import {
  pgTable,
  uuid,
  text,
  foreignKey,
  unique,
  index,
  uniqueIndex,
  check,
} from 'drizzle-orm/pg-core'
import { instant, users, branches } from './tenancy'
import { subscriptions } from './admin'

const id = () =>
  uuid('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())
const created = () => instant('created_at').notNull().defaultNow()
const scope = () => ({
  companyId: uuid('company_id').notNull(),
  branchId: uuid('branch_id').notNull(),
})
const kind = () => text('kind', { enum: ['SERVER', 'DESKTOP', 'MOBILE'] }).notNull()

// A stable license points at the subscription. Effective terms are never copied.
export const licenses = pgTable(
  'licenses',
  {
    id: id(),
    companyId: uuid('company_id').notNull().unique(),
    subscriptionId: uuid('subscription_id').notNull(),
    createdAt: created(),
  },
  (t) => [
    unique('license_scope').on(t.companyId, t.id),
    foreignKey({
      name: 'license_subscription',
      columns: [t.companyId, t.subscriptionId],
      foreignColumns: [subscriptions.companyId, subscriptions.id],
    }),
  ],
)

// SERVER registrations are a subset of this registry, with one live authority.
export const devices = pgTable(
  'registered_devices',
  {
    id: id(),
    ...scope(),
    licenseId: uuid('license_id').notNull(),
    kind: kind(),
    installationId: uuid('installation_id').notNull(),
    blockedAt: instant('blocked_at'),
    lastSeenAt: instant('last_seen_at'),
    createdAt: created(),
    revokedAt: instant('revoked_at'),
  },
  (t) => [
    unique('device_scope').on(t.companyId, t.branchId, t.kind, t.id),
    foreignKey({
      name: 'device_branch',
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
    foreignKey({
      name: 'device_license',
      columns: [t.companyId, t.licenseId],
      foreignColumns: [licenses.companyId, licenses.id],
    }),
    check('device_kind', sql`${t.kind} in ('SERVER','DESKTOP','MOBILE')`),
    uniqueIndex('active_branch_server')
      .on(t.companyId, t.branchId)
      .where(sql`${t.kind}='SERVER' and ${t.revokedAt} is null`),
    uniqueIndex('active_installation')
      .on(t.installationId)
      .where(sql`${t.revokedAt} is null`),
    index('device_usage').on(t.companyId, t.revokedAt),
  ],
)

export const deviceCredentials = pgTable('device_credentials', {
  deviceId: uuid('device_id')
    .primaryKey()
    .references(() => devices.id),
  hash: text().unique().notNull(),
  createdAt: created(),
})

export const activationCodes = pgTable(
  'activation_codes',
  {
    id: id(),
    ...scope(),
    kind: kind(),
    hash: text().notNull().unique(),
    licenseId: uuid('license_id').notNull(),
    issuedBy: uuid('issued_by')
      .notNull()
      .references(() => users.id),
    createdAt: created(),
    expiresAt: instant('expires_at').notNull(),
    revokedAt: instant('revoked_at'),
    consumedAt: instant('consumed_at'),
    deviceId: uuid('device_id').unique(),
    replaces: uuid('replaces'),
  },
  (t) => [
    foreignKey({
      name: 'code_branch',
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
    foreignKey({
      name: 'code_license',
      columns: [t.companyId, t.licenseId],
      foreignColumns: [licenses.companyId, licenses.id],
    }),
    ...[t.deviceId, t.replaces].map((col) =>
      foreignKey({
        name: 'code_' + col.name,
        columns: [t.companyId, t.branchId, t.kind, col],
        foreignColumns: [devices.companyId, devices.branchId, devices.kind, devices.id],
      }),
    ),
    check('activation_kind', sql`${t.kind} in ('SERVER','DESKTOP','MOBILE')`),
    check(
      'activation_state',
      sql`(${t.deviceId} is null)=(${t.consumedAt} is null) and (${t.revokedAt} is null or ${t.consumedAt} is null) and ${t.expiresAt}>${t.createdAt}`,
    ),
    index('activation_scope').on(t.companyId, t.branchId, t.createdAt),
    index('replacement_history').on(t.replaces),
  ],
)

// Only report issuance metadata. Never persist signed grants on the Worker.
export const offlineReports = pgTable('offline_license_reports', {
  deviceId: uuid('device_id')
    .primaryKey()
    .references(() => devices.id),
  issuedAt: instant('issued_at').notNull(),
  expiresAt: instant('expires_at').notNull(),
})

// An authorized installer reserves one high-entropy enrollment per registration.
export const serverEnrollments = pgTable('server_enrollments', {
  deviceId: uuid('device_id')
    .primaryKey()
    .references(() => devices.id),
  enrollmentHash: text('enrollment_hash').unique(),
  credentialHash: text('credential_hash').unique(),
  databaseId: uuid('database_id').unique(),
  completionId: uuid('completion_id').unique(),
  expiresAt: instant('expires_at').notNull(),
  completedAt: instant('completed_at'),
})
