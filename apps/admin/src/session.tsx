import { useState, createContext, useContext, useEffect, type ReactNode } from 'react'
import { adminProblem, transientReadFailure } from '@saree/api-client'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react'
import { SigmaLogo, Card } from '@saree/ui-desktop'
import { adminRequest } from '@saree/api-client'
import { login, setup } from '@saree/api-contracts/admin'
import { startAuthentication } from '@simplewebauthn/browser'
import { z } from 'zod'
import { toast } from 'sonner'
const me = z.object({
  user: z.object({ id: z.uuid(), fullName: z.string() }),
  sid: z.uuid(),
  fresh: z.boolean(),
  expiresAt: z.string(),
})
type Session = z.infer<typeof me>
const Context = createContext<Session | null>(null)
export const useSession = () => useContext(Context)!
export const done = z.object({ ok: z.literal(true) })
export function Secrets({ items, close }: { items: string[]; close: () => void }) {
  return (
    <div className="stack">
      <h2>Save these single-use recovery codes</h2>
      <p>Keep them in a secure place. They won’t appear again.</p>
      <pre>{items.join('\n')}</pre>
      <button className="primary" onClick={close}>
        I saved the codes
      </button>
    </div>
  )
}
const challenge = z.object({
  secret: z.string().nullable(),
  options: z
    .custom<Parameters<typeof startAuthentication>[0]['optionsJSON']>(
      (v) => !!v && typeof v === 'object' && 'challenge' in v,
    )
    .nullable(),
})
const invitation = location.pathname === '/setup' ? location.hash.slice(1) : ''
if (invitation) history.replaceState(null, '', '/setup')
function Login({ ready }: { ready: () => void }) {
  const {
    register,
    handleSubmit,
    formState: { isSubmitting },
    reset,
  } = useForm<Record<string, string>>({ shouldUnregister: true })
  const [saved, finish] = useState(false)
  const [visible, show] = useState(false),
    [enroll, setEnroll] = useState(false),
    [step, setStep] = useState<z.infer<typeof challenge>>(),
    [error, setError] = useState(''),
    [codes, save] = useState<string[]>([]),
    [busy, setBusy] = useState(false)
  async function verify(passkey: boolean, code?: string) {
    setBusy(true)
    try {
      const data = passkey
        ? { response: await startAuthentication({ optionsJSON: step!.options! }) }
        : { code }
      const result = await adminRequest('verify', z.object({ codes: z.array(z.string()) }), data)
      if (result.codes.length) save(result.codes)
      else ready()
    } catch {
      setError('Verification failed. Sign in again to retry.')
      setStep(undefined)
      reset()
    } finally {
      setBusy(false)
    }
  }
  const submit = handleSubmit(async (data) => {
    setError('')
    if (step) return verify(false, data.code)
    try {
      if (invitation) {
        await adminRequest(
          'setup',
          done,
          setup.parse({ password: data.password, token: invitation }),
        )
        reset()
        finish(true)
        return
      }
      const request = login.parse(data)
      setStep(await adminRequest('login', challenge, request))
      reset()
    } catch (e) {
      const code = (e as Error).message
      if (code === 'ENROLLMENT_KEY_REQUIRED') {
        setEnroll(true)
        setError('Enter the private enrollment key supplied by your operator.')
      } else
        setError(
          code === 'RATE_LIMITED'
            ? 'Too many attempts. Try again later.'
            : code === 'UNAVAILABLE' || code === 'OFFLINE'
              ? adminProblem(e, 'read')
              : invitation
                ? 'Setup failed. Check your link and password.'
                : 'Sign-in failed. Check your credentials and try again.',
        )
    }
  })
  return (
    <main className="login">
      <Card className="auth">
        <SigmaLogo tagline />
        {saved ? (
          <p>Password saved. You can close this page.</p>
        ) : codes.length ? (
          <Secrets items={codes} close={ready} />
        ) : (
          <form className="stack" onSubmit={submit}>
            <div>
              <div className="eyebrow">
                <ShieldCheck /> {invitation ? 'Account setup' : 'Super Admin'}
              </div>
              <h1>
                {invitation
                  ? 'Set your password'
                  : step
                    ? step.secret
                      ? 'Set up MFA'
                      : 'Verify your identity'
                    : 'Sign in'}
              </h1>
            </div>
            {step ? (
              <>
                {step.secret && (
                  <>
                    <p>
                      Enter this setup key in your authenticator app, then enter the six-digit code.
                    </p>
                    <code>{step.secret}</code>
                  </>
                )}
                {step.options && (
                  <button type="button" disabled={busy} onClick={() => verify(true)}>
                    <KeyRound />
                    Use passkey
                  </button>
                )}
                <label>
                  Authenticator or recovery code
                  <input required autoComplete="one-time-code" {...register('code')} />
                </label>
              </>
            ) : (
              <>
                {!invitation && (
                  <label>
                    Email address
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      placeholder="name@company.com"
                      {...register('email')}
                    />
                  </label>
                )}
                <label>
                  Password
                  <div className="password">
                    <input
                      autoComplete={invitation ? 'new-password' : 'current-password'}
                      required
                      minLength={invitation ? 16 : 1}
                      placeholder={invitation ? '16 characters minimum' : 'Enter your password'}
                      type={visible ? 'text' : 'password'}
                      {...register('password')}
                    />
                    <button
                      aria-label={visible ? 'Hide password' : 'Show password'}
                      type="button"
                      onClick={() => show(!visible)}
                    >
                      {visible ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                </label>
                {enroll && (
                  <label>
                    Enrollment key
                    <input type="password" required {...register('enrollmentKey')} />
                  </label>
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
            <button className="primary" disabled={isSubmitting || busy}>
              {busy || isSubmitting
                ? 'Please wait…'
                : invitation
                  ? 'Save password'
                  : step
                    ? 'Verify'
                    : 'Continue'}
            </button>
            {step && (
              <button
                type="button"
                onClick={() => {
                  setStep(undefined)
                  reset()
                }}
              >
                Back to sign in
              </button>
            )}
          </form>
        )}
      </Card>
    </main>
  )
}
function PrivateCache({ children }: { children: ReactNode }) {
  const [store] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000 } } }),
  )
  useEffect(() => () => store.clear(), [store])
  return <QueryClientProvider client={store}>{children}</QueryClientProvider>
}
export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [signedOut, set] = useState(!!invitation)
  const session = useQuery({
    queryKey: ['me'],
    queryFn: () => adminRequest('me', me),
    enabled: !signedOut,
    retry: false,
    refetchInterval: 60000,
  })
  useEffect(() => {
    function expire() {
      set(true)
      client.clear()
    }
    window.addEventListener('sigma-expired', expire)
    const timer = session.data
      ? setTimeout(expire, Math.max(1, Date.parse(session.data.expiresAt) - Date.now()))
      : undefined
    return () => {
      window.removeEventListener('sigma-expired', expire)
      clearTimeout(timer)
    }
  }, [client, session.data])
  const interrupted = session.isError && !!session.data && transientReadFailure(session.error)
  if (signedOut || (session.isError && !interrupted))
    return (
      <Login
        ready={() => {
          client.clear()
          set(false)
          void session.refetch()
        }}
      />
    )
  if (!session.data) return <div className="loading">Checking session…</div>
  return (
    <Context.Provider value={session.data}>
      <PrivateCache key={session.data.user.id}>{children}</PrivateCache>
      {interrupted && (
        <dialog
          ref={(node) => {
            if (node && !node.open) node.showModal()
          }}
          onCancel={(e) => e.preventDefault()}
        >
          <p role="alert">
            Session check interrupted. Reconnect to continue before your session expires.
          </p>
          <button disabled={session.isFetching} onClick={() => void session.refetch()}>
            Try again
          </button>
        </dialog>
      )}
    </Context.Provider>
  )
}
export async function logout() {
  try {
    await adminRequest('logout', done)
    window.dispatchEvent(new Event('sigma-expired'))
  } catch {
    toast.error('Could not confirm logout. Please retry.')
  }
}
