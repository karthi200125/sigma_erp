import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { adminRequest } from '@saree/api-client'
import { features, switches, issue, type Settings } from '@saree/api-contracts/sync'
import type { Row } from '@saree/api-contracts/admin'
import { useAction } from './actions'
const schema = z.discriminatedUnion('enabled', [
  z.object({ enabled: z.literal(false) }),
  z.object({
    enabled: z.literal(true),
    recovery: z.boolean(),
    revision: z.number(),
    storage: z.boolean(),
    settings: switches,
    rows: z.array(
      z.object({
        id: z.uuid(),
        name: z.string(),
        status: z.string(),
        ready: z.boolean(),
        checkpoint: z.iso.datetime().nullable(),
        history: z.array(
          z.object({
            previous: z.string(),
            replacement: z.string(),
            updated: z.iso.datetime(),
            checkpoint: z.iso.datetime(),
            status: z.string(),
            received: z.number(),
            total: z.number(),
          }),
        ),
        requested: z.boolean(),
        reported: z.iso.datetime().nullable(),
        success: z.iso.datetime().nullable(),
        files: z.number().nullable(),
        pending: z.number().nullable(),
        issue: issue.nullable(),
      }),
    ),
  }),
])
const controls: Record<keyof Settings, string> = {
  allowed: 'Company sync',
  automatic: 'Automatic transactions',
  filesAllowed: 'Allow file uploads',
  background: 'Background files',
  ownerControl: 'Let owners change automatic and background settings',
}
const time = (s: string | null) => (s ? new Date(s).toLocaleString() : 'Never')
export function CompanySync({ row }: { row: Row }) {
  const act = useAction(),
    companyId = String(row.id)
  const { data, isError, refetch } = useQuery({
    queryKey: ['sync', companyId],
    queryFn: () => adminRequest('sync', schema, { companyId }),
    refetchInterval: 30000,
  })
  if (isError)
    return (
      <p role="alert">
        Could not load sync settings. <button onClick={() => void refetch()}>Retry</button>
      </p>
    )
  if (!data) return <p role="status">Loading sync settings...</p>
  const eligible =
    row.offlineEnabled === true &&
    row.status === 'ACTIVE' &&
    ['ACTIVE', 'TRIAL', 'GRACE'].includes(String(row.subscription))
  return (
    <>
      <div className="between">
        <h2>Features &amp; Sync</h2>
        <button onClick={() => void refetch()}>Refresh</button>
      </div>
      <div className="usage-grid">
        {[
          ['Offline plan access', row.offlineEnabled ? 'Included' : 'Excluded'],
          ['Mobile entitlement', row.mobileEnabled ? 'Included' : 'Excluded'],
          ['Platform sync', data.enabled ? 'Enabled' : 'Disabled'],
        ].map(([k, v]) => (
          <section key={k} className="usage-item">
            <div>{k}</div>
            <strong>{v}</strong>
          </section>
        ))}
      </div>
      {!data.enabled ? (
        <p>Platform sync is disabled. Branch reports and controls are unavailable.</p>
      ) : (
        <>
          {!eligible && (
            <p>
              Sync requires an active company with offline access and a trial, active subscription
              or paid grace period.
            </p>
          )}
          {!data.storage && (
            <p>File storage is unavailable. Pending files stay on the Main Server.</p>
          )}
          <section className="stack">
            {(Object.keys(controls) as (keyof Settings)[]).map((k) => {
              const value = data.settings[k],
                label = controls[k]
              return (
                <div className="between" key={k}>
                  <span>{label}</span>
                  <button
                    disabled={
                      row.status === 'ARCHIVED' ||
                      (k !== 'allowed' && !data.settings.allowed) ||
                      (k === 'background' && !data.settings.filesAllowed)
                    }
                    aria-pressed={value}
                    aria-label={label}
                    onClick={() =>
                      act({
                        action: 'sync.configure',
                        title: (value ? 'Disable ' : 'Enable ') + label,
                        base: {
                          companyId,
                          revision: data.revision,
                          settings: { ...data.settings, [k]: !value },
                        },
                      })
                    }
                  >
                    {value ? 'On' : 'Off'}
                  </button>
                </div>
              )
            })}
          </section>
          <h2>Local branches</h2>
          <p>
            {data.recovery
              ? 'Recovery requires an audited Main Server replacement and a clean checkpoint. The previous offline grant must expire before cutover. Unsynced changes may be lost.'
              : 'Cloud restoration is disabled.'}
          </p>
          <p>
            Last reported information only. Offline servers receive requests on their next
            authorized check.
          </p>
          {!data.rows.length && <p>No local branches.</p>}
          {data.rows.map((b) => {
            const f = features(
              true,
              data.storage,
              eligible && b.ready && b.status === 'ACTIVE',
              data.settings,
            )
            return (
              <section key={b.id} className="stack usage-item">
                <div className="between">
                  <h3>{b.name}</h3>
                  <button
                    disabled={!f.sync.effective || b.requested}
                    onClick={() =>
                      act({
                        action: 'sync.request',
                        title: 'Request sync for ' + b.name,
                        base: { companyId, id: b.id },
                      })
                    }
                  >
                    {b.requested ? 'Request pending' : 'Request sync'}
                  </button>
                </div>
                <dl>
                  {Object.entries({
                    Access: !b.ready
                      ? 'Server not ready'
                      : !f.sync.effective
                        ? 'Restricted'
                        : f.automatic.effective
                          ? 'Automatic'
                          : 'Manual only',
                    'Background files': f.files.effective ? 'Enabled' : 'Inactive',
                    'Last report': time(b.reported),
                    'Last success': time(b.success),
                    'Pending transactions': b.pending ?? 'Unknown',
                    'Pending files': b.files ?? 'Unknown',
                    'Reported issue': b.issue ?? (b.reported ? 'None' : 'Unknown'),
                  }).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
                {data.recovery && (
                  <>
                    <h3>Cloud recovery</h3>
                    <p>
                      Verified checkpoint {time(b.checkpoint)}. Last successful restoration{' '}
                      {time(b.history.find((j) => j.status === 'COMPLETE')?.updated ?? null)}.
                    </p>
                    {b.history.map((j) => (
                      <div key={j.replacement}>
                        <strong>
                          Server ...{j.previous} to ...{j.replacement}
                        </strong>
                        <p>
                          {j.status.toLowerCase()} &middot; {j.received} of {j.total} items &middot;{' '}
                          {time(j.updated)}
                        </p>
                        <small>Source sync {time(j.checkpoint)}</small>
                      </div>
                    ))}
                    {!b.history.length && <p>No restoration history.</p>}
                    <Link className="button" to={'/companies/' + companyId + '/devices?view=list'}>
                      Manage Main Server replacement
                    </Link>
                  </>
                )}
              </section>
            )
          })}
        </>
      )}
    </>
  )
}
