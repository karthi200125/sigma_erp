import { expect, it } from 'vitest'
import { access, draft, override, differences, rightsFor, pages, type Member } from './access-model'
import { companyPermissions, type Directory } from '@saree/api-contracts/devices'
const templateId = crypto.randomUUID()
const member: Member = {
  id: crypto.randomUUID(),
  branches: [crypto.randomUUID()],
  name: 'Operator',
  role: 'EMPLOYEE',
  username: 'operator',
  status: 'ACTIVE',
  base: [],
  allowed: [],
  denied: [],
  devices: [],
  protected: false,
  templateId,
  pending: false,
}
const data: Directory = {
  version: '',
  recent: true,
  branches: [],
  devices: [],
  events: [],
  sessions: [],
  members: [member],
  templates: [
    {
      id: templateId,
      name: 'Office',
      assigned: 1,
      protected: false,
      permissions: ['branches.read', 'branches.update'],
    },
  ],
}
it('clears inherited actions with View and restores inheritance without sticky grants', () => {
  const initial = draft(member),
    { base } = access(data, member, initial)
  const cleared = override(
    initial,
    base,
    rightsFor(pages.find((p) => p.view === 'branches.read')!),
    false,
  )
  expect(access(data, member, cleared).enabled).toEqual([])
  expect(differences(data, member, cleared)).toHaveLength(2)
  const view = override(cleared, base, ['branches.read'], true)
  expect(access(data, member, view).enabled).toEqual(['branches.read'])
  expect(override(view, base, ['branches.update'], true)).toEqual(initial)
  expect(member.denied).toEqual([])
})
it('uses registered permissions once and never projects administrative rights to staff', () => {
  expect(pages.flatMap(rightsFor).sort()).toEqual([...companyPermissions].sort())
  expect(
    access(data, member, {
      ...draft(member),
      allowed: [...companyPermissions],
      denied: ['branches.read'],
    }).enabled,
  ).toEqual([])
})
it('reviews branch, device and template differences without exposing identifiers', () => {
  const next = { ...draft(member), templateId: null, branches: [], devices: [crypto.randomUUID()] }
  const lines = differences(data, member, next)
  expect(lines).toHaveLength(5)
  expect(lines.join(' ')).not.toContain(next.devices[0])
})
