import { z } from 'zod'

export const planPrice = z
  .string()
  .max(100)
  .regex(/^(0|[1-9]\d*)(\.\d{1,2})?$/)
function cents(value: string) {
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole! + fraction.padEnd(2, '0'))
}
export function annualComparison(monthly: string, yearly: string) {
  if (!planPrice.safeParse(monthly).success || !planPrice.safeParse(yearly).success) return
  const difference = cents(monthly) * 12n - cents(yearly)
  const amount = difference < 0n ? -difference : difference
  return {
    higher: difference < 0n,
    equal: difference === 0n,
    amount: String(amount / 100n) + '.' + String(amount % 100n).padStart(2, '0'),
  }
}

export function storageInput(mbPerGB: number) {
  return z
    .strictObject({
      quantity: z
        .string()
        .max(32)
        .regex(/^\d+(\.\d+)?$/),
      unit: z.enum(['MB', 'GB']),
    })
    .transform(({ quantity, unit }, ctx) => {
      const [whole, fraction = ''] = quantity.split('.')
      const value = BigInt(whole! + fraction) * (unit === 'GB' ? BigInt(mbPerGB) : 1n)
      const scale = 10n ** BigInt(fraction.length)
      if (value % scale !== 0n || value / scale > 2147483647n) {
        ctx.addIssue({ code: 'custom', message: 'Enter a whole number of MB up to 2147483647.' })
        return z.NEVER
      }
      return Number(value / scale)
    })
}

export const megabytesPerGB = 1000
export const features = [
  {
    id: 'mobile',
    name: 'Mobile access',
    status: 'Entitlement only',
    note: 'Controls mobile device eligibility. The mobile app is planned.',
    selectable: true,
  },
  {
    id: 'offline',
    name: 'Offline access',
    status: 'Entitlement only',
    note: 'Enables signed licenses for eligible local installations. Offline business modules are unavailable.',
    selectable: true,
  },
  {
    id: 'device_registration',
    name: 'Device registration',
    status: 'Implemented',
    note: 'Included in the backend and governed by device capacity. No separate sale.',
    selectable: false,
  },
  {
    id: 'legacy_import',
    name: 'Legacy data migration',
    status: 'Planned',
    note: 'Imports and opening balances are unavailable.',
    selectable: false,
  },
  {
    id: 'bank_payments',
    name: 'Bank payments',
    status: 'Planned',
    note: 'Direct payments and reconciliation are unavailable.',
    selectable: false,
  },
] as const
