import { and, eq, sql } from 'drizzle-orm'
import { memberAccess, rolePermissions } from '@saree/db-postgres'
import { administrative, effectivePermissions } from '@saree/permissions'
import type { DB } from './store'

// Hosted databases can remain at 0011 until the separate rollout is approved.
export async function installed(db: DB) {
  const [row] = await db
    .select({ ok: sql<boolean>`to_regclass('member_access') is not null` })
    .from(sql`(select 1) t`)
  return row?.ok
}
export async function resolvePolicy(
  db: DB,
  companyId: string,
  membershipId: string,
  grants: { role: string; permission: string | null }[],
  deviceId?: string,
) {
  // Branch assignments cannot delegate company administration.
  const base = grants.flatMap((g) =>
    g.permission &&
    (!administrative(g.permission) || g.role === 'COMPANY_ADMIN' || g.role === 'COMPANY_OWNER')
      ? [g.permission]
      : [],
  )
  if (grants.some((g) => g.role === 'COMPANY_OWNER') || !(await installed(db)))
    return [...new Set(base)]
  const [p] = await db
    .select()
    .from(memberAccess)
    .where(and(eq(memberAccess.companyId, companyId), eq(memberAccess.membershipId, membershipId)))
  if (p?.devices.length && (!deviceId || !p.devices.includes(deviceId))) return
  if (p?.templateId) {
    const keys = await db
      .select()
      .from(rolePermissions)
      .where(
        and(eq(rolePermissions.companyId, companyId), eq(rolePermissions.roleId, p.templateId)),
      )
    base.push(...keys.map((k) => k.permissionKey))
  }
  return effectivePermissions(
    base,
    p?.allowed ?? [],
    p?.denied ?? [],
    grants.some((g) => g.role === 'COMPANY_ADMIN'),
  )
}
