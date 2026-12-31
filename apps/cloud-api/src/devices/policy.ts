import { ready } from './setup'
import { and, count, eq, inArray, isNull } from 'drizzle-orm'
import { devices as d } from '@saree/db-postgres'
import { deviceUsage, type DeviceKind } from '@saree/api-contracts/devices'
import type { Tx } from '../admin/core'
import { type agreement, type lock, scoped, server } from './scope'

export const counted: DeviceKind[] = ['DESKTOP', 'MOBILE']
export async function slots(db: Tx, companyId: string, maximum: number | 'UNLIMITED') {
  const [row] = await db
    .select({ used: count() })
    .from(d)
    .where(and(eq(d.companyId, companyId), isNull(d.revokedAt), inArray(d.kind, counted)))
  const used = row!.used
  return deviceUsage.parse({
    used,
    maximum,
    available: maximum === 'UNLIMITED' ? maximum : Math.max(0, maximum - used),
  })
}
type Site = Awaited<ReturnType<typeof lock>>
type Subscription = Awaited<ReturnType<typeof agreement>>
export function active({ company, branch }: Site) {
  return (
    company.status === 'ACTIVE' &&
    !company.bannedAt &&
    !company.archived &&
    !company.suspended &&
    branch.status === 'ACTIVE' &&
    !branch.archived
  )
}
export function waiting(sub: Subscription) {
  return sub.status === 'PENDING' && sub.kind === 'TRIAL' && sub.ends === null
}
export async function eligibility(
  db: Tx,
  site: Site,
  sub: Subscription,
  kind: DeviceKind,
  replaces: string | null,
  requireReady = false,
  explain?: (reason: 'capacity' | 'serverConflict' | 'serverPending') => void,
) {
  if (
    !active(site) ||
    (!['ACTIVE', 'TRIAL', 'GRACE'].includes(sub.status) && !(waiting(sub) && kind !== 'MOBILE'))
  )
    return false
  if (kind === 'MOBILE' && !sub.terms.mobile) return false
  const scope = { companyId: site.company.id, branchId: site.branch.id }
  if (
    kind === 'SERVER' &&
    (site.branch.deploymentMode !== 'LOCAL' || (await server(db, scope)) !== replaces)
  ) {
    if (site.branch.deploymentMode === 'LOCAL') explain?.('serverConflict')
    return false
  }
  if (
    requireReady &&
    kind === 'DESKTOP' &&
    site.branch.deploymentMode === 'LOCAL' &&
    !(await ready(db, scope))
  ) {
    explain?.('serverPending')
    return false
  }
  if (replaces) {
    const [old] = await db
      .select({ id: d.id })
      .from(d)
      .where(
        and(
          scoped(d, scope),
          eq(d.kind, kind),
          eq(d.id, replaces),
          isNull(d.revokedAt),
          isNull(d.blockedAt),
        ),
      )
    if (!old) return false
  }
  const { available } = await slots(db, scope.companyId, sub.terms.maxDevices)
  if (!replaces && counted.includes(kind) && available === 0) {
    explain?.('capacity')
    return false
  }
  return true
}
