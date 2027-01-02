import { and, eq, isNull, sql } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { administrative, effectivePermissions } from '@saree/permissions'
import type { DesktopAction, ManagementResult, UserAccess } from '@saree/api-contracts/devices'
import { Conflict, event, type Tx } from '../admin/core'
import { manageMember } from '../admin/members'
import { capacity } from '../admin/capacity'
import { installed } from './policy'
import { throttle, type Principal } from './store'
import { readDirectory, within } from './directory-read'

type Change = Extract<DesktopAction, { action: 'manage' }>['change']
const failure = (error: NonNullable<ManagementResult['error']>): ManagementResult => ({
  state: 'management',
  error,
})
// Called inside the existing device transaction with the company row locked before authentication.
export async function manageDirectory(
  db: Tx,
  user: UserAccess,
  p: Principal,
  change: Change,
  derive?: s.PasswordDerivation,
  detailsRequested = false,
): Promise<ManagementResult> {
  const { companyId, permissions, userId } = user
  if (!(await installed(db))) return failure('migration')
  const fresh = await recentCheck(db, user, p)
  if (!fresh) return failure('forbidden')
  const { data, rows } = await readDirectory(
    db,
    user,
    fresh.ok,
    detailsRequested && !change ? p.session.id : undefined,
  )
  if (!change) return { state: 'management', data }
  if (change.version !== data.version) return failure('conflict')
  const error = await verifyChange(db, user, p, fresh, change.password, derive)
  if (error) return error
  const op = change.operation,
    owner = user.roles.includes('COMPANY_OWNER')
  const id = ('id' in op && op.id) || crypto.randomUUID()
  const target = data.members.find((m) => m.id === id)
  const template = data.templates.find((t) => t.id === id)
  const forbidden = failure('forbidden'),
    invalid = failure('invalid')
  const can = (k: string) => owner || permissions.includes(k)
  const delegated = (values: string[]) => owner || within(values, permissions)
  const invalidate: string[] = []
  let password: string | undefined,
    details = ''
  if (op.kind === 'template' || op.kind === 'delete') {
    if (!can('roles.manage') || (op.id && (!template || template.protected))) return forbidden
    const grants = and(eq(s.rolePermissions.companyId, companyId), eq(s.rolePermissions.roleId, id))
    const match = and(eq(s.roles.companyId, companyId), eq(s.roles.id, id))
    if (op.kind === 'delete') {
      if (!template || template.assigned) return invalid
      details = template.name
      await db.delete(s.rolePermissions).where(grants)
      await db.delete(s.roles).where(match)
    } else if (op.kind === 'template') {
      const assigned = data.members.filter((m) => m.templateId === id)
      if (
        !delegated(op.permissions) ||
        (op.permissions.some(administrative) &&
          (!owner || assigned.some((m) => m.role !== 'COMPANY_ADMIN')))
      )
        return forbidden
      if (
        effectivePermissions(op.permissions, [], [], true).length !== op.permissions.length ||
        data.templates.some((t) => t.id !== id && t.name.toLowerCase() === op.name.toLowerCase())
      )
        return invalid

      if (op.id)
        await db
          .update(s.roles)
          .set({ key: 'job:' + op.name })
          .where(match)
      else await db.insert(s.roles).values({ id, companyId, key: 'job:' + op.name })
      await db.delete(s.rolePermissions).where(grants)
      for (const permissionKey of op.permissions)
        await db.insert(s.rolePermissions).values({ companyId, roleId: id, permissionKey })
      details = op.name + ' / ' + (op.permissions.join(', ') || 'No permissions')
      for (const m of assigned) {
        await manageMember(db, {
          action: 'member.access',
          operation: 'REVOKE',
          companyId,
          id: m.id,
        })
        invalidate.push(m.id)
        await event(
          db,
          'directory.inherited',
          userId,
          m.id,
          'success',
          companyId,
          crypto.randomUUID(),
          details,
        )
      }
    }
  } else {
    if (
      op.kind !== 'create' &&
      (!target ||
        target.protected ||
        target.id === user.membershipId ||
        target.role === 'COMPANY_OWNER' ||
        (!owner && target.role !== 'EMPLOYEE'))
    )
      return forbidden
    if (
      !can(
        op.kind === 'create'
          ? 'employees.create'
          : op.kind === 'access'
            ? 'roles.manage'
            : 'employees.update',
      )
    )
      return forbidden
    if (op.kind === 'create' || op.kind === 'ACTIVE') {
      try {
        await capacity(db, companyId, 'members')
      } catch (e) {
        if (e instanceof Conflict) return failure('capacity')
        throw e
      }
    }
    const employee = and(eq(s.employees.companyId, companyId), eq(s.employees.membershipId, id))
    if (op.kind === 'create' || op.kind === 'edit') {
      if (!owner && op.role !== 'EMPLOYEE') return forbidden
      if (rows.some((r) => r.id !== id && r.username === op.username)) return failure('username')
      details = op.fullName + ' / ' + (op.role === 'COMPANY_ADMIN' ? 'Administrator' : 'Staff')
    }
    const member = { action: 'member.access' as const, companyId, id }
    if (op.kind === 'create') {
      await manageMember(
        db,
        {
          action: 'member.create',
          phone: '',
          companyId,
          fullName: op.fullName,
          username: op.username,
          role: op.role,
          branches: [user.branchId],
        },
        id,
        derive,
      )
    } else if (op.kind === 'edit' || op.kind === 'access') {
      if (!target || target.role === 'COMPANY_OWNER') return forbidden
      const branches = op.kind === 'access' ? op.branches : target.branches
      if (
        !branches.length ||
        !within(
          branches,
          user.branches.map((b) => b.id),
        )
      )
        return forbidden
      if (op.kind === 'access') {
        const job = data.templates.find((t) => t.id === op.templateId)
        const keys = [...op.allowed, ...op.denied, ...(job?.permissions ?? [])]
        if (
          (op.templateId && !job) ||
          !delegated(keys) ||
          (!owner && op.devices.length) ||
          (target.role === 'EMPLOYEE' && keys.some(administrative))
        )
          return forbidden
        if (
          op.devices.some(
            (d) =>
              !data.devices.some(
                (v) => v.id === d && v.status === 'Registered' && branches.includes(v.branchId),
              ),
          ) ||
          op.allowed.some((k) => op.denied.includes(k))
        )
          return invalid
        const effective = effectivePermissions(
          [...target.base, ...(job?.permissions ?? [])],
          op.allowed,
          op.denied,
          target.role === 'COMPANY_ADMIN',
        )
        if (!within(op.allowed, effective)) return invalid
        const { devices, allowed, denied, templateId } = op
        const policy = { devices, allowed, denied, templateId }
        await db
          .insert(s.memberAccess)
          .values({ ...policy, companyId, membershipId: id })
          .onConflictDoUpdate({
            target: [s.memberAccess.companyId, s.memberAccess.membershipId],
            set: policy,
          })
        details = [
          job?.name ?? 'Individual',
          'Branches: ' +
            user.branches
              .filter((b) => branches.includes(b.id))
              .map((b) => b.name)
              .join(', '),
          devices.length ? devices.length + ' devices' : 'Authorized devices',
          allowed.length ? 'Allow ' + allowed.join(', ') : '',
          denied.length ? 'Deny ' + denied.join(', ') : '',
        ]
          .filter(Boolean)
          .join(' / ')
      } else {
        await db
          .update(s.employees)
          .set({ username: op.username, version: sql`version+1` })
          .where(employee)
        if (target.role !== op.role)
          await db
            .update(s.memberAccess)
            .set({
              allowed: target.allowed.filter((k) => !administrative(k)),
              denied: target.denied.filter((k) => !administrative(k)),
              templateId: data.templates
                .find((t) => t.id === target.templateId)
                ?.permissions.some(administrative)
                ? null
                : target.templateId,
            })
            .where(
              and(eq(s.memberAccess.companyId, companyId), eq(s.memberAccess.membershipId, id)),
            )
      }
      const [record] = await db
        .select({ phone: s.users.phone })
        .from(s.users)
        .innerJoin(s.companyMemberships, eq(s.companyMemberships.userId, s.users.id))
        .where(and(eq(s.companyMemberships.id, id), eq(s.companyMemberships.companyId, companyId)))
      await manageMember(db, {
        action: 'member.edit',
        companyId,
        id,
        editToken: rows.find((r) => r.id === id)!.editToken,
        role: op.kind === 'edit' ? op.role : target.role,
        branches,
        fullName: op.kind === 'edit' ? op.fullName : target.name,
        phone: record?.phone ?? '',
      })
    } else if (op.kind === 'terminate') {
      const selected = data.sessions.find(
        (session) => session.id === op.session && session.member === id,
      )
      if (!selected) return forbidden
      details = selected.device
      await db
        .update(s.sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(s.sessions.id, op.session),
            eq(s.sessions.companyId, companyId),
            eq(s.sessions.membershipId, id),
          ),
        )
    }
    if (op.kind === 'create' || op.kind === 'TEMPORARY') {
      const result = await manageMember(db, { ...member, operation: 'TEMPORARY' }, id, derive)
      if (!('temporaryPassword' in result) || !result.temporaryPassword) throw new Conflict()
      password = result.temporaryPassword
    } else if (op.kind === 'ACTIVE' || op.kind === 'INACTIVE' || op.kind === 'REVOKE')
      await manageMember(db, { ...member, operation: op.kind })
    invalidate.push(id)
  }
  await event(
    db,
    'directory.' + op.kind,
    userId,
    id,
    'success',
    companyId,
    crypto.randomUUID(),
    [details, change.reason].filter(Boolean).join(' / '),
  )
  return { state: 'management', target: id, invalidate, ...(password ? { password } : {}) }
}

export async function recentCheck(db: Tx, user: UserAccess, p: Principal) {
  const { companyId, userId } = user
  const proof = await s.digest('directory:' + p.session.id)
  const [fresh] = await db
    .select({
      ok: sql<boolean>`created_at>clock_timestamp()-interval '5 minutes' or exists(select 1 from auth_events where company_id=${companyId} and user_id=${userId} and event='directory.verified' and target=${proof} and created_at>clock_timestamp()-interval '5 minutes')`,
    })
    .from(s.sessions)
    .where(and(eq(s.sessions.id, p.session.id), isNull(s.sessions.revokedAt)))
    .for('update')
  return fresh && { ...fresh, proof }
}
export async function verifyChange(
  db: Tx,
  user: UserAccess,
  p: Principal,
  fresh: { ok: boolean; proof: string },
  password?: string,
  derive?: s.PasswordDerivation,
) {
  const { companyId, userId } = user
  const { proof } = fresh
  if (!fresh.ok || password) {
    if (!password) return failure('password')
    if (!(await throttle(db, await s.digest('change:' + userId), 10))) return failure('limited')
    if (!(await s.verifyPassword(password, p.account.hash, derive))) {
      await event(db, 'directory.failed', userId, user.membershipId, 'failure', companyId)
      return failure('password')
    }
    await event(db, 'directory.verified', userId, proof, 'success', companyId)
  }
}
