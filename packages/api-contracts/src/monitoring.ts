import { z } from 'zod'
import { errorCode, incidentId } from './reliability'
const amount = z.number().finite().nonnegative()
const source = z.enum(['provider', 'measured', 'estimated', 'unavailable'])
const scope = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('platform') }),
  z.strictObject({ kind: z.literal('company'), company: z.uuid() }),
  z.strictObject({ kind: z.literal('branch'), company: z.uuid(), branch: z.uuid() }),
])
export const metric = z
  .strictObject({
    version: z.literal(1),
    scope,
    source,
    service: z.enum([
      'worker',
      'durable-object',
      'neon',
      'r2',
      'integration',
      'local',
      'desktop',
      'admin',
    ]),
    category: z.enum([
      'health',
      'devices',
      'lan',
      'websocket',
      'sync',
      'conflict',
      'restore',
      'api',
      'database',
      'storage',
      'cache',
      'integration',
      'expense',
    ]),
    unit: z.enum(['ms', 'bytes', 'count', 'ratio', 'minor-currency-units']),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    value: amount.nullable(),
    observedAt: z.iso.datetime(),
    delivery: z.enum(['last-reported', 'observed']),
    quota: z
      .strictObject({
        kind: z.enum(['provider', 'subscription']),
        limit: amount.nullable(),
        resetAt: z.iso.datetime().nullable(),
      })
      .optional(),
    incident: incidentId.optional(),
    code: errorCode.optional(),
  })
  .superRefine((v, c) => {
    const reject = () => c.addIssue({ code: 'custom', message: 'Inconsistent measurement' })
    if ((v.source === 'unavailable') !== (v.value === null)) reject()
    if (v.quota && (v.quota.kind === 'provider') !== (v.scope.kind === 'platform')) reject()
    if (
      v.unit === 'minor-currency-units' &&
      (!v.currency ||
        v.category !== 'expense' ||
        (v.value !== null && !Number.isSafeInteger(v.value)))
    )
      reject()
    if (v.category === 'expense' && v.unit !== 'minor-currency-units') reject()
    if (v.unit === 'ratio' && v.value !== null && v.value > 1) reject()
  })
export const alertRule = z.strictObject({
  id: z.string().regex(/^[a-z0-9_.-]{1,64}$/),
  threshold: amount,
  severity: z.enum(['info', 'warning', 'critical']),
  category: metric.shape.category,
  unit: metric.shape.unit,
})
export function evaluate(input: z.input<typeof metric>, rule: z.input<typeof alertRule>) {
  const m = metric.parse(input),
    r = alertRule.parse(rule)
  if (r.unit !== m.unit || r.category !== m.category) throw Error('METRIC_MISMATCH')
  const limit = m.quota?.limit
  return {
    key: JSON.stringify([
      r.id,
      m.scope,
      m.service,
      m.category,
      m.unit,
      m.currency,
      m.quota?.kind,
      m.quota?.resetAt,
    ]),
    severity: r.severity,
    remaining: limit == null || m.value === null ? null : Math.max(0, limit - m.value),
    condition: m.value === null ? 'unknown' : m.value >= r.threshold ? 'triggered' : 'clear',
  }
}
