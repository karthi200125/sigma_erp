export const platformRoles = ['SUPER_ADMIN'] as const
export const platformPermissions = [
  'companies.create',
  'companies.read',
  'companies.update',
] as const
export const companyRoles = [
  'COMPANY_OWNER',
  'COMPANY_ADMIN',
  'BRANCH_MANAGER',
  'ACCOUNTANT',
  'DATA_ENTRY_OPERATOR',
  'INVENTORY_MANAGER',
] as const
export const companyPermissions = [
  'profile.read',
  'profile.update',
  'preferences.read',
  'preferences.update',
  'branches.create',
  'branches.read',
  'branches.update',
  'employees.create',
  'employees.read',
  'employees.update',
  'roles.manage',
] as const
export type CompanyPermission = (typeof companyPermissions)[number]
export type PlatformPermission = (typeof platformPermissions)[number]
export type CompanyRoleTemplate = (typeof companyRoles)[number]
export type PlatformRole = (typeof platformRoles)[number]

// Development fixtures only. No implied grants for unconfigured roles.
export const templates = companyRoles.map((key) => ({
  key,
  permissions: key === 'COMPANY_OWNER' ? companyPermissions : [],
}))
export const platformGrants = platformRoles.flatMap((roleKey) =>
  platformPermissions.map((permissionKey) => ({ roleKey, permissionKey })),
)
export const companyLevelRoles = ['COMPANY_OWNER', 'COMPANY_ADMIN'] as const
export function hasGrant(
  grants: readonly { role: string; permission: string | null }[],
  requirement: { role: string } | { permission: string },
) {
  return grants.some((grant) =>
    'role' in requirement
      ? grant.role === requirement.role
      : grant.permission === requirement.permission,
  )
}

// Only the platform path can perform destructive device management.
export const deviceManagers = {
  platform: 'SUPER_ADMIN',
  portal: 'COMPANY_OWNER',
  desktop: ['COMPANY_OWNER', 'COMPANY_ADMIN'],
} as const

export const administrative = (key: string) =>
  key.startsWith('profile.') ||
  key.startsWith('preferences.') ||
  key.startsWith('employees.') ||
  key === 'roles.manage'
export function effectivePermissions(
  base: string[],
  allow: string[],
  deny: string[],
  administrator: boolean,
) {
  const selected = companyPermissions.filter(
    (k) =>
      (base.includes(k) || allow.includes(k)) &&
      !deny.includes(k) &&
      (!administrative(k) || administrator),
  )
  return selected.filter(
    (k) =>
      k.endsWith('.read') ||
      selected.some(
        (read) => read === (k === 'roles.manage' ? 'employees.read' : k.split('.')[0] + '.read'),
      ),
  )
}
export function managesUsers(user: { roles: string[]; permissions: string[] }) {
  return (
    user.roles.includes('COMPANY_OWNER') ||
    (user.roles.includes('COMPANY_ADMIN') && user.permissions.includes('employees.read'))
  )
}
