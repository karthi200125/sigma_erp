import { blocked, Usage, Overview } from './company-overview'
import { PlanDetails } from './plan-details'
import { SubscriptionActions } from './subscriptions'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ellipsis, Plus } from 'lucide-react'
import type { Row, List, Query } from '@saree/api-contracts/admin'
import { DataTable, display, Empty, get, info } from './table'
import { Modal, label, useAction } from './actions'
import { useSession } from './session'
export function Details({ row }: { row: Row }) {
  return (
    <dl>
      {Object.keys(row)
        .filter((k) => !['otherOwner', 'sharedAccount', 'activeBranches'].includes(k))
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
  readOnly = false,
  company,
}: {
  list: List
  scope?: Partial<Query>
  compact?: boolean
  readOnly?: boolean
  company?: Row
}) {
  const [row, select] = useState<Row>(),
    launch = useAction(),
    act = (task: Parameters<typeof launch>[0]) =>
      launch({ ...task, onSaved: () => select(undefined) }),
    session = useSession()
  const [panel, open] = useState('')
  const id = row ? get(row, 'id') : '',
    companyId = scope.companyId ?? id
  const name = row ? get(row, 'name') || get(row, 'fullName') || get(row, 'action') || id : ''
  const status = row ? get(row, 'status') : '',
    archived = status === 'ARCHIVED'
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
        if (['INACTIVE', 'REMOVE'].includes(action) && !row.otherOwner)
          return 'Keep at least one active owner with completed setup.'
        if (action === 'RESET' && row.sharedAccount)
          return 'Password reset is unavailable for a shared owner account.'
      }
    }
  }
  return (
    <>
      <DataTable
        list={list}
        fields={columns[list]!}
        scope={scope}
        compact={compact}
        view={(r) => (list === 'plans' ? select(r) : open(get(r, 'id')))}
        actions={(r) => (
          <button className="icon" aria-label="View details and actions" onClick={() => select(r)}>
            <Ellipsis />
          </button>
        )}
      />
      {row && (
        <Modal title={name} close={() => select(undefined)}>
          <div className="actions">
            {list === 'companies' && (
              <button
                className="primary"
                onClick={() => {
                  open(id)
                  select(undefined)
                }}
              >
                Company details
              </button>
            )}
            {!readOnly &&
              ['companies', 'branches'].includes(list) &&
              (archived
                ? ['RESTORE']
                : ['ACTIVE', 'INACTIVE', ...(list === 'companies' ? ['SUSPENDED'] : []), 'ARCHIVED']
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
                    {s === 'ACTIVE'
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
              <button
                onClick={() =>
                  act({
                    title: 'Edit ' + name,
                    action: 'branch.save',
                    base: { companyId, id },
                    values: {
                      branch: pick(
                        row,
                        'name code phone email address isHeadOffice deploymentMode',
                      ),
                    },
                  })
                }
              >
                Edit branch
              </button>
            )}
            {!readOnly && list === 'members' && (
              <>
                <button
                  onClick={() =>
                    act({
                      title: 'Edit ' + name,
                      action: 'member.edit',
                      base: { companyId, id },
                      values: { ...profile, role: row.role, branches: row.branches },
                    })
                  }
                >
                  Edit role & branches
                </button>
                {[...access, ...(status === 'ACTIVE' ? ['RESET'] : []), 'REMOVE'].map(
                  (operation) => (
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
                      {operation === 'REVOKE'
                        ? 'Revoke sessions'
                        : operation === 'RESET'
                          ? 'Reset password'
                          : operation === 'REMOVE'
                            ? 'Remove membership'
                            : operation === 'ACTIVE'
                              ? 'Activate'
                              : 'Deactivate'}
                    </button>
                  ),
                )}
              </>
            )}
            {list === 'platform' && (
              <>
                <button
                  onClick={() =>
                    act({
                      title: 'Edit ' + name,
                      action: 'platform.edit',
                      base: { id },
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
                <button
                  onClick={() => {
                    open(get(row, 'companyId'))
                    select(undefined)
                  }}
                >
                  Company details
                </button>
              </>
            )}
            {list === 'sessions' && (
              <button
                onClick={() =>
                  act({ title: 'Revoke session ' + id, action: 'session.revoke', base: { id } })
                }
              >
                Revoke {id === session.sid ? 'this session' : 'session'}
              </button>
            )}
          </div>
          {list === 'branches' && restriction(archived ? 'RESTORE' : 'INACTIVE') && (
            <p className="action-note">{restriction(archived ? 'RESTORE' : 'INACTIVE')}</p>
          )}
          {list === 'members' && restriction(status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE') && (
            <p className="action-note">
              {restriction(status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')}
            </p>
          )}
          {list === 'plans' ? (
            <PlanDetails row={row} act={act} />
          ) : list === 'companies' ? (
            <Overview row={row} />
          ) : (
            <Details row={row} />
          )}
          {list === 'platform' && (
            <>
              <h2>Administrative activity</h2>
              <Records list="audit" scope={{ actor: id }} />
            </>
          )}
        </Modal>
      )}
      {panel && <CompanyPanel companyId={panel} close={() => open('')} />}
    </>
  )
}
function pick(row: Row, fields: string) {
  return Object.fromEntries(fields.split(' ').map((k) => [k, row[k] ?? '']))
}
function CompanyPanel({ companyId, close }: { companyId: string; close: () => void }) {
  const [tab, set] = useState('Overview'),
    act = useAction()
  const scope = { companyId }
  const data = useQuery(info('companies', scope)),
    row = data.data?.rows[0]
  if (!row)
    return (
      <Modal close={close} title="Company">
        {data.isPending ? 'Loading…' : 'Could not load company'}
      </Modal>
    )
  const readOnly = row.status === 'ARCHIVED'
  const name = get(row, 'name')
  const branchReason = blocked(row, 'branches'),
    userReason = blocked(row, 'users')
  return (
    <Modal panel title={name} close={close}>
      <div className="tabs" role="group" aria-label="Company sections">
        {[
          'Overview',
          'Branches',
          'Users',
          'Subscription',
          'Devices',
          'Usage',
          'Activity',
          'Settings',
        ].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={(e) => {
              set(t)
              e.currentTarget.closest('.modal-body')?.scrollTo(0, 0)
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {readOnly && <p>Restore this company to make changes.</p>}
      {tab === 'Overview' && <Overview row={row} />}
      {tab === 'Branches' && (
        <>
          <div className="between">
            <h2>
              Branches{' '}
              <small>
                {display(row, 'branches')} of {display(row, 'maxBranches')} used
              </small>
            </h2>
            <span title={branchReason}>
              <button
                className="primary"
                disabled={!!branchReason}
                aria-describedby={branchReason ? 'branch-reason' : undefined}
                onClick={() =>
                  act({ title: 'Add branch · ' + name, action: 'branch.save', base: scope })
                }
              >
                <Plus />
                Add branch
              </button>
            </span>
          </div>
          {branchReason && !readOnly && (
            <p className="action-note" id="branch-reason">
              {branchReason}
            </p>
          )}
          <Records company={row} readOnly={readOnly} list="branches" scope={scope} />
        </>
      )}
      {tab === 'Users' && (
        <>
          <div className="between">
            <h2>
              Users{' '}
              <small>
                {display(row, 'users')} of {display(row, 'maxEmployees')} used
              </small>
            </h2>
            <span title={userReason}>
              <button
                className="primary"
                disabled={!!userReason}
                aria-describedby={userReason ? 'user-reason' : undefined}
                onClick={() =>
                  act({
                    title: 'Add user · ' + name,
                    action: 'member.create',
                    base: scope,
                    values: { role: 'EMPLOYEE', branches: [] },
                  })
                }
              >
                <Plus />
                Add user
              </button>
            </span>
          </div>
          {userReason && !readOnly && (
            <p className="action-note" id="user-reason">
              {userReason}
            </p>
          )}
          <Records company={row} readOnly={readOnly} list="members" scope={scope} />
        </>
      )}
      {tab === 'Subscription' && (
        <>
          {!readOnly && !row.subscription && (
            <button
              onClick={() =>
                act({ title: 'Assign plan · ' + name, action: 'subscription.assign', base: scope })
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
      {tab === 'Settings' && !readOnly && (
        <button
          onClick={() =>
            act({
              title: 'Edit ' + name,
              action: 'company.edit',
              base: scope,
              values: {
                company: pick(
                  row,
                  'name code legalName email phone address city district state pin country gstin',
                ),
              },
            })
          }
        >
          Edit company information
        </button>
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
      {tab === 'Devices' && (
        <Empty message="Device management is not available in this portal yet." />
      )}
    </Modal>
  )
}
