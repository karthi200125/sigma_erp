import { sqliteTable, text, primaryKey, foreignKey, index } from 'drizzle-orm/sqlite-core'
import { branchMemberships, roles } from './tenancy'
export const branchRoles = sqliteTable(
  'branch_roles',
  {
    companyId: text('company_id').notNull(),
    membershipId: text('membership_id').notNull(),
    branchId: text('branch_id').notNull(),
    roleId: text('role_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.companyId, t.membershipId, t.branchId, t.roleId] }),
    foreignKey({
      name: 'branch_assignment_fk',
      columns: [t.companyId, t.membershipId, t.branchId],
      foreignColumns: [
        branchMemberships.companyId,
        branchMemberships.membershipId,
        branchMemberships.branchId,
      ],
    }),
    foreignKey({
      name: 'branch_role_fk',
      columns: [t.companyId, t.roleId],
      foreignColumns: [roles.companyId, roles.id],
    }),
    index('branch_role_lookup').on(t.companyId, t.roleId),
  ],
)
