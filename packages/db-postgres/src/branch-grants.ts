import { pgTable, uuid, primaryKey, foreignKey, index } from 'drizzle-orm/pg-core'
import { branchMemberships, roles } from './tenancy'
export const branchRoles = pgTable(
  'branch_roles',
  {
    companyId: uuid('company_id').notNull(),
    membershipId: uuid('membership_id').notNull(),
    branchId: uuid('branch_id').notNull(),
    roleId: uuid('role_id').notNull(),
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
