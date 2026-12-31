import { and, eq, isNull, gt, sql } from 'drizzle-orm'
import { digest, sessions, devices, employees, verifyPassword } from '@saree/db-postgres'
import {
  devicePaths,
  onlineRequest,
  signInInput,
  passwordInput,
  serverAnswer,
  idleDuration,
  type ServerAnswer,
} from '@saree/api-contracts/devices'
import type { Hono } from 'hono'
import type { Env } from './middleware'
import { authenticate, identity, throttle, type Principal } from './store'
import { issue, changePassword } from './sessions'
import { companyAccess } from './company-access'
import { event, type Run, type Tx } from '../admin/core'
import { manageMember } from '../admin/members'
import { passwordDerivation } from '../password-service'
import { authorizeService } from '../devices/service'
import { ready } from '../devices/setup'
import { resolve } from '../devices/activation'

type Input = ReturnType<typeof onlineRequest.parse>
async function workspace(db: Tx, x: Input, token: string, enrolled: boolean) {
  const { server, branchId, companyId, licenseId, deviceId, installationId } = x
  if (!server) {
    const site = await resolve(db, token, false, {
      companyId,
      deviceId,
      installationId,
      client: 'desktop',
    })
    if (
      site?.kind === 'DESKTOP' &&
      site.deploymentMode === 'CLOUD' &&
      site.branchId === branchId &&
      site.licenseId === licenseId
    )
      return site
    return
  }
  if (!enrolled || server.companyId !== companyId || server.branchId !== branchId) return
  const auth = await authorizeService(db, { ...server, action: 'refresh' }, token)
  if (!auth?.row.assignment.completedAt || !auth.sub.terms.offline || !(await ready(db, x))) return
  const [device] = await db
    .select({ id: devices.id })
    .from(devices)
    .where(
      and(
        eq(devices.id, deviceId),
        eq(devices.companyId, companyId),
        eq(devices.branchId, branchId),
        eq(devices.installationId, installationId),
        eq(devices.licenseId, licenseId),
        eq(devices.kind, deviceId === server.deviceId ? 'SERVER' : 'DESKTOP'),
        isNull(devices.blockedAt),
        isNull(devices.revokedAt),
      ),
    )
  if (device) return { companyId, branchId, readOnly: false }
}
async function delegated(db: Tx, x: Input, tag: string): Promise<Principal | undefined> {
  if (!x.grantId) return
  const [session] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.id, x.grantId),
        eq(sessions.device, tag),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, sql`clock_timestamp()`),
      ),
    )
  if (!session) return
  const { userId, membershipId } = session
  const account = await identity(
    db,
    membershipId
      ? { userId, membershipId, companyId: x.companyId, branchId: x.branchId }
      : { userId },
  )
  if (account && account.version === session.credentialVersion) return { account, session }
}
// A service grant ID is a non-secret revocation reference. Only a separately
// authenticated enrolled Main Server can check it. No cloud bearer is returned.
export function registerDesktop(app: Hono<Env>, run: Run) {
  app.post(devicePaths.user, async (c) => {
    const parsed = onlineRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ state: 'denied' }, 400)
    const x = parsed.data,
      { input, keys } = x.command
    const auth = /^(Service|Device) ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')
    if (!auth || Boolean(x.server) !== (auth[1] === 'Service'))
      return c.json({ state: 'denied' }, 403)
    const ip = c.req.header('CF-Connecting-IP') ?? 'local'
    return run(c.env, async (db) => {
      const reply = (value: ServerAnswer) => c.json(serverAnswer.parse(value))
      const site = await workspace(db, x, auth[2]!, c.env.SERVER_ENROLLMENT_ENABLED === 'true')
      if (!site) return reply({ state: 'denied' })
      if (input.action === 'login')
        await db.execute(sql`select id from registered_devices where id=${x.deviceId} for update`)
      const derive = passwordDerivation(c.env)
      const tag = (x.server ? 'local:' : 'desktop:') + x.deviceId + ':'
      const deny = async () => {
        await event(db, 'desktop.invalid', undefined, x.deviceId, 'failure', x.companyId)
        return reply({ state: 'invalid' })
      }
      const grant = async (p: Principal) => {
        const access = await companyAccess(db, site, p.account)
        if (!access) return
        return {
          access,
          expires: p.session.expiresAt.getTime(),
          change: p.account.mustChangePassword,
        }
      }
      if (input.action === 'login') {
        const data = signInInput.safeParse({
          identifier: input.identifier,
          password: input.password,
        })
        if (!data.success) return deny()
        const id = data.data
        const key =
          'email' in id ? 'email:' + id.email : 'employee:' + site.companyId + ':' + id.username
        if (
          !(await throttle(db, await digest(key), 10)) ||
          !(await throttle(db, await digest('desktop-ip:' + ip), 60))
        )
          return reply({ state: 'limited' })
        const account = await identity(
          db,
          'email' in id
            ? { email: id.email }
            : { companyId: x.companyId, branchId: x.branchId, username: id.username },
        )
        if (!(await verifyPassword(input.password, account?.hash ?? null, derive)) || !account)
          return deny()
        const access = await companyAccess(db, site, account)
        if (!access) return deny()
        await db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(
            and(
              eq(sessions.device, tag),
              isNull(sessions.revokedAt),
              x.server ? eq(sessions.userId, account.user.id) : undefined,
            ),
          )
        const tokens = await issue(db, account, undefined, tag)
        if (!tokens) throw Error('SESSION')
        const principal = {
          access,
          change: account.mustChangePassword,
          expires: Date.parse(tokens.expiresAt),
        }
        await event(db, 'desktop.login', account.user.id, x.deviceId, 'success', x.companyId)
        if (x.server) {
          const [marker] = await db
            .select({ id: sessions.id })
            .from(sessions)
            .where(eq(sessions.accessHash, await digest(tag + tokens.accessToken)))
          if (!marker) throw Error('SESSION')
          return reply({ state: 'grant', grantId: marker.id, principal })
        }
        return reply({
          state: 'verified',
          principal,
          offline: false,
          keys: {
            access: tokens.accessToken,
            refresh: tokens.refreshToken,
            expires: principal.expires,
            until: Date.parse(tokens.accessExpiresAt),
          },
        })
      }
      const refreshHash = keys && (await digest(tag + keys.refresh))
      const p = x.server
        ? await delegated(db, x, tag)
        : (keys && (await authenticate(db, await digest(tag + keys.access), site))) ||
          (refreshHash && (await authenticate(db, refreshHash, site, true)))
      if (!p || p.session.device !== tag || (!x.server && p.session.tokenHash !== refreshHash))
        return reply({ state: 'expired' })
      const principal = await grant(p)
      if (!principal) return reply({ state: 'denied' })
      const sid = eq(sessions.id, p.session.id)
      if (input.action === 'logout' || input.action === 'switch' || input.action === 'lock') {
        await db.update(sessions).set({ revokedAt: new Date() }).where(sid)
        await event(
          db,
          'desktop.' + input.action,
          p.account.user.id,
          x.deviceId,
          'success',
          x.companyId,
        )
        return reply({ state: 'login' })
      }
      if (!x.server && Date.now() - p.session.lastUsedAt.getTime() >= idleDuration)
        return reply({ state: 'locked' })
      if (input.action === 'password') {
        const change = passwordInput.safeParse({
          currentPassword: input.currentPassword,
          newPassword: input.newPassword,
        })
        if (!(await throttle(db, await digest('change:' + p.account.user.id), 10)))
          return reply({ state: 'limited' })
        if (
          !change.success ||
          !(await verifyPassword(input.currentPassword, p.account.hash, derive))
        )
          return deny()
        return reply({
          state: (await changePassword(db, p, input.newPassword, derive)) ? 'changed' : 'expired',
        })
      }
      if (input.action === 'temporary') {
        if (
          site.readOnly ||
          principal.change ||
          !principal.access.roles.includes('COMPANY_OWNER') ||
          !principal.access.permissions.includes('employees.update')
        )
          return reply({ state: 'denied' })
        const [emp] = await db
          .select()
          .from(employees)
          .where(and(eq(employees.companyId, x.companyId), eq(employees.username, input.username)))
        if (!emp) return reply({ state: 'denied' })
        const result = await manageMember(
          db,
          {
            action: 'member.access',
            companyId: x.companyId,
            id: emp.membershipId,
            operation: 'TEMPORARY',
          },
          crypto.randomUUID(),
          derive,
        )
        await event(
          db,
          'employee.temporary',
          p.account.user.id,
          emp.membershipId,
          'success',
          x.companyId,
          crypto.randomUUID(),
          input.reason,
        )
        if ('temporaryPassword' in result && result.temporaryPassword)
          return reply({ state: 'temporary', password: result.temporaryPassword })
        throw Error('RESET')
      }
      if (x.server) return reply({ state: 'grant', grantId: p.session.id, principal })
      if (!keys || !refreshHash) return reply({ state: 'expired' })
      if (input.action === 'activity')
        await db.update(sessions).set({ lastUsedAt: new Date() }).where(sid)
      if (
        p.session.accessExpiresAt &&
        p.session.accessExpiresAt.getTime() > Date.now() + 60000 &&
        p.session.accessHash === (await digest(tag + keys.access))
      )
        return reply({
          state: 'verified',
          principal,
          keys: {
            ...keys,
            expires: principal.expires,
            until: Math.min(principal.expires, p.session.accessExpiresAt.getTime()),
          },
          offline: false,
        })
      const renewed = await issue(db, p.account, { hash: refreshHash, id: p.session.id }, tag)
      if (!renewed) return reply({ state: 'expired' })
      if (input.action !== 'activity')
        await db.update(sessions).set({ lastUsedAt: p.session.lastUsedAt }).where(sid)
      return reply({
        state: 'verified',
        offline: false,
        principal,
        keys: {
          access: renewed.accessToken,
          refresh: renewed.refreshToken,
          until: Date.parse(renewed.accessExpiresAt),
          expires: principal.expires,
        },
      })
    })
  })
}
