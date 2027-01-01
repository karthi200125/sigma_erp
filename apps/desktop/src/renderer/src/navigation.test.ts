import { expect, it } from 'vitest'
import { navigation } from './navigation'
import type { UserAccess } from '@saree/api-contracts/devices'

it('projects only allowed pages into navigation, search and route resolution', () => {
  const branchId = crypto.randomUUID()
  const user: UserAccess = {
    userId: crypto.randomUUID(),
    companyId: crypto.randomUUID(),
    membershipId: crypto.randomUUID(),
    name: 'Tester',
    branchId,
    roles: ['EMPLOYEE'],
    permissions: [],
    branches: [{ id: branchId, name: 'Test' }],
    readOnly: false,
  }
  const staff = navigation(user)
  expect(staff.resolve('/settings/users-and-roles')).toBeUndefined()
  expect(staff.search('Weaver Ledger')).toHaveLength(0)
  expect(staff.resolve('/home/workspace')).toBeDefined()
  expect(
    navigation({ ...user, permissions: ['employees.read'] }).resolve('/settings/users-and-roles'),
  ).toBeDefined()
  const owner = navigation({ ...user, roles: ['COMPANY_OWNER'] })
  expect(owner.visible).toHaveLength(12)
  expect(owner.search('நெசவு').some((i) => i.route === '/weaving/weaver-ledger')).toBe(true)
  expect(owner.resolve('/home/workspace')).toBeUndefined()
  expect(navigation({ ...user, branchId: crypto.randomUUID() }).visible).toHaveLength(0)
})
