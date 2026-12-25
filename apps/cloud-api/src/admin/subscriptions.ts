import { and, eq, sql } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { terms, type Command } from '@saree/api-contracts/admin'
import { Conflict, requireRow, type Tx, event } from './core'
import { usage, checkLimits } from './capacity'
type Assignment = Extract<Command, { action: 'company.create' | 'subscription.assign' }>
type Transition = Extract<
  Command,
  {
    action:
      'subscription.status' | 'subscription.extend' | 'subscription.renew' | 'subscription.change'
  }
>
type Agreement = typeof s.subscriptions.$inferSelect
const day = 86400000
const cleared = { nextPlanId: null, nextPlanVersion: null, nextEnds: null, nextTerms: null }
async function clock(db: Tx) {
  const [row] = await db
    .select({
      instant: sql<number>`floor(extract(epoch from statement_timestamp())*1000)::float8`,
      grace: s.graceDays,
    })
    .from(sql`(select 1) clock`)
  return { now: new Date(row!.instant), grace: Number(row!.grace) * day }
}
async function current(db: Tx, companyId: string) {
  return (
    await db
      .select()
      .from(s.subscriptions)
      .where(eq(s.subscriptions.companyId, companyId))
      .for('update')
  )[0]
}
async function planFor(db: Tx, id: string) {
  const [plan] = await db.select().from(s.plans).where(eq(s.plans.id, id)).for('share')
  if (plan?.status !== 'PUBLISHED') throw new Conflict()
  return plan
}
async function save(
  db: Tx,
  sub: Agreement,
  actor: string,
  action: string,
  meta: Record<string, unknown> = {},
) {
  const { id, companyId, ...values } = sub
  const [row] = await db
    .update(s.subscriptions)
    .set({ ...values, revision: sub.revision + 1, updatedAt: sql`now()` })
    .where(
      and(
        eq(s.subscriptions.id, id),
        eq(s.subscriptions.companyId, companyId),
        eq(s.subscriptions.revision, sub.revision),
      ),
    )
    .returning()
  if (!row) throw new Conflict()
  await db.insert(s.history).values({ companyId, snapshot: { ...row, actor, action, ...meta } })
}
// Reads project cutover immediately. Persist the same decision under the company lock
// before a later mutation can change the usage that determined the outcome.
export async function settle(db: Tx, companyId: string, actor: string) {
  const sub = await current(db, companyId)
  if (!sub?.nextPlanId || !sub.nextEnds || !sub.ends) return
  const [projection] = await db
    .select({
      due: sql<boolean>`statement_timestamp()>=${sub.ends.toISOString()}::timestamptz`,
      plan: sql<string>`plan_id`,
    })
    .from(sql`${s.effectiveSubscriptions} effective`)
    .where(sql`company_id=${companyId}`)
  if (!projection?.due) return
  const applied = projection.plan === sub.nextPlanId
  const action = applied ? 'subscription.downgrade.applied' : 'subscription.downgrade.blocked'
  if (applied)
    Object.assign(sub, {
      starts: sub.ends,
      ends: sub.nextEnds,
      planId: sub.nextPlanId,
      planVersion: sub.nextPlanVersion ?? 1,
      terms: sub.nextTerms,
      status: 'ACTIVE',
    })
  await save(db, { ...sub, ...cleared }, actor, action, { targetPlan: sub.nextPlanId })
  await event(db, action, actor, sub.id, applied ? 'success' : 'failure', companyId)
}
export async function assign(db: Tx, companyId: string, x: Assignment, actor: string) {
  const old = await current(db, companyId)
  const { now } = await clock(db)
  const cancelled =
    old && (old.status === 'CANCELLED' || (old.cancelAtEnd && old.ends && old.ends <= now))
  const usedTrial = old && (old.trialUsed || old.status === 'TRIAL')
  if (old && !cancelled && (old.status !== 'TRIAL' || old.suspended || old.cancelAtEnd))
    throw new Conflict()
  const plan = await planFor(db, x.planId)
  const trial = x.status === 'TRIAL'
  if (trial && (usedTrial || !!x.manualTrial === !!x.pendingTrial || x.starts || x.ends))
    throw new Conflict()
  if (!trial && (!x.starts || !x.ends || x.manualTrial || x.pendingTrial)) throw new Conflict()
  const starts = trial ? now : new Date(x.starts!)
  const ends = trial
    ? new Date(+starts + terms.parse(plan.terms).trialDays * day)
    : new Date(x.ends!)
  if (!Number.isFinite(+ends) || ends <= starts || ends <= now) throw new Conflict()
  checkLimits(
    plan.terms,
    x.action === 'company.create'
      ? { branches: 1, members: 1, devices: 0 }
      : await usage(db, companyId),
  )
  const values = {
    companyId,
    status: x.status,
    planId: plan.id,
    planVersion: plan.version,
    terms: plan.terms,
    starts: x.pendingTrial ? null : starts,
    ends: x.pendingTrial ? null : ends,
    trialUsed: !!usedTrial || (trial && !x.pendingTrial),
    suspended: false,
    cancelAtEnd: false,
    ...cleared,
  }
  if (old) return save(db, { ...old, ...values }, actor, 'subscription.assign', { plan: plan.name })
  const [sub] = await db.insert(s.subscriptions).values(values).returning()
  await db.insert(s.history).values({
    companyId,
    snapshot: { ...sub, actor, action: 'subscription.assign', plan: plan.name },
  })
}
export async function transition(db: Tx, x: Transition, actor: string) {
  const sub = requireRow(await current(db, x.companyId))
  const { now, grace } = await clock(db)
  if (!sub.starts || !sub.ends) throw new Conflict()
  const paid = sub.status === 'ACTIVE'
  const cutoff = +sub.ends + (paid ? grace : 0)
  if (
    sub.revision !== x.revision ||
    sub.status === 'CANCELLED' ||
    (sub.cancelAtEnd && sub.ends <= now)
  )
    throw new Conflict()
  let meta: Record<string, unknown> = {}
  switch (x.action) {
    case 'subscription.status':
      meta = { reason: x.reason, operation: x.status }
      if (x.status === 'SUSPENDED') {
        if (sub.suspended) throw new Conflict()
        sub.suspended = true
        await db
          .update(s.sessions)
          .set({ revokedAt: now })
          .where(eq(s.sessions.companyId, x.companyId))
      } else if (x.status === 'RESUME') {
        const [company] = await db.select().from(s.companies).where(eq(s.companies.id, x.companyId))
        if (!sub.suspended || company?.status !== 'ACTIVE' || now < sub.starts || +now >= cutoff)
          throw new Conflict()
        sub.suspended = false
      } else {
        if (sub.cancelAtEnd) throw new Conflict()
        sub.cancelAtEnd = true
        Object.assign(sub, cleared)
      }
      break
    case 'subscription.extend': {
      const ends = new Date(x.ends)
      if (paid || sub.status !== 'TRIAL' || sub.cancelAtEnd || ends <= sub.ends || ends <= now)
        throw new Conflict()
      sub.ends = ends
      meta = { reason: x.reason }
      break
    }
    case 'subscription.renew': {
      if (!paid || sub.cancelAtEnd || sub.nextPlanId) throw new Conflict()
      const late = +now >= cutoff
      const effective = late && x.starts ? new Date(x.starts) : sub.ends
      const ends = new Date(x.ends)
      if (
        (late && (!x.starts || +effective < cutoff)) ||
        (!late && x.starts && Date.parse(x.starts) !== +sub.ends) ||
        ends <= effective ||
        ends <= now
      )
        throw new Conflict()
      if (late) sub.starts = effective
      sub.ends = ends
      meta = { effectiveFrom: effective }
      break
    }
    case 'subscription.change': {
      if (
        !paid ||
        sub.cancelAtEnd ||
        sub.nextPlanId ||
        sub.planId === x.planId ||
        now < sub.starts ||
        now >= sub.ends
      )
        throw new Conflict()
      const plan = await planFor(db, x.planId)
      checkLimits(plan.terms, await usage(db, x.companyId))
      if (x.direction === 'DOWNGRADE') {
        if (!x.ends || new Date(x.ends) <= sub.ends) throw new Conflict()
        Object.assign(sub, {
          nextPlanId: plan.id,
          nextPlanVersion: plan.version,
          nextTerms: plan.terms,
          nextEnds: new Date(x.ends),
        })
      } else {
        if (!x.reason && !x.paymentId) throw new Conflict()
        if (x.paymentId) {
          const [payment] = await db
            .select()
            .from(s.payments)
            .where(
              and(
                eq(s.payments.companyId, x.companyId),
                eq(s.payments.subscriptionId, sub.id),
                eq(s.payments.id, x.paymentId),
              ),
            )
          if (
            !payment ||
            payment.paid > now ||
            payment.currency !== terms.parse(plan.terms).currency
          )
            throw new Conflict()
          const [used] = await db
            .select({ id: s.history.id })
            .from(s.history)
            .where(
              and(eq(s.history.companyId, x.companyId), sql`snapshot->>'paymentId'=${x.paymentId}`),
            )
            .limit(1)
          if (used) throw new Conflict()
        }
        Object.assign(sub, { planId: plan.id, planVersion: plan.version, terms: plan.terms })
      }
      meta = { direction: x.direction, plan: plan.name, reason: x.reason, paymentId: x.paymentId }
      break
    }
  }
  await save(db, sub, actor, x.action, meta)
}

// Invoked only inside a successful desktop registration transaction.
export async function activateTrial(db: Tx, companyId: string, deviceId: string) {
  const sub = requireRow(await current(db, companyId))
  if (sub.status !== 'TRIAL' || sub.starts || sub.ends || sub.suspended || sub.trialUsed)
    throw new Conflict()
  const { now } = await clock(db)
  const ends = new Date(+now + terms.parse(sub.terms).trialDays * day)
  if (!Number.isFinite(+ends) || ends <= now) throw new Conflict()
  await save(
    db,
    { ...sub, starts: now, ends, trialUsed: true },
    deviceId,
    'subscription.trial.started',
    { actorType: 'device' },
  )
  await event(db, 'subscription.trial.started', undefined, deviceId, 'success', companyId)
}
