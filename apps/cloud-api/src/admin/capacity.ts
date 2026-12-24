import { eq, sql } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { terms } from '@saree/api-contracts/admin'
import { Conflict, type Tx } from './core'
export const stamp = () => ({
  createdAt: new Date(),
  updatedAt: new Date(),
  status: 'ACTIVE' as const,
})
// Only admit additions that fit even if every stored record counts. No automatic lifecycle changes.
export async function capacity(db: Tx, companyId: string, kind: 'branches' | 'members') {
  const [sub] = await db
    .select()
    .from(s.subscriptions)
    .where(eq(s.subscriptions.companyId, companyId))
  if (!sub) throw new Conflict()
  const plan = terms.parse(sub.terms)
  const table = kind === 'branches' ? s.branches : s.companyMemberships
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(table)
    .where(eq(table.companyId, companyId))
  if (!row || row.n >= (kind === 'branches' ? plan.maxBranches : plan.maxEmployees))
    throw new Conflict()
}
