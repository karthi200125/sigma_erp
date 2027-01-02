import { useEffect, useState, useRef } from 'react'
import type {
  Configuration,
  SettingsOperation,
  SettingsRequest,
  UserAccess,
} from '@saree/api-contracts/devices'
import { Button, Dialog, Field } from './patterns'
import { ProfileForm, BranchForm, DisplayForm } from './company-forms'
import { companyPages } from './settings-nav'
import './company.css'
const messages = {
  migration: 'Company settings need database update 0013.',
  invalid: 'Check the details and use a unique branch code.',
  conflict: 'Another change was saved. Reload before editing again.',
  limited: 'Too many attempts. Try again in five minutes.',
  password: 'Verify your current password to continue.',
  capacity: 'This change exceeds subscription capacity.',
  forbidden: 'This action is outside your authorized access.',
  username: 'Check the selected account.',
}
async function request(settings: SettingsRequest = {}) {
  const r = await window.desktop.user({ action: 'manage', settings })
  if (r.state !== 'management')
    throw Error('Connect to the online service and reload to check saved changes.')
  if (r.error) throw Error(messages[r.error])
  return r
}
export function SetupPrompt({ start, dismiss }: { start: () => void; dismiss: () => void }) {
  const [visible, show] = useState(false)
  useEffect(() => {
    let live = true
    void request()
      .then(({ configuration: c }) => {
        if (live && c && c.stage < 5 && !c.paused) {
          if (!c.existing) start()
          else show(true)
        }
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  return visible ? (
    <div className="company-line">
      <span>Review company details and display preferences when you’re ready.</span>
      <Button onClick={dismiss}>Later</Button>
      <Button className="primary" onClick={start}>
        Review setup
      </Button>
    </div>
  ) : null
}
type Props = {
  title: string
  user: UserAccess
  offline: boolean
  wizard: boolean
  start: () => void
  leave: () => void
  register: (v: boolean) => void
}
const steps = ['Welcome', 'Company details', 'Branches', 'Preferences', 'Review']
export function CompanyPage({ title, user, offline, wizard, start, leave, register }: Props) {
  const [data, set] = useState<Configuration>(),
    [busy, work] = useState(true),
    [message, notify] = useState(''),
    [error, fail] = useState('')
  const [pending, confirm] = useState<{ op: SettingsOperation; advance: boolean }>(),
    [password, verify] = useState(''),
    [reason, explain] = useState('')
  const [back, step] = useState<number>(),
    saving = useRef(false)
  const owner = user.roles.includes('COMPANY_OWNER'),
    guide = wizard && owner && !user.readOnly
  async function load() {
    work(true)
    fail('')
    try {
      const r = await request()
      if (!r.configuration) throw Error('Company settings unavailable. Check the service version.')
      set(r.configuration)
      step(undefined)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      work(false)
    }
  }
  useEffect(() => {
    if (!offline) void load()
    else set(undefined)
  }, [offline, title, wizard])
  if (offline) return <p>Reconnect to review company settings. Your saved progress is kept.</p>
  if (!data)
    return (
      <div role="status">
        {busy ? 'Loading company settings…' : error}
        {!busy && <Button onClick={() => void load()}>Retry</Button>}
      </div>
    )
  const index = guide ? (back ?? data.stage) : companyPages.indexOf(title) + 1
  const active = guide && index === data.stage
  const can = (key: string) =>
    !user.readOnly && (owner || user.permissions.includes(key + '.update'))
  function close() {
    if (!saving.current) {
      confirm(undefined)
      verify('')
      explain('')
    }
  }
  function save(op: SettingsOperation, advance = false) {
    fail('')
    notify('')
    confirm({ op, advance })
  }
  async function commit() {
    if (!pending || !data || saving.current) return
    saving.current = true
    work(true)
    fail('')
    const { op, advance } = pending
    try {
      const r = await request({
        change: {
          operation: op,
          version: data.version,
          advance,
          reason: reason.trim() || 'Company setup review',
          password: password || undefined,
        },
      })
      if (!r.target) throw Error('Save could not be confirmed. Reload before retrying.')
      register(false)
      confirm(undefined)
      verify('')
      explain('')
      if (op.kind === 'progress' && (op.pause || (data.stage === 4 && advance))) {
        leave()
        return
      }
      set(undefined)
      notify('Changes saved.')
      await load()
    } catch (e) {
      verify('')
      fail(e instanceof Error ? e.message : 'Reload to check whether the change was saved.')
    } finally {
      work(false)
      saving.current = false
    }
  }
  const required = pending?.op.kind !== 'progress'
  const operation = pending?.op
  const subject =
    operation && 'id' in operation ? data.branches.find((b) => b.id === operation.id)?.name : ''
  const needsPassword = !data.recent || error === messages.password
  return (
    <div className="company-editor" aria-busy={busy}>
      {guide && index < 5 && (
        <div className="company-line">
          <strong>
            Step {index + 1} of 5 · {steps[index]}
          </strong>
          {index > 0 && (
            <Button
              onClick={() => {
                if (window.confirm('Go back and discard unsaved changes?')) step(index - 1)
              }}
            >
              Back
            </Button>
          )}
          {!active && (
            <Button
              onClick={() => {
                if (window.confirm('Return and discard any unsaved edits?')) step(undefined)
              }}
            >
              Return to current step
            </Button>
          )}
          <Button onClick={() => save({ kind: 'progress', pause: true })}>Skip for Now</Button>
        </div>
      )}
      {!guide && owner && !user.readOnly && index === 1 && data.stage < 5 && (
        <Button onClick={start}>Resume company setup</Button>
      )}
      {message && <p role="status">{message}</p>}
      {!pending && error && (
        <p role="alert">
          {error}{' '}
          <Button
            onClick={() => {
              if (window.confirm('Reload saved details and discard local changes?')) {
                set(undefined)
                void load()
              }
            }}
          >
            Reload
          </Button>
        </p>
      )}
      <fieldset disabled={busy} key={data.version + ':' + index}>
        {index === 0 && (
          <>
            <h2>Welcome to Sigma ERP</h2>
            <p>
              We’ve filled in the details for {data.profile?.name}. Review your offices and choose
              display formats. You can finish later in Company Profile.
            </p>
            <Button
              className="primary"
              onClick={() => save({ kind: 'progress', pause: false }, true)}
            >
              Save & Continue
            </Button>
          </>
        )}
        {index === 1 && data.profile && (
          <ProfileForm
            profile={data.profile}
            storage={data.storage}
            actions={{ save, owner, advance: active, edit: can('profile'), register }}
          />
        )}
        {index === 2 && (
          <BranchForm
            userBranch={user.branchId}
            data={data}
            actions={{ save, owner, advance: active, edit: can('branches'), register }}
          />
        )}
        {index === 3 && data.preferences && (
          <DisplayForm
            values={data.preferences}
            actions={{ save, owner, advance: active, edit: can('preferences'), register }}
          />
        )}
        {index === 4 && (
          <>
            <h2>Review and finish</h2>
            <section>
              <h3>{data.profile?.name}</h3>
              <p>
                {[data.profile?.phone, data.profile?.email, data.profile?.address]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <p>{data.branches.map((b) => b.name).join(', ')}</p>
              <p>
                {data.preferences?.date} · {data.preferences?.numbers} · {data.preferences?.zone} ·{' '}
                {data.preferences?.currency}
              </p>
            </section>
            <Button
              className="primary"
              onClick={() => save({ kind: 'progress', pause: false }, true)}
            >
              Finish setup
            </Button>
          </>
        )}
        {index === 5 && <Button onClick={leave}>Setup complete · Continue to workspace</Button>}
      </fieldset>
      {pending && (
        <Dialog title="Confirm changes" close={close}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void commit()
            }}
          >
            <p>
              {operation?.kind === 'status'
                ? operation.status + ' · ' + subject
                : operation?.kind === 'progress'
                  ? operation.pause
                    ? 'Leave setup and discard unsaved edits? Resume from Settings.'
                    : index === 4
                      ? 'Complete setup for all owners?'
                      : 'Save this setup step for the company?'
                  : 'Save these company changes for all users?'}
            </p>
            {required && (
              <label>
                Reason for this change *
                <Field
                  value={reason}
                  required
                  maxLength={300}
                  onChange={(e) => explain(e.target.value)}
                />
              </label>
            )}
            {needsPassword && (
              <label>
                Current password *
                <Field
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  required
                  onChange={(e) => verify(e.target.value)}
                />
              </label>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="company-actions">
              <Button disabled={busy} onClick={close}>
                Cancel
              </Button>
              <Button
                type="submit"
                className="primary"
                disabled={busy || (required && !reason.trim())}
              >
                {busy ? 'Saving…' : 'Confirm'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
