import { Controller, type UseFormReturn } from 'react-hook-form'
import { annualComparison, features, megabytesPerGB, type Row } from '@saree/api-contracts/admin'
import { Card } from '@saree/ui-desktop'

type Form = UseFormReturn<Record<string, unknown>>
export const limits = [
  ['maxBranches', 'Branches'],
  ['maxEmployees', 'Employees'],
  ['maxDevices', 'Devices'],
  ['storageMB', 'Storage'],
] as const
export function formatStorage(value: number | 'UNLIMITED') {
  if (value === 'UNLIMITED') return 'Unlimited'
  return value > 0 && value % megabytesPerGB === 0 ? value / megabytesPerGB + ' GB' : value + ' MB'
}
export function PriceComparison({
  monthly,
  yearly,
  currency,
}: {
  monthly: string
  yearly: string
  currency: string
}) {
  const comparison = annualComparison(monthly, yearly)
  if (!comparison) return null
  return (
    <p role="status" className={'wide plan-price ' + (comparison.higher ? 'over' : '')}>
      {comparison.equal
        ? 'Annual price equals twelve monthly payments.'
        : comparison.higher
          ? 'Annual price exceeds twelve monthly payments by ' +
            currency +
            ' ' +
            comparison.amount +
            '.'
          : 'Annual savings: ' + currency + ' ' + comparison.amount}
    </p>
  )
}

export function Features() {
  return (
    <Card className="block">
      <h2>Feature availability</h2>
      <p>Plan selections control entitlements. Planned capabilities are unavailable for sale.</p>
      {features.map((f) => (
        <div className="plan-feature" key={f.id}>
          <div>
            <strong>{f.name}</strong>
            <small>{f.note}</small>
          </div>
          <span>{f.status}</span>
        </div>
      ))}
    </Card>
  )
}

export function FeatureSummary({ value }: { value: Row }) {
  return (
    <section className="plan-group">
      <h2>Features</h2>
      {features
        .filter((f) => f.selectable || value[f.id] === true)
        .map((f) => (
          <div key={f.id} className="between">
            <span>
              {f.name}
              <small>{f.note}</small>
            </span>
            <strong>{value[f.id] ? 'Included' : 'Excluded'}</strong>
          </div>
        ))}
      {!!value.modules && <p>Legacy module text (read-only) - {String(value.modules)}</p>}
    </section>
  )
}

function Capacity({ form }: { form: Form }) {
  return (
    <fieldset className="plan-group">
      <legend>Capacity</legend>
      {limits.map(([key, title]) => (
        <Controller
          key={key}
          control={form.control}
          name={'terms.' + key}
          render={({ field }) => {
            const unlimited = field.value === 'UNLIMITED'
            const storage = key === 'storageMB'
            return (
              <div className="plan-limit">
                <label>
                  {title}
                  <input
                    name={field.name}
                    ref={field.ref}
                    onBlur={field.onBlur}
                    disabled={unlimited}
                    required={!unlimited}
                    inputMode={storage ? 'decimal' : 'numeric'}
                    value={unlimited ? '' : String(field.value ?? '')}
                    placeholder={unlimited ? 'Unlimited' : '0'}
                    onChange={(e) =>
                      field.onChange(
                        !storage && /^\d+$/.test(e.target.value)
                          ? Number(e.target.value)
                          : e.target.value,
                      )
                    }
                  />
                </label>
                {storage && (
                  <label>
                    Unit
                    <select disabled={unlimited} {...form.register('storageUnit')}>
                      <option>MB</option>
                      <option>GB</option>
                    </select>
                  </label>
                )}
                <label className="inline wide">
                  <input
                    type="checkbox"
                    aria-label={'Unlimited ' + title.toLowerCase()}
                    checked={unlimited}
                    onChange={(e) => field.onChange(e.target.checked ? 'UNLIMITED' : '')}
                  />
                  Unlimited
                </label>
              </div>
            )
          }}
        />
      ))}
      <small className="wide">Zero allows no usage. 1 GB = {megabytesPerGB} MB.</small>
    </fieldset>
  )
}

export function PlanFields({ form, revision }: { form: Form; revision: boolean }) {
  const { register, watch } = form
  const currency = String(watch('terms.currency') ?? 'INR')
  const legacy = watch('terms.modules')
  return (
    <>
      {revision && (
        <p>Save a draft revision. Current terms stay published until you publish the revision.</p>
      )}
      <fieldset className="plan-group">
        <legend>Plan information</legend>
        {!revision && (
          <label>
            Plan name
            <input {...register('name')} required maxLength={160} />
          </label>
        )}
        <label>
          Trial days
          <input
            type="number"
            min="0"
            {...register('terms.trialDays', { valueAsNumber: true })}
            required
          />
        </label>
        <label className="wide">
          Description
          <input {...register('terms.description')} maxLength={300} />
        </label>
      </fieldset>
      <fieldset className="plan-group">
        <legend>Pricing</legend>
        <label className="wide">
          Currency
          <select {...register('terms.currency')}>
            {Array.from(new Set([currency, ...Intl.supportedValuesOf('currency')])).map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </label>
        <label>
          Monthly price
          <input inputMode="decimal" {...register('terms.monthly')} required />
        </label>
        <label>
          Annual price
          <input inputMode="decimal" {...register('terms.yearly')} required />
        </label>
        <PriceComparison
          monthly={String(watch('terms.monthly') ?? '')}
          yearly={String(watch('terms.yearly') ?? '')}
          currency={currency}
        />
      </fieldset>
      <Capacity form={form} />
      <fieldset className="plan-group">
        <legend>Features</legend>
        {features
          .filter((f) => f.selectable || f.status === 'Planned')
          .map((f) => (
            <label className="wide" key={f.id}>
              <span>
                {f.selectable ? (
                  <input type="checkbox" {...register('terms.' + f.id)} />
                ) : (
                  <input type="checkbox" disabled />
                )}
                {f.name}
                {!f.selectable && ' (planned)'}
              </span>
              <small>{f.note}</small>
            </label>
          ))}
        {!!legacy && (
          <small className="wide">Legacy modules preserved as entered: {String(legacy)}</small>
        )}
      </fieldset>
    </>
  )
}
