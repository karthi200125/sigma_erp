import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import { Pool } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-serverless'
import { authEvents, platformUserRoles, companyMemberships } from '@saree/db-postgres'
import { eq, and } from 'drizzle-orm'
import type { Bindings } from '../resources'
export type Tx = Pick<
  PgDatabase<PgQueryResultHKT>,
  'select' | 'insert' | 'update' | 'delete' | 'execute'
>
export type Run = (env: Bindings, work: (db: Tx) => Promise<Response>) => Promise<Response>
export const transaction: Run = async (env, work) => {
  if (!env.DATABASE_URL) throw new Error('Database unavailable')
  const pool = new Pool({ connectionString: env.DATABASE_URL })
  try {
    return await drizzle(pool).transaction(work)
  } finally {
    await pool.end()
  }
}
export class Conflict extends Error {}
export function requireRow<T>(row: T | undefined): T {
  if (!row) throw new Conflict()
  return row
}
export async function isAdmin(db: Tx, id: string) {
  const roles = await db
    .select()
    .from(platformUserRoles)
    .where(and(eq(platformUserRoles.userId, id), eq(platformUserRoles.roleKey, 'SUPER_ADMIN')))
  return (
    !!roles.length &&
    !(
      await db
        .select({ id: companyMemberships.id })
        .from(companyMemberships)
        .where(eq(companyMemberships.userId, id))
        .limit(1)
    ).length
  )
}
export async function event(
  db: Tx,
  event: string,
  userId?: string,
  target?: string,
  outcome = 'success',
  companyId?: string,
  id: string = crypto.randomUUID(),
  reason?: string,
) {
  await db.insert(authEvents).values({
    id,
    event,
    userId: userId ?? null,
    target: target ?? null,
    reason: reason ?? null,
    companyId: companyId ?? null,
    outcome,
    createdAt: new Date(),
  })
}
