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
        expect(cookie.startsWith('__Host-sigma-')).toBe(true)
        for (const attribute of ['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/'])
          expect(cookie.split('; ').includes(attribute)).toBe(true)
        expect(/;\s*Domain=/i.test(cookie)).toBe(false)
        const [k, v] = cookie.split(';')[0]!.split('=')
        jar.set(k!, v!)
      }
      const body = await response.text()
      expect(response.status, path).toBe(status)
      return JSON.parse(body)
    }
    const command = (action: string, fields: object, status = 200, requestId: string = id()) =>
      call(
        'command',
        { reason: 'Verification', command: { action, ...fields }, confirm: action, requestId },
        status,
      )
    await call('companies', {}, 401)
    await call('login', { email, password: id() }, 401)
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
    await call('verify', { code }, 401)
    const oldJar = new Map(jar)
    await call('refresh')
    const rotated = new Map(jar)
    jar.clear()
    oldJar.forEach((v, k) => jar.set(k, v))
    await call('me', {}, 401)
    await call('refresh', {}, 401)
    rotated.forEach((v, k) => jar.set(k, v))
    await call('companies', { page: 0 }, 400)
    await call('companies', { size: 251 }, 400)
    await call('companies', { sort: 'unknown' }, 400)
    await call(
      'command',
      { requestId: id(), command: { action: 'recovery.replace' }, confirm: 'wrong' },
      400,
    )
    await call('passkey')
    await call('refresh')
    const planId = id(),
      companyId = id()
    const terms = {
      monthly: '12.50',
      yearly: '120',
      currency: 'INR',
      trialDays: 5,
      maxBranches: 2,
      maxEmployees: 2,
      maxDevices: 1,
      storageMB: 1,
      mobile: false,
      offline: false,
    }
    await command('plan.save', { name: 'Basic', terms: { ...terms, monthly: '0.123' } }, 400)
    await command('plan.save', { name: 'Basic', terms }, 200, planId)
    expect((await call('plans', { recordId: planId })).rows[0].id).toBe(planId)
    expect((await call('plans', { recordId: id() })).total).toBe(0)
    await command('plan.save', { id: planId, name: 'Revised', terms })
    expect((await call('plans')).rows[0].name).toBe('Revised')
    await command('plan.status', { id: planId, generation: 2, status: 'PUBLISHED' })
    await command('plan.save', { id: planId, name: 'Invalid', terms }, 409)
    await command('plan.status', { id: planId, generation: 2, status: 'PUBLISHED' }, 409)
    const branch = { name: 'Head office', code: 'HQ', deploymentMode: 'CLOUD', isHeadOffice: true },
      owner = { fullName: 'Owner', email: 'owner@example.com' }
    const creation = {
      branch,
      owner,
      company: { name: 'Test company', code: 'TC' },
      planId,
      status: 'TRIAL',
      manualTrial: true,
    }
    await command('company.create', { ...creation, manualTrial: false }, 409)
    expect((await call('companies')).total).toBe(0)
    const invite = await command('company.create', creation, 200, companyId)
    await call('setup', { token: invite.token, password })
    await call('setup', { token: invite.token, password }, 401)
    await call('login', { email: owner.email, password }, 401)
    const editToken = (await call('companies', { recordId: companyId })).rows[0].editToken
    await command('company.edit', { companyId, company: creation.company }, 400)
    await command('company.edit', {
      editToken,
      companyId,
      company: { name: 'Updated', code: 'TC' },
    })
    expect((await call('companies', { search: 'owner' })).rows[0].name).toBe('Updated')
    await command('company.edit', { editToken, companyId, company: creation.company }, 409)
    const ownerId = (await call('members', { companyId })).rows[0].id
    await command('member.access', { companyId, id: ownerId, operation: 'INACTIVE' }, 409)
    await command('member.access', { companyId, id: ownerId, operation: 'BAN' }, 409)
    await call(
      'command',
      {
        requestId: id(),
        confirm: 'company.status',
        command: { action: 'company.status', companyId, status: 'BAN' },
      },
      400,
    )
    await command('company.status', { companyId, status: 'BAN' })
    await command('company.status', { companyId, status: 'ACTIVE' }, 409)
    await command('company.status', { companyId, status: 'ARCHIVED' }, 409)
    await command('company.status', { companyId, status: 'UNBAN' })
    expect((await call('companies', { recordId: companyId })).rows[0].status).toBe('SUSPENDED')
    await command('company.status', { companyId, status: 'ACTIVE' })
    const branchId = id()
    await command('branch.save', { companyId, branch: { ...branch, code: 'BR' } }, 200, branchId)
    const branchToken = (await call('branches', { companyId, recordId: branchId })).rows[0]
      .editToken
    await command('branch.save', {
      editToken: branchToken,
      companyId,
      id: branchId,
      branch: { ...branch, name: 'Updated branch', code: 'BR' },
    })
    await command(
      'branch.save',
      {
        editToken: branchToken,
        companyId,
        id: branchId,
        branch: { ...branch, code: 'BR', deploymentMode: 'LOCAL' },
      },
      409,
    )
    await command('branch.save', { companyId, branch: { ...branch, code: 'EXTRA' } }, 409)
    expect((await call('branches', { companyId, search: 'Updated branch' })).total).toBe(1)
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
    await command('member.create', { ...staff, username: 'extra' }, 409)
    expect((await call('members', { companyId })).total).toBe(2)
    const member = (await call('members', { companyId, search: 'Tester' })).rows[0]
    await command('member.access', { companyId, id: member.id, operation: 'INACTIVE' })
    await command('member.create', { ...staff, username: 'pending', fullName: 'Reservation' })
    await command('member.access', { companyId, id: member.id, operation: 'ACTIVE' }, 409)
    const pending = (await call('members', { companyId, search: 'Reservation' })).rows[0]
    await command('member.access', { companyId, id: pending.id, operation: 'INACTIVE' })
    await command('member.access', { companyId, id: member.id, operation: 'ACTIVE' })
    for (const status of ['ARCHIVED', 'RESTORE', 'ACTIVE'])
      await command('branch.status', { companyId, id: branchId, status })
    for (const status of ['SUSPENDED', 'ACTIVE', 'ARCHIVED', 'RESTORE', 'ACTIVE']) {
      await command('company.status', { companyId, status })
      expect((await call('dashboard')).rows[0]).toMatchObject({
        active: status === 'ACTIVE' ? 1 : 0,
        suspended: status === 'SUSPENDED' ? 1 : 0,
      })
      if (status === 'ARCHIVED')
        await command('company.edit', { editToken, companyId, company: creation.company }, 409)
    }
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
    await command('payment.record', payment, 409)
    for (const amount of ['0', '0.001', '-2', '1e3', 50])
      await command('payment.record', { ...payment, amount }, 400)
    const payments = await call('payments', { companyId })
    expect(payments.total).toBe(1)
    expect(payments.rows[0]).toMatchObject({ amount: '25.10', currency: 'INR', reference: 'R1' })
    expect((await call('dashboard', { renewalDays: 6 })).rows[0]).toMatchObject({
      companies: 1,
      trials: 1,
      users: 3,
      upcoming: 1,
    })
    await command('member.access', { companyId, id: member.id, operation: 'BAN' })
    await command('member.access', { companyId, id: member.id, operation: 'ACTIVE' }, 409)
    await command('member.access', { companyId, id: member.id, operation: 'UNBAN' })
    expect((await call('members', { companyId, recordId: member.id })).rows[0].status).toBe(
      'INACTIVE',
    )
    const successorId = id()
    const successor = await command(
      'member.create',
      {
        companyId,
        role: 'COMPANY_OWNER',
        fullName: 'Second owner',
        email: 'second@example.org',
        branches: [branchId],
      },
      200,
      successorId,
    )
    const transfer = { companyId, id: ownerId, operation: 'TRANSFER', successorId }
    await command('member.access', transfer, 409)
    await call('setup', { token: successor.token, password })
    await command('member.access', { ...transfer, successorId: member.id }, 409)
    await command('member.access', transfer)
    expect((await call('members', { companyId, recordId: ownerId })).rows[0].status).toBe(
      'INACTIVE',
    )
    await command('member.access', { companyId, id: successorId, operation: 'BAN' }, 409)
    await command('member.access', { companyId, id: member.id, operation: 'ACTIVE' })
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
      graceDays: 7,
      trialDays: 10,
      renewalDays: 12,
      timezone: 'Asia/Kolkata',
    }
    await command('settings.save', {
      editToken: (await call('settings')).rows[0]?.editToken ?? null,
      value: settings,
    })
    expect((await call('settings')).rows[0].value).toEqual(settings)
    for (const offlineDays of [0, 8, 1.5])
      await command(
        'settings.save',
        {
          editToken: (await call('settings')).rows[0]?.editToken ?? null,
          value: { ...settings, offlineDays },
        },
        400,
      )
    await command('settings.save', {
      editToken: (await call('settings')).rows[0]?.editToken ?? null,
      value: { ...settings, offlineDays: 2 },
    })
    // Older clients omit the field and cannot reset a tighter policy.
    await command('settings.save', {
      editToken: (await call('settings')).rows[0]?.editToken ?? null,
      value: settings,
    })
    expect((await call('settings')).rows[0].value).toEqual({ ...settings, offlineDays: 2 })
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
        manualTrial: false,
        starts: now.toISOString(),
        ends: new Date(now.getTime() + 86400000).toISOString(),
        company: { name: 'Second', code: 'SECOND' },
        owner: { ...owner, email: 'other@example.com' },
        status: 'ACTIVE',
      },
      200,
      next,
    )
    await command('branch.status', { companyId: next, id: branchId, status: 'INACTIVE' }, 409)
    expect((await call('branches', { companyId: next, recordId: branchId })).total).toBe(0)
    expect((await call('members', { companyId: next, recordId: ownerId })).total).toBe(0)
    await command('member.access', { companyId: next, id: member.id, operation: 'REMOVE' }, 409)
    await command('member.create', { ...staff, companyId: next }, 409)
    expect((await call('members', { companyId: next })).total).toBe(1)
    await command('member.edit', {
      editToken: (await call('members', { companyId, recordId: member.id })).rows[0].editToken,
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
    await command('plan.status', { id: planId, generation: 3, status: 'ARCHIVED' })
    expect((await call('subscriptions', { companyId })).rows[0].terms.monthly).toBe('12.50')
    await db
      .update(s.sessions)
      .set({ mfaAt: new Date(0) })
      .where(eq(s.sessions.userId, userId))
    await command(
      'settings.save',
      { editToken: (await call('settings')).rows[0]?.editToken ?? null, value: settings },
      403,
    )
    await call('reauth', { code: result.codes[1] })
    const sessionId = (await call('me')).sid
    await call('login', { email, password })
    await call('verify', { code: result.codes[2] })
    expect((await call('sessions')).total).toBe(2)
    await command('session.revoke', { id: sessionId })
    expect((await call('sessions')).total).toBe(1)
    const replacement = await command('recovery.replace', {})
    expect(replacement.codes).toHaveLength(10)
    await call('reauth', { code: result.codes[3] }, 403)
    await call('reauth', { code: replacement.codes[0] })
    const audit = await call('audit', { size: 100 })
    expect(JSON.stringify(audit)).toContain('payment.record')
    for (const sensitive of [
      password,
      invite.token,
      link.token,
      login.secret,
      result.codes[0],
      replacement.codes[0],
      ...Array.from(jar.values()).filter(Boolean),
    ])
      expect(JSON.stringify(audit).includes(sensitive)).toBe(false)
    expect(
      (await call('audit', { companyId, status: 'success', search: 'payment.record' })).total,
    ).toBe(1)
    expect((await call('audit', { status: 'failure' })).total).toBeGreaterThan(0)
    await db
      .update(s.sessions)
      .set({ accessExpiresAt: new Date(0) })
      .where(eq(s.sessions.userId, userId))
    await call('me', {}, 401)
    await call('refresh')
    await call('logout')
    await call('me', {}, 401)
    await call('refresh', {}, 401)
    await call('login', { email, password })
    await call('verify', { code: replacement.codes[1] })
    const nextPassword = id()
    await command('password.change', { currentPassword: id(), newPassword: nextPassword }, 403)
    await command('password.change', { currentPassword: password, newPassword: nextPassword })
    await call('me', {}, 401)
    await call('login', { email, password }, 401)
    await call('login', { email, password: nextPassword })
    await call('verify', { code: replacement.codes[2] })
    await db
      .update(s.sessions)
      .set({ createdAt: new Date(0), expiresAt: new Date(1000) })
      .where(eq(s.sessions.userId, userId))
    await call('me', {}, 401)
    await call('refresh', {}, 401)
  } finally {
    await pg.close()
  }
}, 180000)
