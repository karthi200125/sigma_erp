import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { KeyRound, CheckCircle2, ArrowRight } from 'lucide-react'
import { setup } from '@saree/api-contracts/admin'
import type { OwnerAction } from '@saree/api-contracts/devices'
import { problem, presentProblem } from '@saree/api-contracts/reliability'
import type { OwnerStep } from '../../bridge'

type Fields = { link: string; password: string; confirmation: string }
const empty = { link: '', password: '', confirmation: '' }
function extract(value: string) {
  const text = value.trim()
  const token = text.includes('#') ? text.slice(text.lastIndexOf('#') + 1) : text
  return setup.shape.token.safeParse(token).data
}
export function Owner({
  company,
  workstation,
  back,
}: {
  company: string
  workstation: boolean
  back: () => void
}) {
  const [step, set] = useState<OwnerStep>()
  const [busy, loading] = useState(false)
  const flight = useRef(false)
  const [failure, fail] = useState('')
  const {
    register,
    handleSubmit,
    getValues,
    reset,
    formState: { isDirty, errors },
  } = useForm<Fields>({ defaultValues: empty })
  const dirty = isDirty || busy
  useEffect(() => {
    if (!dirty) return
    function protect(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [dirty])
  async function run(input: OwnerAction) {
    if (flight.current) return
    flight.current = true
    loading(true)
    fail('')
    try {
      const result = await window.desktop.owner(input)
      if (
        result.state === 'offline' ||
        result.state === 'unavailable' ||
        result.state === 'limited'
      ) {
        fail(
          presentProblem(
            problem(
              result.state === 'limited'
                ? 'RATE_LIMITED'
                : result.state === 'offline'
                  ? 'OFFLINE'
                  : 'UNAVAILABLE',
              input.action === 'complete' ? 'write' : 'read',
            ),
          ),
        )
        return
      }
      // A reconnect can confirm that no account was established. Keep the
      // draft in memory and let the server check the invitation again on save.
      if (input.action === 'status' && result.state === 'pending' && step?.state === 'verified')
        return
      if (input.action === 'status' && result.state === 'pending' && getValues('link')) {
        set(result)
        return
      }
      if (result.state === 'verified') reset({ ...empty, link: getValues('link') })
      else reset(empty)
      set(result)
    } catch {
      fail(presentProblem(problem('UNAVAILABLE', input.action === 'complete' ? 'write' : 'read')))
    } finally {
      flight.current = false
      loading(false)
    }
  }
  useEffect(() => {
    void run({ action: 'status' })
  }, [])
  const login = step?.state === 'login' || step?.state === 'completed'
  const ready = step?.state === 'verified'
  const entry = step?.state === 'pending' || step?.state === 'reissue' || step?.state === 'invalid'
  const restricted = step?.state === 'restricted' || step?.state === 'preparing'
  const title = login
    ? workstation
      ? 'User login'
      : 'Owner login'
    : restricted
      ? 'Workspace unavailable'
      : !step
        ? 'Checking account'
        : 'Company owner setup'
  const submit = handleSubmit((values) => {
    if (failure || busy) return
    const token = extract(values.link)
    if (!token) return
    return run(
      ready
        ? { action: 'complete', token, password: values.password }
        : { action: 'inspect', token },
    )
  })
  function leave() {
    if (!busy && (!isDirty || window.confirm('Discard unsaved setup fields?'))) {
      reset(empty)
      back()
    }
  }
  return (
    <section className="owner" aria-busy={busy}>
      <div className="badge">{login ? <CheckCircle2 /> : <KeyRound />}</div>
      <h1>{title}</h1>
      <strong>{company}</strong>
      {login && (
        <>
          {step.state === 'completed' && <p role="status">Your password has been saved.</p>}
          <p>An owner account is ready. Sign-in is not available yet. No one is signed in.</p>
          <button className="secondary" onClick={() => set({ state: 'pending' })}>
            Use another owner invitation
          </button>
        </>
      )}
      {restricted && (
        <p role="alert">
          {step.state === 'preparing'
            ? 'Finish preparing this workspace before continuing.'
            : 'Access is restricted. Ask your administrator to check this registration and company access.'}
        </p>
      )}
      {(entry || ready) && (
        <form key={ready ? 'password' : 'invite'} onSubmit={submit} noValidate autoComplete="off">
          {ready ? (
            <fieldset disabled={busy}>
              <legend>
                {step.name} &middot; {step.email}
              </legend>
              <p>Invitation verified. Create a unique password with at least 16 characters.</p>
              <label htmlFor="owner-password">New password</label>
              <input
                id="owner-password"
                type="password"
                autoComplete="new-password"
                maxLength={1024}
                aria-invalid={!!errors.password}
                {...register('password', {
                  validate: (value) =>
                    setup.shape.password.safeParse(value).success || 'Use 16 to 1,024 characters.',
                })}
              />
              {errors.password && <p role="alert">{errors.password.message}</p>}
              <label htmlFor="owner-confirm">Confirm password</label>
              <input
                id="owner-confirm"
                type="password"
                autoComplete="new-password"
                maxLength={1024}
                aria-invalid={!!errors.confirmation}
                {...register('confirmation', {
                  validate: (value) => value === getValues('password') || 'Passwords do not match.',
                })}
              />
              {errors.confirmation && <p role="alert">{errors.confirmation.message}</p>}
            </fieldset>
          ) : (
            <>
              {step.state !== 'pending' && (
                <p role="alert">
                  This invitation is unavailable. It may have expired, been replaced or already been
                  used.
                </p>
              )}
              <label htmlFor="owner-link">Private invitation link</label>
              <input
                id="owner-link"
                type="password"
                autoComplete="off"
                spellCheck={false}
                maxLength={2048}
                disabled={busy}
                aria-invalid={!!errors.link}
                {...register('link', {
                  validate: (value) =>
                    !!extract(value) ||
                    'Paste the complete invitation link or its 64-character code.',
                })}
              />
              {errors.link && <p role="alert">{errors.link.message}</p>}
              <p>
                Use the link sent privately by your Super Admin. Links expire after 24 hours. If
                yours is missing or expired, ask them to issue a new link.
              </p>
            </>
          )}
          {!failure && (
            <button disabled={busy}>
              {busy ? 'Checking...' : ready ? 'Save password' : 'Verify invitation'}
              <ArrowRight />
            </button>
          )}
        </form>
      )}
      {failure && <p role="alert">{failure}</p>}
      {(failure || entry || restricted) && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => {
            if (
              !isDirty ||
              failure ||
              window.confirm('Discard the entered link and check account status?')
            )
              void run({ action: 'status' })
          }}
        >
          {failure ? 'Retry account check' : 'Check account status'}
        </button>
      )}
      {ready && !busy && (
        <button
          className="secondary"
          onClick={() => {
            if (!isDirty || window.confirm('Clear password fields?')) {
              reset(empty)
              fail('')
              set({ state: 'pending' })
            }
          }}
        >
          Use another invitation
        </button>
      )}
      {!step && !failure && <p role="status">Checking your account online...</p>}
      <button disabled={busy} className="secondary" onClick={leave}>
        Back to setup
      </button>
    </section>
  )
}
