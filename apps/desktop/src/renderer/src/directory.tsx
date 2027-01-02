import { useEffect, useState } from 'react'
import { Users } from './people-list'
import { Sessions, Activity } from './history'
import { RefreshCw, ShieldCheck } from 'lucide-react'
import {
  directoryChange,
  type Directory,
  type DirectoryChange,
  type ManagementResult,
  type UserAccess,
} from '@saree/api-contracts/devices'
import { Button, Field, Panel, Dialog } from './patterns'
import { Access, Templates } from './permissions'
import './directory.css'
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
export type PageProps = {
  data: Directory
  user: UserAccess
  register: (value: boolean) => void
  guard: () => boolean
  ask: (op: DirectoryChange, summary?: string[]) => void
}
export function DirectoryPage({
  page,
  user,
  offline,
  selected,
  pick,
  configure,
  guard,
  register,
}: {
  page: string
  user: UserAccess
  offline: boolean
  selected: string
  pick: (id: string) => void
  register: (value: boolean) => void
  guard: () => boolean
  configure: (id: string) => void
}) {
  const [data, set] = useState<Directory>(),
    [busy, working] = useState(false),
    [error, fail] = useState(''),
    [notice, report] = useState(''),
    [op, confirm] = useState<DirectoryChange>(),
    [receipt, show] = useState<ManagementResult>(),
    [verify, requirePassword] = useState(false),
    [revision, refresh] = useState(0),
    [summary, review] = useState<string[]>([])
  const owner = user.roles.includes('COMPANY_OWNER'),
    can = (k: string) => owner || user.permissions.includes(k)
  async function load() {
    working(true)
    fail('')
    try {
      const result = await window.desktop.user({ action: 'manage', details: true })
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
    if (!offline && !data) void load()
  }, [offline])
  if (offline && !data)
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
  function ask(change: DirectoryChange, lines: string[] = []) {
    review(lines)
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
    if (!op || !data || busy || offline) return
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
      if (op.kind === 'access') pick(op.id)
      register(false)
      if (result.password) show(result)
      report('Saved successfully.')
      await load()
    } catch {
      fail('Result unknown. Reload before retrying.')
    } finally {
      working(false)
    }
  }
  const common = { data, user, ask, guard, register }
  const target =
    op && 'id' in op
      ? (data.members.find((m) => m.id === op.id) ?? data.templates.find((t) => t.id === op.id))
          ?.name
      : undefined
  return (
    <div className={page === 'Access & Permissions' ? 'directory access-page' : 'directory'}>
      <div className="tools online">
        <ShieldCheck />
        <span>
          {offline
            ? 'Reconnect to save'
            : user.readOnly
              ? 'Read-only subscription'
              : 'Online verification'}{' '}
          · {user.branches.find((b) => b.id === user.branchId)?.name}
        </span>
        <span className="grow" role="status">
          {busy ? 'Working…' : notice}
        </span>
        <Button
          disabled={busy || offline}
          onClick={() => {
            if (guard()) void load()
          }}
        >
          <RefreshCw /> Reload
        </Button>
      </div>
      {error && !op && <p role="alert">{error}</p>}
      <fieldset key={revision} disabled={busy || user.readOnly || offline}>
        {page === 'User Management' && <Users {...common} configure={configure} />}
        {page === 'Access & Permissions' && <Access {...common} selected={selected} pick={pick} />}
        {page === 'Role Templates' && <Templates {...common} configure={configure} />}
        {page === 'Sessions & Devices' && <Sessions {...common} />}
        {page === 'Activity Logs' && <Activity {...common} />}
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
            {!!summary.length && (
              <ul>
                {summary.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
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
            <Button type="submit" className="primary" disabled={busy || offline}>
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
