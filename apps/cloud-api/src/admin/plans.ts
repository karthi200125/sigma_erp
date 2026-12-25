import { eq, sql, type SQL } from 'drizzle-orm'
import { plans, planVersions, effectiveSubscriptions } from '@saree/db-postgres'
import { terms, type Command } from '@saree/api-contracts/admin'
import { Conflict, requireRow, type Tx } from './core'

// Include legacy snapshots, completed assignments and scheduled terms. No historical
// snapshot is rewritten when the current subscription later moves to another plan.
function references(id: SQL) {
  return sql`select company_id from subscriptions where plan_id=${id} or next_plan_id=${id}
 union select company_id from subscription_history
 where snapshot->>'planId'=(${id})::text or snapshot->>'nextPlanId'=(${id})::text`
}
export const catalogue = sql`select p.id,p.name,p.status,p.terms,p.version,p.generation,
 p.created_at "createdAt",p.published_at "publishedAt",p.draft_terms "draftTerms",
 (select count(*)::int from (${references(sql`p.id`)}) used) "everAssigned",
 (select count(*)::int from ${effectiveSubscriptions} s where s.plan_id=p.id and s.status<>'CANCELLED') "customers",
 (select count(*)::int from ${effectiveSubscriptions} s where s.plan_id=p.id and s.plan_version=p.version and s.status<>'CANCELLED') "versionCustomers"
 from plans p`
export function previousVersions(id?: string) {
  if (!id) throw new Conflict()
  return sql`select v.id,v.version,v.terms,v.published_at "publishedAt",v.created_at "createdAt",
 (select count(*)::int from ${effectiveSubscriptions} s where s.plan_id=v.plan_id and s.plan_version=v.version and s.status<>'CANCELLED') "versionCustomers"
 from plan_versions v where v.plan_id=${id}`
}

type Action = Extract<Command, { action: `plan.${string}` }>
export async function updatePlan(db: Tx, x: Action, requestId: string) {
  if (x.action === 'plan.save' && !x.id) {
    await db.insert(plans).values({ id: requestId, name: x.name, terms: x.terms, status: 'DRAFT' })
    return
  }
  const id = requireRow(x.id)
  // Assignment takes FOR SHARE on the same logical plan. Check references in a
  // separate statement after obtaining the lock so a waiting writer sees commits.
  const plan = requireRow((await db.select().from(plans).where(eq(plans.id, id)).for('update'))[0])
  if (plan.generation !== x.generation) throw new Conflict()
  if (x.action === 'plan.duplicate') {
    await db
      .insert(plans)
      .values({ id: requestId, name: x.name, status: 'DRAFT', terms: plan.terms })
    return
  }
  const used = async () => {
    const [usage] = await db
      .select({ found: sql<boolean>`exists(${references(sql`${id}::uuid`)})` })
      .from(sql`(select 1) probe`)
    return usage!.found
  }
  const save = async (values: Partial<typeof plans.$inferInsert>) => {
    await db
      .update(plans)
      .set({ ...values, generation: plan.generation + 1 })
      .where(eq(plans.id, id))
  }
  if (x.action === 'plan.save' || x.action === 'plan.revise') {
    const next = { ...x.terms, modules: terms.parse(plan.terms).modules }
    if (x.action === 'plan.save') {
      if (plan.status !== 'DRAFT' || (await used())) throw new Conflict()
      return save({ name: x.name, terms: next })
    }
    if (plan.status !== 'PUBLISHED' || !(await used())) throw new Conflict()
    return save({ draftTerms: next })
  }
  switch (x.status) {
    case 'ARCHIVED':
      if (plan.status === 'ARCHIVED') throw new Conflict()
      return save({ status: 'ARCHIVED', archivedFrom: plan.status })
    case 'RESTORE':
      if (plan.status !== 'ARCHIVED') throw new Conflict()
      return save({
        status: (await used()) ? 'PUBLISHED' : (plan.archivedFrom ?? 'DRAFT'),
        archivedFrom: null,
      })
    case 'DRAFT':
      if (plan.status !== 'PUBLISHED' || plan.draftTerms || (await used())) throw new Conflict()
      return save({ status: 'DRAFT', publishedAt: null })
    case 'PUBLISHED':
      if (plan.status === 'DRAFT' && !(await used()))
        return save({ status: 'PUBLISHED', publishedAt: new Date() })
      if (plan.status !== 'PUBLISHED' || !plan.draftTerms) throw new Conflict()
      await db.insert(planVersions).values({
        planId: id,
        version: plan.version,
        terms: plan.terms,
        publishedAt: plan.publishedAt,
      })
      return save({
        version: plan.version + 1,
        terms: plan.draftTerms,
        draftTerms: null,
        publishedAt: new Date(),
      })
  }
}
