import { Building2, Users, Monitor, MapPin, Contact, Landmark, ShieldCheck } from 'lucide-react'
import type { Row } from '@saree/api-contracts/admin'
import { display, Status } from './table'
import { label } from './actions'

const metrics = [
  ['branches', 'maxBranches', 'Branches', Building2],
  ['users', 'maxEmployees', 'Employees', Users],
  ['devices', 'maxDevices', 'Devices', Monitor],
] as const

export function blocked(row: Row, kind: 'branches' | 'users') {
  if (row.status === 'ARCHIVED') return 'Restore this company to make changes.'
  if (!row.subscription) return 'Assign a plan before adding branches or users.'
  for (const [key, limit, title] of metrics) {
    const max = row[limit]
    if (max === 'UNLIMITED') continue
    if (typeof max !== 'number' || !Number.isFinite(Number(row[key])))
      return 'Capacity unavailable. Refresh the company details.'
    if (Number(row[key]) + (key === kind ? 1 : 0) > max) {
      if (key !== kind) return title + ' exceed the agreed limit. Review the subscription.'
      return kind === 'branches'
        ? 'Branch limit reached. Upgrade the plan to add another branch.'
        : 'Employee limit reached. Upgrade the plan or free a seat to add another user.'
    }
  }
}

export function Usage({ row }: { row: Row }) {
  return (
    <div className="usage-grid">
      {metrics.map(([key, limit, title, Icon]) => {
        const used = Number(row[key]),
          max = row[limit]
        return (
          <section key={key} className="usage-item">
            <div>
              <Icon />
              {title}
            </div>
            <strong>
              {used} <span>/ {display(row, limit)}</span>
            </strong>
            {typeof max === 'number' && (
              <progress
                aria-label={title}
                value={max === 0 ? 1 : Math.min(used, max)}
                max={max || 1}
              />
            )}
          </section>
        )
      })}
    </div>
  )
}

const groups = [
  ['Company information', Landmark, ['legalName', 'code', 'gstin', 'createdAt']],
  ['Primary contact', Contact, ['phone', 'email', 'owner', 'contact']],
  ['Registered address', MapPin, ['address', 'city', 'district', 'state', 'pin', 'country']],
  [
    'Account & plan',
    ShieldCheck,
    ['status', 'setup', 'plan', 'subscription', 'planVersion', 'licenseEnds'],
  ],
] as const
const titles: Record<string, string> = {
  owner: 'Company owner',
  contact: 'Owner contact',
  setup: 'Owner setup',
  licenseEnds: 'Period ends',
  code: 'Company code',
}
export function Overview({ row }: { row: Row }) {
  return (
    <>
      <Usage row={row} />
      <div className="overview-grid">
        {groups.map(([title, Icon, fields]) => (
          <section key={title} className="detail-group">
            <h3>
              <Icon />
              {title}
            </h3>
            <dl>
              {fields.map((k) => (
                <div key={k}>
                  <dt>{titles[k] ?? label(k)}</dt>
                  <dd>
                    {['status', 'setup', 'subscription'].includes(k) && row[k] != null ? (
                      <Status value={String(row[k])} />
                    ) : (
                      display(row, k)
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </>
  )
}
