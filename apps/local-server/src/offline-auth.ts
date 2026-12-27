import { verifyLicense, type OfflineBinding } from '@saree/api-contracts/devices'
import { and, eq } from 'drizzle-orm'
import { authorizedBranch, branches, companyMemberships } from '@saree/db-sqlite'
import { authContextSchema, type AuthSession } from '@saree/validation'
import type { CompanyPermission } from '@saree/permissions'
import type { openStorage } from './storage'

// Only a future service-owned verifier may implement this port. No cloud token fallback.
export interface LocalSessionVerifier {
  resolve(localToken: string): Promise<AuthSession | null>
}
// Supplied by service-owned storage and trusted time, never by the calling renderer.
export interface LocalOfflineAuthority {
  current(): Promise<{
    binding: OfflineBinding
    keys: Record<string, string>
    license: unknown
    now: number
  } | null>
}
export async function allowLocalAction(
  db: ReturnType<typeof openStorage>['db'],
  verifier: LocalSessionVerifier,
  localToken: string,
  action: CompanyPermission,
  authority: LocalOfflineAuthority,
) {
  const current = await authority.current()
  if (!current || current.binding.kind !== 'SERVER') return false
  const { keys, license, binding, now } = current
  const verified = await verifyLicense(license, keys, binding, now).catch(() => null)
  if (!verified) return false
  const session = await verifier.resolve(localToken)
  if (
    !session ||
    session.mustChangePassword ||
    session.user.status !== 'ACTIVE' ||
    !(Date.parse(session.expiresAt) > Math.max(now, Date.now()))
  )
    return false
  const scope = authContextSchema.safeParse(session.workspace)
  if (!scope.success || scope.data.userId !== session.user.id) return false
  const { userId, companyId, membershipId } = scope.data
  if (verified.companyId !== companyId || verified.branchId !== scope.data.branchId) return false
  return !!db
    .select({ id: branches.id })
    .from(branches)
    .innerJoin(
      companyMemberships,
      and(
        eq(companyMemberships.companyId, companyId),
        eq(companyMemberships.userId, userId),
        eq(companyMemberships.id, membershipId),
      ),
    )
    .where(and(eq(branches.deploymentMode, 'LOCAL'), authorizedBranch(userId, scope.data, action)))
    .get()
}
