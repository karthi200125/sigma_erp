import { expect, it } from 'vitest'
import { effectivePermissions } from '@saree/api-contracts/devices'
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
  expect(staff.resolve('/settings/user-management')).toBeUndefined()
  expect(staff.search('Company Profile')).toHaveLength(0)
  expect(staff.resolve('/settings/my-profile')).toBeDefined()
  const delegated = navigation({ ...user, roles: ['COMPANY_ADMIN'], permissions: ['profile.read'] })
  expect(delegated.resolve('/settings/company-profile')).toBeDefined()
  expect(delegated.resolve('/settings/business-preferences')).toBeUndefined()
  expect(delegated.search('நிறுவன விவரம்').some((x) => x.title === 'Company Profile')).toBe(true)
  expect(staff.search('Weaver Ledger')).toHaveLength(0)
  expect(staff.resolve('/home/workspace')).toBeDefined()
  expect(
    navigation({ ...user, permissions: ['employees.read'] }).resolve('/settings/user-management'),
  ).toBeUndefined()
  const admin = navigation({ ...user, roles: ['COMPANY_ADMIN'], permissions: ['employees.read'] })
  expect(admin.resolve('/settings/user-management')).toBeDefined()
  expect(admin.resolve('/settings/access-and-permissions')).toBeUndefined()
  expect(admin.resolve('/settings/activity-logs')).toBeUndefined()
  const owner = navigation({ ...user, roles: ['COMPANY_OWNER'] })
  expect(owner.visible).toHaveLength(12)
  expect(owner.search('நெசவு').some((i) => i.route === '/weaving/weaver-ledger')).toBe(true)
  expect(owner.resolve('/home/workspace')).toBeUndefined()
  expect(navigation({ ...user, branchId: crypto.randomUUID() }).visible).toHaveLength(0)
})

it('denies administrative permissions for staff and applies dependencies after overrides', () => {
  expect(effectivePermissions(['employees.read'], ['roles.manage'], [], false)).toEqual([])
  expect(
    effectivePermissions(
      ['branches.read', 'branches.create'],
      ['branches.update'],
      ['branches.read'],
      true,
    ),
  ).toEqual([])
  expect(effectivePermissions(['employees.read'], ['roles.manage'], [], true)).toEqual([
    'employees.read',
    'roles.manage',
  ])
})
