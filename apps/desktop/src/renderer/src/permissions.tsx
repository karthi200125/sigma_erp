import './access.css'
import {
  ShieldCheck,
  Building2,
  Monitor,
  SlidersHorizontal,
  Tablet,
  Smartphone,
  Clock,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import {
  administrative,
  companyPermissions,
  effectivePermissions,
} from '@saree/api-contracts/devices'
import { Button, Field, DataTable } from './patterns'
import { Matrix, Round, Find, SaveBar, useDraft } from './people-controls'
import {
  access,
  draft,
  roles,
  toggle,
  differences,
  override,
  names,
  different,
  type Member,
  type Job,
  type Right,
} from './access-model'
import type { PageProps } from './directory'

const tabs: [string, LucideIcon][] = [
  ['Page & Action Access', ShieldCheck],
  ['Allowed Branches', Building2],
  ['Allowed Devices', Monitor],
  ['Other Restrictions', SlidersHorizontal],
]
function Unavailable({
  icon: Icon,
  label,
  device = false,
}: {
  icon: LucideIcon
  label: string
  device?: boolean
}) {
  return (
    <label className="option unavailable">
      <Icon />
      <span className="grow">
        <strong>{label}</strong>
        <small>{device ? 'Not available yet' : 'Coming soon. It has no effect today.'}</small>
      </span>
      <input type="checkbox" disabled />
    </label>
  )
}
export function Access(props: PageProps & { selected: string; pick: (id: string) => void }) {
  const { data, selected, pick, guard } = props
  const [q, search] = useState(''),
    [preset] = useState(() => data.templates.find((t) => t.id === selected))
  const eligible = data.members.filter(
    (m) => !preset?.permissions.some(administrative) || m.role === 'COMPANY_ADMIN',
  )
  const m =
    eligible.find((v) => v.id === selected) ?? eligible.find((v) => !v.protected) ?? eligible[0]
  const list = eligible.filter((v) =>
    [v.name, v.username, roles[v.role]].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  return (
    <div className="access-layout">
      <section className="people" aria-label="Employees">
        <h2>Employees</h2>
        <Find label="Search employee" value={q} change={search} />
        <div className="people-list">
          {list.map((v) => (
            <button
              key={v.id}
              aria-pressed={v.id === m?.id}
              className="person"
              onClick={() => {
                if (m !== v && guard()) pick(v.id)
              }}
            >
              <b className="avatar">{v.name[0]}</b>
              <span>
                {v.name}
                <small>
                  {roles[v.role]}
                  {v.status !== 'ACTIVE' ? ' · ' + v.status.toLowerCase() : ''}
                </small>
              </span>
            </button>
          ))}
          {!list.length && <p>No matching employees.</p>}
        </div>
      </section>
      {m ? (
        <Editor key={m.id} {...props} member={m} preset={preset?.id} />
      ) : (
        <p>No employees available. Create an employee in User Management.</p>
      )}
    </div>
  )
}
function Editor({
  data,
  user,
  member: m,
  ask,
  preset,
  register,
}: PageProps & { member: Member; preset: string | undefined }) {
  const [tab, open] = useState(0),
    [d, set] = useState(() => ({ ...draft(m), templateId: preset ?? m.templateId }))
  const owner = user.roles.includes('COMPANY_OWNER'),
    admin = m.role === 'COMPANY_ADMIN'
  const jobs = data.templates.filter((t) => admin || !t.permissions.some(administrative))
  const { base, enabled } = access(data, m, d)
  const summary = differences(data, m, d)
  useDraft(!!summary.length, register)
  function lock(k: Right) {
    return administrative(k) && !admin
      ? 'Only administrators can receive administrative permissions.'
      : !owner && !user.permissions.includes(k)
        ? 'You cannot give a permission you do not have.'
        : ''
  }
  const assigned = data.branches
    .filter((b) => d.branches.includes(b.id))
    .map((b) => b.name)
    .join(', ')
  const blocked = !d.branches.length
    ? 'Choose at least one branch.'
    : d.devices.some(
          (id) =>
            !data.devices.some(
              (v) => v.id === id && v.status === 'Registered' && d.branches.includes(v.branchId),
            ),
        )
      ? 'Remove unavailable devices or restore their branch.'
      : d.allowed.some((k) => !enabled.includes(k))
        ? 'Enable View first or clear dependent actions.'
        : ''
  return (
    <section className="editor">
      <div className="summary">
        <div className="employee-card">
          <b className="avatar">{m.name[0]}</b>
          <div className="grow">
            <strong>{m.name}</strong>{' '}
            <small>{m.username.includes('@') ? m.username : '@' + m.username}</small>
            <div className="chips">
              <span>{roles[m.role]}</span>
              <span>{m.status === 'ACTIVE' ? 'Active' : m.status.toLowerCase()}</span>
              <span>{m.role === 'COMPANY_OWNER' ? 'All branches' : assigned || 'No branch'}</span>
            </div>
          </div>
        </div>
        {!m.protected && (
          <div>
            <small>Access template (saved settings for similar jobs)</small>
            <div className="segments">
              {[{ id: null, name: 'No template' }, ...jobs].map((t) => (
                <button
                  key={t.id ?? 'none'}
                  aria-pressed={t.id === d.templateId}
                  onClick={() => set({ ...d, templateId: t.id })}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {m.protected ? (
        <p>This account is protected. Choose an editable employee to change access.</p>
      ) : (
        <>
          <div className="tabs">
            {tabs.map(([t, Icon], i) => (
              <button aria-pressed={tab === i} key={t} onClick={() => open(i)}>
                <Icon />
                {t}
              </button>
            ))}
          </div>
          <div className="editor-body" key={tab} data-tab={tab}>
            {tab === 0 && (
              <Matrix
                enabled={enabled}
                lock={lock}
                update={(keys, on) => set(override(d, base, keys, on))}
                reset={(keys) => {
                  if (
                    (d.allowed.length || d.denied.length) &&
                    window.confirm(
                      'Reset the visible permissions in this group to the selected template?',
                    )
                  )
                    set({
                      ...d,
                      allowed: d.allowed.filter((k) => !keys.includes(k)),
                      denied: d.denied.filter((k) => !keys.includes(k)),
                    })
                }}
              />
            )}
            {tab === 1 && (
              <>
                <p>
                  {d.branches.length === 0 ? (
                    'Choose at least one branch.'
                  ) : (
                    <>
                      Can work in{' '}
                      <strong>
                        {d.branches.length === 1 ? 'one branch' : d.branches.length + ' branches'}
                      </strong>
                      {d.branches.length === 1 ? ' only.' : '.'}
                    </>
                  )}
                </p>
                {data.branches.map((b) => (
                  <Round
                    key={b.id}
                    label={b.name}
                    on={d.branches.includes(b.id)}
                    click={() => set({ ...d, branches: toggle(d.branches, b.id) })}
                  >
                    {b.name}
                  </Round>
                ))}
                <small>Role permissions for a branch apply only at that branch.</small>
              </>
            )}
            {tab === 2 && (
              <>
                <div className="option platform">
                  <Monitor />
                  <div className="grow">
                    <strong>Windows computers</strong>
                    <small>Use Sigma ERP on an approved office computer</small>
                  </div>
                  <ShieldCheck aria-label="Requires registration" />
                </div>
                <Unavailable icon={Tablet} label="Tablets" device />
                <Unavailable icon={Smartphone} label="Mobile phones" device />
                <p>
                  {owner
                    ? 'Choose specific computers below to limit sign-in. No selection allows all authorized computers in the chosen branches.'
                    : 'Only owners can change device access.'}
                </p>
                {data.devices.map((v) => {
                  const on = d.devices.includes(v.id)
                  return (
                    <Round
                      key={v.id}
                      on={on}
                      locked={
                        on
                          ? ''
                          : v.status !== 'Registered'
                            ? v.status
                            : !d.branches.includes(v.branchId)
                              ? 'Choose this branch first'
                              : ''
                      }
                      label={v.name}
                      click={() => set({ ...d, devices: toggle(d.devices, v.id) })}
                    >
                      {v.name} · {v.status}
                    </Round>
                  )
                })}
              </>
            )}
            {tab === 3 && (
              <>
                <Unavailable icon={Clock} label="Working hours only" />
                <Unavailable icon={Clock} label="Office network only" />
              </>
            )}
          </div>
          <SaveBar
            count={summary.length}
            blocked={blocked}
            discard={() => set(draft(m))}
            save={() => ask(d, summary)}
          />
        </>
      )}
    </section>
  )
}
export function Templates({
  data,
  user,
  ask,
  configure,
  register,
}: PageProps & { configure: (id: string) => void }) {
  const [item, edit] = useState<Partial<Job>>(),
    [keys, set] = useState<Right[]>([]),
    [name, rename] = useState(''),
    [q, search] = useState('')
  const owner = user.roles.includes('COMPANY_OWNER')
  const before = item?.id ? (item.permissions ?? []) : []
  const changed = companyPermissions.filter((k) => before.includes(k) !== keys.includes(k))
  const dirty = !!item && (different(before, keys) || name !== (item.id ? item.name : ''))
  useDraft(dirty, register)
  function start(v: Partial<Job>) {
    edit(v)
    set(v.permissions ?? [])
    rename(v.name ?? '')
  }
  if (!item)
    return (
      <section className="directory-list">
        <div className="tools">
          <Find label="Search templates" value={q} change={search} />
          <span className="grow">Reuse a set of permissions for a job.</span>
          <Button className="primary" onClick={() => start({})}>
            Create template
          </Button>
        </div>
        <DataTable
          columns={['Template', 'Includes', 'Employees', 'Actions']}
          empty="No matching templates. Create one to reuse permissions."
          rows={data.templates
            .filter((t) => t.name.toLowerCase().includes(q.toLowerCase()))
            .map((t) => ({
              id: t.id,
              cells: [
                <strong>{t.name}</strong>,
                t.permissions.map((k) => names[k]).join(', ') || 'No permissions',
                data.members
                  .filter((m) => m.templateId === t.id)
                  .map((m) => m.name)
                  .join(', ') || 'None',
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
                    Assign
                  </Button>
                  <Button
                    className="danger"
                    title={t.assigned ? 'Remove all assignments first' : 'Delete template'}
                    disabled={t.protected || !!t.assigned}
                    onClick={() =>
                      ask({ kind: 'delete', id: t.id }, ['No employees use this template.'])
                    }
                  >
                    Delete
                  </Button>
                </div>,
              ],
            }))}
        />
        <p>
          Changes apply to everyone using a template. Remove all assignments before deleting it.
        </p>
      </section>
    )
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault()
        ask({ kind: 'template', id: item.id, name, permissions: keys }, [
          name + ' · ' + (item.assigned ?? 0) + ' employees affected',
          ...changed.map((k) => (keys.includes(k) ? 'Enable · ' : 'Disable · ') + names[k]),
        ])
      }}
    >
      <div className="summary">
        <label>
          Template name
          <Field value={name} required maxLength={120} onChange={(e) => rename(e.target.value)} />
        </label>
        <p>
          Saving updates {item.assigned ?? 0} assigned employees. Individual choices still apply.
        </p>
      </div>
      <div className="editor-body">
        <Matrix
          enabled={effectivePermissions(keys, [], [], true)}
          lock={(k) =>
            administrative(k) &&
            (!owner || data.members.some((m) => m.templateId === item.id && m.role === 'EMPLOYEE'))
              ? 'Employee management is reserved for administrators.'
              : !owner && !user.permissions.includes(k)
                ? 'Outside your permissions.'
                : ''
          }
          update={(list, on) =>
            set([...keys.filter((k) => !list.includes(k)), ...(on ? list : [])])
          }
        />
      </div>
      <SaveBar
        submit
        count={changed.length + Number(name !== (item.id ? item.name : ''))}
        discard={() => {
          if (!dirty || window.confirm('Discard this template draft?')) edit(undefined)
        }}
      />
    </form>
  )
}
