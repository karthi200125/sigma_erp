import { sql } from 'drizzle-orm'
import {
  sqliteTable,
  integer,
  text,
  unique,
  foreignKey,
  primaryKey,
  index,
  check,
} from 'drizzle-orm/sqlite-core'
import { statuses, deploymentModes } from '@saree/types'
import { companyPermissions } from '@saree/permissions'
const flag = (name: string) => integer(name, { mode: 'boolean' })
const instant = (name: string) => integer(name, { mode: 'timestamp_ms' })
const audit = () => ({
  createdAt: instant('created_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
})
const status = () => text('status', { enum: statuses }).notNull()
const validStatus = (name: string, column: import('drizzle-orm').Column) =>
  check(name + '_status', sql`${column} in ('ACTIVE','INACTIVE')`)
const companyRef = () =>
  text('company_id')
    .notNull()
    .references(() => companies.id)
const contact = () => ({ address: text('address'), email: text('email'), phone: text('phone') })

export const users = sqliteTable(
  'users',
  {
    id: text('id').primaryKey(),
    fullName: text('full_name').notNull(),
    profileImage: text('profile_image'),
    status: status(),
    ...audit(),
  },
  (t) => [validStatus('users', t.status)],
)

export const companies = sqliteTable(
  'companies',
  {
    id: text('id').primaryKey(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    legalName: text('legal_name'),
    logo: text('logo'),
    gstin: text('gstin'),
    ...contact(),
    status: status(),
    ...audit(),
  },
  (t) => [validStatus('companies', t.status)],
)

export const branches = sqliteTable(
  'branches',
  {
    id: text('id').primaryKey(),
    companyId: companyRef(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    ...contact(),
    isHeadOffice: flag('is_head_office').notNull(),
    deploymentMode: text('deployment_mode', { enum: deploymentModes }).notNull(),
    status: status(),
    ...audit(),
  },
  (t) => [
    unique('branch_code').on(t.companyId, t.code),
    unique('branch_scope').on(t.companyId, t.id),
    validStatus('branches', t.status),
    check('branch_mode', sql`${t.deploymentMode} in ('LOCAL','CLOUD')`),
    check('head_flag', sql`${t.isHeadOffice} in (0,1)`),
  ],
)

export const companyMemberships = sqliteTable(
  'company_memberships',
  {
    id: text('id').primaryKey(),
    companyId: companyRef(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    joinedAt: instant('joined_at').notNull(),
    status: status(),
    ...audit(),
  },
  (t) => [
    unique('member_scope').on(t.companyId, t.id),
    unique('user_company').on(t.userId, t.companyId),
    validStatus('company_memberships', t.status),
  ],
)

export const roles = sqliteTable(
  'roles',
  { id: text('id').primaryKey(), companyId: companyRef(), key: text('key').notNull() },
  (t) => [unique('role_scope').on(t.companyId, t.id), unique('role_key').on(t.companyId, t.key)],
)
export const permissions = sqliteTable(
  'permissions',
  { key: text('key', { enum: companyPermissions }).primaryKey() },
  (t) => [
    check(
      'tenant_keys',
      sql`${t.key} in ('branches.create','branches.read','branches.update','employees.create','employees.read','employees.update','roles.manage')`,
    ),
  ],
)
export const branchMemberships = sqliteTable(
  'branch_memberships',
  {
    companyId: companyRef(),
    membershipId: text('membership_id').notNull(),
    branchId: text('branch_id').notNull(),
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
export const membershipRoles = sqliteTable(
  'membership_roles',
  {
    companyId: companyRef(),
    membershipId: text('membership_id').notNull(),
    roleId: text('role_id').notNull(),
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
export const rolePermissions = sqliteTable(
  'role_permissions',
  {
    companyId: companyRef(),
    roleId: text('role_id').notNull(),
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
