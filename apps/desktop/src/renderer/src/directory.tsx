import { useEffect, useState } from 'react'
import { RefreshCw, UserPlus, ShieldCheck } from 'lucide-react'
import {
  directoryChange,
  type Directory,
  type DirectoryChange,
  type ManagementResult,
  type UserAccess,
} from '@saree/api-contracts/devices'
import { Button, Field, Panel, DataTable, Dialog } from './patterns'
import { Access, Templates } from './permissions'
import './directory.css'
type Member = Directory['members'][number]
const roleName = { COMPANY_OWNER: 'Owner', COMPANY_ADMIN: 'Administrator', EMPLOYEE: 'Staff' }
const errors = {
  conflict:
    'Another change was saved. Your draft is still open. Review it before reloading the directory.',
  username: 'This username is in use. Choose a different username.',
  password: 'Verify your current password to continue.',
  capacity: 'No employee seats available. Deactivate an account or upgrade the plan.',
  invalid: 'Check the selected branches, devices, template name and permission dependencies.',
  forbidden: 'This operation is outside your access. Check your assignments.',
  limited: 'Too many attempts. Wait five minutes before retrying.',
  migration: 'User management requires database migration 0012.',
}
const titles = {
  create: 'Create user',
  edit: 'Edit user',
  access: 'Save access',
  template: 'Save template',
  delete: 'Delete template',
  terminate: 'End session',
  ACTIVE: 'Activate',
  INACTIVE: 'Deactivate',
  REVOKE: 'Force logout',
  TEMPORARY: 'Reset password',
}
const date = (s: string) => new Date(s).toLocaleString()
export type PageProps = { data: Directory; user: UserAccess; ask: (op: DirectoryChange) => void }
export function DirectoryPage({
  page,
  user,
  offline,
  selected,
  pick,
  configure,
}: {
  page: string
  user: UserAccess
  offline: boolean
  selected: string
  pick: (id: string) => void
  configure: (id: string) => void
}) {
  const [data, set] = useState<Directory>(),
    [busy, working] = useState(false),
    [error, fail] = useState(''),
    [notice, report] = useState(''),
    [op, confirm] = useState<DirectoryChange>(),
    [receipt, show] = useState<ManagementResult>(),
    [verify, requirePassword] = useState(false),
    [revision, refresh] = useState(0)
  const owner = user.roles.includes('COMPANY_OWNER'),
    can = (k: string) => owner || user.permissions.includes(k)
  async function load() {
    working(true)
    fail('')
    try {
      const result = await window.desktop.user({ action: 'manage' })
      if (result.state === 'management' && result.data) {
        set(result.data)
        requirePassword(!result.data.recent)
        refresh((n) => n + 1)
      } else
        fail(
          result.state === 'management' && result.error
            ? errors[result.error]
            : 'Connect online and check your session to load company access.',
        )
    } catch {
      fail('Unable to load users. Retry when connected.')
    } finally {
      working(false)
    }
  }
  useEffect(() => {
    if (!offline) void load()
  }, [offline])
  if (offline)
    return (
      <Panel title="Online verification required">
        <p className="empty">Reconnect to manage company access.</p>
      </Panel>
    )
  if (!data)
    return (
      <Panel title={busy ? 'Loading company access…' : error || 'Connecting…'}>
        {error && <Button onClick={load}>Retry</Button>}
      </Panel>
    )
  function ask(change: DirectoryChange) {
    fail('')
    report('')
    if (!directoryChange.safeParse(change).success) {
      fail(
        'Check names and usernames. Use only letters, numbers, dots, underscores or hyphens in usernames.',
      )
      return
    }
    confirm(change)
  }
  async function save(form: FormData) {
    if (!op || !data || busy) return
    working(true)
    fail('')
    const password = String(form.get('password') ?? '')
    try {
      const result = await window.desktop.user({
        action: 'manage',
        change: {
          version: data.version,
          operation: op,
          reason: String(form.get('reason')),
          ...(password ? { password } : {}),
        },
      })
      if (result.state !== 'management') {
        fail('Unable to confirm the change. Reconnect and reload before retrying.')
        return
      }
      if (result.error) {
        if (result.error === 'password') requirePassword(true)
        fail(errors[result.error])
        return
      }
      confirm(undefined)
      if (result.password) show(result)
      report('Saved successfully.')
      await load()
    } catch {
      fail('Result unknown. Reload before retrying.')
    } finally {
      working(false)
    }
  }
  const common = { data, user, ask }
  const target =
    op && 'id' in op
      ? (data.members.find((m) => m.id === op.id) ?? data.templates.find((t) => t.id === op.id))
          ?.name
      : undefined
  return (
    <div className="directory">
      <div className="tools">
        <ShieldCheck />
        <span>
          {user.readOnly ? 'Read-only subscription' : 'Online verification'} ·{' '}
          {user.branches.find((b) => b.id === user.branchId)?.name}
        </span>
        <span className="grow" role="status">
          {busy ? 'Working…' : notice}
        </span>
        <Button disabled={busy} onClick={load}>
          <RefreshCw /> Reload
        </Button>
      </div>
      {error && !op && <p role="alert">{error}</p>}
      <fieldset key={revision} disabled={busy || user.readOnly}>
        {page === 'User Management' && <Users {...common} configure={configure} />}
        {page === 'Access & Permissions' && <Access {...common} selected={selected} pick={pick} />}
        {page === 'Role Templates' && <Templates {...common} configure={configure} />}
        {page === 'Sessions & Devices' && (
          <>
            <Panel title="Desktop sessions" extra="Last reported · not live presence">
              <DataTable
                columns={['User', 'Registered device', 'Last reported use', 'Expires', '']}
                rows={data.sessions.map((s) => {
                  const m = data.members.find((v) => v.id === s.member)
                  return {
                    id: s.id,
                    cells: [
                      m?.name,
                      s.device,
                      date(s.used),
                      date(s.expires),
                      m && !m.protected && can('employees.update') ? (
                        <Button onClick={() => ask({ kind: 'terminate', id: m.id, session: s.id })}>
                          End session
                        </Button>
                      ) : (
                        'Protected'
                      ),
                    ],
                  }
                })}
                empty="No unexpired sessions reported."
              />
            </Panel>
            <p>
              Local grants can outlast a signed-in session. Disconnected devices learn changes at
              verification or expiry.
            </p>
            {owner && (
              <Panel title="Registered devices" extra={String(data.devices.length)}>
                <DataTable
                  columns={['Branch / device', 'Access', 'Last seen']}
                  rows={data.devices.map((d) => ({
                    id: d.id,
                    cells: [d.name, d.status, d.seen ? date(d.seen) : 'Not reported'],
                  }))}
                  empty="No registered devices."
                />
              </Panel>
            )}
          </>
        )}
        {page === 'Activity Logs' && (
          <Panel title="Account and security history" extra="Latest 100 events">
            <DataTable
              columns={['Time', 'Actor', 'Action', 'Affected user', 'Details / reason']}
              rows={data.events.map((e) => ({
                id: e.id,
                cells: [
                  date(e.time),
                  e.actor,
                  e.event
                    .replace(/^(directory|desktop)\./, '')
                    .toLowerCase()
                    .replaceAll('_', ' '),
                  e.target || '—',
                  <span className="details">{e.reason || '—'}</span>,
                ],
              }))}
              empty="No activity recorded."
            />
          </Panel>
        )}
      </fieldset>
      {op && (
        <Dialog
          title={titles[op.kind]}
          close={() => {
            if (!busy) {
              confirm(undefined)
              fail('')
            }
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void save(new FormData(e.currentTarget))
            }}
          >
            <p>
              {target ?? ('fullName' in op ? op.fullName : op.kind === 'template' ? op.name : '')} ·{' '}
              {op.kind === 'create'
                ? 'A temporary password will be shown once.'
                : op.kind === 'terminate'
                  ? 'Ends this session.'
                  : 'Affected users may need to sign in again.'}
            </p>
            <label>
              Reason
              <Field required name="reason" maxLength={300} pattern=".*\S.*" />
            </label>
            {verify && (
              <label>
                Your current password
                <Field type="password" name="password" autoComplete="current-password" required />
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <Button type="submit" className="primary" disabled={busy}>
              Confirm
            </Button>
          </form>
        </Dialog>
      )}
      {receipt && (
        <Dialog title="Temporary password" close={() => show(undefined)}>
          <p>
            Share privately with the user. This appears once and must be changed at the first online
            sign-in.
          </p>
          <code>{receipt.password}</code>
          <div className="tools">
            <Button onClick={() => show(undefined)}>Done</Button>
            {receipt.target && can('roles.manage') && (
              <Button className="primary" onClick={() => configure(receipt.target!)}>
                Configure access
              </Button>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}

function Users({ data, user, ask, configure }: PageProps & { configure: (id: string) => void }) {
  const [query, search] = useState(''),
    [role, filter] = useState(''),
    [status, limit] = useState(''),
    [editing, edit] = useState<Member | 'new'>()
  const owner = user.roles.includes('COMPANY_OWNER'),
    can = (k: string) => owner || user.permissions.includes(k)
  const list = data.members.filter(
    (m) =>
      (!role || role === m.role) &&
      (!status || status === m.status) &&
      (m.name + ' ' + m.username).toLowerCase().includes(query.trim().toLowerCase()),
  )
  const item = editing === 'new' ? undefined : editing
  return (
    <>
      {editing && (
        <Panel key={item?.id ?? 'new'} title={item ? 'Edit account' : 'Create user'}>
          <form
            className="tools"
            onSubmit={(e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              const fields = {
                fullName: String(f.get('name')),
                username: String(f.get('username')),
                role:
                  f.get('role') === 'COMPANY_ADMIN'
                    ? ('COMPANY_ADMIN' as const)
                    : ('EMPLOYEE' as const),
              }
              ask(item ? { kind: 'edit', id: item.id, ...fields } : { kind: 'create', ...fields })
            }}
          >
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
            <label>
              Account role
              <select name="role" defaultValue={item?.role}>
                <option value="EMPLOYEE">Staff</option>
                {owner && <option value="COMPANY_ADMIN">Administrator</option>}
              </select>
            </label>
            <Button type="submit" className="primary">
              {item ? 'Save changes' : 'Generate password'}
            </Button>
            <Button onClick={() => edit(undefined)}>Cancel</Button>
          </form>
          {!item && (
            <p>
              Current branch only. No extra permissions. A temporary password is generated on
              confirmation.
            </p>
          )}
        </Panel>
      )}
      <Panel title="Company users" extra={list.length + ' accounts'}>
        <div className="tools">
          <Field
            aria-label="Search users"
            placeholder="Search name or username"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select aria-label="Filter by role" onChange={(e) => filter(e.target.value)}>
            <option value="">All roles</option>
            {Object.entries(roleName).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
          <select aria-label="Filter by status" onChange={(e) => limit(e.target.value)}>
            <option value="">All statuses</option>
            {[...new Set(data.members.map((m) => m.status))].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <span className="grow" />
          {can('employees.create') && (
            <Button className="primary" disabled={!!editing} onClick={() => edit('new')}>
              <UserPlus />
              Create user
            </Button>
          )}
        </div>
        <DataTable
          columns={['Name', 'Username / email', 'Role', 'Status', 'Actions']}
          empty="No matching accounts."
          rows={list.map((m) => ({
            id: m.id,
            cells: [
              m.name,
              m.username,
              roleName[m.role],
              m.status === 'ACTIVE'
                ? m.pending
                  ? 'Password change due'
                  : 'Active'
                : m.status.toLowerCase(),
              m.protected ? (
                'Protected'
              ) : (
                <div className="inline">
                  {can('roles.manage') && <Button onClick={() => configure(m.id)}>Access</Button>}
                  {can('employees.update') && (
                    <select
                      aria-label={'Actions for ' + m.name}
                      value=""
                      onChange={(e) => {
                        const v = e.target.value
                        if (v === 'edit') edit(m)
                        else
                          ask({
                            kind: v as 'ACTIVE' | 'INACTIVE' | 'TEMPORARY' | 'REVOKE',
                            id: m.id,
                          })
                      }}
                    >
                      <option value="" disabled>
                        Manage
                      </option>
                      <option value="edit">Edit</option>
                      {m.status === 'ACTIVE' ? (
                        <>
                          <option value="TEMPORARY">Reset password</option>
                          <option value="REVOKE">Force logout</option>
                          <option value="INACTIVE">Deactivate</option>
                        </>
                      ) : (
                        <option value="ACTIVE">Activate</option>
                      )}
                    </select>
                  )}
                </div>
              ),
            ],
          }))}
        />
      </Panel>
    </>
  )
}
