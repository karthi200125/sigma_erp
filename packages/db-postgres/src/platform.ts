import { sql } from 'drizzle-orm'
import {
  pgTable,
  foreignKey,
  integer,
  text,
  uuid,
  primaryKey,
  index,
  check,
} from 'drizzle-orm/pg-core'
import { platformPermissions as keys, platformRoles as roleKeys } from '@saree/permissions'
import { users, branchMemberships, instant } from './tenancy'
export const platformRoles = pgTable('platform_roles', {
  key: text('key', { enum: roleKeys }).primaryKey(),
})
export const platformPermissions = pgTable(
  'platform_permissions',
  { key: text('key', { enum: keys }).primaryKey() },
  (t) => [
    check(
      'platform_keys',
      sql`${t.key} in ('companies.create','companies.read','companies.update')`,
    ),
  ],
)
const roleRef = () =>
  text('role_key')
    .notNull()
    .references(() => platformRoles.key)
const userRef = () =>
  uuid('user_id')
    .notNull()
    .references(() => users.id)
export const platformRolePermissions = pgTable(
  'platform_role_permissions',
  {
    roleKey: roleRef(),
    permissionKey: text('permission_key')
      .notNull()
      .references(() => platformPermissions.key),
  },
  (t) => [
    primaryKey({ columns: [t.roleKey, t.permissionKey] }),
    index('platform_permission_lookup').on(t.permissionKey),
  ],
)
export const platformUserRoles = pgTable(
  'platform_user_roles',
  { userId: userRef(), roleKey: roleRef() },
  (t) => [
    primaryKey({ columns: [t.userId, t.roleKey] }),
    index('platform_role_lookup').on(t.roleKey),
  ],
)
export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey(),
    userId: userRef(),
    tokenHash: text('token_hash').notNull().unique(),
    accessHash: text('access_hash').unique(),
    accessExpiresAt: instant('access_expires_at'),
    credentialVersion: integer('credential_version'),
    companyId: uuid('company_id'),
    membershipId: uuid('membership_id'),
    branchId: uuid('branch_id'),
    mfaAt: instant('mfa_at'),
    device: text('device'),
    createdAt: instant('created_at').notNull(),
    expiresAt: instant('expires_at').notNull(),
    revokedAt: instant('revoked_at'),
    lastUsedAt: instant('last_used_at').notNull(),
  },
  (t) => [
    foreignKey({
      name: 'session_workspace_fk',
      columns: [t.companyId, t.membershipId, t.branchId],
      foreignColumns: [
        branchMemberships.companyId,
        branchMemberships.membershipId,
        branchMemberships.branchId,
      ],
    }),
    check(
      'session_scope',
      sql`num_nonnulls(${t.companyId},${t.membershipId},${t.branchId}) in (0,3)`,
    ),
    check('access_digest', sql`${t.accessHash} ~ '^[0-9a-f]{64}$'`),
    index('sessions_user').on(t.userId),
    index('sessions_expiry').on(t.expiresAt),
    check('session_digest', sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check('session_lifetime', sql`${t.expiresAt} > ${t.createdAt}`),
  ],
)
