import { and, eq } from 'drizzle-orm'
import { authorizedBranch, branches, companyMemberships } from '@saree/db-sqlite'
import { authContextSchema, type AuthSession } from '@saree/validation'
import type { CompanyPermission } from '@saree/permissions'
import type { openStorage } from './storage'

// Only a future service-owned verifier may implement this port. No cloud token fallback.
export interface LocalSessionVerifier {
  resolve(localToken: string): Promise<AuthSession | null>
}
export async function allowLocalAction(
  db: ReturnType<typeof openStorage>['db'],
  verifier: LocalSessionVerifier,
  localToken: string,
  action: CompanyPermission,
) {
  const session = await verifier.resolve(localToken)
  if (
    !session ||
    session.mustChangePassword ||
    session.user.status !== 'ACTIVE' ||
    !(Date.parse(session.expiresAt) > Date.now())
  )
    return false
  const scope = authContextSchema.safeParse(session.workspace)
  if (!scope.success || scope.data.userId !== session.user.id) return false
  const { userId, companyId, membershipId } = scope.data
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
