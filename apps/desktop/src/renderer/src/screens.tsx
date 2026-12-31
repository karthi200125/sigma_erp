import { Owner } from './owner'
import { useState, useEffect } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  KeyRound,
  LifeBuoy,
  MonitorCog,
  ShieldAlert,
  RefreshCw,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react'
import { operations, issues, steps, type Summary } from '../../setup'
import type { LanStatus, Details, Progress, Screen } from '../../bridge'

const messages = {
  checking: 'Checking this computer',
  registering: 'Validating code and registering this computer',
  saving: 'Saving the registration securely',
  workspace: 'Checking your subscription and retrieving workspace details',
}
const errors = {
  expired: [
    'Offline license expired',
    'Reconnect to verify your subscription and renew authorization. Your setup and data are preserved.',
  ],
  clock: [
    'Check the system clock',
    'Enable automatic time in Windows and reconnect for verification.',
  ],
  invalidLicense: [
    'Offline license invalid',
    'Connect to refresh authorization. If this continues, ask your administrator to check the application version and verification keys.',
  ],
  recoverable: [
    'Device access restricted',
    'You can register this computer again. Ask your administrator for a new code for the original company, branch and device type. Your setup will be preserved.',
  ],
  storage: [
    'Secure storage unavailable',
    'Open Sigma ERP with the original Windows profile. Check disk space and ask your administrator to review this computer’s registration before replacing it.',
  ],
  configuration: [
    'Check the service configuration',
    'Use the original Sigma ERP service address for this installation. Ask your administrator to check the app configuration.',
  ],
  restricted: [
    'Device access restricted',
    'The service could not authorize this registration. Ask your administrator to check for a blocked or revoked device, invalid credentials, or company, branch and subscription restrictions.',
  ],
  lab: [
    'Local lab unavailable',
    'Keep the lab terminal open. Clear any console selection with Esc. Check the lab logs and resume the same profile if the host stopped. Saved activation retries automatically.',
  ],
  network: [
    'Connection interrupted',
    'Check your internet connection and try again. Any saved activation will resume automatically.',
  ],
  service: [
    'Service unavailable',
    'The activation service could not complete this check. Try again later. Your saved registration is preserved.',
  ],
  revoke: [
    'Administrator revocation required',
    'Ask your Super Admin to revoke this unused device under Licenses & Devices with a reason. Then choose Change Registration again. To keep this registration, choose Try again.',
  ],
  protected: [
    'Registration change blocked',
    'Existing data, server authority or an unverified setup prevents a safe change. Keep all files and contact your Super Admin for review. Do not delete this profile.',
  ],
  grant: [
    'Offline access has not expired',
    'Wait for the previous offline license to expire, then reconnect and choose Change Registration again. Your Super Admin can check the reported expiry.',
  ],
  limited: ['Too many attempts', 'Wait a few minutes before trying again.'],
  busy: ['Activation in progress', 'Wait for the current request to finish, then try again.'],
}
function Heading({
  icon: Icon,
  title,
  description,
}: {
  icon: LucideIcon
  title: string
  description: string
}) {
  return (
    <>
      <div className="badge">
        <Icon size={22} aria-hidden />
      </div>
      <h1>{title}</h1>
      <p>{description}</p>
    </>
  )
}
export function Checking({ phase }: { phase: Progress }) {
  return (
    <div role="status">
      <Heading
        icon={LoaderCircle}
        title={typeof phase === 'string' ? messages[phase] : operations[phase.step]}
        description="Please keep Sigma ERP open."
      />
      {typeof phase !== 'string' && <SetupStatus state={phase} active />}
    </div>
  )
}
export function Unavailable({
  screen,
  retry,
  recover,
}: {
  recover: () => void
  screen: Extract<Screen, { page: 'unavailable' }>
  retry: () => void
}) {
  const [title, description] = errors[screen.error] as [string, string]
  return (
    <div role="alert">
      <Heading icon={ShieldAlert} title={title} description={description} />
      {screen.reference && <p>Support reference {screen.reference}</p>}
      {screen.error === 'recoverable' && (
        <button onClick={recover}>
          <KeyRound />
          Enter New Activation Code
        </button>
      )}
      <button className={screen.error === 'recoverable' ? 'secondary' : ''} onClick={retry}>
        <RefreshCw />
        Try again
      </button>
    </div>
  )
}
export function Activate({
  error,
  submit,
  cancel,
}: {
  cancel?: (() => void) | undefined
  error: Extract<Screen, { page: 'activate' }>['error']
  submit: (code: string) => void
}) {
  const [value, setValue] = useState('')
  const [invalid, setInvalid] = useState(error === 'invalid')
  const message = invalid
    ? 'Enter all 64 characters using only 0–9 and A–F.'
    : error && error !== 'invalid' && !value
      ? {
          denied:
            'Activation denied. Check the code and ask your administrator to verify registration and subscription access.',
          scope:
            'This code does not match the original company, branch or device type. Use a matching code or choose Change Registration for an eligible incomplete setup.',
          invalidCode: 'Check the activation code and device type or request a new code.',
          expiredCode: 'This code has expired. Request a new one-hour activation code.',
          revokedCode: 'This code was withdrawn. Ask your administrator for a new code.',
          usedCode:
            'This code has already been redeemed. Check the registered device before requesting another code.',
          capacity: 'No device slots are available. Ask your administrator to review device usage.',
          serverConflict:
            'Main Server registration conflicts with the current branch authority. Ask your administrator to review the existing server.',
          serverPending:
            'The branch Main Server is not ready. Complete server setup before trying again.',
        }[error]
      : null
  return (
    <>
      <Heading
        icon={KeyRound}
        title={cancel ? 'Reactivate Sigma ERP' : 'Activate Sigma ERP'}
        description={
          cancel
            ? 'Use a new code for the same company, branch and device type.'
            : 'Enter the one-time code issued for this computer.'
        }
      />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!/^[a-f0-9]{64}$/i.test(value.trim())) {
            setInvalid(true)
            return
          }
          submit(value.trim())
        }}
      >
        <label htmlFor="code">Activation code</label>
        <input
          autoFocus
          id="code"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={value}
          aria-invalid={!!message}
          aria-describedby="hint"
          placeholder="Paste your activation code"
          onChange={(e) => {
            setInvalid(false)
            setValue(e.target.value)
          }}
        />
        <div id="hint">
          {message ? <p role="alert">{message}</p> : <p>Codes expire one hour after issue.</p>}
        </div>
        <button disabled={!value.trim()}>
          {cancel ? 'Reactivate Software' : 'Activate Software'}
          <ArrowRight />
        </button>
        {cancel && (
          <button type="button" className="secondary" onClick={cancel}>
            Cancel
          </button>
        )}
      </form>
      <aside>
        <LifeBuoy />
        <div>
          <strong>Need a code?</strong>
          <p>Contact your company administrator for activation support.</p>
        </div>
      </aside>
    </>
  )
}
const lanText = {
  waiting: 'Connection pending',
  searching: 'Searching for Main Server',
  connecting: 'Verifying Main Server',
  invalid: 'Enter a private IPv4 address on this network',
  multiple: 'Multiple authorized servers found',
  unavailable: 'Main Server unavailable',
  lost: 'Connection lost',
  denied: 'Connection not authorized',
  connected: 'Connected to Main Server',
}
function LanPanel({ status }: { status: LanStatus }) {
  const [ip, setIp] = useState('')
  const [showManual, setShowManual] = useState(false)
  useEffect(() => {
    if (['unavailable', 'lost', 'multiple', 'invalid', 'denied'].includes(status.phase))
      setShowManual(true)
  }, [status.phase])
  if (status.phase === 'connected')
    return <p role="status">Branch connection active - Revision {status.revision}</p>
  const manual = ['unavailable', 'lost', 'multiple', 'invalid', 'denied'].includes(status.phase)
  return (
    <section aria-label="Main Server connection">
      <p role="status">
        {status.phase === 'denied'
          ? 'Check your registration and offline authorization with your administrator.'
          : status.phase === 'multiple'
            ? 'Enter the private IPv4 address of your Main Server.'
            : manual
              ? 'Check that both computers are on the same private network. Sigma ERP will retry automatically.'
              : 'Keep this computer on the branch network.'}
      </p>
      {showManual && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void window.desktop.connectLan(ip.trim())
          }}
        >
          <label htmlFor="lan-ip">Main Server IPv4 address</label>
          <input
            id="lan-ip"
            autoComplete="off"
            inputMode="decimal"
            value={ip}
            onChange={(e) => setIp(e.target.value)}
            maxLength={15}
            aria-invalid={status.phase === 'invalid'}
          />
          <button className="secondary" disabled={!ip.trim()}>
            Connect to Main Server
          </button>
        </form>
      )}
    </section>
  )
}
export function Workspace({
  details: d,
  pending,
  setup,
  next,
}: {
  details: Details
  pending: boolean
  setup?: Summary | undefined
  next: () => void
}) {
  const server = d.kind === 'SERVER'
  const [login, setLogin] = useState(true)
  const waiting = setup?.status === 'waiting'
  const [lan, setLan] = useState<LanStatus>({ phase: 'waiting' })
  useEffect(() => {
    if (!waiting) return
    let active = true
    const off = window.desktop.onLan((s) => {
      if (active) setLan(s)
    })
    void window.desktop.lanStatus().then((s) => {
      if (active) setLan(s)
    })
    return () => {
      active = false
      off()
    }
  }, [waiting])
  const complete =
    !d.readOnly &&
    (waiting ? lan.phase === 'connected' : setup?.status === 'complete' && !d.offline)
  const description = server
    ? 'Main Server registered. Local database setup is incomplete on this computer.'
    : d.deploymentMode === 'LOCAL'
      ? 'Connection to your local branch server is pending.'
      : 'Cloud workspace setup is pending.'
  if (login && complete && !d.offline)
    return <Owner company={d.company} workstation={waiting} back={() => setLogin(false)} />
  if (login && complete && d.offline)
    return (
      <>
        <h1>User login</h1>
        <p>Sign-in is not available yet. Connect online for owner setup.</p>
        <button onClick={() => setLogin(false)}>Back to setup</button>
      </>
    )
  const rows = [
    ['Company', d.company],
    ['Company code', d.companyCode],
    ['Registered branch', d.branch],
    ['Plan', d.plan],
    [
      'Subscription',
      {
        TRIAL: 'Trial',
        ACTIVE: 'Active',
        GRACE: 'Grace period',
        EXPIRED: 'Expired',
        CANCELLED: 'Cancelled',
      }[d.subscription],
    ],
    [
      d.subscription === 'TRIAL' ? 'Trial ends' : 'Period end',
      new Date(d.ends).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }),
    ],
    ['Device type', server ? 'Main Server' : 'Desktop'],
    ['Deployment', d.deploymentMode === 'LOCAL' ? 'Local' : 'Cloud'],
    ['Computer', d.computer],
  ]
  return (
    <>
      <Heading
        icon={pending ? MonitorCog : CheckCircle2}
        title={
          waiting
            ? lanText[lan.phase]
            : complete
              ? 'Setup successful'
              : pending
                ? 'Setup pending'
                : 'Activation successful'
        }
        description={
          waiting
            ? 'This workstation uses the branch database on the Main Server.'
            : pending
              ? complete
                ? 'Your authorized workspace is configured.'
                : description
              : 'Review the registration details for this computer.'
        }
      />
      {waiting && <LanPanel status={lan} />}
      <Connection details={d} />
      {d.readOnly ? (
        <p role="alert">Read-only access. Contact your administrator about your subscription.</p>
      ) : (
        d.subscription === 'GRACE' && (
          <p role="alert">
            Your subscription is in its grace period. Contact your administrator to renew.
          </p>
        )
      )}
      <dl>
        {rows.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {setup && <SetupStatus state={setup} />}
      <button onClick={complete ? () => setLogin(true) : next}>
        {complete ? (
          'Continue to account'
        ) : waiting || d.readOnly || d.offline ? (
          <>
            <RefreshCw />
            {d.offline ? 'Retry Connection' : 'Check status'}
          </>
        ) : (
          <>
            {pending ? 'Resume Setup' : 'Continue Setup'}
            <ArrowRight />
          </>
        )}
      </button>
    </>
  )
}

const recoveryLabels = {
  checking: 'Checking existing company data',
  records: 'Restoring business records',
  files: 'Restoring files and documents',
  verifying: 'Verifying restored data',
  completed: 'Restoration completed',
  interrupted: 'Restoration interrupted. Reconnect and retry to resume.',
  waiting: 'Wait for the previous server offline license to expire, then retry.',
}
function SetupStatus({ state, active = false }: { state: Summary; active?: boolean }) {
  const { step, status, issue, reference, mode } = state
  const problem = status === 'running' && !active ? 'interrupted' : issue
  return (
    <>
      {state.recovery && (
        <section aria-live="polite">
          <strong>{recoveryLabels[state.recovery.stage]}</strong>
          <p>
            {state.recovery.received} of {state.recovery.total} items restored
          </p>
          {state.recovery.checkpoint && (
            <p>Last verified sync {new Date(state.recovery.checkpoint).toLocaleString()}</p>
          )}
          <p className="warning">
            Changes that never reached the cloud cannot be recovered here. Preserve the old server.
          </p>
        </section>
      )}
      {mode === 'server' && (
        <dl className="checklist">
          {steps.map((item, index) => (
            <div key={item}>
              <dt>{operations[item]}</dt>
              <dd
                data-state={
                  index < steps.indexOf(step) || status === 'complete'
                    ? 'done'
                    : item === step
                      ? 'current'
                      : 'pending'
                }
              >
                {status === 'complete' || index < steps.indexOf(step)
                  ? 'Completed'
                  : item === step
                    ? status === 'running'
                      ? active
                        ? 'Running'
                        : 'Interrupted'
                      : 'Failed'
                    : 'Pending'}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {mode !== 'server' && !problem && (
        <p>
          Workspace saved. No local database or Main Server service is required on this computer.
        </p>
      )}
      {problem && (
        <div role="alert" className="setup-issue">
          <strong>{operations[step]}</strong>
          <p>{issues[problem]}</p>
          <p>Support reference {reference}</p>
        </div>
      )}
    </>
  )
}
function Connection({ details: d }: { details: Details }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [])
  const remaining = d.expires ? d.expires - Math.max(now, d.checkedAt) : 0
  return (
    <aside role="status">
      <ShieldAlert />
      <div>
        <strong>
          {d.offline
            ? 'Offline · verified license'
            : d.readOnly
              ? 'Online · read only'
              : 'Online · verified'}
        </strong>
        {d.lab && d.offline && (
          <p>
            Local API unreachable. Setup will retry once the lab responds. Check the launcher and
            setup log. Keep this registration.
          </p>
        )}
        {d.expires ? (
          <p className={remaining <= 48 * 3600000 ? 'warning' : ''}>
            {remaining <= 0
              ? 'Offline validity ended. Reconnect to renew.'
              : (remaining <= 48 * 3600000 ? 'Renew soon. ' : '') +
                'Offline until ' +
                new Date(d.expires).toLocaleString() +
                ' · ' +
                (remaining < 3600000
                  ? Math.ceil(remaining / 60000) + ' min'
                  : Math.ceil(remaining / 3600000) + ' hours') +
                ' remaining'}
          </p>
        ) : (
          <p>Online verification required for this registration.</p>
        )}
      </div>
    </aside>
  )
}
