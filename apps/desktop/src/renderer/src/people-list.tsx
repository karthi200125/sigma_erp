import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import { Button, DataTable, Field } from './patterns'
import { roles, type Member } from './access-model'
import { Filter, Find, useDraft } from './people-controls'
import type { PageProps } from './directory'
export const date = (s?: string | null, options?: PageProps['data']['display']) => {
  if (s && options) {
    const dt = new Date(s)
    const [year, month, day] = dt.toLocaleDateString('sv-SE', { timeZone: options.zone }).split('-')
    return (
      options.date.replace('DD', day!).replace('MM', month!).replace('YYYY', year!) +
      ' ' +
      dt.toLocaleTimeString(options.numbers, {
        timeZone: options.zone,
        hour: '2-digit',
        minute: '2-digit',
      })
    )
  }
  return s
    ? new Date(s).toLocaleString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Not reported'
}
const state = (m: Member) =>
  m.status === 'ACTIVE'
    ? m.pending
      ? 'Change password'
      : 'Active'
    : m.status === 'INACTIVE'
      ? 'Inactive'
      : 'Restricted'
export function Users({
  data,
  user,
  ask,
  configure,
  register,
  guard,
}: PageProps & { configure: (id: string) => void }) {
  const [q, search] = useState(''),
    [role, filter] = useState(''),
    [status, limit] = useState(''),
    [branch, choose] = useState(''),
    [editing, edit] = useState<Member | 'new'>(),
    [account, setRole] = useState<'COMPANY_ADMIN' | 'EMPLOYEE'>('EMPLOYEE')
  const owner = user.roles.includes('COMPANY_OWNER'),
    can = (k: string) => owner || user.permissions.includes(k)
  const list = data.members.filter(
    (m) =>
      (!role || roles[m.role] === role) &&
      (!status || state(m) === status) &&
      (!branch ||
        m.role === 'COMPANY_OWNER' ||
        data.branches.some((b) => b.name === branch && m.branches.includes(b.id))) &&
      (m.name + ' ' + m.username).toLowerCase().includes(q.trim().toLowerCase()),
  )
  const item = editing === 'new' ? undefined : editing
  useDraft(!!editing, register)
  const assigned = (m: Member) =>
    m.role === 'COMPANY_OWNER'
      ? 'All branches'
      : data.branches
          .filter((b) => m.branches.includes(b.id))
          .map((b) => b.name)
          .join(', ') || 'No active branch'
  return (
    <section className="directory-list">
      {editing ? (
        <form
          className="employee-form"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            const fields = {
              fullName: String(f.get('name')),
              username: String(f.get('username')),
              role: account,
            }
            ask(item ? { kind: 'edit', id: item.id, ...fields } : { kind: 'create', ...fields }, [
              fields.fullName + ' · @' + fields.username + ' · ' + roles[account],
              ...(item && item.role !== account
                ? [
                    'Changing account type removes individual administration permissions and any administration template.',
                  ]
                : []),
            ])
          }}
        >
          <h2>{item ? 'Edit employee' : 'Create employee'}</h2>
          <div className="form-row">
            <label>
              Full name
              <Field required name="name" maxLength={120} defaultValue={item?.name} />
            </label>
            <label>
              Username
              <Field
                required
                name="username"
                maxLength={128}
                pattern="[a-zA-Z0-9._\-]+"
                defaultValue={item?.username}
              />
            </label>
          </div>
          <div>Account type</div>
          <div className="form-row">
            {(['EMPLOYEE', 'COMPANY_ADMIN'] as const).map((v) => (
              <button
                key={v}
                type="button"
                className="choice"
                disabled={v === 'COMPANY_ADMIN' && !owner}
                aria-pressed={account === v}
                onClick={() => setRole(v)}
              >
                <strong>{roles[v]}</strong>
                <small>
                  {v === 'EMPLOYEE'
                    ? 'Works only on pages you allow.'
                    : owner
                      ? 'Can manage staff when you grant access.'
                      : 'Only an owner can appoint administrators.'}
                </small>
              </button>
            ))}
          </div>
          <p>
            {item
              ? 'Assigned branches · ' + assigned(item)
              : 'Default branch · ' + user.branches.find((b) => b.id === user.branchId)?.name}
          </p>
          <small>
            {item
              ? 'Change branches in Access & Permissions.'
              : 'Starts here without extra permissions. You can assign access after creation.'}
          </small>
          <div className="inline">
            <Button
              onClick={() => {
                if (guard()) edit(undefined)
              }}
            >
              Cancel
            </Button>
            <Button className="primary" type="submit">
              {item ? 'Save Changes' : 'Generate temporary password'}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="tools">
            <Find label="Search employee" value={q} change={search} />
            <Filter label="All roles" value={role} change={filter} items={Object.values(roles)} />
            <Filter
              label="All branches"
              value={branch}
              change={choose}
              items={data.branches.map((b) => b.name)}
            />
            <Filter
              label="All statuses"
              value={status}
              change={limit}
              items={data.members.map(state)}
            />
            <span className="grow">{list.length} shown</span>
            {can('employees.create') && (
              <Button
                className="primary"
                onClick={() => {
                  setRole('EMPLOYEE')
                  edit('new')
                }}
              >
                <UserPlus />
                Create employee
              </Button>
            )}
          </div>
          <DataTable
            columns={['Employee', 'Account type', 'Branch', 'Status', 'Last sign-in', 'Actions']}
            empty="No matching employees. Try clearing a filter."
            rows={list.map((m) => ({
              id: m.id,
              cells: [
                <>
                  <strong>{m.name}</strong>
                  <small>{m.username}</small>
                </>,
                roles[m.role],
                assigned(m),
                state(m),
                date(m.lastLogin, data.display),
                m.protected ? (
                  'Protected'
                ) : (
                  <div className="inline">
                    {can('employees.update') && (
                      <Button
                        onClick={() => {
                          setRole(m.role === 'COMPANY_ADMIN' ? 'COMPANY_ADMIN' : 'EMPLOYEE')
                          edit(m)
                        }}
                      >
                        Edit
                      </Button>
                    )}
                    {can('roles.manage') && <Button onClick={() => configure(m.id)}>Access</Button>}
                    {can('employees.update') && (
                      <>
                        {m.status === 'ACTIVE' ? (
                          <>
                            <Button
                              onClick={() =>
                                ask({ kind: 'TEMPORARY', id: m.id }, [
                                  'The current password will stop working. Share the new temporary password privately.',
                                ])
                              }
                            >
                              Reset password
                            </Button>
                            <Button
                              onClick={() =>
                                ask({ kind: 'REVOKE', id: m.id }, [
                                  'Sign out this employee on all devices.',
                                ])
                              }
                            >
                              Force logout
                            </Button>
                            <Button
                              className="danger"
                              onClick={() =>
                                ask({ kind: 'INACTIVE', id: m.id }, [
                                  'Stops access and releases one employee seat.',
                                ])
                              }
                            >
                              Deactivate
                            </Button>
                          </>
                        ) : (
                          <Button
                            onClick={() =>
                              ask({ kind: 'ACTIVE', id: m.id }, [
                                'Restores access and uses one employee seat.',
                              ])
                            }
                          >
                            Activate
                          </Button>
                        )}
                      </>
                    )}
                    {!can('roles.manage') && !can('employees.update') && 'View only'}
                  </div>
                ),
              ],
            }))}
          />
          <p>
            Protected accounts cannot be changed here. Last sign-in shows the latest reported
            desktop session.
          </p>
        </>
      )}
    </section>
  )
}
