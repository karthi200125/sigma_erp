import { CompanySync } from './company-sync'
import { Devices } from './licenses'
import { blocked, Usage, Overview } from './company-overview'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { SubscriptionActions } from './subscriptions'
import { useState } from 'react'
import { Ellipsis, Plus } from 'lucide-react'
import type { Row, List, Query } from '@saree/api-contracts/admin'
import { DataTable, display, get } from './table'
import { Modal, label, useAction } from './actions'
import { useSession } from './session'
export function Details({ row }: { row: Row }) {
  return (
    <dl>
      {Object.keys(row)
        .filter(
          (k) =>
            ![
              'editToken',
              'otherOwner',
              'enrolled',
              'sharedAccount',
              'activeBranches',
              'id',
              'branches',
              'hasServer',
            ].includes(k) &&
            !k.endsWith('Id') &&
            !(
              typeof row[k] === 'string' &&
              /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(String(row[k]))
            ),
        )
        .map((k) => (
          <div key={k}>
            <dt>{k === 'planId' ? 'Plan ID' : label(k)}</dt>
            <dd>
              {Array.isArray(row[k]) ? (
                row[k].join(', ') || 'None'
              ) : typeof row[k] === 'object' && row[k] !== null ? (
                <Details row={row[k] as Row} />
              ) : (
                display(row, k)
              )}
            </dd>
          </div>
        ))}
    </dl>
  )
}
const columns: Partial<Record<List, string>> = {
  companies: 'name owner plan branches users createdAt status subscription setup',
  platform: 'fullName email role status mfa passkey lastLogin',
  plans:
    'name status version customers monthly yearly currency trialDays maxBranches maxEmployees maxDevices storageMB',
  subscriptions: 'name plan planVersion status starts ends cancelAtEnd',
  branches: 'name code deploymentMode isHeadOffice assigned status',
  members: 'fullName email username role status invited',
  audit: 'actor action target createdAt outcome',
  sessions: 'createdAt lastUsed expiresAt',
  payments: 'paid amount currency method reference',
  history: 'createdAt snapshot',
}
export function Records({
  list,
  scope = {},
  compact = false,
  licenses = false,
  readOnly = false,
  company,
}: {
  list: List
  scope?: Partial<Query>
  compact?: boolean
  licenses?: boolean
  readOnly?: boolean
  company?: Row
}) {
  const [row, select] = useState<Row>()
  const navigate = useNavigate()
  function view(r: Row) {
    if (licenses) navigate('/licenses/' + r.id + '/list')
    else if (list === 'companies') navigate('/companies/' + r.id + '/overview')
    else if (['plans', 'platform', 'subscriptions'].includes(list))
      navigate('/' + list + '/' + r.id)
    else select(r)
  }
  return (
    <>
      <DataTable
        list={list}
        fields={
          licenses ? 'name status plan subscription licenseEnds devices maxDevices' : columns[list]!
        }
        scope={scope}
        compact={compact}
        view={view}
        actions={(r) => (
          <button className="icon" aria-label="View details and actions" onClick={() => view(r)}>
            <Ellipsis />
          </button>
        )}
      />

      {row && (
        <Modal
          title={get(row, 'name') || get(row, 'fullName') || get(row, 'action') || label(list)}
          close={() => select(undefined)}
        >
          <RecordBody
            row={row}
            list={list}
            scope={scope}
            readOnly={readOnly}
            company={company}
            onSaved={() => select(undefined)}
          />
        </Modal>
      )}
    </>
  )
}
export function RecordBody({
  row,
  list,
  scope = {},
  readOnly = false,
  company,
  onSaved,
}: {
  row: Row
  list: List
  scope?: Partial<Query>
  readOnly?: boolean
  company?: Row | undefined
  onSaved?: () => void
}) {
  const launch = useAction(),
    act = (task: Parameters<typeof launch>[0]) => launch(onSaved ? { ...task, onSaved } : task),
    session = useSession()
  const id = row ? get(row, 'id') : '',
    companyId = scope.companyId ?? id
  const name = row ? get(row, 'name') || get(row, 'fullName') || get(row, 'action') || id : ''
  const status = row ? get(row, 'status') : '',
    archived = status === 'ARCHIVED',
    banned = status === 'BANNED'
  const profile = row ? { fullName: row.fullName, phone: row.phone ?? '' } : {}
  const access = ['ACTIVE', 'INACTIVE', 'REVOKE'].filter((o) => o !== status)
  function restriction(action: string) {
    if (!row) return
    if (list === 'companies' && action === 'ACTIVE' && Number(row.activeBranches) === 0)
      return 'Activate a branch first.'
    if (list === 'branches' && company) {
      if (action === 'RESTORE') return blocked(company, 'branches')
      if (status === 'ACTIVE' && company.status === 'ACTIVE' && Number(company.activeBranches) <= 1)
        return 'An active company needs at least one active branch.'
    }
    if (list === 'members' && company) {
      if (action === 'ACTIVE') return blocked(company, 'users')
      if (row.role === 'COMPANY_OWNER') {
        if (['INACTIVE', 'REMOVE', 'BAN', 'TRANSFER'].includes(action) && !row.otherOwner)
          return 'Keep at least one active owner with completed setup.'
        if (action === 'RESET' && row.sharedAccount)
          return 'Password reset is unavailable for a shared owner account.'
      }
    }
  }

  return (
    <>
      <div className="actions">
        {!readOnly &&
          ['companies', 'branches'].includes(list) &&
          (banned
            ? ['UNBAN']
            : archived
              ? ['RESTORE']
              : [
                  'ACTIVE',
                  'INACTIVE',
                  ...(list === 'companies' ? ['SUSPENDED', 'BAN'] : []),
                  'ARCHIVED',
                ]
          )
            .filter((s) => s !== status)
            .map((s) => (
              <button
                key={s}
                disabled={!!restriction(s)}
                title={restriction(s)}
                onClick={() =>
                  act({
                    title: s + ' · ' + name,
                    action: list === 'companies' ? 'company.status' : 'branch.status',
                    base: { companyId, ...(list === 'branches' ? { id } : {}), status: s },
                  })
                }
              >
                {s === 'BAN'
                  ? 'Ban company'
                  : s === 'UNBAN'
                    ? 'Unban company'
                    : s === 'ACTIVE'
                      ? 'Activate'
                      : s === 'INACTIVE'
                        ? 'Deactivate'
                        : s === 'SUSPENDED'
                          ? 'Suspend'
                          : s === 'RESTORE'
                            ? 'Restore'
                            : 'Archive'}
              </button>
            ))}
        {!readOnly && list === 'branches' && !archived && (
          <Link className="button" to={'/companies/' + companyId + '/branches/' + id + '/edit'}>
            Edit branch
          </Link>
        )}
        {!readOnly && list === 'members' && (
          <>
            {!banned && (
              <Link className="button" to={'/companies/' + companyId + '/users/' + id + '/edit'}>
                Edit role &amp; branches
              </Link>
            )}
            {(banned
              ? ['UNBAN']
              : [
                  ...access,
                  ...(status === 'ACTIVE'
                    ? ['RESET', ...(row.role === 'COMPANY_OWNER' ? ['TRANSFER'] : ['TEMPORARY'])]
                    : []),
                  'BAN',
                  'REMOVE',
                ]
            ).map((operation) => (
              <button
                key={operation}
                disabled={!!restriction(operation)}
                title={restriction(operation)}
                onClick={() =>
                  act({
                    title: operation + ' · ' + name,
                    action: 'member.access',
                    base: { companyId, id, operation },
                  })
                }
              >
                {operation === 'TRANSFER'
                  ? 'Transfer ownership'
                  : operation === 'BAN'
                    ? 'Ban user'
                    : operation === 'UNBAN'
                      ? 'Unban user'
                      : operation === 'INACTIVE'
                        ? 'Suspend'
                        : operation === 'REVOKE'
                          ? 'Force logout'
                          : operation === 'TEMPORARY'
                            ? 'Issue temporary password'
                            : operation === 'RESET'
                              ? 'Reset password'
                              : operation === 'REMOVE'
                                ? 'Remove membership'
                                : operation === 'ACTIVE'
                                  ? 'Activate'
                                  : 'Deactivate'}
              </button>
            ))}
          </>
        )}
        {list === 'platform' && (
          <>
            <button
              onClick={() =>
                act({
                  title: 'Edit ' + name,
                  action: 'platform.edit',
                  base: { id, editToken: row?.editToken },
                  values: profile,
                })
              }
            >
              Edit profile
            </button>
            {!row.pending &&
              session.user.id !== id &&
              access.map((operation) => (
                <button
                  key={operation}
                  onClick={() =>
                    act({
                      title: operation + ' · ' + name,
                      action: 'platform.access',
                      base: { id, operation },
                    })
                  }
                >
                  {operation === 'REVOKE'
                    ? 'Revoke sessions'
                    : operation === 'ACTIVE'
                      ? 'Activate'
                      : 'Deactivate'}
                </button>
              ))}
          </>
        )}
        {list === 'subscriptions' && row.companyArchived !== true && (
          <>
            <SubscriptionActions row={row} act={act} />
            <button
              onClick={() =>
                act({
                  title: 'Record payment · ' + name,
                  action: 'payment.record',
                  base: { companyId: row.companyId },
                })
              }
            >
              Record payment
            </button>
            <Link className="button" to={'/companies/' + row.companyId + '/overview'}>
              Company details
            </Link>
          </>
        )}
        {list === 'sessions' && (
          <button
            onClick={() => act({ title: 'Revoke session', action: 'session.revoke', base: { id } })}
          >
            Revoke {id === session.sid ? 'this session' : 'session'}
          </button>
        )}
      </div>
      {list === 'branches' && restriction(archived ? 'RESTORE' : 'INACTIVE') && (
        <p className="action-note">{restriction(archived ? 'RESTORE' : 'INACTIVE')}</p>
      )}
      {list === 'members' && restriction(status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE') && (
        <p className="action-note">{restriction(status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')}</p>
      )}
      {list !== 'companies' && <Details row={row} />}{' '}
      {list === 'platform' && (
        <>
          <h2>Administrative activity</h2>
          <Records list="audit" scope={{ actor: id }} />
        </>
      )}
    </>
  )
}
export const companyTab = (title: string) =>
  title === 'Features & Sync' ? 'features-sync' : title.toLowerCase()
export const tabs = [
  'Overview',
  'Branches',
  'Users',
  'Subscription',
  'Devices',
  'Features & Sync',
  'Usage',
  'Activity',
  'Settings',
]
export function CompanyPage({ row, tab }: { row: Row; tab: string }) {
  const navigate = useNavigate(),
    act = useAction(),
    companyId = get(row, 'id'),
    scope = { companyId }
  const readOnly = row.status === 'ARCHIVED'
  const branchReason = blocked(row, 'branches'),
    userReason = blocked(row, 'users')
  return (
    <section className="company-page stack">
      <h1>{get(row, 'name')}</h1>
      <div className="tabs" role="navigation" aria-label="Company sections">
        {tabs.map((t) => (
          <NavLink className="button" key={t} to={'/companies/' + companyId + '/' + companyTab(t)}>
            {t}
          </NavLink>
        ))}
      </div>
      {readOnly && <p>Restore this company to make changes.</p>}
      {tab === 'Overview' && <Overview row={row} />}
      {(tab === 'Branches' || tab === 'Users') &&
        (() => {
          const branch = tab === 'Branches',
            reason = branch ? branchReason : userReason
          return (
            <>
              <div className="between">
                <h2>
                  {tab}
                  <small>
                    {display(row, branch ? 'branches' : 'users')} of{' '}
                    {display(row, branch ? 'maxBranches' : 'maxEmployees')} used
                  </small>
                </h2>
                <span title={reason}>
                  <button
                    className="primary"
                    disabled={!!reason}
                    aria-describedby={reason ? 'capacity-reason' : undefined}
                    onClick={() => navigate('new')}
                  >
                    <Plus />
                    {branch ? 'Add branch' : 'Add user'}
                  </button>
                </span>
              </div>
              {reason && !readOnly && (
                <p className="action-note" id="capacity-reason">
                  {reason}
                </p>
              )}
              <Records
                company={row}
                readOnly={readOnly}
                list={branch ? 'branches' : 'members'}
                scope={scope}
              />
            </>
          )
        })()}
      {tab === 'Subscription' && (
        <>
          {!readOnly && !row.subscription && (
            <button
              onClick={() =>
                act({
                  title: 'Assign plan · ' + get(row, 'name'),
                  action: 'subscription.assign',
                  base: scope,
                })
              }
            >
              Assign plan
            </button>
          )}
          <Records list="subscriptions" scope={scope} />
          <h2>Subscription history</h2>
          <Records list="history" scope={scope} />
          <h2>Manual payments</h2>
          <Records list="payments" scope={scope} />
        </>
      )}
      {tab === 'Activity' && <Records list="audit" scope={scope} />}
      {tab === 'Settings' && (
        <>
          <h2>Company settings</h2>
          {!readOnly && (
            <Link className="button" to={'/companies/' + companyId + '/edit'}>
              Edit company information
            </Link>
          )}
          <RecordBody row={row} list="companies" />
        </>
      )}
      {tab === 'Usage' && (
        <>
          <Usage row={row} />
          <p>
            Branches include the head office and inactive branches. Employee usage includes owners
            and reserved invitations. Devices count active desktop and mobile registrations.
          </p>
        </>
      )}
      {tab === 'Features & Sync' && <CompanySync row={row} />}
      {tab === 'Devices' && <Devices company={row} />}
    </section>
  )
}
