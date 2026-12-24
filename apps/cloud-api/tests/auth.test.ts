import { PGlite } from '@electric-sql/pglite'
import { drizzle as embedded } from 'drizzle-orm/pglite'
import { migrate as migrateEmbedded } from 'drizzle-orm/pglite/migrator'
import type { DB } from '../src/auth/store'
import { env } from 'node:process'
import { it, expect } from 'vitest'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { eq } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { tokensSchema } from '@saree/validation'
import { createApp } from '../src/auth/routes'
import { authenticated, superAdmin, tenant } from '../src/auth/middleware'
const url = env.SAREE_TEST_DATABASE_URL
it('verifies customer access on an isolated database', async () => {
  const pg = new PGlite()
  try {
    const db = embedded(pg)
    await migrateEmbedded(db, { migrationsFolder: '../../packages/db-postgres/migrations' })
    await verifyWorkspace(db)
  } finally {
    await pg.close()
  }
}, 180000)
it.skipIf(!url)(
  'enforces session lifecycle, workspace isolation and grant boundaries',
  async () => {
    if (!url || !new URL(url).pathname.startsWith('/saree_test_'))
      throw new Error('Disposable database required')
    const db = drizzle(url)
    try {
      await migrate(db, { migrationsFolder: '../../packages/db-postgres/migrations' })
      await verifyWorkspace(db)
    } finally {
      await db.$client.end()
    }
  },
  120000,
)
async function verifyWorkspace(db: DB) {
  const id = () => crypto.randomUUID()
  const companyId = id(),
    other = id(),
    branchId = id(),
    second = id(),
    userId = id(),
    admin = id(),
    membershipId = id(),
    roleId = id(),
    owner = id(),
    ownerMember = id(),
    ownerRole = id()
  const now = new Date(),
    audit = { status: 'ACTIVE' as const, createdAt: now, updatedAt: now }
  const password = id(),
    newPassword = id(),
    passwordHash = await s.hashPassword(password),
    email = 'admin@example.org'
  await db.insert(s.users).values([
    { id: userId, fullName: 'Employee', ...audit },
    { id: admin, fullName: 'Admin', email, passwordHash, ...audit },
    { id: owner, fullName: 'Owner', email: 'owner@example.org', passwordHash, ...audit },
  ])
  await db.insert(s.platformRoles).values({ key: 'SUPER_ADMIN' }).onConflictDoNothing()
  await db.insert(s.platformPermissions).values({ key: 'companies.create' })
  await db
    .insert(s.platformRolePermissions)
    .values({ roleKey: 'SUPER_ADMIN', permissionKey: 'companies.create' })
  await db.insert(s.platformUserRoles).values({ userId: admin, roleKey: 'SUPER_ADMIN' })
  await db
    .insert(s.companies)
    .values([companyId, other].map((id) => ({ id, code: id, name: 'Textiles', ...audit })))
  const planId = id()
  await db.insert(s.plans).values({ id: planId, name: 'Test', status: 'PUBLISHED', terms: {} })
  await db.insert(s.subscriptions).values({
    companyId,
    planId,
    status: 'ACTIVE',
    terms: {},
    starts: new Date(Date.now() - 10000),
    ends: new Date(Date.now() + 86400000),
  })
  await db.insert(s.branches).values(
    [branchId, second].map((id) => ({
      id,
      companyId,
      code: id,
      name: 'HQ',
      deploymentMode: 'CLOUD' as const,
      isHeadOffice: false,
      ...audit,
    })),
  )
  await db.insert(s.companyMemberships).values([
    { id: membershipId, userId, companyId, joinedAt: now, ...audit },
    { id: ownerMember, userId: owner, companyId, joinedAt: now, ...audit },
  ])
  await db.insert(s.branchMemberships).values({ membershipId, companyId, branchId, ...audit })
  await db.insert(s.roles).values([
    { id: roleId, key: 'BRANCH_MANAGER', companyId },
    { id: ownerRole, key: 'COMPANY_OWNER', companyId },
  ])
  await db
    .insert(s.membershipRoles)
    .values({ companyId, membershipId: ownerMember, roleId: ownerRole })
  await db.insert(s.branchRoles).values({ companyId, membershipId, roleId, branchId })
  await db.insert(s.permissions).values({ key: 'employees.read' }).onConflictDoNothing()
  await db.insert(s.rolePermissions).values({ companyId, roleId, permissionKey: 'employees.read' })
  await db.insert(s.employees).values({ companyId, membershipId, username: 'staff', passwordHash })
  const app = createApp(() => db)
  const mutate = '/api/v1/auth/write/:companyId/:branchId'
  const guard = tenant('branch', { permission: 'employees.read' })
  app.post(mutate, authenticated(), guard, (c) => c.json(true))
  app.post(
    '/api/v1/auth/export/:companyId/:branchId',
    authenticated(),
    tenant('branch', { permission: 'employees.read' }, 'export'),
    (c) => c.json(true),
  )
  app.get('/api/v1/auth/admin', authenticated(), superAdmin('companies.create'), (c) =>
    c.json(true),
  )
  app.get(
    '/api/v1/auth/company/:companyId',
    authenticated(),
    tenant('company', { role: 'COMPANY_OWNER' }),
    (c) => c.json(true),
  )
  app.get(
    '/api/v1/auth/read/:companyId/:branchId',
    authenticated(),
    tenant('branch', { permission: 'employees.read' }),
    (c) => c.json(true),
  )
  app.get(
    '/api/v1/auth/manage/:companyId/:branchId',
    authenticated(),
    tenant('branch', { permission: 'roles.manage' }),
    (c) => c.json(true),
  )
  const workspace = {
    AUTH_MODE: 'local-development',
    DEV_COMPANY_ID: companyId,
    DEV_BRANCH_ID: branchId,
  }
  const call = (
    path: string,
    body?: unknown,
    access?: string,
    bindings: Partial<typeof workspace> = workspace,
  ) =>
    app.request(
      '/api/v1/auth/' + path,
      {
        method: body ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
      bindings,
    )
  const login = async (input: unknown) => {
    const res = await call('login', input)
    expect(res.status).toBe(200)
    return tokensSchema.parse(await res.json())
  }
  expect((await call('me')).status).toBe(401)
  expect((await call('login', { email, password: id() })).status).toBe(401)
  expect((await call('login', { email, password })).status).toBe(401)
  const boss = await login({ email: 'owner@example.org', password })
  expect((await call('company/' + companyId, undefined, boss.accessToken)).status).toBe(200)
  expect((await call('company/' + other, undefined, boss.accessToken)).status).toBe(403)
  const employee = { username: 'staff', password }
  expect((await call('login', { ...employee, companyId, role: 'SUPER_ADMIN' })).status).toBe(400)
  for (const bindings of [
    {},
    { ...workspace, DEV_COMPANY_ID: other },
    { ...workspace, DEV_BRANCH_ID: second },
  ])
    expect((await call('login', employee, undefined, bindings)).status).toBe(401)
  const initial = await login(employee)
  expect(initial.mustChangePassword).toBe(true)
  expect((await call('me', undefined, initial.accessToken)).status).toBe(403)
  expect(
    (await call('change-password', { currentPassword: password, newPassword }, initial.accessToken))
      .status,
  ).toBe(200)
  expect((await call('refresh', { refreshToken: initial.refreshToken })).status).toBe(401)
  expect((await call('login', employee)).status).toBe(401)
  const staff = await login({ ...employee, password: newPassword })
  const read = 'read/' + companyId + '/' + branchId
  for (const path of ['me', read])
    expect((await call(path, undefined, staff.accessToken)).status).toBe(200)
  for (const path of [
    'admin',
    'company/' + companyId,
    'read/' + other + '/' + branchId,
    'read/' + companyId + '/' + second,
    'manage/' + companyId + '/' + branchId,
  ])
    expect((await call(path, undefined, staff.accessToken)).status).toBe(403)
  const checkAccess = async (readStatus: number, writeStatus: number) => {
    const visible = await db
      .select()
      .from(s.branches)
      .where(s.authorizedBranch(userId, { companyId, branchId }, 'employees.read'))
    expect(visible).toHaveLength(readStatus === 200 ? 1 : 0)
    expect((await call(read, undefined, staff.accessToken)).status).toBe(readStatus)
    expect((await call('write/' + companyId + '/' + branchId, {}, staff.accessToken)).status).toBe(
      writeStatus,
    )
    expect((await call('export/' + companyId + '/' + branchId, {}, staff.accessToken)).status).toBe(
      readStatus,
    )
  }
  const day = 86400000
  async function term(
    ends: number,
    status: 'ACTIVE' | 'TRIAL' = 'ACTIVE',
    cancelAtEnd = false,
    suspended = false,
    start = -30,
  ) {
    await db
      .update(s.subscriptions)
      .set({
        status,
        starts: new Date(Date.now() + start * day),
        ends: new Date(Date.now() + ends * day),
        cancelAtEnd,
        suspended,
      })
      .where(eq(s.subscriptions.companyId, companyId))
  }
  await checkAccess(200, 200)
  expect(
    (await call(read, undefined, staff.accessToken)).headers.get('X-Subscription-Warning'),
  ).toBe('renewal-due')
  await term(-2)
  await checkAccess(200, 200)
  expect(
    (await call(read, undefined, staff.accessToken)).headers.get('X-Subscription-Warning'),
  ).toBe('grace')
  await term(-8)
  await checkAccess(200, 403)
  await term(-1, 'TRIAL')
  await checkAccess(200, 403)
  await term(-1, 'ACTIVE', true)
  await checkAccess(200, 403)
  await term(3, 'ACTIVE', false, true)
  await checkAccess(401, 401)
  expect((await call('me', undefined, boss.accessToken)).status).toBe(401)
  await term(5, 'ACTIVE', false, false, 2)
  await checkAccess(401, 401)
  await term(5)
  await db
    .update(s.companies)
    .set({ status: 'INACTIVE', suspended: true })
    .where(eq(s.companies.id, companyId))
  await checkAccess(401, 401)
  await db
    .update(s.companies)
    .set({ status: 'ACTIVE', suspended: false })
    .where(eq(s.companies.id, companyId))
  const pair = await Promise.all(
    [1, 2].map(() => call('refresh', { refreshToken: staff.refreshToken })),
  )
  expect(pair.map((r) => r.status).sort()).toEqual([200, 401])
  const rotated = tokensSchema.parse(await pair.find((r) => r.ok)!.json())
  expect((await call('me', undefined, staff.accessToken)).status).toBe(401)
  expect((await call('logout', {}, rotated.accessToken)).status).toBe(200)
  expect((await call('refresh', { refreshToken: rotated.refreshToken })).status).toBe(401)
  await db.update(s.users).set({ status: 'INACTIVE' }).where(eq(s.users.id, admin))

  expect((await call('login', { email, password })).status).toBe(401)
  await db
    .update(s.sessions)
    .set({ accessExpiresAt: new Date(0) })
    .where(eq(s.sessions.userId, owner))
  expect((await call('me', undefined, boss.accessToken)).status).toBe(401)
  const events = await db.select().from(s.authEvents)
  expect(events.some((e) => e.event === 'password_changed')).toBe(true)
  expect(JSON.stringify(events)).not.toContain(password)
  await db.update(s.loginLimits).set({ attempts: 60 })
  expect((await call('login', employee)).status).toBe(429)
}
