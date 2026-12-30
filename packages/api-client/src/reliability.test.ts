import { it, expect, vi } from 'vitest'
import {
  backoff,
  problem,
  refreshDecision,
  scopedKey,
  affected,
  errorCode,
} from '@saree/api-contracts/reliability'
import { catalogue, discover, registry, resolveQuery } from '@saree/api-contracts/knowledge'
import { metric, evaluate } from '@saree/api-contracts/monitoring'
import { AdminError, adminProblem } from './admin'

it('shows only safe diagnostics and distinguishes uncertain commits from rejected or queued work', () => {
  const ref = crypto.randomUUID()
  expect(adminProblem(new AdminError(503, 'private payload', 'private reference'))).not.toContain(
    'private',
  )
  expect(adminProblem(new AdminError(503, 'UNAVAILABLE', ref))).toContain(ref)
  expect(problem('OFFLINE', 'write')).toMatchObject({ status: 'unknown', retry: 'after-review' })
  expect(problem('FILE', 'queued').status).toBe('pending')
  expect(problem('CONFLICT', 'write').status).toBe('rejected')
  expect(problem('FORBIDDEN', 'read').retry).toBe('never')
})

it('separates workspace cache entries and reconciles missed events', () => {
  const scope = {
    company: crypto.randomUUID(),
    branch: crypto.randomUUID(),
    user: crypto.randomUUID(),
    device: crypto.randomUUID(),
    grants: '1',
  }
  for (const k of Object.keys(scope))
    expect(scopedKey({ ...scope, [k]: crypto.randomUUID() }, 'records')).not.toEqual(
      scopedKey(scope, 'records'),
    )
  expect(affected('branch.save').has('companies')).toBe(true)
  expect(affected('branch.save').has('payments')).toBe(false)
  expect([1, 2, 3, 4].map((n) => refreshDecision(2, n))).toEqual([
    'reconcile',
    'ignore',
    'refresh',
    'reconcile',
  ])
  expect(backoff(99)).toBe(30000)
})

it('filters bilingual results, actions and authorized query handlers', async () => {
  expect(() => registry([...catalogue, ...catalogue])).toThrow('DUPLICATE_FEATURE')
  expect(discover('கிளை', () => false)).toEqual([])
  expect(discover('கிளை', (_, action) => !action)[0]).toMatchObject({
    id: 'companies',
    actions: [],
  })
  expect(discover('palns', () => true)[0]?.id).toBe('plans')
  const read = vi.fn(async () => 42)
  const handler = {
    feature: 'health',
    intent: 'summary' as const,
    input: errorCode,
    authorize: async () => false,
    read,
  }
  await expect(resolveQuery(handler, {}, 'OFFLINE')).rejects.toThrow('FORBIDDEN')
  await expect(resolveQuery(handler, {}, 'unknown')).rejects.toThrow()
  expect(read).not.toHaveBeenCalled()
})

it('rejects sensitive fields and distinguishes unavailable measurements and quota periods', () => {
  const item = metric.parse({
    version: 1,
    service: 'r2',
    scope: { kind: 'platform' },
    source: 'provider',
    category: 'storage',
    unit: 'bytes',
    observedAt: new Date().toISOString(),
    delivery: 'observed',
    value: 90,
    quota: { kind: 'provider', limit: 100, resetAt: null },
  })
  const rule = {
    id: 'storage',
    threshold: 90,
    severity: 'warning',
    unit: 'bytes',
    category: 'storage',
  } as const
  expect(metric.safeParse({ ...item, message: 'private' }).success).toBe(false)
  expect(
    metric.safeParse({ ...item, scope: { kind: 'company', company: crypto.randomUUID() } }).success,
  ).toBe(false)
  expect(metric.safeParse({ ...item, source: 'unavailable' }).success).toBe(false)
  expect(evaluate({ ...item, source: 'unavailable', value: null }, rule)).toMatchObject({
    remaining: null,
    condition: 'unknown',
  })
  const result = evaluate(item, rule)
  expect(result).toMatchObject({ remaining: 10, condition: 'triggered' })
  expect(evaluate({ ...item, value: 99 }, rule).key).toBe(result.key)
  expect(
    evaluate({ ...item, quota: { ...item.quota!, resetAt: item.observedAt } }, rule).key,
  ).not.toBe(result.key)
})
