import { resolvePolicy } from './policy'
import { sql } from 'drizzle-orm'
import { userAccess } from '@saree/api-contracts/devices'
import type { Account, Scope, DB } from './store'

// Resolve company membership even for an owner whose email is valid in another tenant.
// Branch permissions are always projected for the authenticated operating branch only.
export async function companyAccess(
  db: DB,
  site: Scope & { readOnly: boolean },
  account: Account,
  deviceId?: string,
  companyOnly = false,
) {
  if (account.platform) return
  const { companyId, branchId } = site
  const userId = account.user.id
  const [member] = await db
    .select({
      membershipId: sql<string>`m.id`,
      owner: sql<boolean>`exists(select 1 from membership_roles mr join roles r on r.id=mr.role_id and r.company_id=mr.company_id where mr.company_id=m.company_id and mr.membership_id=m.id and r.key='COMPANY_OWNER')`,
    })
    .from(sql`company_memberships m`)
    .where(
      sql`m.company_id=${companyId} and m.user_id=${userId} and m.status='ACTIVE' and m.banned_at is null and not exists(select 1 from platform_user_roles where user_id=m.user_id)`,
    )
  if (!member || member.owner !== !account.workspace) return
  const { membershipId, owner } = member
  if (
    account.workspace &&
    (account.workspace.membershipId !== membershipId ||
      account.workspace.companyId !== companyId ||
      account.workspace.branchId !== branchId)
  )
    return
  const branches = await db
    .select({ id: sql<string>`b.id`, name: sql<string>`b.name` })
    .from(sql`branches b`)
    .where(
      sql`b.company_id=${companyId} and b.status='ACTIVE' and (${owner} or exists(select 1 from branch_memberships bm where bm.company_id=b.company_id and bm.branch_id=b.id and bm.membership_id=${membershipId} and bm.status='ACTIVE'))`,
    )
    .orderBy(sql`b.name,b.id`)
  if (!branches.some((b) => b.id === branchId)) return
  const grants = await db
    .select({ role: sql<string>`r.key`, permission: sql<string | null>`rp.permission_key` })
    .from(
      sql`roles r left join role_permissions rp on rp.role_id=r.id and rp.company_id=r.company_id`,
    ).where(sql`r.company_id=${companyId} and (
 (r.key in ('COMPANY_OWNER','COMPANY_ADMIN') and exists(select 1 from membership_roles mr where mr.company_id=r.company_id and mr.role_id=r.id and mr.membership_id=${membershipId}))
 or (not ${companyOnly} and r.key not in ('COMPANY_OWNER','COMPANY_ADMIN') and exists(select 1 from branch_roles br where br.company_id=r.company_id and br.role_id=r.id and br.membership_id=${membershipId} and br.branch_id=${branchId})))`)
  const roles = [...new Set(grants.map((g) => g.role))].sort()
  const permissions = await resolvePolicy(db, companyId, membershipId, grants, deviceId)
  if (!permissions) return
  return userAccess.parse({
    userId,
    membershipId,
    companyId,
    branchId,
    branches,
    name: account.user.fullName,
    readOnly: site.readOnly,
    roles: roles.length ? roles : ['EMPLOYEE'],
    permissions: permissions.sort(),
  })
}
