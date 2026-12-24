import { randomUUID } from 'node:crypto'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { it, expect } from 'vitest'
import { publicUserSchema } from '@saree/validation'
import { companyRoles, platformGrants } from '@saree/permissions'
import { bootstrap } from '../tools/bootstrap'
import { seed } from '../tools/seed'
import * as s from '../src'

it('rejects authentication fields on public profiles', () => {
  const profile = {
    id: randomUUID(),
    username: 'test',
    status: 'ACTIVE',
    profileImage: null,
    fullName: 'Test',
  }
  expect(publicUserSchema.parse(profile)).toEqual(profile)
  for (const key of ['passwordHash', 'tokenHash', 'email'])
    expect(publicUserSchema.safeParse({ ...profile, [key]: 'hidden' }).success).toBe(false)
})

const url = process.env.SAREE_TEST_DATABASE_URL
it.skipIf(!url)(
  'checks migrations, identities, platform and company grants on an empty disposable database',
  async () => {
    if (!url || !new URL(url).pathname.startsWith('/saree_test_'))
      throw new Error('Use a disposable saree_test_ database')
    const db = drizzle(url)
    try {
      const config = { migrationsFolder: './migrations' }
      await migrate(db, config)
      await migrate(db, config)
      const companyId = randomUUID(),
        other = randomUUID(),
        now = new Date()
      const audit = { createdAt: now, updatedAt: now, status: 'ACTIVE' as const }
      await db
        .insert(s.companies)
        .values([companyId, other].map((id) => ({ id, name: 'Test', code: id, ...audit })))
      const planId = randomUUID()
      await db.insert(s.plans).values({ id: planId, name: 'Test', status: 'PUBLISHED', terms: {} })
      await db.insert(s.subscriptions).values({
        companyId,
        planId,
        status: 'ACTIVE',
        terms: {},
        starts: new Date(Date.now() - 10000),
        ends: new Date(Date.now() + 86400000),
      })
      await seed(db, companyId)
      await seed(db, companyId)
      expect(await db.select().from(s.platformRolePermissions)).toHaveLength(platformGrants.length)
      expect(await db.select().from(s.roles)).toHaveLength(companyRoles.length)
      const credentials = {
        ADMIN_PASSWORD: randomUUID(),
        ADMIN_USERNAME: 'Tester',
        ADMIN_EMAIL: 'Test@example.org',
        ADMIN_FULL_NAME: 'Test',
      }
      await bootstrap(db, credentials)
      await bootstrap(db, credentials)
      await expect(
        bootstrap(db, {
          ...credentials,
          ADMIN_USERNAME: 'other',
          ADMIN_EMAIL: 'other@example.org',
        }),
      ).rejects.toThrow('Already bootstrapped')
      const [user] = await db.select().from(s.users)
      if (!user) throw new Error('Missing user')
      expect(user.passwordHash).toMatch(/^pbkdf2-sha256\$/)
      expect(user.passwordHash).not.toContain(credentials.ADMIN_PASSWORD)
      expect(await db.select().from(s.companyMemberships)).toHaveLength(0)
      for (const override of [{ email: 'another@example.org' }, { username: 'another' }]) {
        await expect(
          db
            .insert(s.users)
            .values({ ...user, ...override, id: randomUUID() })
            .execute(),
        ).rejects.toMatchObject({ cause: { code: '23505' } })
      }
      const membershipId = randomUUID(),
        branchId = randomUUID()
      await db
        .insert(s.companyMemberships)
        .values({ id: membershipId, companyId, userId: user.id, joinedAt: now, ...audit })
      await db.insert(s.branches).values({
        id: branchId,
        companyId: other,
        code: 'HQ',
        name: 'Test',
        isHeadOffice: true,
        deploymentMode: 'CLOUD',
        ...audit,
      })
      await expect(
        db
          .insert(s.branchMemberships)
          .values({ companyId, membershipId, branchId, ...audit })
          .execute(),
      ).rejects.toMatchObject({ cause: { code: '23503' } })
      const allowed = () =>
        db
          .select()
          .from(s.branches)
          .where(s.authorizedBranch(user.id, { companyId: other, branchId }, 'branches.read'))
      expect(await allowed()).toHaveLength(0)
      const ownBranch = randomUUID()
      await db.insert(s.branches).values({
        id: ownBranch,
        companyId,
        code: 'HQ',
        name: 'Test',
        isHeadOffice: true,
        deploymentMode: 'CLOUD',
        ...audit,
      })
      await db
        .insert(s.branchMemberships)
        .values({ companyId, membershipId, branchId: ownBranch, ...audit })
      const owner = (await db.select().from(s.roles)).find(
        (r) => r.companyId === companyId && r.key === 'COMPANY_OWNER',
      )!
      await db.insert(s.membershipRoles).values({ companyId, membershipId, roleId: owner.id })
      expect(
        await db
          .select()
          .from(s.branches)
          .where(s.authorizedBranch(user.id, { companyId, branchId: ownBranch }, 'branches.read')),
      ).toHaveLength(1)
      expect(await allowed()).toHaveLength(0)
    } finally {
      await db.$client.end()
    }
  },
  30000,
)
