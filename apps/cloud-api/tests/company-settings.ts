import { expect } from 'vitest'
import type { Tx } from '../src/admin/core'
import type { Principal } from '../src/auth/store'
import { configureCompany } from '../src/auth/settings'
import {
  settingsOperation,
  type SettingsRequest,
  type UserAccess,
  type SettingsOperation,
} from '@saree/api-contracts/devices'
import { companies } from '@saree/db-postgres'
import { eq } from 'drizzle-orm'
export async function checkSettings(db: Tx, p: Principal, companyId: string, branchId: string) {
  const id = () => crypto.randomUUID()
  const u: UserAccess = {
    userId: p.account.user.id,
    membershipId: id(),
    name: 'Owner',
    roles: ['COMPANY_OWNER'],
    permissions: [],
    companyId,
    branchId,
    readOnly: false,
    branches: [{ id: branchId, name: 'Store' }],
  }
  const env = { COMPANY_FILE_KEY: btoa(id().slice(0, 32)) }
  const read = async (user = u) => (await configureCompany(db, user, p, {}, env)).configuration!
  const save = (version: string, operation: SettingsOperation, advance = false, user = u) => {
    const req: SettingsRequest = {
      change: { version, operation, advance, reason: 'Isolated company check' },
    }
    return configureCompany(db, user, p, req, env)
  }
  const first = await read()
  expect(first.profile?.name).toBe('Textiles')
  expect(first.stage).toBe(0)
  expect(first.existing).toBe(false)
  const next = { kind: 'progress', pause: false } as const
  expect((await save(first.version, next, true)).target).toBe(companyId)
  expect((await save(first.version, next, true)).error).toBe('conflict')
  const second = await read()
  expect(second.stage).toBe(1)
  const delegate = {
    ...u,
    roles: ['COMPANY_ADMIN'],
    permissions: ['profile.read', 'branches.read'],
  }
  const limited = await read(delegate)
  expect(limited.branches).toHaveLength(1)
  expect(limited.preferences).toBeUndefined()
  expect(
    (await save(limited.version, { kind: 'profile', fields: { city: 'Trial' } }, false, delegate))
      .error,
  ).toBe('forbidden')
  expect(
    (
      await save(
        second.version,
        { kind: 'profile', fields: { city: 'Salem', pan: 'ABCDE1234F' } },
        true,
      )
    ).target,
  ).toBe(companyId)
  expect((await read({ ...u, membershipId: id() })).stage).toBe(2)
  const updated = await read()
  expect(updated.profile).toMatchObject({ city: 'Salem', pan: '••••234F' })
  expect((await read(delegate)).profile?.pan).toBe('')
  expect(updated.stage).toBe(2)
  expect(
    (await save(updated.version, { kind: 'status', id: branchId, status: 'INACTIVE' })).error,
  ).toBe('forbidden')
  expect(settingsOperation.safeParse({ kind: 'logo', pixels: '<svg/>' }).success).toBe(false)
  const pixels = btoa('a'.repeat(6400))
  await save(updated.version, { kind: 'logo', pixels })
  expect((await read()).profile?.pixels).toBe(pixels)
  expect(
    (await db.select().from(companies).where(eq(companies.id, companyId)))[0]?.logo,
  ).not.toContain(pixels)
  await save((await read()).version, { kind: 'logo', pixels: null })
  const add = {
    kind: 'branch',
    values: {
      name: 'Test Office',
      code: 'OFFICE',
      address: '',
      phone: '',
      email: '',
      deploymentMode: 'LOCAL',
    },
  } as const
  const added = await save((await read()).version, add)
  expect(added.target).toBeDefined()
  expect(
    (await save((await read()).version, { ...add, values: { ...add.values, code: 'MORE' } })).error,
  ).toBe('capacity')
  for (const status of ['ARCHIVED', 'RESTORE', 'ACTIVE', 'ARCHIVED'] as const)
    expect(
      (await save((await read()).version, { kind: 'status', status, id: added.target! })).target,
    ).toBe(added.target)
  for (let i = 2; i < 5; i++)
    expect((await save((await read()).version, next, true)).target).toBe(companyId)
  expect((await read()).stage).toBe(5)
  expect((await save((await read()).version, next, true)).error).toBe('forbidden')
}
