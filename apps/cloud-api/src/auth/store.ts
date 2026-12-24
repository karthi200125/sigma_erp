import { and, eq, gt, isNull, sql, type SQL } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import {
  users as u,
  customerAccess,
  employees as e,
  companyMemberships as m,
  branchMemberships as bm,
  companies as c,
  branches as b,
  platformUserRoles as pr,
  membershipRoles as mr,
  roles as r,
  loginLimits as limits,
  authEvents,
  sessions as s,
} from '@saree/db-postgres'
import type { AuthSession } from '@saree/validation'
export type DB = Pick<PgDatabase<PgQueryResultHKT>, 'select' | 'insert' | 'update'>
export type Scope = { companyId: string; branchId: string }
const profile = { id: u.id, fullName: u.fullName, status: u.status, profileImage: u.profileImage }
export async function identity(
  db: DB,
  lookup:
    | { email: string }
    | { userId: string }
    | (Scope & ({ username: string } | { membershipId: string; userId: string })),
) {
  if ('companyId' in lookup) {
    const { companyId, branchId } = lookup
    const [row] = await db
      .select({
        platform: sql<boolean>`false`,
        user: { ...profile, username: e.username },
        version: e.version,
        hash: e.passwordHash,
        mustChangePassword: e.mustChange,
        membershipId: m.id,
      })
      .from(e)
      .innerJoin(m, and(eq(m.id, e.membershipId), eq(m.companyId, e.companyId)))
      .innerJoin(u, eq(u.id, m.userId))
      .innerJoin(c, eq(c.id, m.companyId))
      .innerJoin(bm, and(eq(bm.companyId, m.companyId), eq(bm.membershipId, m.id)))
      .innerJoin(b, and(eq(b.id, bm.branchId), eq(b.companyId, m.companyId)))
      .where(
        and(
          eq(m.companyId, companyId),
          eq(b.id, branchId),
          eq(u.status, 'ACTIVE'),
          eq(c.status, 'ACTIVE'),
          customerAccess(sql`${c.id}`),
          eq(b.status, 'ACTIVE'),
          eq(m.status, 'ACTIVE'),
          eq(bm.status, 'ACTIVE'),
          'username' in lookup
            ? eq(e.username, lookup.username)
            : and(eq(m.id, lookup.membershipId), eq(u.id, lookup.userId)),
        ),
      )
      .limit(1)
    if (!row) return
    return {
      ...row,
      workspace: { companyId, branchId, userId: row.user.id, membershipId: row.membershipId },
    }
  }
  const [row] = await db
    .select({
      platform: sql<boolean>`exists(select 1 from platform_user_roles p where p.user_id=users.id)`,
      user: { ...profile, username: u.username },
      version: u.version,
      hash: u.passwordHash,
      mustChangePassword: u.mustChange,
    })
    .from(u)
    .where(
      and(
        eq(u.status, 'ACTIVE'),
        'email' in lookup ? eq(u.email, lookup.email) : eq(u.id, lookup.userId),
        sql`(exists(select 1 from ${pr} where ${pr.userId}=${u.id} and ${pr.roleKey}='SUPER_ADMIN') or exists(select 1 from ${m} join ${c} on ${c.id}=${m.companyId} join ${mr} on ${mr.companyId}=${m.companyId} and ${mr.membershipId}=${m.id} join ${r} on ${r.companyId}=${m.companyId} and ${r.id}=${mr.roleId} where ${m.userId}=${u.id} and ${m.status}='ACTIVE' and ${c.status}='ACTIVE' and ${customerAccess(sql`${c.id}`)} and ${r.key}='COMPANY_OWNER'))`,
      ),
    )
    .limit(1)
  if (row?.hash) return { ...row, workspace: null }
}
export type Account = NonNullable<Awaited<ReturnType<typeof identity>>>
export function audit(db: DB, event: string, account?: Account) {
  return db.insert(authEvents).values({
    id: crypto.randomUUID(),
    event,
    outcome: /^(invalid|rate_limited)/.test(event) ? 'failure' : 'success',
    userId: account?.user.id ?? null,
    companyId: account?.workspace?.companyId ?? null,
    branchId: account?.workspace?.branchId ?? null,
    createdAt: new Date(),
  })
}
export async function throttle(db: DB, key: string, max: number) {
  const expired = sql`${limits.resetAt}<=now()`
  const [row] = await db
    .insert(limits)
    .values({ key, attempts: 1, resetAt: sql`now()+interval '5 minutes'` })
    .onConflictDoUpdate({
      target: limits.key,
      set: {
        attempts: sql`case when ${expired} then 1 else ${limits.attempts}+1 end`,
        resetAt: sql`case when ${expired} then now()+interval '5 minutes' else ${limits.resetAt} end`,
      },
    })
    .returning({ count: limits.attempts })
  return !!row && row.count <= max
}
export function active(hash: string, refresh = false): SQL {
  return and(
    isNull(s.revokedAt),
    gt(s.expiresAt, sql`now()`),
    refresh
      ? eq(s.tokenHash, hash)
      : and(eq(s.accessHash, hash), gt(s.accessExpiresAt, sql`now()`)),
  )!
}
export async function authenticate(
  db: DB,
  hash: string,
  workspace: Scope | undefined,
  refresh = false,
) {
  const [session] = await db.select().from(s).where(active(hash, refresh)).limit(1)
  if (!session) return
  const { companyId, branchId, membershipId, userId } = session
  if (
    companyId &&
    (!workspace || companyId !== workspace.companyId || branchId !== workspace.branchId)
  )
    return
  const account = await identity(
    db,
    companyId && branchId && membershipId
      ? { companyId, branchId, membershipId, userId }
      : { userId },
  )
  if (!account || account.version !== session.credentialVersion) return
  return { account, session }
}
export type Principal = NonNullable<Awaited<ReturnType<typeof authenticate>>>
export function publicSession({ account, session }: Principal): AuthSession {
  const { user, workspace, mustChangePassword } = account
  return { user, workspace, mustChangePassword, expiresAt: session.expiresAt.toISOString() }
}
