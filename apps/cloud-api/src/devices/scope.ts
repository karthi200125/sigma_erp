import { graceDays } from '@saree/db-postgres'
import { and, eq, sql, isNull } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { terms } from '@saree/api-contracts/admin'
import { deviceManagers } from '@saree/permissions'
import { Conflict, requireRow, type Tx } from '../admin/core'
import type { Principal } from '../auth/store'

export type Scope = { companyId: string; branchId: string }
export function scoped(
  table: typeof s.devices | typeof s.activationCodes | typeof s.authEvents,
  scope: Scope,
) {
  return and(eq(table.companyId, scope.companyId), eq(table.branchId, scope.branchId))
}

export async function lock(db: Tx, scope: Scope) {
  const [company] = await db
    .select()
    .from(s.companies)
    .where(eq(s.companies.id, scope.companyId))
    .for('update')
  const [branch] = await db
    .select()
    .from(s.branches)
    .where(and(eq(s.branches.companyId, scope.companyId), eq(s.branches.id, scope.branchId)))
    .for('update')
  if (!company || !branch) throw new Conflict()
  return { company, branch }
}

export async function agreement(db: Tx, companyId: string) {
  const [row] = await db
    .select({
      id: sql<string>`id`,
      planId: sql<string>`plan_id`,
      planVersion: sql<number>`plan_version`,
      serverTime:
        sql<number>`floor(extract(epoch from statement_timestamp())*1000)::bigint`.mapWith(Number),
      authorizedUntil:
        sql<number>`floor(extract(epoch from (ends+case when kind='ACTIVE' and not cancel_at_end and (next_plan_id is null or status='GRACE') then ${graceDays} * interval '24 hours' else interval '0 hours' end))*1000)::bigint`.mapWith(
          Number,
        ),
      offlineDays:
        sql<number>`coalesce((select (value->>'offlineDays')::int from platform_settings where key='general'),7)`.mapWith(
          Number,
        ),
      status: sql<string>`status`,
      kind: sql<string>`kind`,
      ends: sql<string | null>`to_char(ends at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
      terms: sql<unknown>`terms`,
    })
    .from(sql`${s.effectiveSubscriptions} effective`)
    .where(sql`company_id=${companyId}`)
  const sub = requireRow(row)
  return { ...sub, terms: terms.parse(sub.terms) }
}

export async function customerManager(db: Tx, p: Principal, scope: Scope) {
  const { workspace, user } = p.account
  if (
    p.account.platform ||
    p.account.mustChangePassword ||
    (workspace &&
      (workspace.companyId !== scope.companyId || workspace.branchId !== scope.branchId))
  )
    return false
  const { companyId, branchId } = scope
  const m = s.companyMemberships,
    b = s.branchMemberships,
    g = s.membershipRoles,
    r = s.roles
  const grants = await db
    .select({ key: r.key, id: m.id })
    .from(m)
    .innerJoin(b, and(eq(b.companyId, m.companyId), eq(b.membershipId, m.id)))
    .innerJoin(g, and(eq(g.companyId, m.companyId), eq(g.membershipId, m.id)))
    .innerJoin(r, and(eq(r.companyId, m.companyId), eq(r.id, g.roleId)))
    .where(
      and(
        eq(m.userId, user.id),
        eq(m.companyId, companyId),
        eq(b.branchId, branchId),
        eq(b.status, 'ACTIVE'),
        eq(m.status, 'ACTIVE'),
      ),
    )
  return grants.some((grant) =>
    workspace
      ? workspace.membershipId === grant.id &&
        deviceManagers.desktop.some((role) => role === grant.key)
      : grant.key === deviceManagers.portal,
  )
}

export async function server(db: Tx, scope: Scope, usableOnly = false) {
  const [row] = await db
    .select({ id: s.devices.id })
    .from(s.devices)
    .where(
      and(
        scoped(s.devices, scope),
        eq(s.devices.kind, 'SERVER'),
        isNull(s.devices.revokedAt),
        usableOnly ? isNull(s.devices.blockedAt) : undefined,
      ),
    )
  return row?.id ?? null
}

export async function record(
  db: Tx,
  scope: Scope | undefined,
  event: string,
  target?: string,
  userId?: string,
  reason?: string,
  requestId?: string,
  failed = false,
) {
  await db.insert(s.authEvents).values({
    id: requestId ?? crypto.randomUUID(),
    companyId: scope?.companyId ?? null,
    branchId: scope?.branchId ?? null,
    event: 'device.' + event,
    target: target ?? null,
    userId: userId ?? null,
    reason: reason ?? null,
    outcome: failed ? 'failure' : 'success',
    createdAt: sql`clock_timestamp()`,
  })
}
