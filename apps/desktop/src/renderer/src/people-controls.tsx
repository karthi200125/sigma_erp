import { Save, Check, ChevronDown, ChevronRight, LockKeyhole, Search } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { administrative, companyPermissions } from '@saree/api-contracts/devices'
import { Button, Field } from './patterns'
import { names, pages, rightsFor, toggle, type Right } from './access-model'
export function Find({
  label,
  value,
  change,
}: {
  label: string
  value: string
  change: (v: string) => void
}) {
  return (
    <label className="find">
      <Search />
      <Field
        aria-label={label}
        type="search"
        placeholder={label}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  )
}
export function Filter({
  label,
  value,
  items,
  change,
}: {
  label: string
  value: string
  items: string[]
  change: (v: string) => void
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => change(e.target.value)}>
      <option value="">{label}</option>
      {[...new Set(items)].map((it) => (
        <option key={it}>{it}</option>
      ))}
    </select>
  )
}
export function Round({
  on,
  label,
  locked,
  click,
  children,
}: {
  on: boolean
  label: string
  locked?: string | undefined
  click: () => void
  children?: ReactNode
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      className={children ? 'option' : 'circle'}
      aria-label={label + (locked ? ' · ' + locked : '')}
      aria-disabled={!!locked}
      title={locked || label}
      onClick={() => {
        if (!locked) click()
      }}
    >
      {locked ? <LockKeyhole /> : <span className="dot">{on && <Check />}</span>}
      {children}
    </button>
  )
}
export function SaveBar({
  count,
  discard,
  save,
  blocked,
  submit = false,
}: {
  count: number
  discard: () => void
  save?: () => void
  blocked?: string
  submit?: boolean
}) {
  return (
    <div className="save-bar">
      <span role="status">
        {blocked ||
          (!count ? 'No unsaved changes' : count + ' unsaved change' + (count === 1 ? '' : 's'))}
      </span>
      <Button disabled={!count && !submit} onClick={discard}>
        {submit ? 'Cancel' : 'Discard'}
      </Button>
      <Button
        type={submit ? 'submit' : 'button'}
        disabled={!count || !!blocked}
        className="primary"
        onClick={save}
      >
        {!submit && <Save />}Save Changes
      </Button>
    </div>
  )
}
export function useDraft(dirty: boolean, register: (dirty: boolean) => void) {
  useEffect(() => {
    register(dirty)
    return () => register(false)
  }, [dirty, register])
}
const allColumns = ['View', 'Add', 'Edit', 'Manage', 'Cancel', 'Approve', 'Print', 'Download']
const action = (key: Right) =>
  ({ read: 'View', create: 'Add', update: 'Edit', manage: 'Manage' })[key.split('.')[1]!]
export function Matrix({
  enabled,
  lock,
  update,
  reset,
}: {
  enabled: Right[]
  lock: (k: Right) => string
  update: (keys: Right[], on: boolean) => void
  reset?: (keys: Right[]) => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const [compact, fit] = useState(false)
  useEffect(() => {
    const size = new ResizeObserver((entries) => fit((entries[0]?.contentRect.width ?? 0) < 800))
    if (container.current) size.observe(container.current)
    return () => size.disconnect()
  }, [])
  const columns = compact ? allColumns.slice(0, 4) : allColumns
  const [q, search] = useState(''),
    [closed, collapse] = useState<string[]>([]),
    [hint, explain] = useState('')
  const heading = (
    <tr>
      <th>Page</th>
      {columns.map((c) => (
        <th
          key={c}
          className={['Cancel', 'Approve', 'Print', 'Download'].includes(c) ? 'future' : ''}
        >
          {c}
        </th>
      ))}
      <th>{reset ? 'Whole page' : 'All actions'}</th>
    </tr>
  )
  const visible = pages.filter((p) =>
    [p.title, p.module, ...rightsFor(p).map((k) => names[k])]
      .join(' ')
      .toLowerCase()
      .includes(q.trim().toLowerCase()),
  )
  function bulk(keys: Right[], label: string, scope: 'all' | 'group' | 'row' = 'row') {
    const usable = keys.filter((k) => !lock(k))
    function apply(on: boolean) {
      if (
        on &&
        usable.some(administrative) &&
        !window.confirm(
          'Include employee administration in ' +
            label +
            '? This may allow changing permissions and resetting passwords. You will review the changes before saving.',
        )
      )
        return
      update(usable, on)
    }
    if (reset) {
      if (scope === 'row') {
        const all = usable.length > 0 && usable.every((k) => enabled.includes(k))
        return (
          <Round
            label={label + ' whole page'}
            locked={usable.length ? undefined : 'Restricted'}
            on={all}
            click={() => apply(!all)}
          />
        )
      }
      return (
        <div className="access-bulk">
          <Button disabled={!usable.length} onClick={() => apply(true)}>
            {scope === 'all' ? 'Select all' : 'Tick all'}
          </Button>
          <Button disabled={!usable.length} onClick={() => apply(false)}>
            {scope === 'all' ? 'Clear all' : 'Untick all'}
          </Button>
          {scope === 'group' && (
            <Button disabled={!usable.length} onClick={() => reset(usable)}>
              Reset to template
            </Button>
          )}
        </div>
      )
    }
    return (
      <div className="pair">
        <Button
          title={'Select all · ' + label}
          disabled={!usable.length}
          onClick={() => apply(true)}
        >
          All
        </Button>
        <Button title={'Clear · ' + label} disabled={!usable.length} onClick={() => apply(false)}>
          None
        </Button>
      </div>
    )
  }
  return (
    <div className="permissions">
      <div className="tools">
        <Find label="Search pages" value={q} change={search} />
        {reset && bulk(visible.flatMap(rightsFor), 'all visible pages', 'all')}
        <span className="grow" />
        {reset ? (
          <small className="legend">Ticked = the employee can do it</small>
        ) : (
          <small className="legend">
            <span className="dot checked">
              <Check />
            </span>
            Can use <span className="dot" /> Cannot use
          </small>
        )}
      </div>
      <div className="matrix" ref={container}>
        <table>
          {reset && (
            <colgroup>
              <col style={{ width: compact ? '24%' : '19%' }} />
              {columns.map((c) => (
                <col key={c} style={{ width: (compact ? 59 : 70) / columns.length + '%' }} />
              ))}
              <col style={{ width: compact ? '17%' : '11%' }} />
            </colgroup>
          )}
          {!reset && <thead>{heading}</thead>}
          {[...new Set(visible.map((p) => p.module))].map((mod) => {
            const group = visible.filter((p) => p.module === mod),
              open = !closed.includes(mod)
            return (
              <tbody key={mod}>
                <tr className="module">
                  <td colSpan={columns.length + 2}>
                    <div className="line">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => collapse(toggle(closed, mod))}
                      >
                        {open ? <ChevronDown /> : <ChevronRight />}
                        {mod}
                      </button>
                      {reset && <small className="availability">Available now</small>}
                      <small className="grow">
                        {group.filter((p) => enabled.includes(p.view)).length} of {group.length}{' '}
                        allowed
                      </small>
                      {bulk(group.flatMap(rightsFor), mod + ' · visible pages', 'group')}
                    </div>
                  </td>
                </tr>
                {open && reset && <>{heading}</>}
                {open &&
                  group.map((p) => {
                    const keys = rightsFor(p),
                      view = enabled.includes(p.view)
                    return (
                      <tr key={p.title}>
                        <td>{p.title}</td>
                        {columns.map((c) => {
                          const key = keys.find((k) => action(k) === c),
                            blocked = key && lock(key)
                          return (
                            <td key={c} className={!key ? 'future' : ''}>
                              {key && (view || key === p.view) ? (
                                <span
                                  onFocus={() => explain(blocked || names[key])}
                                  onBlur={() => explain('')}
                                  onClick={() => explain(blocked || '')}
                                >
                                  <Round
                                    label={names[key]}
                                    on={enabled.includes(key)}
                                    locked={blocked}
                                    click={() =>
                                      update(
                                        key === p.view && view
                                          ? keys.filter((k) => !lock(k))
                                          : [key],
                                        !enabled.includes(key),
                                      )
                                    }
                                  />
                                </span>
                              ) : (
                                <span aria-label="Unavailable">–</span>
                              )}
                            </td>
                          )
                        })}
                        <td>{bulk(keys, p.title)}</td>
                      </tr>
                    )
                  })}
              </tbody>
            )
          })}
        </table>
        {!visible.length && <p>No matching pages. Try another search.</p>}
      </div>
      {reset &&
        [
          ['Masters', 'blue'],
          ['Warping', 'purple'],
          ['Weaving', 'amber'],
        ]
          .filter(([title]) => title?.toLowerCase().includes(q.trim().toLowerCase()))
          .map(([title, color]) => (
            <div key={title} className={'preview ' + color}>
              <ChevronRight />
              <strong>{title}</strong>
              <small className="availability">Coming soon · preview</small>
            </div>
          ))}
      <p role="status">
        {hint ||
          (reset
            ? 'Add, Edit and other actions need View. An unticked template permission stays blocked.'
            : '') ||
          companyPermissions.map(lock).find(Boolean) ||
          'Turn on View to choose actions. All and None apply only to the row or group shown.'}
      </p>
    </div>
  )
}
