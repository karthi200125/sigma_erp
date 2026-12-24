import { branchRoles } from './branch-grants'
import { customerAccess } from './subscription-access'
import { sql, and, eq, exists, inArray, notInArray, or } from 'drizzle-orm'
import { QueryBuilder } from 'drizzle-orm/pg-core'
import type { TenantScope } from '@saree/types'
import { companyLevelRoles, type CompanyPermission } from '@saree/permissions'
import {
  branches,
  roles,
  companies,
  users,
  companyMemberships as members,
  branchMemberships as assignments,
  membershipRoles as grants,
  rolePermissions as rights,
} from './tenancy'

// Predicate for queries on branches. The server supplies the authenticated user and required action.
export function authorizedBranch(userId: string, scope: TenantScope, action: CompanyPermission) {
  const activeGrant = (source: typeof grants | typeof branchRoles) =>
    new QueryBuilder()
      .select({ id: members.id })
      .from(members)
      .innerJoin(users, eq(users.id, members.userId))
      .innerJoin(companies, eq(companies.id, members.companyId))
      .innerJoin(
        assignments,
        and(eq(assignments.companyId, members.companyId), eq(assignments.membershipId, members.id)),
      )
      .innerJoin(
        source,
        and(eq(source.companyId, members.companyId), eq(source.membershipId, members.id)),
      )
      .innerJoin(
        rights,
        and(eq(rights.companyId, members.companyId), eq(rights.roleId, source.roleId)),
      )
      .innerJoin(roles, and(eq(roles.id, source.roleId), eq(roles.companyId, source.companyId)))
      .where(
        and(
          'branchId' in source
            ? and(
                eq(source.branchId, scope.branchId),
                notInArray(roles.key, [...companyLevelRoles]),
              )
            : inArray(roles.key, [...companyLevelRoles]),
          eq(members.userId, userId),
          eq(members.companyId, scope.companyId),
          eq(assignments.branchId, scope.branchId),
          eq(rights.permissionKey, action),
          eq(users.status, 'ACTIVE'),
          eq(companies.status, 'ACTIVE'),
          eq(members.status, 'ACTIVE'),
          eq(assignments.status, 'ACTIVE'),
        ),
      )
  return and(
    eq(branches.companyId, scope.companyId),
    eq(branches.id, scope.branchId),
    eq(branches.status, 'ACTIVE'),
    customerAccess(sql`${scope.companyId}`, !action.endsWith('.read')),
    or(exists(activeGrant(grants)), exists(activeGrant(branchRoles))),
  )
}
