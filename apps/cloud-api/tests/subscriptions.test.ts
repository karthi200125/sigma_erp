import { it, expect } from 'vitest'
import { env } from 'node:process'
import { drizzle as postgres } from 'drizzle-orm/node-postgres'
import { migrate as migratePostgres } from 'drizzle-orm/node-postgres/migrator'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { eq } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { companyPermissions } from '@saree/permissions'
import { command, query, type List } from '@saree/api-contracts/admin'
import { execute } from '../src/admin/commands'
import { Conflict } from '../src/admin/core'
import { read } from '../src/admin/read'
import { authenticate, identity } from '../src/auth/store'
import { issue } from '../src/auth/sessions'

it('applies UTC subscription boundaries, plan schedules and capacity without changing memberships', async () => {
  const url = env.SAREE_TEST_DATABASE_URL
  if (url && !new URL(url).pathname.startsWith('/saree_test_'))
    throw new Error('Disposable database required')
  const remote = url ? postgres(url) : undefined
  const pg = remote ? undefined : new PGlite()
  try {
    const config = { migrationsFolder: '../../packages/db-postgres/migrations' }
    const local = pg && drizzle(pg)
    if (remote) await migratePostgres(remote, config)
    else await migrate(local!, config)
    const db = remote ?? local!
    const id = () => crypto.randomUUID(),
      actor = id(),
      now = new Date()
    await db.insert(s.users).values({
      id: actor,
      email: 'billing-admin@example.org',
      fullName: 'Admin',
      status: 'ACTIVE',
      passwordHash: await s.hashPassword(id()),
      createdAt: now,
      updatedAt: now,
    })
    await db.insert(s.platformRoles).values({ key: 'SUPER_ADMIN' }).onConflictDoNothing()
    await db.insert(s.platformUserRoles).values({ roleKey: 'SUPER_ADMIN', userId: actor })
    await db
      .insert(s.permissions)
      .values(companyPermissions.map((key) => ({ key })))
      .onConflictDoNothing()
    const account = (await identity(db, { userId: actor }))!
    const tokens = (await issue(db, account))!
    const principal = (await authenticate(db, await s.digest(tokens.accessToken), undefined))!
    const run = (action: string, data: object, key: string = id()) =>
      db.transaction((tx) => execute(tx, principal, command.parse({ action, ...data }), key))
    const deny = async (action: string, data: object) =>
      expect(run(action, data)).rejects.toBeInstanceOf(Conflict)
    const list = (name: List, scope = {}) => read(db, name, query.parse(scope), actor)
    const small = id(),
      large = id(),
      companyId = id(),
      scope = { companyId }
    for (const [key, max] of [
      [small, 1],
      [large, 'UNLIMITED'],
    ] as const) {
      await run(
        'plan.save',
        {
          name: key,
          terms: {
            monthly: '25.00',
            yearly: '250',
            currency: 'INR',
            trialDays: 14,
            maxBranches: max,
            maxEmployees: max,
            maxDevices: 1,
            storageMB: 50,
            offline: false,
            mobile: false,
          },
        },
        key,
      )
      await run('plan.status', { id: key, status: 'PUBLISHED' })
    }
    const upcoming = Number((await list('dashboard')).rows[0]!.upcoming)
    const branch = { name: 'Main', code: 'HQ', deploymentMode: 'LOCAL', isHeadOffice: true }
    await run(
      'company.create',
      {
        company: { name: 'Test', code: 'TC' },
        branch,
        owner: { fullName: 'Owner', email: 'billing-owner@example.org' },
        planId: small,
        status: 'TRIAL',
        manualTrial: true,
      },
      companyId,
    )
    const row = async () => (await list('subscriptions', scope)).rows[0]!
    const head = (await list('branches', scope)).rows[0]!.id
    const day = 86400000,
      date = (days: number) => new Date(Date.now() + days * day).toISOString()
    const change = async (action: string, fields: object, blocked = false) => {
      const data = { ...scope, revision: (await row()).revision, ...fields }
      return blocked ? deny('subscription.' + action, data) : run('subscription.' + action, data)
    }
    const status = (status: string, blocked = false) =>
      change('status', { status, reason: 'Verification' }, blocked)
    const trial = await row()
    expect(Date.parse(String(trial.ends)) - Date.parse(String(trial.starts))).toBe(14 * day)
    await deny('branch.status', { ...scope, id: head, status: 'ARCHIVED' })
    await deny('branch.status', { ...scope, id: head, status: 'INACTIVE' })
    const extra = { ...scope, branch: { ...branch, code: 'extra' } }
    await deny('branch.save', extra)
    await deny('member.create', {
      ...scope,
      fullName: 'Other',
      role: 'COMPANY_OWNER',
      email: 'second@example.org',
      branches: [head],
    })
    await change('extend', { ends: date(19), reason: 'Authorized extension' })
    await change('extend', { ends: date(18), reason: 'Invalid' }, true)
    await change('renew', { ends: date(30) }, true)
    await status('SUSPENDED')
    expect((await row()).status).toBe('SUSPENDED')
    await status('RESUME')
    await run('subscription.assign', {
      ...scope,
      planId: large,
      status: 'ACTIVE',
      starts: date(-10),
      ends: date(5),
    })
    expect((await list('dashboard')).rows[0]!.upcoming).toBe(upcoming + 1)
    const previous = await row()
    await change('renew', { ends: date(30) })
    await deny('subscription.renew', { ...scope, revision: previous.revision, ends: date(50) })
    const history = await list('history', scope)
    const renewal = history.rows[0]!.snapshot as Record<string, unknown>
    expect(Date.parse(String(renewal.effectiveFrom))).toBe(Date.parse(String(previous.ends)))
    const age = async (days: number) =>
      db
        .update(s.subscriptions)
        .set({ starts: new Date(date(-60)), ends: new Date(date(days)) })
        .where(eq(s.subscriptions.companyId, companyId))
    await age(-2)
    expect((await row()).status).toBe('GRACE')
    await change('renew', { ends: date(20) })
    await age(-8)
    expect((await row()).status).toBe('EXPIRED')
    await change('renew', { ends: date(10) }, true)
    await run('company.status', { ...scope, status: 'SUSPENDED' })
    await change('renew', { starts: date(-0.5), ends: date(30) })
    expect((await list('companies', scope)).rows[0]!.status).toBe('SUSPENDED')
    await status('SUSPENDED')
    await status('RESUME', true)
    await run('company.status', { ...scope, status: 'ACTIVE' })
    await status('RESUME')
    const downgrade = { direction: 'DOWNGRADE', planId: small, ends: date(60) }
    await change('change', downgrade)
    const extraId = id()
    await run('branch.save', extra, extraId)
    await age(-1)
    expect((await row()).downgradeBlocked).toBe(true)
    expect((await row()).nextPlanId).toBeNull()
    await run('branch.status', { ...scope, id: extraId, status: 'INACTIVE' })
    expect((await row()).planId).toBe(large)
    await change('renew', { ends: date(25) })
    await change('change', downgrade, true)
    await run('branch.status', { ...scope, id: extraId, status: 'ARCHIVED' })
    await change('change', downgrade)
    await age(-1)
    expect((await row()).planId).toBe(small)
    await deny('branch.status', { ...scope, id: extraId, status: 'RESTORE' })
    await change('renew', { ends: date(80) })
    const upgrade = { direction: 'UPGRADE', planId: large }
    await change('change', upgrade, true)
    await change('change', { ...upgrade, paymentId: id() }, true)
    const paymentId = id()
    await run(
      'payment.record',
      { ...scope, amount: '12.00', method: 'Cash', reference: 'test', paid: date(-0.5) },
      paymentId,
    )
    await change('change', { ...upgrade, paymentId })
    expect((await row()).planId).toBe(large)
    await status('CANCELLED')
    expect((await row()).status).toBe('ACTIVE')
    await age(-1)
    expect((await row()).status).toBe('CANCELLED')
    await status('RESUME', true)
    await change('renew', { ends: date(10) }, true)
    await deny('subscription.assign', {
      ...scope,
      planId: small,
      status: 'TRIAL',
      manualTrial: true,
    })
    await run('subscription.assign', {
      ...scope,
      planId: small,
      status: 'ACTIVE',
      starts: date(-1),
      ends: date(10),
    })
    await change('change', { ...upgrade, reason: 'Approved exception' })
    expect((await list('payments', scope)).total).toBe(1)
    expect((await list('subscriptions', scope)).total).toBe(1)
    expect((await list('history', scope)).total).toBeGreaterThan(10)
    // Competing commands for the final slot must yield one success and one conflict.
    const pair = id()
    await run(
      'plan.save',
      {
        name: pair,
        terms: { ...((await row()).terms as object), maxBranches: 2, maxEmployees: 2 },
      },
      pair,
    )
    await run('plan.status', { id: pair, status: 'PUBLISHED' })
    await change('change', { direction: 'DOWNGRADE', planId: pair, ends: date(45) })
    await age(-1)
    const compete = async (action: string, inputs: object[]) => {
      const results = await Promise.allSettled(
        inputs.map((input) => run(action, { ...scope, ...input })),
      )
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
      const rejected = results.find((result) => result.status === 'rejected')
      expect(rejected?.reason).toBeInstanceOf(Conflict)
    }
    await compete(
      'branch.save',
      ['B1', 'B2'].map((code) => ({ branch: { ...branch, code, isHeadOffice: false } })),
    )
    await compete(
      'member.create',
      ['first', 'second'].map((username) => ({
        username,
        fullName: username,
        role: 'EMPLOYEE',
        branches: [head],
      })),
    )
    const revision = (await row()).revision
    await compete(
      'subscription.renew',
      [50, 60].map((days) => ({ revision, ends: date(days) })),
    )
    expect((await list('members', scope)).total).toBe(2)
  } finally {
    await pg?.close()
    await remote?.$client.end()
  }
}, 180000)
