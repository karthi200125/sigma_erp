import { useState, type ReactNode } from 'react'
import {
  settingsOperation,
  type Configuration,
  type SettingsOperation,
  type DisplayOptions,
} from '@saree/api-contracts/devices'
import { Button, Field } from './patterns'
import { useDraft } from './people-controls'
import { Logo } from './logo'
type Profile = NonNullable<Configuration['profile']>
type Branch = Configuration['branches'][number]
export type Actions = {
  save: (op: SettingsOperation, advance?: boolean) => void
  edit: boolean
  advance: boolean
  owner: boolean
  register: (v: boolean) => void
}
const labels = {
  displayName: 'Display name',
  legalName: 'Legal business name',
  businessType: 'Business type',
  phone: 'Mobile number',
  alternate: 'Alternative number',
  email: 'Email',
  website: 'Website',
  address: 'Address',
  address2: 'Address line 2',
  city: 'City',
  district: 'District',
  state: 'State',
  pin: 'Postal code',
  country: 'Country',
  gstin: 'GSTIN',
  pan: 'PAN',
  name: 'Branch name',
  code: 'Branch code',
}
type Key = keyof typeof labels
function Input({
  field,
  value,
  set,
  placeholder = '',
  required = false,
  disabled = false,
}: {
  field: Key
  value: string
  set: (s: string) => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
}) {
  return (
    <label>
      {labels[field]}
      {required ? ' *' : ''}
      <Field
        value={value}
        required={required}
        disabled={disabled}
        placeholder={placeholder}
        maxLength={
          [
            'phone',
            'email',
            'address',
            'legalName',
            'state',
            'pin',
            'city',
            'district',
            'country',
            'website',
          ].includes(field)
            ? 300
            : 160
        }
        type={field === 'email' ? 'email' : field === 'website' ? 'url' : 'text'}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  )
}
function Form({
  children,
  operation,
  dirty,
  reset,
  actions,
}: {
  children: ReactNode
  operation: unknown
  dirty: boolean
  reset: () => void
  actions: Actions
}) {
  const [error, show] = useState('')
  useDraft(dirty, actions.register)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const result = settingsOperation.safeParse(operation)
        if (!result.success) {
          const key = result.error.issues[0]?.path.at(-1) as Key
          show(
            (labels[key] ?? 'Selection') +
              ' — ' +
              ((
                {
                  pan: 'Use five letters, four digits and one letter.',
                  gstin: 'Check the 15-character registration number.',
                  website: 'Include https://.',
                } as Record<string, string>
              )[key] ?? 'Check this value and try again.'),
          )
          return
        }
        show('')
        actions.save(result.data, actions.advance)
      }}
    >
      <fieldset disabled={!actions.edit}>{children}</fieldset>
      {error && <p role="alert">{error}</p>}
      {actions.edit && (
        <div className="company-actions">
          <span>{dirty ? 'Unsaved changes' : ''}</span>
          <Button
            disabled={!dirty}
            onClick={() => {
              show('')
              reset()
            }}
          >
            Discard
          </Button>
          <Button className="primary" type="submit" disabled={!dirty && !actions.advance}>
            {actions.advance ? 'Save & Continue' : 'Save Changes'}
          </Button>
        </div>
      )}
    </form>
  )
}
export function ProfileForm({
  profile: p,
  storage,
  actions,
}: {
  profile: Profile
  storage: boolean
  actions: Actions
}) {
  const [draft, set] = useState<Partial<Record<Key, string>>>({})
  const [logoPending, markLogo] = useState(false)
  const fields = Object.fromEntries(
    Object.entries(draft).filter(([k, v]) => v.trim() && v !== p[k as Key]),
  )
  function group(title: string, keys: Key[]) {
    return (
      <section>
        <h3>{title}</h3>
        <div className="company-grid">
          {keys.map((k) => (
            <Input
              key={k}
              field={k}
              disabled={k === 'pan' && !storage}
              value={draft[k] ?? (k === 'gstin' || k === 'pan' ? '' : (p[k] ?? ''))}
              placeholder={k === 'pan' || k === 'gstin' ? p[k] || 'Optional' : ''}
              set={(v) => set({ ...draft, [k]: v })}
            />
          ))}
        </div>
      </section>
    )
  }
  return (
    <>
      <div className="company-line company-logo">
        <Logo
          mark={markLogo}
          pixels={p.pixels}
          enabled={storage && actions.edit && !Object.keys(fields).length}
          save={actions.save}
        />
        <div>
          <h2>{p.name}</h2>
          <p>{p.code} · Name and code managed by Super Admin</p>
          {!storage && <small>Protected storage is required for logo and PAN changes.</small>}
        </div>
      </div>
      <p>Optional details can be added later. Blank fields keep their saved values.</p>
      <Form
        actions={{ ...actions, edit: actions.edit && !logoPending }}
        dirty={logoPending || !!Object.keys(fields).length}
        reset={() => set({})}
        operation={{ kind: 'profile', fields }}
      >
        {group('Business details', ['displayName', 'legalName', 'businessType'])}
        {group('Contact', ['phone', 'alternate', 'email', 'website'])}
        {group('Address', ['address', 'address2', 'city', 'district', 'state', 'pin', 'country'])}
        {actions.owner && (
          <details>
            <summary>Business identification · Owner only</summary>
            {group('Enter a new value only to replace a saved number', ['gstin', 'pan'])}
          </details>
        )}
      </Form>
    </>
  )
}
export function BranchForm({
  data,
  userBranch,
  actions,
}: {
  data: Configuration
  userBranch: string
  actions: Actions
}) {
  const [item, set] = useState<Branch>()
  const empty = { name: '', code: '', address: '', phone: '', email: '', deploymentMode: '' }
  const [fields, change] = useState(empty)
  const [adding, add] = useState(false)
  const close = () => {
    set(undefined)
    add(false)
    change(empty)
  }
  const edit = (b: Branch) => {
    set(b)
    change({
      name: b.name,
      code: b.code,
      phone: b.phone,
      address: b.address,
      email: b.email,
      deploymentMode: b.deploymentMode,
    })
  }
  if (item || adding)
    return (
      <>
        <Button
          onClick={() => {
            if (window.confirm('Close this branch editor and discard changes?')) close()
          }}
        >
          Back to branches
        </Button>
        <h2>{item?.name ?? 'Add branch'}</h2>
        <p>* Required. Deployment mode and code are fixed after creation.</p>
        <Form
          actions={{ ...actions, advance: false }}
          dirty={adding || Object.entries(fields).some(([k, v]) => v !== item?.[k as keyof Branch])}
          reset={close}
          operation={{ kind: 'branch', id: item?.id, values: fields }}
        >
          <div className="company-grid">
            {(['name', 'code', 'phone', 'email', 'address'] as const).map((k) => (
              <Input
                key={k}
                field={k}
                value={fields[k]}
                disabled={k === 'code' && !!item}
                required={k === 'name' || k === 'code'}
                set={(v) => change({ ...fields, [k]: v })}
              />
            ))}
          </div>
          <h3>Deployment mode *</h3>
          {['LOCAL', 'CLOUD'].map((mode) => (
            <label key={mode}>
              <input
                type="radio"
                required
                name="mode"
                checked={fields.deploymentMode === mode}
                disabled={!!item}
                onChange={() => change({ ...fields, deploymentMode: mode })}
              />
              {mode === 'LOCAL' ? 'Local Main Server' : 'Cloud only'}{' '}
            </label>
          ))}
        </Form>
      </>
    )
  return (
    <>
      <div className="company-line">
        <h2>Offices and branches</h2>
        {actions.owner && actions.edit && (
          <Button disabled={!data.canAdd} onClick={() => add(true)}>
            Add branch
          </Button>
        )}
      </div>
      {actions.owner && !data.canAdd && (
        <p>Check subscription capacity before adding or restoring a branch.</p>
      )}
      {!data.branches.length && <p>No assigned branches.</p>}
      {data.branches.map((b) => (
        <section key={b.id} className="company-line">
          <div>
            <h3>
              {b.name} · {b.code}
            </h3>
            <p>
              {b.isHeadOffice ? 'Head office · ' : ''}
              {b.deploymentMode} ·{' '}
              {b.archived ? 'Archived' : b.status === 'ACTIVE' ? 'Active' : 'Inactive'}
            </p>
            <small>{[b.address, b.phone, b.email].filter(Boolean).join(' · ')}</small>
          </div>
          {actions.edit && !b.archived && <Button onClick={() => edit(b)}>Edit</Button>}
          {actions.edit && actions.owner && (
            <>
              {(['RESTORE', 'ACTIVE', 'INACTIVE', 'ARCHIVED'] as const).map((status) => {
                if (
                  b.archived !== (status === 'RESTORE') ||
                  status === b.status ||
                  (['INACTIVE', 'ARCHIVED'].includes(status) &&
                    (b.isHeadOffice || b.id === userBranch))
                )
                  return null
                return (
                  <Button
                    key={status}
                    disabled={status === 'RESTORE' && !data.canAdd}
                    onClick={() => actions.save({ kind: 'status', id: b.id, status })}
                  >
                    {
                      {
                        RESTORE: 'Restore',
                        ACTIVE: 'Activate',
                        INACTIVE: 'Disable',
                        ARCHIVED: 'Archive',
                      }[status]
                    }
                  </Button>
                )
              })}
            </>
          )}
        </section>
      ))}
      {actions.advance && (
        <Button
          className="primary"
          onClick={() => actions.save({ kind: 'progress', pause: false }, true)}
        >
          Save & Continue
        </Button>
      )}
    </>
  )
}
export function DisplayForm({ values, actions }: { values: DisplayOptions; actions: Actions }) {
  const [v, set] = useState(values)
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const valid =
    typeof Intl.supportedValuesOf === 'function'
      ? [...new Set([zone, 'UTC', v.zone, ...Intl.supportedValuesOf('timeZone')])]
      : [zone, 'UTC', v.zone]
  function choices(key: 'date' | 'numbers' | 'currency', title: string, items: string[]) {
    return (
      <section>
        <h3>{title}</h3>
        {items.map((option) => (
          <Button
            key={option}
            aria-pressed={v[key] === option}
            onClick={() => set({ ...v, [key]: option })}
          >
            {(
              {
                'en-IN': 'India · 1,23,456',
                'en-US': 'United States · 123,456',
                'en-GB': 'United Kingdom · 123,456',
                symbol: 'Symbol · ₹',
                code: 'Code · INR',
              } as Record<string, string>
            )[option] ?? option}
          </Button>
        ))}
      </section>
    )
  }
  let preview = ''
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: v.zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(new Date())
    const part = (k: string) => parts.find((p) => p.type === k)?.value ?? ''
    preview =
      v.date.replace('DD', part('day')).replace('MM', part('month')).replace('YYYY', part('year')) +
      ' ' +
      part('hour') +
      ':' +
      part('minute') +
      ' · ' +
      new Intl.NumberFormat(v.numbers, {
        style: 'currency',
        currency: 'INR',
        currencyDisplay: v.currency,
      }).format(1234567n)
  } catch {
    preview = 'Choose a valid time zone.'
  }
  return (
    <Form
      actions={actions}
      dirty={JSON.stringify(values) !== JSON.stringify(v)}
      reset={() => set(values)}
      operation={{ kind: 'preferences', values: v }}
    >
      <h2>Company display formats</h2>
      <p>
        Display only. Stored amounts, currency, stock units and financial periods stay unchanged.
      </p>
      {choices('date', 'Date format', ['DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD'])}
      {choices('numbers', 'Regional number format', ['en-IN', 'en-US', 'en-GB'])}
      {choices('currency', 'Currency display', ['symbol', 'code'])}
      <section>
        <label>
          Time zone
          <Field
            list="zones"
            value={v.zone}
            onChange={(e) => set({ ...v, zone: e.target.value })}
          />
        </label>
        <datalist id="zones">
          {valid.map((z) => (
            <option key={z}>{z}</option>
          ))}
        </datalist>
      </section>
      <p>Format example · {preview}</p>
    </Form>
  )
}
