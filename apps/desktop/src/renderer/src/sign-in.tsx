import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, KeyRound, LogOut, UserRound, LoaderCircle } from 'lucide-react'
import {
  passwordInput,
  signInInput,
  type UserScreen,
  type DesktopAction,
} from '@saree/api-contracts/devices'

const problems: Partial<Record<UserScreen['state'], string>> = {
  invalid: 'Check your email or company username and password.',
  unavailable: 'Unable to reach your sign-in service. Check the server connection and retry.',
  limited: 'Too many attempts. Wait five minutes before trying again.',
  expired: 'Your session has ended. Please sign in again.',
  denied: 'Access is unavailable. Ask your administrator to check your account and branch.',
  onlineRequired: 'Reconnect to verify this account online.',
}
function Password({ name, label }: { name: string; label: string }) {
  const [visible, show] = useState(false)
  return (
    <>
      <label htmlFor={name}>{label}</label>
      <div className="password-field">
        <input
          id={name}
          name={name}
          required
          type={visible ? 'text' : 'password'}
          autoComplete={name === 'password' ? 'current-password' : 'new-password'}
          maxLength={1024}
        />
        <button
          type="button"
          className="secondary"
          aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          aria-pressed={visible}
          onClick={() => show(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </>
  )
}
export function SignIn({
  company,
  invitation,
  back,
  notice,
}: {
  company: string
  invitation: () => void
  back: () => void
  notice: boolean
}) {
  const [screen, set] = useState<UserScreen>()
  const [busy, loading] = useState(false)
  const [issue, fail] = useState('')
  const [change, setChange] = useState(false)
  const flight = useRef(false)
  const mounted = useRef(true)
  function accept(result: UserScreen) {
    if (!mounted.current) return
    set(result)
    setChange(result.state === 'change')
    fail(problems[result.state] ?? '')
  }
  async function run(action: DesktopAction) {
    if (flight.current) return
    flight.current = true
    loading(true)
    fail('')
    try {
      const result = await window.desktop.user(action)
      if (action.action === 'password' && result.state === 'invalid')
        fail('Check your current password and try again.')
      else accept(result)
    } catch {
      accept({ state: 'unavailable' })
    } finally {
      flight.current = false
      loading(false)
    }
  }
  useEffect(() => {
    mounted.current = true
    const off = window.desktop.onUser(accept)
    void run({ action: 'status' })
    return () => {
      mounted.current = false
      off()
    }
  }, [])
  if (!screen) return <p role="status">Checking saved session...</p>
  if (screen.state === 'temporary')
    return (
      <section className="owner">
        <h1>Temporary password</h1>
        <p>Share this privately with the employee. It is shown once. They must change it online.</p>
        <code style={{ overflowWrap: 'anywhere' }}>{screen.password}</code>
        <button disabled={busy} onClick={() => void run({ action: 'status' })}>
          Done
        </button>
      </section>
    )
  if (screen.state === 'signedIn' && !change) {
    const p = screen.profile
    return (
      <section className="owner" aria-busy={busy}>
        <div className="badge">
          <UserRound />
        </div>
        <h1>Signed in</h1>
        <strong>{p.name}</strong>
        <p>
          {company} / {screen.offline ? 'Offline' : 'Online'}
          {p.readOnly ? ' / Read only' : ''}
        </p>
        <dl className="checklist">
          {[
            ['Role', p.roles.map((role) => role.replaceAll('_', ' ')).join(', ')],
            ['Authorized branches', p.branches.map((b) => b.name).join(', ')],
            ['Branch permissions', p.permissions.join(', ') || 'No additional permissions'],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {p.roles.includes('COMPANY_OWNER') &&
          p.permissions.includes('employees.update') &&
          !screen.offline &&
          !p.readOnly && (
            <details>
              <summary>Issue temporary employee password</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  const data = new FormData(e.currentTarget)
                  void run({
                    action: 'temporary',
                    username: String(data.get('username')),
                    reason: String(data.get('reason')),
                  })
                }}
              >
                <label>
                  Employee username
                  <input required name="username" maxLength={128} />
                </label>
                <label>
                  Reason
                  <input required name="reason" maxLength={300} />
                </label>
                <p>This replaces the employee's password and ends their sessions.</p>
                <button disabled={busy}>Confirm password reset</button>
              </form>
            </details>
          )}
        <button disabled={busy} onClick={() => void run({ action: 'logout' })}>
          <LogOut />
          Sign out
        </button>
        <button
          className="secondary"
          disabled={busy}
          onClick={() => void run({ action: 'switch' })}
        >
          Switch user
        </button>
        <button className="secondary" disabled={busy} onClick={() => void run({ action: 'lock' })}>
          Lock
        </button>
        <button
          className="secondary"
          disabled={busy || screen.offline}
          onClick={() => setChange(true)}
        >
          Change password
        </button>
      </section>
    )
  }
  return (
    <section className="owner" aria-busy={busy}>
      <div className="badge">
        <KeyRound />
      </div>
      <h1>
        {change ? 'Change password' : screen.state === 'locked' ? 'Session locked' : 'Sign in'}
      </h1>
      <strong>{company}</strong>
      {change ? (
        <p>Choose a different password with at least 16 characters before continuing.</p>
      ) : (
        <p>Use your registered owner email or company username.</p>
      )}
      {(notice || screen.state === 'changed') && (
        <p role="status">Password saved. Sign in to continue.</p>
      )}
      <form
        key={change ? 'change' : screen.state}
        onSubmit={(e) => {
          e.preventDefault()
          const form = e.currentTarget,
            data = new FormData(form)
          const read = (key: string) => String(data.get(key) ?? '')
          const password = read('password'),
            identifier = read('identifier')
          if (change) {
            const input = { currentPassword: password, newPassword: read('next') }
            if (input.newPassword !== read('confirm')) return fail('New passwords do not match.')
            if (!passwordInput.safeParse(input).success)
              return fail('Choose a different password with at least 16 characters.')
            form.reset()
            void run({ action: 'password', ...input })
          } else {
            if (!signInInput.safeParse({ identifier, password }).success)
              return fail('Enter a valid email or company username and password.')
            form.reset()
            void run({ action: 'login', identifier, password })
          }
        }}
      >
        <fieldset disabled={busy}>
          {!change && (
            <>
              <label htmlFor="identifier">Email or username</label>
              <input
                id="identifier"
                name="identifier"
                required
                autoFocus
                autoComplete="username"
                maxLength={320}
              />
            </>
          )}
          <Password name="password" label={change ? 'Current password' : 'Password'} />
          {change && (
            <>
              <Password name="next" label="New password" />
              <Password name="confirm" label="Confirm password" />
            </>
          )}
          {issue && <p role="alert">{issue}</p>}
          <button>
            {busy ? (
              <>
                <LoaderCircle />
                Checking...
              </>
            ) : change ? (
              'Save password'
            ) : (
              'Sign in'
            )}
          </button>
        </fieldset>
      </form>
      {change || screen.state === 'locked' ? (
        <button
          disabled={busy}
          className="secondary"
          onClick={() => void run({ action: 'switch' })}
        >
          Switch user
        </button>
      ) : (
        <>
          <button disabled={busy} className="secondary" onClick={invitation}>
            Use another owner invitation
          </button>
          <button disabled={busy} className="secondary" onClick={back}>
            Back to setup
          </button>
        </>
      )}
    </section>
  )
}
