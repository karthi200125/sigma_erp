import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { type Row, terms, type Command } from '@saree/api-contracts/admin'
import type { useAction } from './actions'
import { info, Status } from './table'
import { limits, PriceComparison, FeatureSummary, formatStorage } from './plan-fields'

function Terms({ value }: { value: unknown }) {
  const parsed = terms.safeParse(value)
  if (!parsed.success) return <p role="alert">These terms need review before editing.</p>
  const t = parsed.data
  return (
    <div className="stack">
      {t.description && <p>{t.description}</p>}
      <section className="plan-group">
        <h2>Pricing</h2>
        <dl>
          {[
            ['Monthly', t.monthly],
            ['Annual', t.yearly],
          ].map(([label, price]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {t.currency} {price}
              </dd>
            </div>
          ))}
        </dl>
        <PriceComparison monthly={t.monthly} yearly={t.yearly} currency={t.currency} />
      </section>
      <section className="plan-group">
        <h2>Capacity & trial</h2>
        <dl>
          {limits.map(([key, title]) => (
            <div key={key}>
              <dt>{title}</dt>
              <dd>
                {t[key] === 'UNLIMITED'
                  ? 'Unlimited'
                  : key === 'storageMB'
                    ? formatStorage(t.storageMB)
                    : t[key]}
              </dd>
            </div>
          ))}
          <div>
            <dt>Trial</dt>
            <dd>{t.trialDays} days</dd>
          </div>
        </dl>
      </section>
      <FeatureSummary value={t} />
    </div>
  )
}

function Versions({ row }: { row: Row }) {
  const [page, setPage] = useState(1)
  const result = useQuery(info('planVersions', { planId: String(row.id), size: 10, page }))
  if (result.isPending) return <p>Loading versions...</p>
  if (result.isError) return <button onClick={() => result.refetch()}>Retry version history</button>
  return (
    <section className="stack">
      <h2>Version history</h2>
      <p>
        Current version {String(row.version)} - {String(row.versionCustomers)} current customers
      </p>
      {!result.data.total && <p>No earlier versions.</p>}
      {result.data.rows.map((v) => (
        <details key={String(v.id)}>
          <summary>
            Version {String(v.version)} - {String(v.versionCustomers)} current customers
          </summary>
          <p>Superseded {new Date(String(v.createdAt)).toLocaleDateString('en-GB')}</p>
          <Terms value={v.terms} />
        </details>
      ))}
      {result.data.total > 10 && (
        <div className="actions">
          <button disabled={page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          <button disabled={page * 10 >= result.data.total} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </section>
  )
}

type State = Extract<Command, { action: 'plan.status' }>['status']
export function PlanDetails({ row, act }: { row: Row; act: ReturnType<typeof useAction> }) {
  const [history, toggle] = useState(false)
  const name = String(row.name),
    base = { id: row.id, generation: row.generation }
  const used = Number(row.everAssigned) > 0,
    revision = Boolean(row.draftTerms),
    version = Number(row.version)
  const state = (title: string, status: State) => (
    <button
      onClick={() =>
        act({ action: 'plan.status', title: title + ' - ' + name, base: { ...base, status } })
      }
    >
      {title}
    </button>
  )
  const edit = (title: string, revise: boolean) => (
    <button
      onClick={() =>
        act({
          title: title + ' - ' + name,
          action: revise ? 'plan.revise' : 'plan.save',
          base,
          values: { ...(!revise ? { name } : {}), terms: row.draftTerms ?? row.terms },
        })
      }
    >
      {title}
    </button>
  )
  return (
    <div className="stack">
      <div className="between">
        <Status value={String(row.status)} />
        <strong>Version {version}</strong>
      </div>
      <dl>
        <div>
          <dt>Current customers - all versions</dt>
          <dd>{String(row.customers)}</dd>
        </div>
        <div>
          <dt>Ever assigned or scheduled</dt>
          <dd>{String(row.everAssigned)}</dd>
        </div>
      </dl>
      <div className="actions">
        {row.status === 'DRAFT' && (
          <>
            {edit('Edit draft', false)}
            {state('Publish plan', 'PUBLISHED')}
          </>
        )}
        {row.status === 'PUBLISHED' &&
          (used ? (
            <>
              {edit(revision ? 'Edit revision' : 'Create revision', true)}
              {revision && state('Publish revision', 'PUBLISHED')}
            </>
          ) : (
            state('Unpublish', 'DRAFT')
          ))}
        <button
          onClick={() =>
            act({
              title: 'Duplicate ' + name,
              action: 'plan.duplicate',
              base,
              values: { name: name + ' copy' },
            })
          }
        >
          Duplicate plan
        </button>
        <button aria-expanded={history} onClick={() => toggle(!history)}>
          Version history
        </button>
        {row.status === 'ARCHIVED'
          ? state('Restore plan', 'RESTORE')
          : state('Archive plan', 'ARCHIVED')}
      </div>
      {history && <Versions row={row} />}
      {revision && (
        <details>
          <summary>Review draft v{version + 1}</summary>
          <Terms value={row.draftTerms} />
        </details>
      )}
      {used && (
        <p>
          New versions apply to new assignments. Existing customers keep their agreed terms at
          renewal.
        </p>
      )}
      <Terms value={row.terms} />
    </div>
  )
}
