import { and, eq, sql, count } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { terms } from '@saree/api-contracts/admin'
import { Conflict, type Tx } from './core'
import { slots } from '../devices/policy'
export const stamp = () => ({
  createdAt: new Date(),
  updatedAt: new Date(),
  status: 'ACTIVE' as const,
})
// Company commands hold the company row lock through commit, including invitations.
export async function usage(db: Tx, companyId: string) {
  const [b] = await db
    .select({ n: count(), active: sql<number>`count(*) filter(where status='ACTIVE')::int` })
    .from(s.branches)
    .where(and(eq(s.branches.companyId, companyId), eq(s.branches.archived, false)))
  // Provisioning creates the ACTIVE membership before issuing a setup link.
  // Counting memberships also counts those reservations without multiplying by branches.
  const [m] = await db
    .select({ n: count() })
    .from(s.companyMemberships)
    .where(
      and(eq(s.companyMemberships.companyId, companyId), eq(s.companyMemberships.status, 'ACTIVE')),
    )
  return {
    branches: b!.n,
    active: b!.active,
    members: m!.n,
    devices: (await slots(db, companyId, 'UNLIMITED')).used,
  }
}
export function checkLimits(
  raw: unknown,
  used: { branches: number; members: number; devices: number },
) {
  const plan = terms.parse(raw)
  if (
    (plan.maxDevices !== 'UNLIMITED' && used.devices > plan.maxDevices) ||
    (plan.maxBranches !== 'UNLIMITED' && used.branches > plan.maxBranches) ||
    (plan.maxEmployees !== 'UNLIMITED' && used.members > plan.maxEmployees)
  )
    throw new Conflict()
}
export async function capacity(db: Tx, companyId: string, kind: 'branches' | 'members') {
  const [sub] = await db
    .select({ terms: sql<unknown>`terms`, next: sql<unknown>`next_terms` })
    .from(sql`${s.effectiveSubscriptions} sub`)
    .where(sql`company_id=${companyId}`)
  if (!sub) throw new Conflict()
  const used = await usage(db, companyId)
  used[kind]++
  checkLimits(sub.terms, used)
}
