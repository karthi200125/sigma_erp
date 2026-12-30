import { freshness } from '@saree/api-contracts/reliability'
import { useState, type ReactNode } from 'react'
import {
  getCoreRowModel,
  useReactTable,
  flexRender,
  type VisibilityState,
} from '@tanstack/react-table'
import { useQuery } from '@tanstack/react-query'
import {
  Columns3,
  ArrowUpDown,
  Download,
  Search,
  Inbox,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import { adminList } from '@saree/api-client'
import type { List, Query, Row } from '@saree/api-contracts/admin'
import { Card } from '@saree/ui-desktop'
import { label } from './actions'
import { toast } from 'sonner'
export const get = (r: Row, k: string) => String(r[k] ?? '')
export function display(r: Row, k: string) {
  const v = r[k]
  if (v === null || v === undefined || v === '') return '—'
  if (v === 'UNLIMITED') return 'Unlimited'
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.join(', ') || 'None'
  if (typeof v === 'object') return 'View details'
  if (
    [
      'createdAt',
      'starts',
      'ends',
      'lastLogin',
      'lastSeenAt',
      'offlineIssuedAt',
      'offlineExpiresAt',
      'consumedAt',
      'revokedAt',
      'licenseEnds',
      'licensedAt',
      'lastUsed',
      'expiresAt',
      'paid',
      'graceEnds',
      'nextEnds',
      'updatedAt',
      'publishedAt',
    ].includes(k)
  )
    return new Date(String(v)).toLocaleString('en-GB', {
      dateStyle: 'medium',
      ...(k === 'createdAt' && !('outcome' in r) ? {} : { timeStyle: 'short' }),
    })
  return String(v)
}
export function Empty({ message = 'No records found' }: { message?: string }) {
  return (
    <div className="empty">
      <Inbox />
      {message}
    </div>
  )
}
export function Status({ value }: { value: string }) {
  return <span className={'badge ' + value}>{value.replaceAll('_', ' ').toLowerCase()}</span>
}
export const info = (list: List, q: Partial<Query> = {}) => ({
  queryKey: [list, q],
  staleTime: list === 'sessions' ? freshness.authorization : freshness.record,
  queryFn: () => adminList(list, q),
})
async function download(filters: Partial<Query>, keys: string[]) {
  const csv = (v: string) =>
    '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
  const lines = [keys.map((k) => csv(label(k))).join(',')]
  for (let page = 1; ; page++) {
    const { rows, total } = await adminList('companies', { ...filters, page, size: 250 })
    lines.push(...rows.map((r) => keys.map((k) => csv(display(r, k))).join(',')))
    if (page * 250 >= total) break
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv' }))
  a.download = 'Sigma-companies.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
const statuses: Partial<Record<List, string[]>> = {
  companies: ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'BANNED', 'ARCHIVED'],
  branches: ['ACTIVE', 'INACTIVE', 'ARCHIVED'],
  members: ['ACTIVE', 'INACTIVE', 'BANNED'],
  audit: ['success', 'failure'],
  subscriptions: ['ACTIVE', 'TRIAL', 'PENDING', 'GRACE', 'EXPIRED', 'SUSPENDED', 'CANCELLED'],
  plans: ['DRAFT', 'PUBLISHED', 'ARCHIVED'],
  platform: ['ACTIVE', 'INACTIVE'],
}
type TableProps = {
  list: List
  fields: string
  scope?: Partial<Query>
  actions?: (r: Row) => ReactNode
  view?: (r: Row) => void
  compact?: boolean
}
export function DataTable({ list, fields, scope = {}, actions, view, compact }: TableProps) {
  const [filters, set] = useState<Partial<Query>>({}),
    [visibility, hide] = useState<VisibilityState>({}),
    [exporting, busy] = useState(false)
  const q = { ...scope, ...filters },
    page = q.page ?? 1,
    size = q.size ?? 20,
    companies = list === 'companies'
  const data = useQuery({ ...info(list, q), refetchInterval: freshness.monitor }),
    plans = useQuery({ ...info('plans', { size: 250 }), enabled: companies })
  const keys = fields.split(' ')
  function update(next: Partial<Query>) {
    set({ ...filters, page: 1, ...next })
  }
  const table = useReactTable<Row>({
    data: data.data?.rows ?? [],
    state: { columnVisibility: visibility },
    onColumnVisibilityChange: hide,
    getCoreRowModel: getCoreRowModel(),
    columns: keys.map((k) => ({
      accessorKey: k,
      header: () =>
        companies && ['name', 'code', 'createdAt', 'status'].includes(k) ? (
          <button
            className="sort"
            onClick={() =>
              update({ sort: k as Query['sort'], desc: q.sort === k ? !q.desc : false })
            }
          >
            {label(k)}
            <ArrowUpDown />
          </button>
        ) : k === 'createdAt' && !companies ? (
          'Date'
        ) : (
          label(k)
        ),
      cell: ({ row }) => {
        const r = row.original,
          v = display(list === 'plans' && !(k in r) ? (r.terms as Row) : r, k)
        if (k === 'target' && /^[a-f0-9-]{36}$/i.test(v))
          return 'Ref ' + v.slice(0, 8).toUpperCase()
        if (k === 'snapshot' && r.snapshot && typeof r.snapshot === 'object') {
          const snapshot = r.snapshot as Row
          return (
            [
              snapshot.status,
              snapshot.planVersion ? 'Version ' + snapshot.planVersion : null,
              snapshot.ends ? display(snapshot, 'ends') : null,
            ]
              .filter(Boolean)
              .join(' ? ') || 'View agreement'
          )
        }
        if (['status', 'subscription', 'setup', 'outcome'].includes(k)) return <Status value={v} />
        if ((companies || list === 'plans') && k === 'name')
          return (
            <button className="link" onClick={() => view?.(r)}>
              {v}
              <small>{get(r, 'code')}</small>
            </button>
          )
        if (k === 'owner')
          return (
            <>
              {v}
              <small>{get(r, 'contact')}</small>
            </>
          )
        return v
      },
    })),
  })
  const total = data.data?.total ?? 0
  return (
    <Card className="tableCard">
      {!compact && (
        <div className="filters">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              update({ search: String(new FormData(e.currentTarget).get('search')) })
            }}
          >
            <input
              type="search"
              name="search"
              placeholder={companies ? 'Company, code or contact' : 'Search records'}
              aria-label="Search"
              onChange={(e) => {
                if (!e.target.value) update({ search: '' })
              }}
            />
            <button aria-label="Search">
              <Search />
            </button>
          </form>
          {statuses[list] && (
            <select
              aria-label="Status"
              value={q.status ?? ''}
              onChange={(e) => update({ status: e.target.value })}
            >
              <option value="">All statuses</option>
              {statuses[list]?.map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          )}
          {companies && (
            <>
              <select
                aria-label="Plan"
                onChange={(e) => {
                  const next = { ...filters, page: 1 }
                  if (e.target.value) next.planId = e.target.value
                  else delete next.planId
                  set(next)
                }}
              >
                <option value="">All plans</option>
                {plans.data?.rows.map((r) => (
                  <option key={get(r, 'id')} value={get(r, 'id')}>
                    {get(r, 'name')}
                  </option>
                ))}
              </select>
              <select
                aria-label="Subscription"
                onChange={(e) => update({ subscription: e.target.value })}
              >
                <option value="">All subscriptions</option>
                {statuses.subscriptions?.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </>
          )}
          {(companies || list === 'audit') && (
            <div className="range">
              {(['from', 'to'] as const).map((k) => (
                <label className="inline" key={k}>
                  {label(k)}
                  <input
                    type="date"
                    onChange={(e) => {
                      const next = { ...filters, page: 1 }
                      if (e.target.value) next[k] = e.target.value
                      else delete next[k]
                      set(next)
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          <details>
            <summary>
              <Columns3 />
              Columns
            </summary>
            <div className="menu">
              {table.getAllLeafColumns().map((col) => (
                <label key={col.id}>
                  <input
                    type="checkbox"
                    checked={col.getIsVisible()}
                    disabled={col.getIsVisible() && table.getVisibleLeafColumns().length === 1}
                    onChange={col.getToggleVisibilityHandler()}
                  />
                  {label(col.id)}
                </label>
              ))}
            </div>
          </details>
          {companies && (
            <button
              disabled={exporting || !total}
              onClick={async () => {
                busy(true)
                try {
                  await download(q, [...keys, 'code', 'contact', 'email', 'phone'])
                } catch {
                  toast.error('Export failed')
                } finally {
                  busy(false)
                }
              }}
            >
              <Download />
              Export CSV
            </button>
          )}
        </div>
      )}
      {data.isPending ? (
        <div className="loading">Loading records…</div>
      ) : data.isError ? (
        <div className="empty">
          Unable to load records<button onClick={() => data.refetch()}>Retry</button>
        </div>
      ) : !total ? (
        <Empty />
      ) : (
        <div className="scroll">
          <table>
            <thead>
              {table.getHeaderGroups().map((g) => (
                <tr key={g.id}>
                  {g.headers.map((h) => (
                    <th key={h.id}>{flexRender(h.column.columnDef.header, h.getContext())}</th>
                  ))}
                  {actions && <th>Actions</th>}
                </tr>
              ))}
            </thead>
            <tbody>
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                  {actions && <td>{actions(row.original)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!compact && (
        <div className="pagination">
          <span>
            {total} {total === 1 ? 'record' : 'records'}
          </span>
          <button
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => update({ page: page - 1 })}
          >
            <ChevronLeft />
          </button>
          Page {page} of {Math.max(1, Math.ceil(total / size))}
          <button
            aria-label="Next page"
            disabled={page * size >= total}
            onClick={() => update({ page: page + 1 })}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </Card>
  )
}
