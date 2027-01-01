import { useState } from 'react'
import {
  companyPermissions,
  administrative,
  effectivePermissions,
  type Directory,
} from '@saree/api-contracts/devices'
import { Button, Panel, Field, DataTable } from './patterns'
import type { PageProps } from './directory'

type Member = Directory['members'][number]
type Job = Directory['templates'][number]
type Right = Job['permissions'][number]
const labels: Record<Right, string> = {
  'branches.read': 'View branches',
  'branches.create': 'Create branches',
  'branches.update': 'Edit branches',
  'employees.read': 'View users and sessions',
  'employees.create': 'Create staff',
  'employees.update': 'Edit staff, reset passwords and end sessions',
  'roles.manage': 'Manage permissions and templates',
}
const group = (k: Right) => (administrative(k) ? 'User Management' : 'Branches')
function toggle<T>(items: T[], id: T) {
  return items.includes(id) ? items.filter((x) => x !== id) : [...items, id]
}
const tabs = [
  'Modules & Pages',
  'Actions',
  'Branch Access',
  'Device & Platform Access',
  'Additional Restrictions',
]
export function Access(props: PageProps & { selected: string; pick: (s: string) => void }) {
  const [q, search] = useState('')
  const list = props.data.members.filter(
    (m) => !m.protected && (m.name + ' ' + m.username).toLowerCase().includes(q.toLowerCase()),
  )
  const preset = props.data.templates.find((t) => t.id === props.selected)
  const eligible = list.filter(
    (m) => !preset?.permissions.some(administrative) || m.role === 'COMPANY_ADMIN',
  )
  const m = eligible.find((v) => v.id === props.selected) ?? eligible[0]
  return (
    <Panel title="User access" extra="Settings / Company permissions">
      <div className="tools">
        <Field
          placeholder="Find user"
          aria-label="Find user"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Select account"
          value={m?.id ?? ''}
          onChange={(e) => props.pick(e.target.value)}
        >
          {eligible.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} · {v.username}
            </option>
          ))}
        </select>
        {m && (
          <span>
            {m.role === 'COMPANY_ADMIN' ? 'Administrator' : 'Staff'} · {m.status.toLowerCase()}
          </span>
        )}
      </div>
      {m ? (
        <Editor key={m.id} {...props} member={m} preset={preset?.id} />
      ) : (
        <p className="empty">No matching editable accounts.</p>
      )}
    </Panel>
  )
}
function Editor({
  data,
  user,
  member: m,
  ask,
  preset,
}: PageProps & { member: Member; preset: string | undefined }) {
  const [tab, open] = useState(0),
    [allowed, allow] = useState(m.allowed),
    [denied, deny] = useState(m.denied),
    [branches, assign] = useState(m.branches),
    [devices, restrict] = useState(m.devices),
    [templateId, link] = useState(preset ?? m.templateId)
  const owner = user.roles.includes('COMPANY_OWNER'),
    admin = m.role === 'COMPANY_ADMIN'
  const jobs = data.templates.filter((t) => admin || !t.permissions.some(administrative))
  const inherited = [...m.base, ...(jobs.find((t) => t.id === templateId)?.permissions ?? [])]
  const effective = effectivePermissions(inherited, allowed, denied, admin)
  const valid =
    branches.length > 0 &&
    allowed.every((k) => effective.includes(k)) &&
    devices.every((id) =>
      data.devices.some(
        (d) => d.id === id && branches.includes(d.branchId) && d.status === 'Registered',
      ),
    )
  return (
    <>
      <div className="tools">
        <label>
          Live template
          <select value={templateId ?? ''} onChange={(e) => link(e.target.value || null)}>
            <option value="">No template</option>
            {jobs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <span className="grow">
          Individual decisions override the template. Deny takes priority.
        </span>
        <Button
          className="primary"
          disabled={!valid}
          onClick={() =>
            ask({ kind: 'access', id: m.id, branches, devices, templateId, allowed, denied })
          }
        >
          Save access
        </Button>
      </div>
      <div className="tools tabs">
        {tabs.map((t, i) => (
          <Button aria-pressed={tab === i} key={t} onClick={() => open(i)}>
            {t}
          </Button>
        ))}
      </div>
      {tab < 2 && (
        <>
          <DataTable
            columns={['Settings page', 'Permission', 'Source', 'Override', 'Effective access']}
            rows={companyPermissions
              .filter((k) => k.endsWith('.read') === (tab === 0))
              .map((k) => {
                const blocked =
                  (administrative(k) && !admin) || (!owner && !user.permissions.includes(k))
                const value = denied.includes(k)
                  ? 'Deny'
                  : allowed.includes(k)
                    ? 'Allow'
                    : 'Inherit'
                return {
                  id: k,
                  cells: [
                    group(k),
                    labels[k],
                    inherited.includes(k) ? 'Inherited' : 'No grant',
                    <select
                      aria-label={labels[k]}
                      disabled={blocked}
                      value={value}
                      onChange={(e) => {
                        allow([
                          ...allowed.filter((v) => v !== k),
                          ...(e.target.value === 'Allow' ? [k] : []),
                        ])
                        deny([
                          ...denied.filter((v) => v !== k),
                          ...(e.target.value === 'Deny' ? [k] : []),
                        ])
                      }}
                    >
                      {['Inherit', 'Allow', 'Deny'].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>,
                    blocked
                      ? 'Restricted'
                      : effective.includes(k)
                        ? 'Enabled'
                        : value === 'Deny'
                          ? 'Denied'
                          : inherited.includes(k) || value === 'Allow'
                            ? 'Requires View'
                            : 'Disabled',
                  ],
                }
              })}
            empty="No permissions available."
          />
          <p>
            Actions require View on the corresponding page. Staff cannot manage accounts. Branch
            role grants apply only at their assigned branch.
          </p>
        </>
      )}
      {tab === 2 && (
        <>
          <p>Select at least one active branch.</p>
          <div className="checks">
            {data.branches.map((b) => (
              <label key={b.id}>
                <input
                  type="checkbox"
                  checked={branches.includes(b.id)}
                  onChange={() => assign(toggle(branches, b.id))}
                />
                {b.name}
              </label>
            ))}
          </div>
        </>
      )}
      {tab === 3 && (
        <>
          <p>
            {owner
              ? 'Select devices to restrict sign-in. No selection permits any authorized device at assigned branches.'
              : 'Only owners can restrict registered devices.'}
          </p>
          <div className="checks">
            {data.devices.map((d) => (
              <label key={d.id}>
                <input
                  type="checkbox"
                  checked={devices.includes(d.id)}
                  disabled={
                    !devices.includes(d.id) &&
                    (!branches.includes(d.branchId) || d.status !== 'Registered')
                  }
                  onChange={() => restrict(toggle(devices, d.id))}
                />
                {d.name} · {d.status}
              </label>
            ))}
          </div>
        </>
      )}
      {tab === 4 && (
        <p>
          Field restrictions, financial visibility, phone and tablet access, approval, cancellation,
          printing, imports and exports are unavailable until their features are implemented.
        </p>
      )}
      {!valid && (
        <p role="alert">
          Select a branch, check device assignments and enable View before granting actions.
        </p>
      )}
    </>
  )
}
export function Templates({
  data,
  user,
  ask,
  configure,
}: PageProps & { configure: (id: string) => void }) {
  const [item, edit] = useState<Partial<Job>>(),
    [keys, set] = useState<Right[]>([])
  const owner = user.roles.includes('COMPANY_OWNER')
  function start(job: Partial<Job>) {
    edit(job)
    set(job.permissions ?? [])
  }
  const valid = effectivePermissions(keys, [], [], true).length === keys.length
  return (
    <>
      <Panel title="Job responsibilities" extra="One live template per account">
        <div className="tools">
          <span className="grow">
            Updates apply to assigned users. Account roles stay separate.
          </span>
          <Button className="primary" onClick={() => start({})}>
            Create template
          </Button>
        </div>
        <DataTable
          columns={['Template', 'Permissions', 'Assigned users', 'Actions']}
          empty="Create a job template to reuse permissions."
          rows={data.templates.map((t) => ({
            id: t.id,
            cells: [
              t.name,
              t.permissions.length,
              t.assigned,
              <div className="inline">
                <Button disabled={t.protected} onClick={() => start(t)}>
                  Edit
                </Button>
                <Button
                  onClick={() => start({ name: t.name + ' copy', permissions: t.permissions })}
                >
                  Duplicate
                </Button>
                <Button
                  disabled={
                    !data.members.some(
                      (m) =>
                        !m.protected &&
                        (!t.permissions.some(administrative) || m.role === 'COMPANY_ADMIN'),
                    )
                  }
                  onClick={() => configure(t.id)}
                >
                  Assign in Access
                </Button>
                <Button
                  disabled={t.protected || !!t.assigned}
                  onClick={() => ask({ kind: 'delete', id: t.id })}
                >
                  Delete
                </Button>
              </div>,
            ],
          }))}
        />
      </Panel>
      {item && (
        <Panel title={item.id ? 'Edit template' : 'New template'}>
          <form
            key={item.name ?? ''}
            onSubmit={(e) => {
              e.preventDefault()
              ask({
                kind: 'template',
                id: item.id,
                name: String(new FormData(e.currentTarget).get('name')),
                permissions: keys,
              })
            }}
          >
            <div className="tools">
              <Field
                name="name"
                placeholder="Template name"
                aria-label="Template name"
                maxLength={120}
                required
                defaultValue={item.name}
              />
              <Button className="primary" disabled={!valid} type="submit">
                Save template
              </Button>
              <Button onClick={() => edit(undefined)}>Cancel</Button>
            </div>
            <div className="checks">
              {companyPermissions.map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    disabled={
                      (!owner && (administrative(k) || !user.permissions.includes(k))) ||
                      (administrative(k) &&
                        data.members.some((m) => m.templateId === item.id && m.role === 'EMPLOYEE'))
                    }
                    checked={keys.includes(k)}
                    onChange={() => set(toggle(keys, k))}
                  />
                  {labels[k]}
                </label>
              ))}
            </div>
            <p>
              Include View before adding actions. User management permissions are for administrators
              only.
            </p>
          </form>
        </Panel>
      )}
    </>
  )
}
