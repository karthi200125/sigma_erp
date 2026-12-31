import { and, eq, gt, inArray, sql } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import type { Command } from '@saree/api-contracts/admin'
import { Conflict, event, requireRow, type Tx } from './core'
import { stamp, capacity } from './capacity'
const m = s.companyMemberships,
  b = s.branchMemberships,
  u = s.users,
  i = s.invitations
export async function invite(
  db: Tx,
  userId: string,
  kind: 'owner' | 'staff' | 'platform',
  companyId?: string,
  membershipId?: string,
) {
  const token = s.randomSecret()
  if (membershipId) await db.delete(i).where(eq(i.membershipId, membershipId))
  await db.insert(i).values({ userId, companyId, membershipId, kind, hash: await s.digest(token) })
  return { token }
}
export async function redeem(
  db: Tx,
  x: { token: string; password: string },
  derive?: s.PasswordDerivation,
  ownerCompany?: string,
) {
  const [row] = await db
    .delete(i)
    .where(
      and(
        eq(i.hash, await s.digest(x.token)),
        gt(i.createdAt, sql`clock_timestamp()-interval '24 hours'`),
        ownerCompany ? and(eq(i.kind, 'owner'), eq(i.companyId, ownerCompany)) : undefined,
      ),
    )
    .returning()
  if (!row) return false
  const { userId, companyId, membershipId, kind } = row
  if (kind === 'owner' && (!companyId || !membershipId)) throw new Conflict()
  if (companyId && membershipId) {
    requireRow(
      (
        await db
          .select()
          .from(m)
          .innerJoin(s.companies, eq(s.companies.id, m.companyId))
          .where(
            and(
              eq(m.companyId, companyId),
              eq(m.id, membershipId),
              eq(m.userId, userId),
              eq(m.status, 'ACTIVE'),
              eq(s.companies.status, 'ACTIVE'),
              eq(s.companies.archived, false),
              eq(s.companies.suspended, false),
              sql`${s.companies.bannedAt} is null and ${m.bannedAt} is null`,
              kind === 'owner'
                ? sql`exists(select 1 from membership_roles mr join roles r on r.id=mr.role_id and r.company_id=mr.company_id where mr.company_id=${companyId} and mr.membership_id=${membershipId} and r.key='COMPANY_OWNER')`
                : undefined,
            ),
          )
          .for('update')
      )[0],
    )
  }
  const passwordHash = await s.hashPassword(x.password, undefined, derive)
  if (kind === 'staff') {
    requireRow(
      (
        await db
          .update(s.employees)
          .set({ passwordHash, mustChange: false, version: sql`version+1` })
          .where(
            and(eq(s.employees.companyId, companyId!), eq(s.employees.membershipId, membershipId!)),
          )
          .returning()
      )[0],
    )
  } else {
    requireRow(
      (
        await db
          .update(u)
          .set({
            passwordHash,
            mustChange: false,
            status: 'ACTIVE',
            version: sql`version+1`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(u.id, userId),
              kind === 'owner'
                ? sql`password_hash is null and status='ACTIVE' and (select count(*) from company_memberships where user_id=${userId})=1 and not exists(select 1 from platform_user_roles where user_id=${userId})`
                : sql`password_hash is null`,
            ),
          )
          .returning()
      )[0],
    )
  }
  await event(
    db,
    'setup.' + kind,
    userId,
    membershipId ?? userId,
    'success',
    companyId ?? undefined,
  )
  return true
}
type Input = Extract<Command, { action: 'member.create' | 'member.edit' | 'member.access' }>
export async function manageMember(
  db: Tx,
  x: Input,
  newId: string = crypto.randomUUID(),
  derive?: s.PasswordDerivation,
) {
  const { companyId } = x,
    now = new Date()
  const membershipId = 'id' in x ? x.id : newId
  const scoped = and(eq(m.id, membershipId), eq(m.companyId, companyId))
  const grants = and(
    eq(s.membershipRoles.companyId, companyId),
    eq(s.membershipRoles.membershipId, membershipId),
  )
  const assignments = and(eq(b.companyId, companyId), eq(b.membershipId, membershipId))
  let userId: string = crypto.randomUUID()
  if (x.action === 'member.create') {
    const owner = x.role === 'COMPANY_OWNER'
    if (owner ? !x.email || x.username : !x.username) throw new Conflict()
    await capacity(db, companyId, 'members')
    await db.insert(u).values({
      id: userId,
      fullName: x.fullName,
      email: x.email ?? null,
      phone: x.phone,
      ...stamp(),
    })
    await db.insert(m).values({ id: membershipId, companyId, userId, joinedAt: now, ...stamp() })
    if (!owner)
      await db.insert(s.employees).values({
        membershipId,
        companyId,
        username: x.username!,
        passwordHash: await s.hashPassword(s.randomSecret(), undefined, derive),
      })
  } else {
    const member = requireRow((await db.select().from(m).where(scoped).for('update'))[0])
    if (!!member.bannedAt !== (x.action === 'member.access' && x.operation === 'UNBAN'))
      throw new Conflict()
    userId = member.userId
    if (
      (await db.select().from(s.platformUserRoles).where(eq(s.platformUserRoles.userId, userId)))
        .length
    )
      throw new Conflict()
    const owner =
      (
        await db
          .select()
          .from(s.membershipRoles)
          .innerJoin(
            s.roles,
            and(eq(s.roles.id, s.membershipRoles.roleId), eq(s.roles.companyId, companyId)),
          )
          .where(and(grants, eq(s.roles.key, 'COMPANY_OWNER')))
      ).length > 0
    const shared = (await db.select().from(m).where(eq(m.userId, userId))).length > 1
    if (
      x.action === 'member.access' &&
      (x.operation === 'TRANSFER'
        ? !owner || member.status !== 'ACTIVE' || !x.successorId
        : !!x.successorId)
    )
      throw new Conflict()
    if (
      x.action === 'member.access' &&
      owner &&
      ['INACTIVE', 'REMOVE', 'BAN', 'TRANSFER'].includes(x.operation)
    ) {
      const other = await db
        .select({ id: m.id })
        .from(m)
        .innerJoin(u, eq(u.id, m.userId))
        .innerJoin(
          s.membershipRoles,
          and(
            eq(m.id, s.membershipRoles.membershipId),
            eq(m.companyId, s.membershipRoles.companyId),
          ),
        )
        .innerJoin(
          s.roles,
          and(eq(s.roles.id, s.membershipRoles.roleId), eq(s.roles.companyId, companyId)),
        )
        .where(
          and(
            eq(m.companyId, companyId),
            eq(s.roles.key, 'COMPANY_OWNER'),
            eq(u.status, 'ACTIVE'),
            eq(m.status, 'ACTIVE'),
            sql`${m.id} <>${membershipId} and ${u.passwordHash} is not null`,
          ),
        )
      if (
        !other.length ||
        (x.operation === 'TRANSFER' && !other.some((other) => other.id === x.successorId))
      )
        throw new Conflict()
    }
    await db
      .update(s.sessions)
      .set({ revokedAt: now })
      .where(
        and(
          eq(s.sessions.userId, userId),
          owner ? sql`membership_id is null` : eq(s.sessions.membershipId, membershipId),
        ),
      )
    if (x.action === 'member.access') {
      if (x.operation === 'ACTIVE' && member.status !== 'ACTIVE')
        await capacity(db, companyId, 'members')
      if (x.operation === 'REVOKE') return {}
      if (x.operation === 'TEMPORARY') {
        if (owner || shared || member.status !== 'ACTIVE') throw new Conflict()
        await db.delete(i).where(eq(i.membershipId, membershipId))
        const temporaryPassword = s.randomSecret()
        requireRow(
          (
            await db
              .update(s.employees)
              .set({
                passwordHash: await s.hashPassword(temporaryPassword, undefined, derive),
                mustChange: true,
                version: sql`version+1`,
              })
              .where(
                and(
                  eq(s.employees.companyId, companyId),
                  eq(s.employees.membershipId, membershipId),
                ),
              )
              .returning({ id: s.employees.membershipId })
          )[0],
        )
        return { temporaryPassword }
      }
      if (x.operation === 'RESET') {
        if ((shared && owner) || member.status !== 'ACTIVE') throw new Conflict()
        if (owner)
          await db
            .update(u)
            .set({ passwordHash: null, version: sql`version+1`, updatedAt: now })
            .where(eq(u.id, userId))
        else
          await db
            .update(s.employees)
            .set({
              passwordHash: await s.hashPassword(s.randomSecret(), undefined, derive),
              mustChange: true,
              version: sql`version+1`,
            })
            .where(
              and(eq(s.employees.membershipId, membershipId), eq(s.employees.companyId, companyId)),
            )
        return invite(db, userId, owner ? 'owner' : 'staff', companyId, membershipId)
      }
      if (x.operation !== 'ACTIVE') await db.delete(i).where(eq(i.membershipId, membershipId))
      await db
        .update(m)
        .set({
          status: x.operation === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE',
          bannedAt: x.operation === 'BAN' ? now : null,
          updatedAt: now,
        })
        .where(scoped)
      if (x.operation === 'REMOVE') {
        await db.update(b).set({ status: 'INACTIVE', updatedAt: now }).where(assignments)
        await db.delete(s.membershipRoles).where(grants)
        await db
          .delete(s.branchRoles)
          .where(
            and(
              eq(s.branchRoles.companyId, companyId),
              eq(s.branchRoles.membershipId, membershipId),
            ),
          )
      }
      return {}
    }
    const [membershipVersion, userVersion] = x.editToken.split('.')
    requireRow(
      (
        await db
          .select({ id: u.id })
          .from(u)
          .where(and(eq(u.id, userId), sql`xmin::text=${userVersion ?? ''}`))
          .for('update')
      )[0],
    )
    requireRow(
      (
        await db
          .update(m)
          .set({ updatedAt: now })
          .where(and(scoped, sql`xmin::text=${membershipVersion}`))
          .returning({ id: m.id })
      )[0],
    )
    if (owner !== (x.role === 'COMPANY_OWNER')) throw new Conflict()
    if (!shared)
      await db
        .update(u)
        .set({ fullName: x.fullName, phone: x.phone, updatedAt: now })
        .where(eq(u.id, userId))
    await db.update(b).set({ status: 'INACTIVE', updatedAt: now }).where(assignments)
    await db.delete(s.membershipRoles).where(
      and(
        grants,
        inArray(
          s.membershipRoles.roleId,
          db
            .select({ id: s.roles.id })
            .from(s.roles)
            .where(
              and(
                eq(s.roles.companyId, companyId),
                inArray(s.roles.key, ['COMPANY_OWNER', 'COMPANY_ADMIN']),
              ),
            ),
        ),
      ),
    )
  }
  const branches = await db
    .select()
    .from(s.branches)
    .where(
      and(
        eq(s.branches.companyId, companyId),
        eq(s.branches.status, 'ACTIVE'),
        inArray(s.branches.id, x.branches),
      ),
    )
  if (branches.length !== x.branches.length) throw new Conflict()
  for (const branchId of x.branches)
    await db
      .insert(b)
      .values({ companyId, membershipId, branchId, ...stamp() })
      .onConflictDoUpdate({
        target: [b.companyId, b.membershipId, b.branchId],
        set: { status: 'ACTIVE', updatedAt: now },
      })
  if (x.role !== 'EMPLOYEE') {
    const role = requireRow(
      (
        await db
          .select()
          .from(s.roles)
          .where(and(eq(s.roles.companyId, companyId), eq(s.roles.key, x.role)))
      )[0],
    )
    await db.insert(s.membershipRoles).values({ roleId: role.id, companyId, membershipId })
  }
  return x.action === 'member.create'
    ? invite(db, userId, x.role === 'COMPANY_OWNER' ? 'owner' : 'staff', companyId, membershipId)
    : {}
}
