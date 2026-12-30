import { and, eq, gt, desc } from 'drizzle-orm'
import { syncFeed as feed } from '@saree/db-postgres'
import { projection, type Projection } from '@saree/api-contracts/sync'
import { Conflict, type Tx } from './admin/core'
import { lock, type Scope } from './devices/scope'

const site = (s: Scope) => and(eq(feed.companyId, s.companyId), eq(feed.branchId, s.branchId))
// Trusted publishers only. Call in the same transaction as the authorized change.
// The adapter must allowlist the fields safe for this branch.
export async function publishProjection(
  db: Tx,
  s: Scope,
  key: string,
  revision: number,
  validate: (value: unknown) => Projection['payload'],
  input: unknown,
) {
  await lock(db, s)
  const [tail] = await db.select().from(feed).where(site(s)).orderBy(desc(feed.sequence)).limit(1)
  const [prior] = await db
    .select()
    .from(feed)
    .where(and(site(s), eq(feed.key, key)))
    .orderBy(desc(feed.sequence))
    .limit(1)
  if (revision !== (prior?.revision ?? 0) + 1) throw new Conflict()
  const sequence = (tail?.sequence ?? 0) + 1
  const body = projection.parse({
    companyId: s.companyId,
    branchId: s.branchId,
    key,
    revision,
    sequence,
    version: 1,
    payload: validate(input),
  })
  if (new TextEncoder().encode(JSON.stringify(body)).length > 1536) throw new Conflict()
  await db
    .insert(feed)
    .values({ companyId: s.companyId, branchId: s.branchId, key, revision, sequence, body })
}
export async function pull(db: Tx, s: Scope, cursor: number) {
  if (
    cursor &&
    !(
      await db
        .select({ n: feed.sequence })
        .from(feed)
        .where(and(site(s), eq(feed.sequence, cursor)))
    ).length
  )
    throw new Conflict()
  const rows = await db
    .select()
    .from(feed)
    .where(and(site(s), gt(feed.sequence, cursor)))
    .orderBy(feed.sequence)
    .limit(16)
  return rows.map((row) => {
    const change = projection.parse(row.body)
    if (
      change.companyId !== s.companyId ||
      change.branchId !== s.branchId ||
      change.sequence !== ++cursor
    )
      throw new Conflict()
    return change
  })
}
