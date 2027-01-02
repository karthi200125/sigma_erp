import {
  companyPermissions,
  effectivePermissions,
  type Directory,
  type DirectoryChange,
} from '@saree/api-contracts/devices'
export type Member = Directory['members'][number]
export type Job = Directory['templates'][number]
export type Right = Job['permissions'][number]
export type Draft = Extract<DirectoryChange, { kind: 'access' }>
export const roles = { COMPANY_OWNER: 'Owner', COMPANY_ADMIN: 'Administrator', EMPLOYEE: 'Staff' }
export const names: Record<Right, string> = {
  'profile.read': 'View company profile',
  'profile.update': 'Edit company profile',
  'preferences.read': 'View business preferences',
  'preferences.update': 'Edit business preferences',
  'branches.read': 'View branches',
  'branches.create': 'Add branches',
  'branches.update': 'Edit branches',
  'employees.read': 'View employees and sessions',
  'employees.create': 'Add staff',
  'employees.update': 'Edit staff, reset passwords and sign out staff',
  'roles.manage': 'Manage permissions and templates',
}
export const pages = [
  { module: 'Settings', title: 'Company Profile', view: 'profile.read' as Right },
  { module: 'Settings', title: 'Business Preferences', view: 'preferences.read' as Right },
  { module: 'Settings', title: 'Branches', view: 'branches.read' as Right },
  { module: 'Settings', title: 'User Management', view: 'employees.read' as Right },
]
export const rightsFor = (page: (typeof pages)[number]) =>
  companyPermissions.filter(
    (k) => (k === 'roles.manage' ? 'employees' : k.split('.')[0]) === page.view.split('.')[0],
  )
export function draft(m: Member): Draft {
  const { id, allowed, denied, branches, devices, templateId } = m
  return { kind: 'access', id, allowed, denied, branches, devices, templateId }
}
export function access(data: Directory, m: Member, d: Draft) {
  const base = [
    ...m.base,
    ...(data.templates.find((t) => t.id === d.templateId)?.permissions ?? []),
  ]
  const admin = m.role === 'COMPANY_ADMIN'
  return { base, enabled: effectivePermissions(base, d.allowed, d.denied, admin) }
}
export function toggle<T>(list: T[], key: T) {
  return list.includes(key) ? list.filter((v) => v !== key) : [...list, key]
}
// Returning to the template's setting removes the individual choice.
export function override(d: Draft, base: Right[], keys: Right[], on: boolean) {
  const allowed = d.allowed.filter((k) => !keys.includes(k)),
    denied = d.denied.filter((k) => !keys.includes(k))
  for (const k of keys) if (on !== base.includes(k)) (on ? allowed : denied).push(k)
  return { ...d, allowed, denied }
}
export const different = (a: string[], b: string[]) =>
  a.length !== b.length || a.some((x) => !b.includes(x))
export function differences(data: Directory, m: Member, d: Draft) {
  const before = access(data, m, draft(m)).enabled,
    after = access(data, m, d).enabled
  const lines: string[] = []
  if (m.templateId !== d.templateId)
    lines.push(
      'Template → ' + (data.templates.find((t) => t.id === d.templateId)?.name ?? 'No template'),
    )
  for (const k of companyPermissions) {
    if (before.includes(k) !== after.includes(k))
      lines.push((after.includes(k) ? 'Enable · ' : 'Disable · ') + names[k])
    else if (
      d.allowed.includes(k) !== m.allowed.includes(k) ||
      d.denied.includes(k) !== m.denied.includes(k)
    )
      lines.push(
        (d.denied.includes(k)
          ? 'Restrict · '
          : d.allowed.includes(k)
            ? 'Always allow · '
            : 'Follow template · ') + names[k],
      )
  }
  if (different(m.branches, d.branches))
    lines.push(
      'Branches → ' +
        (data.branches
          .filter((b) => d.branches.includes(b.id))
          .map((b) => b.name)
          .join(', ') || 'None'),
    )
  if (different(m.devices, d.devices))
    lines.push(
      'Devices → ' +
        (data.devices
          .filter((b) => d.devices.includes(b.id))
          .map((b) => b.name)
          .join(', ') || 'All authorized devices'),
    )
  return lines
}
