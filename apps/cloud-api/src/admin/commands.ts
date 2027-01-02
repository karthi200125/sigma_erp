import { configure } from '../sync-policy'
import { updatePlan } from './plans'
import { and, eq, gt, sql, isNull } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { terms, type Command } from '@saree/api-contracts/admin'
import { templates } from '@saree/permissions'
import type { Principal } from '../auth/store'
import { changePassword } from '../auth/sessions'
import { codes } from './mfa'
import { Conflict, isAdmin, requireRow, type Tx } from './core'
import { manageMember, invite } from './members'
export { redeem } from './members'
import { stamp, capacity, usage } from './capacity'
import { assign, transition, settle } from './subscriptions'
async function provision(
  db: Tx,
  actor: string,
  id: string,
  x: Extract<Command, { action: 'company.create' }>,
  derive?: s.PasswordDerivation,
) {
  await db.insert(s.companies).values({ id, ...x.company, ...stamp() })
  const [ready] = await db
    .select({ ok: sql<boolean>`to_regclass('company_settings') is not null` })
    .from(sql`(select 1) t`)
  if (ready?.ok) await db.insert(s.companySettings).values({ companyId: id })
  await assign(db, id, x, actor)
  const branchId = crypto.randomUUID()
  await db.insert(s.branches).values({ id: branchId, companyId: id, ...x.branch, ...stamp() })
  for (const template of templates) {
    const roleId = crypto.randomUUID()
    await db.insert(s.roles).values({ id: roleId, companyId: id, key: template.key })
    if (template.permissions.length)
      await db
        .insert(s.rolePermissions)
        .values(
          template.permissions
            .filter((k) => ready?.ok || !/^(profile|preferences)\./.test(k))
            .map((permissionKey) => ({ permissionKey, roleId, companyId: id })),
        )
  }
  return manageMember(
    db,
    {
      action: 'member.create',
      companyId: id,
      role: 'COMPANY_OWNER',
      ...x.owner,
      branches: [branchId],
    },
    undefined,
    derive,
  )
}
export async function execute(
  db: Tx,
  p: Principal,
  x: Command,
  requestId: string,
  derive?: s.PasswordDerivation,
) {
  const actor = p.account.user.id,
    now = new Date()
  if ('companyId' in x) {
    const [company] = await db
      .select()
      .from(s.companies)
      .where(eq(s.companies.id, x.companyId))
      .for('update')
    if (x.action === 'company.status' && !!company?.bannedAt !== (x.status === 'UNBAN'))
      throw new Conflict()
    if (!company || company.archived !== (x.action === 'company.status' && x.status === 'RESTORE'))
      throw new Conflict()
  }
  if ('companyId' in x) await settle(db, x.companyId, actor)
  switch (x.action) {
    case 'sync.configure':
    case 'sync.request':
      return configure(db, x, requestId)
    case 'company.create':
      return provision(db, actor, requestId, x, derive)
    case 'company.edit':
      requireRow(
        (
          await db
            .update(s.companies)
            .set({ ...x.company, updatedAt: now })
            .where(and(eq(s.companies.id, x.companyId), sql`xmin::text=${x.editToken}`))
            .returning({ id: s.companies.id })
        )[0],
      )
      break
    case 'company.status':
      if (x.status === 'ACTIVE' && !(await usage(db, x.companyId)).active) throw new Conflict()
      await db
        .update(s.companies)
        .set({
          status: x.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
          archived: x.status === 'ARCHIVED',
          suspended: ['SUSPENDED', 'BAN', 'UNBAN'].includes(x.status),
          bannedAt: x.status === 'BAN' ? now : null,
          updatedAt: now,
        })
        .where(eq(s.companies.id, x.companyId))
      if (x.status !== 'ACTIVE')
        await db.update(s.sessions).set({ revokedAt: now })
          .where(sql`${s.sessions.revokedAt} is null and (
            ${s.sessions.companyId}=${x.companyId} or
            (${s.sessions.companyId} is null and ${s.sessions.mfaAt} is null and exists(
              select 1 from company_memberships m
              join membership_roles mr on mr.membership_id=m.id and mr.company_id=m.company_id
              join roles r on r.id=mr.role_id and r.company_id=m.company_id
              where m.company_id=${x.companyId} and m.user_id=${s.sessions.userId} and m.status='ACTIVE' and r.key='COMPANY_OWNER'
            )))`)
      break
    case 'branch.save':
    case 'branch.status':
      await saveBranch(db, x, requestId)
      break
    case 'member.create':
    case 'member.edit':
    case 'member.access':
      return manageMember(db, x, requestId, derive)
    case 'plan.save':
    case 'plan.revise':
    case 'plan.duplicate':
    case 'plan.status':
      await updatePlan(db, x, requestId)
      break
    case 'subscription.assign':
      await assign(db, x.companyId, x, actor)
      break
    case 'subscription.status':
    case 'subscription.renew':
    case 'subscription.change':
    case 'subscription.extend':
      await transition(db, x, actor)
      break
    case 'payment.record': {
      const sub = requireRow(
        (
          await db.select().from(s.subscriptions).where(eq(s.subscriptions.companyId, x.companyId))
        )[0],
      )
      await db.insert(s.payments).values({
        id: requestId,
        companyId: x.companyId,
        subscriptionId: sub.id,
        currency: terms.parse(sub.terms).currency,
        amount: x.amount,
        paid: new Date(x.paid),
        method: x.method,
        reference: x.reference,
      })
      break
    }
    case 'settings.save':
      if (x.editToken === null)
        requireRow(
          (
            await db
              .insert(s.settings)
              .values({ key: 'general', value: x.value })
              .onConflictDoNothing()
              .returning()
          )[0],
        )
      else
        requireRow(
          (
            await db
              .update(s.settings)
              .set({ value: sql`${s.settings.value} || ${JSON.stringify(x.value)}::jsonb` })
              .where(and(eq(s.settings.key, 'general'), sql`xmin::text=${x.editToken}`))
              .returning()
          )[0],
        )
      break
    case 'platform.invite': {
      const id = requestId
      await db.insert(s.users).values({
        id,
        email: x.email,
        fullName: x.fullName,
        phone: x.phone,
        ...stamp(),
        status: 'INACTIVE',
      })
      await db.insert(s.platformUserRoles).values({ userId: id, roleKey: 'SUPER_ADMIN' })
      return invite(db, id, 'platform')
    }
    case 'platform.edit':
      if (!(await isAdmin(db, x.id))) throw new Conflict()
      requireRow(
        (
          await db
            .update(s.users)
            .set({ fullName: x.fullName, phone: x.phone, updatedAt: now })
            .where(and(eq(s.users.id, x.id), sql`xmin::text=${x.editToken}`))
            .returning({ id: s.users.id })
        )[0],
      )
      break
    case 'platform.access':
      await db.execute(sql`lock table platform_user_roles in share row exclusive mode`)
      if (actor === x.id || !(await isAdmin(db, x.id)) || !(await isAdmin(db, actor)))
        throw new Conflict()
      requireRow(
        (
          await db
            .select()
            .from(s.users)
            .where(and(eq(s.users.id, actor), eq(s.users.status, 'ACTIVE')))
        )[0],
      )
      if (x.operation !== 'REVOKE')
        requireRow(
          (
            await db
              .update(s.users)
              .set({ status: x.operation, updatedAt: now, version: sql`version+1` })
              .where(and(eq(s.users.id, x.id), sql`password_hash is not null`))
              .returning()
          )[0],
        )
      await db.update(s.sessions).set({ revokedAt: now }).where(eq(s.sessions.userId, x.id))
      break
    case 'session.revoke':
      requireRow(
        (
          await db
            .update(s.sessions)
            .set({ revokedAt: now })
            .where(
              and(
                eq(s.sessions.userId, actor),
                eq(s.sessions.id, x.id),
                isNull(s.sessions.revokedAt),
                gt(s.sessions.expiresAt, now),
              ),
            )
            .returning()
        )[0],
      )
      break
    case 'password.change':
      if (
        x.currentPassword === x.newPassword ||
        !(await s.verifyPassword(x.currentPassword, p.account.hash, derive))
      )
        return { invalidPassword: true }
      if (!(await changePassword(db, p, x.newPassword, derive))) throw new Conflict()
      break
    case 'recovery.replace': {
      const recovery = await codes()
      await db
        .update(s.factors)
        .set({ recovery: recovery.hashes })
        .where(eq(s.factors.userId, actor))
      return { codes: recovery.raw }
    }
  }
  return {}
}

export async function saveBranch(
  db: Tx,
  x: Extract<Command, { action: 'branch.save' | 'branch.status' }>,
  requestId: string,
) {
  const now = new Date()
  switch (x.action) {
    case 'branch.save': {
      if (!x.id) {
        await capacity(db, x.companyId, 'branches')
        await db
          .insert(s.branches)
          .values({ id: requestId, companyId: x.companyId, ...stamp(), ...x.branch })
      } else
        requireRow(
          (
            await db
              .update(s.branches)
              .set({ ...x.branch, updatedAt: now })
              .where(
                and(
                  eq(s.branches.companyId, x.companyId),
                  eq(s.branches.id, x.id),
                  eq(s.branches.archived, false),
                  sql`xmin::text=${x.editToken ?? ''}`,
                  eq(s.branches.deploymentMode, x.branch.deploymentMode),
                ),
              )
              .returning()
          )[0],
        )
      break
    }
    case 'branch.status': {
      const b = s.branches,
        where = and(eq(b.companyId, x.companyId), eq(b.id, x.id))
      const old = requireRow((await db.select().from(b).where(where))[0])
      if (old.archived !== (x.status === 'RESTORE')) throw new Conflict()
      if (old.archived) await capacity(db, x.companyId, 'branches')
      if (
        old.status === 'ACTIVE' &&
        x.status !== 'ACTIVE' &&
        (await usage(db, x.companyId)).active <= 1
      ) {
        const [company] = await db.select().from(s.companies).where(eq(s.companies.id, x.companyId))
        if (company?.status === 'ACTIVE') throw new Conflict()
      }
      requireRow(
        (
          await db
            .update(b)
            .set({
              archived: x.status === 'ARCHIVED',
              status: x.status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
              updatedAt: now,
            })
            .where(where)
            .returning()
        )[0],
      )
      if (x.status !== 'ACTIVE')
        await db
          .update(s.sessions)
          .set({ revokedAt: now })
          .where(and(eq(s.sessions.companyId, x.companyId), eq(s.sessions.branchId, x.id)))
      break
    }
  }
}
