import { and, eq, isNull, sql } from 'drizzle-orm'
import {
  sessions as s,
  users,
  employees,
  randomSecret,
  digest,
  type PasswordDerivation,
  hashPassword,
} from '@saree/db-postgres'
import { tokensSchema } from '@saree/validation'
import { active, audit, publicSession, type Principal, type Account, type DB } from './store'
export async function issue(
  db: DB,
  account: Account,
  previous?: { hash: string; id: string },
  device?: string,
) {
  const now = new Date()
  const accessToken = randomSecret(),
    refreshToken = randomSecret()
  const data = {
    accessHash: await digest((device ?? '') + accessToken),
    tokenHash: await digest((device ?? '') + refreshToken),
    lastUsedAt: now,
    accessExpiresAt: new Date(now.getTime() + 900000),
  }
  const workspace = account.workspace
  const [session] = previous
    ? await db
        .update(s)
        .set(data)
        .where(and(eq(s.id, previous.id), active(previous.hash, true)))
        .returning()
    : await db
        .insert(s)
        .values({
          ...data,
          id: crypto.randomUUID(),
          device: device ?? null,
          createdAt: now,
          expiresAt: new Date(now.getTime() + 7 * 86400000),
          userId: account.user.id,
          credentialVersion: account.version,
          companyId: workspace?.companyId ?? null,
          branchId: workspace?.branchId ?? null,
          membershipId: workspace?.membershipId ?? null,
        })
        .returning()
  if (!session) return
  if (!previous)
    await db
      .update(users)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(eq(users.id, account.user.id))
  await audit(db, previous ? 'refresh' : 'login', account)
  return tokensSchema.parse({
    ...publicSession({ session, account }),
    accessToken,
    refreshToken,
    accessExpiresAt: new Date(
      Math.min(data.accessExpiresAt.getTime(), session.expiresAt.getTime()),
    ).toISOString(),
  })
}
export async function changePassword(
  db: DB,
  { account, session }: Principal,
  password: string,
  derive?: PasswordDerivation,
) {
  const hash = await hashPassword(password, undefined, derive)
  const membership = account.workspace?.membershipId
  const stillActive = sql`exists(select 1 from ${s} where ${s.id}=${session.id} and ${active(session.accessHash!)})`
  const changed = membership
    ? await db
        .update(employees)
        .set({ passwordHash: hash, mustChange: false, version: account.version + 1 })
        .where(
          and(
            eq(employees.companyId, account.workspace!.companyId),
            eq(employees.membershipId, membership),
            eq(employees.version, account.version),
            stillActive,
          ),
        )
        .returning({ id: employees.membershipId })
    : await db
        .update(users)
        .set({
          passwordHash: hash,
          mustChange: false,
          version: account.version + 1,
          updatedAt: new Date(),
        })
        .where(and(eq(users.id, account.user.id), eq(users.version, account.version), stillActive))
        .returning({ id: users.id })
  if (!changed.length) return false
  // The version change immediately invalidates even a concurrent session insert.
  await db
    .update(s)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(s.userId, account.user.id),
        membership ? eq(s.membershipId, membership) : isNull(s.membershipId),
        eq(s.credentialVersion, account.version),
        isNull(s.revokedAt),
      ),
    )
  await audit(db, 'password_changed', account)
  return true
}
