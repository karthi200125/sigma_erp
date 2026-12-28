import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ChevronRight, Plus, Search, Monitor, ShieldCheck, Layers } from 'lucide-react'
import { z } from 'zod'
import { Card } from '@saree/ui-desktop'
import { adminList, adminRequest } from '@saree/api-client'
import type { Row } from '@saree/api-contracts/admin'
import type { DeviceKind } from '@saree/api-contracts/devices'
import { info, display, get, Status, Empty } from './table'
import { DeviceAction, names, types, Recheck, type DeviceTask } from './device-action'
const sections = {
  list: 'Registered devices',
  codes: 'Activation codes',
  history: 'Device activity',
}
const statuses = {
  list: ['ACTIVE', 'BLOCKED', 'REVOKED'],
  codes: ['UNUSED', 'REDEEMED', 'REVOKED', 'EXPIRED'],
  history: ['success', 'failure'],
}
const rows = z.object({
  requireReady: z.boolean().optional(),
  rows: z.array(z.record(z.string(), z.unknown())),
  more: z.boolean(),
})
const size = 15
type View = keyof typeof sections
export default function Licenses() {
  const { id, tab } = useParams()
  const valid = z.uuid().safeParse(id).success && (!tab || Object.hasOwn(sections, tab))
  const result = useQuery({ ...info('companies', { recordId: id! }), enabled: valid })
  const company = result.data?.rows[0]
  if (!valid || (result.isSuccess && !company))
    return <Link to="/licenses">Record unavailable. Return to licenses</Link>
  if (result.isError) return <button onClick={() => result.refetch()}>Retry loading license</button>
  if (!company) return <div className="loading">Loading license…</div>
  return (
    <div className="management stack">
      <div className="trail" role="navigation" aria-label="Breadcrumb">
        <Link to="/licenses">Licenses &amp; Devices</Link>
        <ChevronRight />
        <Link to={'/companies/' + id + '/overview'}>{get(company, 'name')}</Link>
        <ChevronRight />
        <span aria-current="page">{sections[(tab || 'list') as View]}</span>
      </div>
      <h1>{get(company, 'name')}</h1>
      <Devices company={company} section={(tab || 'list') as View} />
    </div>
  )
}

export function Devices({ company, section }: { company: Row; section?: View }) {
  const [params] = useSearchParams()
  const selected = params.get('view') ?? ''
  const view = section ?? (Object.hasOwn(sections, selected) ? (selected as View) : 'list')
  const companyId = get(company, 'id')
  const maximum = company.maxDevices
  const available =
    maximum === 'UNLIMITED'
      ? 'Unlimited'
      : maximum == null
        ? '—'
        : Math.max(0, Number(maximum) - Number(company.devices))
  return (
    <>
      <div className="usage-grid">
        <div className="usage-item">
          <div>
            <ShieldCheck />
            License
          </div>
          <strong>
            {get(company, 'plan') || 'Unassigned'}{' '}
            {company.planVersion ? '· v' + company.planVersion : ''}
          </strong>
          <span>
            {company.licensedAt
              ? 'Issued ' + display(company, 'licensedAt')
              : 'Issued with first code'}
          </span>
        </div>
        <div className="usage-item">
          <div>
            <Layers />
            Subscription
          </div>
          <strong>{get(company, 'subscription') || 'None'}</strong>
          <span>
            {company.status !== 'ACTIVE'
              ? 'Company ' + get(company, 'status').toLowerCase()
              : company.subscription === 'PENDING' && !company.licenseEnds
                ? 'Starts on first desktop or server activation'
                : 'Period ends ' + display(company, 'licenseEnds')}
          </span>
        </div>
        <div className="usage-item">
          <div>
            <Monitor />
            Device slots
          </div>
          <strong>
            {display(company, 'devices')} / {display(company, 'maxDevices')}
          </strong>
          <span>{available} available · Servers excluded</span>
        </div>
      </div>
      <div className="between">
        <p>
          Blocked devices retain their slots. Offline installations receive restrictions when they
          reconnect.
        </p>
        <Link to="/settings/edit">Edit offline validity</Link>
        <Link to={'/companies/' + companyId + '/subscription'}>Manage subscription</Link>
      </div>
      <div className="tabs" role="navigation" aria-label="Device sections">
        {Object.entries(sections).map(([key, title]) => (
          <Link
            key={key}
            className="button"
            aria-current={view === key ? 'page' : undefined}
            to={section ? '/licenses/' + companyId + '/' + key : '?view=' + key}
          >
            {title}
          </Link>
        ))}
      </div>
      <Registry key={companyId + view} company={company} view={view} />
    </>
  )
}

function Registry({ company, view }: { company: Row; view: View }) {
  const [offset, page] = useState(0),
    [branchId, branch] = useState(''),
    [status, filter] = useState(''),
    [kind, change] = useState(''),
    [search, find] = useState('')
  const [task, open] = useState<DeviceTask>()
  const companyId = get(company, 'id')
  const branches = useQuery({
    queryKey: ['device-branches', companyId],
    queryFn: async () => {
      const all: Row[] = []
      for (let n = 1; ; n++) {
        const result = await adminList('branches', { companyId, size: 250, page: n })
        all.push(...result.rows)
        if (all.length >= result.total || !result.rows.length) return all
      }
    },
  })
  const command = {
    action: view,
    companyId,
    branchId: branchId || undefined,
    status: status || undefined,
    kind: kind || undefined,
    offset,
    size,
    search,
  }
  const records = useQuery({
    queryKey: ['devices', command],
    queryFn: () => adminRequest('devices', rows, { command }),
    refetchInterval: view === 'codes' ? 30000 : false,
  })
  const sites = branches.data ?? []
  const eligible =
    company.status === 'ACTIVE' &&
    (['TRIAL', 'ACTIVE', 'GRACE'].includes(get(company, 'subscription')) ||
      (company.subscription === 'PENDING' &&
        !company.licenseEnds &&
        company.licenseKind === 'TRIAL'))
  const atCapacity =
    company.maxDevices !== 'UNLIMITED' && Number(company.devices) >= Number(company.maxDevices)
  const canRegisterServer = sites.some(
    (b) => b.status === 'ACTIVE' && b.deploymentMode === 'LOCAL' && !b.hasServer,
  )
  const note = !eligible
    ? 'Issuing codes requires an active company and an eligible subscription.'
    : !sites.some((b) => b.status === 'ACTIVE')
      ? 'An active branch is required to generate a code.'
      : atCapacity && !canRegisterServer
        ? 'No slots available. Revoke a device or upgrade the plan.'
        : ''
  const history = view === 'history',
    codes = view === 'codes'
  const data = records.data
  const button = (row: Row, action: DeviceTask['action']) => (
    <button
      disabled={action === 'replace' && !eligible}
      title={action === 'replace' ? note : undefined}
      onClick={() => open({ row, action })}
    >
      {names[action]}
    </button>
  )
  return (
    <>
      {task && (
        <DeviceAction
          task={task}
          branches={sites}
          requireReady={data?.requireReady === true}
          company={company}
          initial={
            sites.find((b) => b.id === branchId)?.status === 'ACTIVE'
              ? branchId
              : sites.filter((b) => b.status === 'ACTIVE').length === 1
                ? String(sites.find((b) => b.status === 'ACTIVE')?.id)
                : ''
          }
          close={() => open(undefined)}
        />
      )}
      {records.error?.message === 'FRESH_MFA_REQUIRED' ? (
        <Recheck retry={() => void records.refetch()} />
      ) : (
        <>
          <div className="between">
            <h2>{sections[view]}</h2>
            <button
              className="primary"
              disabled={!!note || !data || branches.isError}
              onClick={() => open({ action: 'issue' })}
            >
              <Plus />
              Generate code
            </button>
          </div>
          {note && branches.isSuccess && <p className="action-note">{note}</p>}
          {branches.isError && (
            <button onClick={() => branches.refetch()}>Retry loading branches</button>
          )}
          <Card className="tableCard">
            <div className="filters">
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  find(String(new FormData(e.currentTarget).get('search')).trim())
                  page(0)
                }}
              >
                <input
                  name="search"
                  type="search"
                  maxLength={100}
                  placeholder="Branch, reference or activity"
                  aria-label="Search registrations"
                  onChange={(e) => {
                    if (!e.target.value) {
                      find('')
                      page(0)
                    }
                  }}
                />
                <button aria-label="Search records">
                  <Search />
                </button>
              </form>
              <select
                aria-label="Filter by branch"
                value={branchId}
                onChange={(e) => {
                  branch(e.target.value)
                  page(0)
                }}
              >
                <option value="">All branches</option>
                {sites.map((b) => (
                  <option key={String(b.id)} value={String(b.id)}>
                    {get(b, 'name')} · {get(b, 'code')}
                  </option>
                ))}
              </select>
              {!history && (
                <select
                  aria-label="Device type"
                  value={kind}
                  onChange={(e) => {
                    change(e.target.value)
                    page(0)
                  }}
                >
                  <option value="">All types</option>
                  {Object.entries(types).map(([key, title]) => (
                    <option key={key} value={key}>
                      {title}
                    </option>
                  ))}
                </select>
              )}
              <select
                aria-label="Filter by status"
                value={status}
                onChange={(e) => {
                  filter(e.target.value)
                  page(0)
                }}
              >
                <option value="">All statuses</option>
                {statuses[view].map((k) => (
                  <option key={k} value={k}>
                    {k.toLowerCase()}
                  </option>
                ))}
              </select>
            </div>
            {records.isError ? (
              <div className="empty">
                <p>Could not load records.</p>
                <button onClick={() => records.refetch()}>Retry</button>
              </div>
            ) : !data ? (
              <div className="loading">Loading records…</div>
            ) : !data.rows.length ? (
              <Empty
                message={
                  status || branchId || search || kind
                    ? 'No matching records'
                    : 'No ' + sections[view].toLowerCase() + ' yet'
                }
              />
            ) : (
              <div className="scroll">
                <table>
                  <thead>
                    <tr>
                      <th>{history ? 'Activity' : 'Registration'}</th>
                      <th>Branch</th>
                      <th>Status</th>
                      <th>{history ? 'When' : codes ? 'Issued' : 'Registered'}</th>
                      <th>
                        {history
                          ? 'Reason'
                          : codes
                            ? 'Expiry / redemption'
                            : 'Last reported (not live)'}
                      </th>
                      {!history && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={String(r.id)}>
                        <td>
                          {history
                            ? get(r, 'action')
                                .replace(/^device\./, '')
                                .replaceAll('.', ' ')
                                .replace('revokeCode', 'revoke code')
                            : types[get(r, 'kind') as DeviceKind]}
                          <small>
                            {r.replaces ? 'Replacement · ' : ''}
                            {get(r, 'reference')} {r.actor ? '· ' + get(r, 'actor') : ''}
                          </small>
                        </td>
                        <td>
                          {get(r, 'branch')}
                          <small>{get(r, 'branchCode')}</small>
                        </td>
                        <td>
                          <Status value={get(r, 'status')} />
                          {!history && !codes && r.serverStage != null && (
                            <small>
                              {String(r.serverStage).toLowerCase().replaceAll('_', ' ')}
                            </small>
                          )}
                        </td>
                        <td>{display({ ...r, outcome: true }, 'createdAt')}</td>
                        <td>
                          {history ? (
                            display(r, 'reason')
                          ) : codes ? (
                            <>
                              {display(r, 'expiresAt')}
                              {r.consumedAt ? (
                                <small>
                                  Redeemed {display(r, 'consumedAt')} ·{' '}
                                  {get(r, 'deviceId').slice(0, 8).toUpperCase()}
                                </small>
                              ) : r.revokedAt ? (
                                <small>Revoked {display(r, 'revokedAt')}</small>
                              ) : null}
                            </>
                          ) : (
                            <>
                              Verified {display(r, 'lastSeenAt')}
                              <small>
                                Offline {r.offlinePermitted ? 'eligible' : 'restricted'} ·{' '}
                                {String(r.offlineDays ?? 7)} day policy
                              </small>
                              <small>Last issued {display(r, 'offlineIssuedAt')}</small>
                              <small>Expires {display(r, 'offlineExpiresAt')}</small>
                            </>
                          )}
                        </td>
                        {!history && (
                          <td>
                            <div className="actions">
                              {codes ? (
                                r.status === 'UNUSED' ? (
                                  button(r, 'revokeCode')
                                ) : (
                                  '—'
                                )
                              ) : r.status === 'REVOKED' ? (
                                '—'
                              ) : (
                                <>
                                  {r.status === 'BLOCKED' ? (
                                    button(r, 'unblock')
                                  ) : (
                                    <>
                                      {button(r, 'block')}
                                      {button(r, 'replace')}
                                    </>
                                  )}
                                  {button(r, 'revoke')}
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="pagination">
              <span>Page {offset / size + 1}</span>
              <button disabled={!offset} onClick={() => page(offset - size)}>
                Previous
              </button>
              <button disabled={!data?.more} onClick={() => page(offset + size)}>
                Next
              </button>
            </div>
          </Card>
        </>
      )}
    </>
  )
}
