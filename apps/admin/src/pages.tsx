import { refresh } from './refresh'
import { freshness } from '@saree/api-contracts/reliability'
import { metric } from '@saree/api-contracts/monitoring'
import { Features } from './plan-fields'
import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Building2,
  CheckCircle2,
  Clock3,
  PauseCircle,
  Users,
  CreditCard,
  CalendarDays,
  CalendarClock,
  Plus,
  KeyRound,
} from 'lucide-react'
import { lazy, Suspense } from 'react'
const Charts = lazy(() => import('./charts'))
import { toast } from 'sonner'
import { startRegistration } from '@simplewebauthn/browser'
import { z } from 'zod'
import { Card } from '@saree/ui-desktop'
import { adminRequest, createClient } from '@saree/api-client'
import type { Row } from '@saree/api-contracts/admin'
import { useAction } from './actions'
import { useSession, done } from './session'
import { Records, Details } from './resources'
import { info, Empty, get } from './table'
const stats = [
  ['companies', 'Total companies', Building2],
  ['active', 'Active companies', CheckCircle2],
  ['trials', 'Trial companies', Clock3],
  ['suspended', 'Suspended', PauseCircle],
  ['users', 'Company users', Users],
  ['subscriptions', 'Active subscriptions', CreditCard],
  ['expired', 'Expired', CalendarDays],
  ['upcoming', 'Upcoming renewals', CalendarClock],
] as const
const deferred: Record<string, string> = {
  versions: 'Release distribution has not been configured.',
  support: 'Support case management is planned for a later phase.',
  backup: 'Backup monitoring is not connected.',
}
function Dashboard({ summary = false, days }: { summary?: boolean; days: number | undefined }) {
  const data = useQuery(info('dashboard', days === undefined ? {} : { renewalDays: days }))
  const row = data.data?.rows[0]
  if (!row)
    return data.isPending ? (
      <div className="loading">Loading statistics…</div>
    ) : (
      <button onClick={() => data.refetch()}>Retry statistics</button>
    )
  return (
    <>
      <div className="stats">
        {stats.slice(0, summary ? 4 : 8).map(([key, title, Icon]) => (
          <Card key={key}>
            <div>
              <p>{title}</p>
              <strong>{get(row, key) || '—'}</strong>
            </div>
            <span>
              <Icon />
            </span>
          </Card>
        ))}
      </div>
      {!summary && (
        <>
          <Suspense fallback={<div className="loading">Loading charts...</div>}>
            <Charts row={row} />
          </Suspense>
          <h2>Recent company registrations</h2>
          <Records list="companies" compact scope={{ size: 5 }} />
          <h2>Recent activity</h2>
          <Records list="audit" compact scope={{ size: 5 }} />
        </>
      )}
    </>
  )
}
function Settings() {
  const client = useQueryClient(),
    session = useSession(),
    act = useAction()
  const prefs = useQuery(info('settings')),
    admin = useQuery(info('platform', { search: session.user.id }))
  const profile = admin.data?.rows[0],
    value = prefs.data?.rows[0]?.value as Row | undefined
  async function register() {
    try {
      const optionsJSON = await adminRequest(
        'passkey',
        z.custom<Parameters<typeof startRegistration>[0]['optionsJSON']>(
          (v) => !!v && typeof v === 'object' && 'challenge' in v,
        ),
      )
      const response = await startRegistration({ optionsJSON })
      await adminRequest('register', done, { challenge: optionsJSON.challenge, response })
      toast.success('Passkey saved')
      await refresh(client, 'passkey')
    } catch {
      toast.error('Passkey registration failed. Sign in again for fresh MFA and retry.')
    }
  }
  return (
    <>
      <Card className="block">
        <h2>Platform preferences</h2>
        {value ? (
          <Details row={value} />
        ) : (
          <p>
            {prefs.isError
              ? 'Unable to load preferences'
              : prefs.isPending
                ? 'Loading…'
                : 'No preferences configured.'}
          </p>
        )}
        <Link className="button" to="/settings/edit">
          Edit settings
        </Link>
      </Card>
      <Card className="block">
        <h2>Account & security</h2>
        {admin.isError && <p role="alert">Unable to load your profile.</p>}
        {profile && <Details row={profile} />}
        <div className="actions">
          {profile && (
            <button
              onClick={() =>
                act({
                  title: 'Edit profile',
                  action: 'platform.edit',
                  base: { id: profile.id, editToken: profile.editToken },
                  values: { fullName: profile.fullName, phone: profile.phone ?? '' },
                })
              }
            >
              Edit profile
            </button>
          )}
          <button onClick={() => act({ title: 'Change password', action: 'password.change' })}>
            Change password
          </button>
          <button onClick={register}>
            <KeyRound />
            {profile?.passkey ? 'Replace' : 'Register'} passkey
          </button>
          <button
            onClick={() => act({ title: 'Replace recovery codes', action: 'recovery.replace' })}
          >
            Replace recovery codes
          </button>
        </div>
      </Card>
      <h2>Active sessions</h2>
      <Records list="sessions" />
    </>
  )
}
function Health() {
  const health = useQuery({
    queryKey: ['health'],
    refetchInterval: freshness.monitor,
    queryFn: async () => {
      const start = performance.now()
      const data = await createClient(location.origin).health()
      const latency = metric.parse({
        version: 1,
        scope: { kind: 'platform' },
        source: 'measured',
        service: 'worker',
        unit: 'ms',
        category: 'api',
        value: Math.round(performance.now() - start),
        delivery: 'observed',
        observedAt: new Date().toISOString(),
      })
      return {
        ...data,
        roundTrip: latency.value + ' ms',
        checked: new Date(latency.observedAt).toLocaleString(),
      }
    },
  })
  return (
    <Card className="block">
      <h2>Cloud API liveness</h2>
      {health.isError ? (
        <p role="alert">API check failed. Check your connection and retry.</p>
      ) : health.data ? (
        <Details row={{ ...health.data }} />
      ) : (
        <p>{health.isPending ? 'Checking…' : 'API unavailable'}</p>
      )}
      <button onClick={() => health.refetch()}>Check again</button>
    </Card>
  )
}
export function Pages({ page, title }: { page: string; title: string }) {
  const act = useAction(),
    [params] = useSearchParams()
  const settings = useQuery(info('settings')),
    prefs = settings.data?.rows[0]?.value as Row | undefined
  const [windowDays, set] = useState(params.get('days') ?? '')
  const days = windowDays
    ? Number(windowDays)
    : typeof prefs?.renewalDays === 'number'
      ? prefs.renewalDays
      : 7
  const features = useLocation().pathname === '/plans/features'
  const dash = page === 'dashboard'
  return (
    <>
      <div className="between">
        <h1>{title}</h1>
        <div className="actions">
          {(dash || page === 'platform') && (
            <button onClick={() => act({ title: 'Invite Super Admin', action: 'platform.invite' })}>
              <Plus />
              Create platform user
            </button>
          )}
          {(dash || page === 'plans') && (
            <Link className="button" to="/plans/new">
              <Plus />
              Create plan
            </Link>
          )}
          {(dash || page === 'companies') && (
            <Link className="button primary" to="/companies/new">
              <Plus />
              Add company
            </Link>
          )}
        </div>
      </div>
      {(dash || page === 'subscriptions') && (
        <div className="actions">
          <label className="inline">
            Renewal window (days)
            <input
              type="number"
              min={0}
              max={36500}
              placeholder={String(prefs?.renewalDays ?? 7)}
              value={windowDays}
              onChange={(e) => {
                if (e.target.validity.valid) set(e.target.value)
              }}
            />
          </label>
          {dash && days !== undefined && (
            <Link className="button" to={'/subscriptions?days=' + days}>
              View expiring subscriptions
            </Link>
          )}
          {page === 'subscriptions' && (params.has('expired') || !!windowDays) && (
            <Link className="button" to="/subscriptions" onClick={() => set('')}>
              All subscriptions
            </Link>
          )}
          {page === 'subscriptions' && (
            <Link className="button" to="/subscriptions?expired=1" onClick={() => set('')}>
              Expired
            </Link>
          )}
        </div>
      )}
      {dash && <Dashboard days={days} />}
      {page === 'licenses' && (
        <>
          <p>Open a company to manage registrations, activation codes and device access.</p>
          <Records list="companies" licenses />
        </>
      )}
      {page === 'companies' && (
        <>
          <Dashboard summary days={undefined} />
          <Records list="companies" />
        </>
      )}
      {page === 'plans' && (
        <>
          <div className="tabs" aria-label="Plan management">
            <Link className="button" aria-current={!features ? 'page' : undefined} to="/plans">
              Plans
            </Link>
            <Link
              className="button"
              aria-current={features ? 'page' : undefined}
              to="/plans/features"
            >
              Features
            </Link>
          </div>
          {features ? <Features /> : <Records list="plans" />}
        </>
      )}
      {(page === 'audit' || page === 'platform') && <Records list={page} />}
      {page === 'subscriptions' && (
        <>
          <p>Open a subscription to manage its period, plan or payments.</p>
          <Records
            key={params.toString() + windowDays}
            list="subscriptions"
            scope={
              params.has('expired') && !windowDays
                ? { status: 'EXPIRED' }
                : windowDays
                  ? { renewalDays: days! }
                  : {}
            }
          />
        </>
      )}
      {page === 'settings' && <Settings />}
      {page === 'health' && <Health />}
      {deferred[page] && (
        <Card>
          <Empty message={deferred[page]} />
        </Card>
      )}
    </>
  )
}
