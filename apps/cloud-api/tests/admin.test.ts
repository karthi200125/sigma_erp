import { it, expect } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { TOTP } from 'otpauth'
import * as s from '@saree/db-postgres'
import { companyPermissions } from '@saree/permissions'
import { admin } from '../src/admin/routes'
import { eq } from 'drizzle-orm'
it('migrates a disposable database and enforces platform boundaries across the full workflow', async () => {
  const pg = new PGlite()
  try {
    const db = drizzle(pg)
    await migrate(db, { migrationsFolder: '../../packages/db-postgres/migrations' })
    const id = () => crypto.randomUUID(),
      password = id(),
      email = 'admin@example.com',
      userId = id(),
      now = new Date()
    await db.insert(s.users).values({
      id: userId,
      fullName: 'Test',
      email,
      passwordHash: await s.hashPassword(password),
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    })
    await db.insert(s.platformRoles).values({ key: 'SUPER_ADMIN' })
    await db.insert(s.platformUserRoles).values({ roleKey: 'SUPER_ADMIN', userId })
    await db.insert(s.permissions).values(companyPermissions.map((key) => ({ key })))
    const app = admin((_, work) => db.transaction(work))
    const origin = 'https://admin.example.org',
      env = {
        ADMIN_ORIGIN: origin,
        ADMIN_ENROLLMENT_KEY: id(),
        ADMIN_MFA_KEY: btoa(s.randomSecret(16)),
      }
    const jar = new Map<string, string>()
    async function call(path: string, data: unknown = {}, status = 200, from = origin) {
      const response = await app.request(
        origin + '/' + path,
        {
          method: 'POST',
          body: JSON.stringify(data),
          headers: {
            origin: from,
            'X-Sigma-Admin': '1',
            'Content-Type': 'application/json',
            cookie: Array.from(jar, ([k, v]) => k + '=' + v).join('; '),
          },
        },
        env,
      )
      for (const cookie of (
        response.headers as Headers & { getSetCookie(): string[] }
      ).getSetCookie()) {
        const [k, v] = cookie.split(';')[0]!.split('=')
        jar.set(k!, v!)
      }
      const body = await response.text()
      expect(response.status, path + ' ' + body.slice(0, 120)).toBe(status)
      return JSON.parse(body)
    }
    const command = (action: string, fields: object, status = 200, requestId: string = id()) =>
      call(
        'command',
        { action: undefined, command: { action, ...fields }, confirm: action, requestId },
        status,
      )
    await call('companies', {}, 401)
    await call('me', {}, 403, 'https://untrusted.example')
    await call('login', { email, password }, 403)
    const login = await call('login', { email, password, enrollmentKey: env.ADMIN_ENROLLMENT_KEY })
    await call('me', {}, 401)
    const code = new TOTP({ secret: login.secret }).generate()
    const result = await call('verify', { code })
    expect(result.codes).toHaveLength(10)
    await call('reauth', { code }, 403)
    await call('reauth', { code: result.codes[0] })
    await call('reauth', { code: result.codes[0] }, 403)
    await call('passkey')
    await call('refresh')
    const planId = id(),
      companyId = id()
    const terms = {
      monthly: '12.50',
      yearly: '120',
      currency: 'INR',
      trialDays: 5,
      maxBranches: 3,
      maxEmployees: 5,
      maxDevices: 1,
      storageMB: 1,
      mobile: false,
      offline: false,
    }
    await command('plan.save', { name: 'Basic', terms: { ...terms, monthly: '0.123' } }, 400)
    await command('plan.save', { name: 'Basic', terms }, 200, planId)
    await command('plan.status', { id: planId, status: 'PUBLISHED' })
    const branch = { name: 'Head office', code: 'HQ', deploymentMode: 'CLOUD', isHeadOffice: true },
      owner = { fullName: 'Owner', email: 'owner@example.com' }
    const creation = {
      branch,
      owner,
      company: { name: 'Test company', code: 'TC' },
      planId,
      status: 'TRIAL',
      starts: now.toISOString(),
      ends: new Date(now.getTime() + 86400000).toISOString(),
    }
    const invite = await command('company.create', creation, 200, companyId)
    await call('setup', { token: invite.token, password })
    await call('setup', { token: invite.token, password }, 401)
    await call('login', { email: owner.email, password }, 401)
    await command('company.edit', { companyId, company: { name: 'Updated', code: 'TC' } })
    expect((await call('companies', { search: 'owner' })).rows[0].name).toBe('Updated')
    const ownerId = (await call('members', { companyId })).rows[0].id
    await command('member.access', { companyId, id: ownerId, operation: 'INACTIVE' }, 409)
    const branchId = id()
    await command('branch.save', { companyId, branch: { ...branch, code: 'BR' } }, 200, branchId)
    await command('branch.status', { companyId: id(), id: branchId, status: 'ARCHIVED' }, 409)
    const staff = {
      companyId,
      role: 'EMPLOYEE',
      fullName: 'Tester',
      username: 'test',
      branches: [branchId],
    }
    await command('member.create', { ...staff, role: 'SUPER_ADMIN' }, 400)
    await command('member.create', { ...staff, branches: [id()] }, 409)
    const link = await command('member.create', staff)
    await call('setup', { token: link.token, password })
    const member = (await call('members', { companyId, search: 'Tester' })).rows[0]
    for (const operation of ['INACTIVE', 'ACTIVE'])
      await command('member.access', { companyId, id: member.id, operation })
    for (const status of ['ARCHIVED', 'RESTORE', 'ACTIVE'])
      await command('branch.status', { companyId, id: branchId, status })
    for (const status of ['SUSPENDED', 'ACTIVE', 'ARCHIVED', 'RESTORE', 'ACTIVE'])
      await command('company.status', { companyId, status })
    const payment = {
      amount: '25.10',
      companyId,
      method: 'Cash',
      reference: 'R1',
      paid: now.toISOString(),
    }
    const paymentId = id()
    await command('payment.record', payment, 200, paymentId)
    await command('payment.record', payment, 409, paymentId)
    expect((await call('payments', { companyId })).rows[0].amount).toBe('25.10')
    expect((await call('dashboard', { renewalDays: 5 })).rows[0]).toMatchObject({
      companies: 1,
      trials: 1,
      users: 2,
      upcoming: 1,
    })
    for (const path of ['branches', 'history', 'subscriptions'])
      expect((await call(path, { companyId })).total).toBeGreaterThan(0)
    for (const path of ['platform', 'settings', 'sessions', 'plans']) await call(path)

    await command('platform.access', { id: userId, operation: 'INACTIVE' }, 409)
    await command('platform.access', { id: ownerId, operation: 'ACTIVE' }, 409)
    const settings = {
      name: 'Sigma ERP',
      email: 'support@example.org',
      phone: 'test',
      currency: 'INR',
      trialDays: 10,
      renewalDays: 12,
      timezone: 'Asia/Kolkata',
    }
    await command('settings.save', { value: settings })
    expect((await call('settings')).rows[0].value).toEqual(settings)
    const other = id()
    const invitation = await command(
      'platform.invite',
      { fullName: 'Operator', email: 'operator@example.org' },
      200,
      other,
    )
    await call('setup', { token: invitation.token, password })
    await command('platform.access', { id: other, operation: 'INACTIVE' })
    await call('login', { email: 'operator@example.org', password }, 401)
    await command('platform.access', { id: other, operation: 'ACTIVE' })
    await command('platform.access', { id: other, operation: 'REVOKE' })
    const next = id()
    await command(
      'company.create',
      {
        ...creation,
        company: { name: 'Second', code: 'SECOND' },
        owner: { ...owner, email: 'other@example.com' },
        status: 'ACTIVE',
      },
      200,
      next,
    )
    await command('branch.status', { companyId: next, id: branchId, status: 'INACTIVE' }, 409)
    await command('member.access', { companyId: next, id: member.id, operation: 'REMOVE' }, 409)
    await command('member.create', { ...staff, companyId: next }, 409)
    expect((await call('members', { companyId: next })).total).toBe(1)
    await command('member.edit', {
      companyId,
      id: member.id,
      role: 'COMPANY_ADMIN',
      fullName: 'Administrator',
      branches: [branchId],
    })
    await command('member.access', { companyId, id: member.id, operation: 'REVOKE' })
    const reset = await command('member.access', { companyId, id: member.id, operation: 'RESET' })
    await call('setup', { token: reset.token, password: id() })
    await command('member.access', { companyId, id: member.id, operation: 'REMOVE' })
    await command('plan.status', { id: planId, status: 'ARCHIVED' })
    expect((await call('subscriptions', { companyId })).rows[0].terms.monthly).toBe('12.50')
    await db
      .update(s.sessions)
      .set({ mfaAt: new Date(0) })
      .where(eq(s.sessions.userId, userId))
    await command('settings.save', { value: settings }, 403)
    await call('reauth', { code: result.codes[1] })
    const audit = await call('audit', { size: 100 })
    expect(JSON.stringify(audit)).toContain('payment.record')
    expect(JSON.stringify(audit)).not.toContain(password)
    await db
      .update(s.sessions)
      .set({ accessExpiresAt: new Date(0) })
      .where(eq(s.sessions.userId, userId))
    await call('me', {}, 401)
    await call('refresh')
    await call('logout')
    await call('refresh', {}, 401)
  } finally {
    await pg.close()
  }
}, 180000)
