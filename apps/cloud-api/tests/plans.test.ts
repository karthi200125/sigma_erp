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
import { annualComparison, command, query, type List } from '@saree/api-contracts/admin'
import { execute } from '../src/admin/commands'
import { Conflict } from '../src/admin/core'
import { read } from '../src/admin/read'
import { authenticate, identity } from '../src/auth/store'
import { issue } from '../src/auth/sessions'

it('serializes plan changes and keeps prior customer agreements intact', async () => {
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
      email: 'plan-admin@example.org',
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
    const planId = id(),
      companyId = id(),
      next = id(),
      name = 'Starter'
    const terms = {
      monthly: '10',
      yearly: '110',
      currency: 'INR',
      trialDays: 14,
      maxEmployees: 3,
      maxBranches: 2,
      maxDevices: 1,
      storageMB: 500,
      offline: false,
      mobile: false,
    }
    const status = (state: string, generation: number) =>
      run('plan.status', { id: planId, status: state, generation })
    const date = (n: number) => new Date(Date.now() + 86400000 * n).toISOString()
    const assign = (key: string, plan = planId) =>
      run(
        'company.create',
        {
          planId: plan,
          company: { code: key.slice(0, 8), name: 'Test' },
          owner: { email: key + '@example.org', fullName: 'Owner' },
          branch: { name: 'Main', code: 'HQ', deploymentMode: 'CLOUD', isHeadOffice: true },
          status: 'ACTIVE',
          starts: date(-2),
          ends: date(12),
        },
        key,
      )
    const customer = async (key: string) =>
      (await list('subscriptions', { companyId: key })).rows[0]!
    const row = async () =>
      (await list('plans', { search: name })).rows.find((v) => v.id === planId)!
    for (const bad of [
      { storageMB: { quantity: '0.00001', unit: 'GB' } },
      { modules: 'arbitrary' },
      { inventory: true },
      { features: ['planned'] },
      { mobile: 1 },
    ]) {
      expect(
        command.safeParse({ action: 'plan.save', name, terms: { ...terms, ...bad } }).success,
      ).toBe(false)
    }
    expect(
      command.parse({
        action: 'plan.save',
        name,
        terms: { ...terms, storageMB: { quantity: '1.5', unit: 'GB' } },
      }),
    ).toMatchObject({ terms: { storageMB: 1500 } })
    await run('plan.save', { name, terms }, planId)
    await db
      .update(s.plans)
      .set({ terms: { ...terms, modules: 'old/legacy' } })
      .where(eq(s.plans.id, planId))
    await status('PUBLISHED', 1)
    await status('DRAFT', 2)
    await run('plan.save', { id: planId, name, generation: 3, terms: { ...terms, monthly: '11' } })
    await status('PUBLISHED', 4)
    expect((await row()).version).toBe(1)
    const race = await Promise.allSettled([assign(companyId), status('DRAFT', 5)])
    expect(race.filter((v) => v.status === 'fulfilled')).toHaveLength(1)
    expect(race.find((v) => v.status === 'rejected')?.reason).toBeInstanceOf(Conflict)
    if (race[1]!.status === 'fulfilled') {
      await status('PUBLISHED', 6)
      await assign(companyId)
    }
    const current = Number((await row()).generation)
    await deny('plan.status', { id: planId, status: 'DRAFT', generation: current })
    await deny('plan.save', { id: planId, name, generation: current, terms })
    const revision = {
      id: planId,
      generation: current,
      terms: { ...terms, monthly: '20', maxEmployees: 8, storageMB: 'UNLIMITED' },
    }
    await run('plan.revise', revision)
    await deny('plan.revise', revision)
    expect((await row()).terms).toMatchObject({ monthly: '11' })
    await status('PUBLISHED', current + 1)
    expect((await row()).terms).toMatchObject({ modules: 'old/legacy' })
    expect((await row()).version).toBe(2)
    const previous = (await list('planVersions', { planId })).rows[0]!
    expect(previous.terms).toMatchObject({ monthly: '11', maxEmployees: 3 })
    await assign(next)
    expect((await customer(next)).terms).toMatchObject(revision.terms)
    expect((await customer(next)).planVersion).toBe(2)
    await run('subscription.renew', { companyId, revision: 1, ends: date(60) })
    expect((await customer(companyId)).terms).toMatchObject({
      monthly: '11',
      maxEmployees: 3,
      storageMB: 500,
    })
    expect((await customer(companyId)).planVersion).toBe(1)
    expect(await row()).toMatchObject({ customers: 2, everAssigned: 2, versionCustomers: 1 })
    await status('ARCHIVED', current + 2)
    await expect(assign(id())).rejects.toBeInstanceOf(Conflict)
    await status('RESTORE', current + 3)
    const copy = id()
    await run('plan.duplicate', { id: planId, generation: current + 4, name: 'Copy' }, copy)
    expect((await list('plans', { search: 'Copy' })).rows[0]).toMatchObject({
      id: copy,
      status: 'DRAFT',
      version: 1,
      terms: revision.terms,
    })
    await run('plan.status', { id: copy, status: 'PUBLISHED' })
    for (const key of [next, companyId])
      await run('subscription.change', {
        companyId: key,
        revision: (await customer(key)).revision,
        direction: 'UPGRADE',
        reason: 'Authorized',
        planId: copy,
      })
    expect(await row()).toMatchObject({ customers: 0, everAssigned: 2 })
    await deny('plan.status', { id: planId, generation: current + 4, status: 'DRAFT' })
  } finally {
    await pg?.close()
    await remote?.$client.end()
  }
}, 300000)

it('compares annual prices exactly', () => {
  expect(annualComparison('0.10', '1.15')).toMatchObject({ higher: false, amount: '0.05' })
  expect(annualComparison('10', '121')).toMatchObject({ higher: true, amount: '1.00' })
})
