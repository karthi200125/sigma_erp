import { resolvePolicy } from './policy'
import { createMiddleware } from 'hono/factory'
import type { Context } from 'hono'
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm'
import {
  digest,
  companies,
  effectiveSubscriptions,
  warningDays,
  companyMemberships as members,
  branchMemberships as assignments,
  branches,
  roles,
  rolePermissions as rights,
  membershipRoles,
  branchRoles,
  platformUserRoles as admins,
  platformRolePermissions as platform,
} from '@saree/db-postgres'
import {
  hasGrant,
  companyLevelRoles,
  type CompanyPermission,
  type PlatformPermission,
} from '@saree/permissions'
import { scopeSchema, type AuthErrorCode } from '@saree/validation'
import { z } from 'zod'
import type { Bindings } from '../resources'
import { authenticate, type DB, type Principal } from './store'
export type Env = {
  Bindings: Bindings
  Variables: {
    db: DB
    principal: Principal
    tenant: { companyId: string; membershipId: string; branchId: string | undefined }
  }
}
export function fail(c: Context<Env>, code: AuthErrorCode, status: 400 | 401 | 403 | 429 | 503) {
  return c.json({ code }, status)
}
export function workspace(c: Context<Env>) {
  if (
    c.env?.AUTH_MODE !== 'local-development' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(c.req.url).hostname)
  )
    return
  return scopeSchema.safeParse({ companyId: c.env.DEV_COMPANY_ID, branchId: c.env.DEV_BRANCH_ID })
    .data
}
export const authenticated = (allowTemporary = false) =>
  createMiddleware<Env>(async (c, next) => {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1]
    const p = token && (await authenticate(c.var.db, await digest(token), workspace(c)))
    if (!p || p.account.platform) return fail(c, 'UNAUTHENTICATED', 401)
    if (p.account.mustChangePassword && !allowTemporary)
      return fail(c, 'PASSWORD_CHANGE_REQUIRED', 403)
    c.set('principal', p)
    await next()
  })
export const superAdmin = (permission?: PlatformPermission) =>
  createMiddleware<Env>(async (c, next) => {
    const p = c.var.principal
    if (!p || p.account.mustChangePassword || p.account.workspace) return fail(c, 'FORBIDDEN', 403)
    const rows = await c.var.db
      .select({ role: admins.roleKey, permission: platform.permissionKey })
      .from(admins)
      .leftJoin(platform, eq(platform.roleKey, admins.roleKey))
      .where(and(eq(admins.userId, p.account.user.id), eq(admins.roleKey, 'SUPER_ADMIN')))
    if (!rows.length || (permission && !hasGrant(rows, { permission })))
      return fail(c, 'FORBIDDEN', 403)
    await next()
  })
type Requirement = { role: string } | { permission: CompanyPermission }
export const tenant = (
  level: 'company' | 'branch',
  requirement?: Requirement,
  operation?: 'read' | 'export' | 'write',
) =>
  createMiddleware<Env>(async (c, next) => {
    const account = c.var.principal?.account
    const companyId = c.req.param('companyId'),
      branchId = level === 'branch' ? c.req.param('branchId') : undefined
    const denied = () => fail(c, 'FORBIDDEN', 403)
    if (
      !account ||
      account.mustChangePassword ||
      !companyId ||
      !z.uuid().safeParse(companyId).success ||
      (level === 'branch' && !z.uuid().safeParse(branchId).success)
    )
      return denied()
    const bound = account.workspace
    if (bound && (companyId !== bound.companyId || branchId !== bound.branchId)) return denied()
    const db = c.var.db
    const [member] = await db
      .select({ id: members.id })
      .from(members)
      .innerJoin(companies, eq(companies.id, members.companyId))
      .where(
        and(
          eq(members.userId, account.user.id),
          eq(members.companyId, companyId),
          eq(members.status, 'ACTIVE'),
          eq(companies.status, 'ACTIVE'),
        ),
      )
    if (!member || (bound && member.id !== bound.membershipId)) return denied()
    const [policy] = await db
      .select({
        status: sql<string>`status`,
        warning: sql<boolean>`ends<=now()+${warningDays} * interval '24 hours'`,
      })
      .from(sql`${effectiveSubscriptions} policy`)
      .where(sql`company_id=${companyId} and (not paused or cancelled)`)
    if (!policy || ['SUSPENDED', 'PENDING'].includes(policy.status)) return denied()
    const readOnly = ['EXPIRED', 'CANCELLED'].includes(policy.status)
    const mode = operation ?? (['GET', 'HEAD'].includes(c.req.method) ? 'read' : 'write')
    if (readOnly && mode === 'write') return denied()
    c.header('X-Subscription-Status', policy.status)
    if (readOnly) c.header('X-Subscription-Access', 'read-only')
    else if (policy.warning)
      c.header('X-Subscription-Warning', policy.status === 'GRACE' ? 'grace' : 'renewal-due')
    if (branchId) {
      const [assignment] = await db
        .select({ id: branches.id })
        .from(assignments)
        .innerJoin(
          branches,
          and(eq(branches.id, assignments.branchId), eq(branches.companyId, assignments.companyId)),
        )
        .where(
          and(
            eq(assignments.companyId, companyId),
            eq(assignments.membershipId, member.id),
            eq(assignments.branchId, branchId),
            eq(assignments.status, 'ACTIVE'),
            eq(branches.status, 'ACTIVE'),
          ),
        )
      if (!assignment) return denied()
    }
    if (requirement || bound) {
      const read = (source: typeof membershipRoles | typeof branchRoles) =>
        db
          .select({ role: roles.key, permission: rights.permissionKey })
          .from(source)
          .innerJoin(roles, and(eq(roles.companyId, source.companyId), eq(roles.id, source.roleId)))
          .leftJoin(rights, and(eq(rights.companyId, roles.companyId), eq(rights.roleId, roles.id)))
          .where(
            and(
              eq(source.companyId, companyId),
              eq(source.membershipId, member.id),
              'branchId' in source
                ? and(eq(source.branchId, branchId!), notInArray(roles.key, [...companyLevelRoles]))
                : inArray(roles.key, [...companyLevelRoles]),
            ),
          )
      const grants = await read(membershipRoles)
      if (branchId) grants.push(...(await read(branchRoles)))
      const permissions = await resolvePolicy(db, companyId, member.id, grants)
      if (
        !permissions ||
        (requirement &&
          ('permission' in requirement
            ? !permissions.includes(requirement.permission)
            : !hasGrant(grants, requirement)))
      )
        return denied()
    }
    c.set('tenant', { companyId, membershipId: member.id, branchId })
    await next()
  })
