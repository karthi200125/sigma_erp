import { sql } from 'drizzle-orm'
import {
  pgTable,
  jsonb,
  timestamp,
  integer,
  uuid,
  boolean,
  text,
  unique,
  foreignKey,
  primaryKey,
  index,
  check,
} from 'drizzle-orm/pg-core'
import { statuses, deploymentModes } from '@saree/types'
import { companyPermissions } from '@saree/permissions'
export const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 })
const audit = () => ({
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
})
const status = () => text('status', { enum: statuses }).notNull()
const validStatus = (name: string, column: import('drizzle-orm').Column) =>
  check(name + '_status', sql`${column} in ('ACTIVE','INACTIVE')`)
const companyRef = () =>
  uuid('company_id')
    .notNull()
    .references(() => companies.id)
const contact = () => ({ address: text('address'), email: text('email'), phone: text('phone') })

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    fullName: text('full_name').notNull(),
    profileImage: text('profile_image'),
    status: status(),
    ...audit(),
    username: text('username').unique(),
    email: text('email').unique(),
    phone: text('phone'),
    passwordHash: text('password_hash'),
    mustChange: boolean('must_change').notNull().default(false),
    version: integer('version').notNull().default(1),
    emailVerified: boolean('email_verified').notNull().default(false),
    phoneVerified: boolean('phone_verified').notNull().default(false),
    lastLoginAt: instant('last_login_at'),
  },
  (t) => [
    validStatus('users', t.status),
    check('canonical_username', sql`${t.username} ~ '^[a-z0-9._-]+$'`),
    check(
      'canonical_email',
      sql`${t.email} = lower(trim(${t.email})) and position('@' in ${t.email}) > 1`,
    ),
  ],
)

export const companies = pgTable(
  'companies',
  {
    id: uuid('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    suspended: boolean().default(false).notNull(),
    bannedAt: instant('banned_at'),
    archived: boolean().default(false).notNull(),
    city: text(),
    district: text(),
    state: text(),
    pin: text(),
    country: text(),
    legalName: text('legal_name'),
    logo: text('logo'),
    gstin: text('gstin'),
    ...contact(),
    status: status(),
    ...audit(),
  },
  (t) => [validStatus('companies', t.status)],
)

export const branches = pgTable(
  'branches',
  {
    id: uuid('id').primaryKey(),
    companyId: companyRef(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    ...contact(),
    archived: boolean().default(false).notNull(),
    isHeadOffice: boolean('is_head_office').notNull(),
    deploymentMode: text('deployment_mode', { enum: deploymentModes }).notNull(),
    status: status(),
    ...audit(),
  },
  (t) => [
    unique('branch_code').on(t.companyId, t.code),
    unique('branch_scope').on(t.companyId, t.id),
    validStatus('branches', t.status),
    check('branch_mode', sql`${t.deploymentMode} in ('LOCAL','CLOUD')`),
  ],
)

export const companyMemberships = pgTable(
  'company_memberships',
  {
    id: uuid('id').primaryKey(),
    companyId: companyRef(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    joinedAt: instant('joined_at').notNull(),
    bannedAt: instant('banned_at'),
    status: status(),
    ...audit(),
  },
  (t) => [
    unique('member_scope').on(t.companyId, t.id),
    unique('user_company').on(t.userId, t.companyId),
    validStatus('company_memberships', t.status),
  ],
)

export const roles = pgTable(
  'roles',
  { id: uuid('id').primaryKey(), companyId: companyRef(), key: text('key').notNull() },
  (t) => [unique('role_scope').on(t.companyId, t.id), unique('role_key').on(t.companyId, t.key)],
)
export const permissions = pgTable(
  'permissions',
  { key: text('key', { enum: companyPermissions }).primaryKey() },
  (t) => [
    check(
      'tenant_keys',
      sql`${t.key} in ('branches.create','branches.read','branches.update','employees.create','employees.read','employees.update','roles.manage','profile.read','profile.update','preferences.read','preferences.update')`,
    ),
  ],
)
export const branchMemberships = pgTable(
  'branch_memberships',
  {
    companyId: companyRef(),
    membershipId: uuid('membership_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    status: status(),
    ...audit(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.membershipId, t.branchId] }),
    foreignKey({
      name: 'branch_memberships_left_fk',
      columns: [t.companyId, t.membershipId],
      foreignColumns: [companyMemberships.companyId, companyMemberships.id],
    }),
    foreignKey({
      name: 'branch_memberships_right_fk',
      columns: [t.companyId, t.branchId],
      foreignColumns: [branches.companyId, branches.id],
    }),
    index('branch_memberships_reverse').on(t.companyId, t.branchId),
    validStatus('branch_memberships', t.status),
  ],
)
export const membershipRoles = pgTable(
  'membership_roles',
  {
    companyId: companyRef(),
    membershipId: uuid('membership_id').notNull(),
    roleId: uuid('role_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.membershipId, t.roleId] }),
    foreignKey({
      name: 'membership_roles_left_fk',
      columns: [t.companyId, t.membershipId],
      foreignColumns: [companyMemberships.companyId, companyMemberships.id],
    }),
    foreignKey({
      name: 'membership_roles_right_fk',
      columns: [t.companyId, t.roleId],
      foreignColumns: [roles.companyId, roles.id],
    }),
    index('membership_roles_reverse').on(t.companyId, t.roleId),
  ],
)
export const rolePermissions = pgTable(
  'role_permissions',
  {
    companyId: companyRef(),
    roleId: uuid('role_id').notNull(),
    permissionKey: text('permission_key')
      .notNull()
      .references(() => permissions.key),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.roleId, t.permissionKey] }),
    foreignKey({
      name: 'role_permissions_left_fk',
      columns: [t.companyId, t.roleId],
      foreignColumns: [roles.companyId, roles.id],
    }),

    index('role_permissions_reverse').on(t.permissionKey),
  ],
)

export const memberAccess = pgTable(
  'member_access',
  {
    companyId: uuid('company_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    templateId: uuid('template_id'),
    allowed: text('allowed').array().notNull(),
    denied: text('denied').array().notNull(),
    devices: uuid('devices').array().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.membershipId] }),
    foreignKey({
      columns: [t.companyId, t.membershipId],
      foreignColumns: [companyMemberships.companyId, companyMemberships.id],
    }),
    foreignKey({
      columns: [t.companyId, t.templateId],
      foreignColumns: [roles.companyId, roles.id],
    }),
    index('member_template').on(t.companyId, t.templateId),
  ],
)

export const companySettings = pgTable(
  'company_settings',
  {
    companyId: companyRef().primaryKey(),
    stage: integer('stage').notNull().default(0),
    paused: boolean('paused').notNull().default(false),
    extra: jsonb('extra').notNull().default({}),
    preferences: jsonb('preferences').notNull().default({}),
    pan: text('pan'),
  },
  (t) => [check('company_settings_stage_check', sql`${t.stage} between 0 and 5`)],
)
