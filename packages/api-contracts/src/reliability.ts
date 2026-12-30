import { z } from 'zod'

export const errorCode = z.enum([
  'CONFLICT',
  'INVALID_REQUEST',
  'INVALID_CREDENTIALS',
  'ENROLLMENT_KEY_REQUIRED',
  'FRESH_MFA_REQUIRED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'RATE_LIMITED',
  'UNAVAILABLE',
  'OFFLINE',
  'RESTRICTED',
  'INVALID',
  'FILE',
])
export type ErrorCode = z.infer<typeof errorCode>
export const incidentId = z.uuid()
type Guidance = {
  message: string
  action: string
  severity: 'warning' | 'error'
  retry: 'after-review' | 'after-delay' | 'never'
}
const denied: Guidance = {
  message: 'Access is restricted.',
  action: 'Verify your account and permissions.',
  severity: 'error',
  retry: 'never',
}
const invalid: Guidance = {
  message: 'Some values could not be accepted.',
  action: 'Check the highlighted entries.',
  severity: 'warning',
  retry: 'after-review',
}
const errors: Record<ErrorCode, Guidance> = {
  CONFLICT: {
    message: 'The current record or rules no longer allow this change.',
    action:
      'Compare your draft with the latest record and review restrictions before resubmitting.',
    severity: 'warning',
    retry: 'after-review',
  },
  INVALID_REQUEST: invalid,
  INVALID: { ...invalid, action: 'Check compatibility and application updates.' },
  INVALID_CREDENTIALS: {
    ...denied,
    message: 'Sign-in failed.',
    action: 'Verify your credentials.',
  },
  ENROLLMENT_KEY_REQUIRED: { ...denied, action: 'Use your authorized setup key.' },
  FRESH_MFA_REQUIRED: { ...denied, action: 'Verify your identity again.' },
  UNAUTHENTICATED: { ...denied, action: 'Sign in again.' },
  FORBIDDEN: denied,
  RESTRICTED: denied,
  RATE_LIMITED: {
    message: 'Too many requests.',
    action: 'Wait before trying again.',
    severity: 'warning',
    retry: 'after-delay',
  },
  OFFLINE: {
    message: 'Connection lost.',
    action: 'Check your connection.',
    severity: 'warning',
    retry: 'after-delay',
  },
  UNAVAILABLE: {
    message: 'Service unavailable.',
    action: 'Check connectivity or contact support.',
    severity: 'error',
    retry: 'after-delay',
  },
  FILE: {
    message: 'File transfer interrupted.',
    action: 'Check storage and connectivity.',
    severity: 'warning',
    retry: 'after-delay',
  },
}
// An arbitrary server string, exception or stack must never become display text.
export function problem(
  input: unknown,
  operation: 'read' | 'write' | 'queued',
  reference?: unknown,
) {
  const code = errorCode.safeParse(input).data ?? 'UNAVAILABLE'
  const incident = incidentId.safeParse(reference).data
  const uncertain = operation === 'write' && ['OFFLINE', 'UNAVAILABLE'].includes(code)
  const status =
    operation === 'read'
      ? 'unchanged'
      : operation === 'queued'
        ? 'pending'
        : uncertain
          ? 'unknown'
          : 'rejected'
  const dataImpact = {
    unchanged: 'No write requested.',
    pending: 'Pending local work may still need synchronization.',
    unknown: 'Save outcome unknown. Check the record and activity before retrying.',
    rejected: 'Change was not applied.',
  }[status]
  return {
    ...errors[code],
    code,
    status,
    dataImpact,
    incident,
    retry: uncertain ? ('after-review' as const) : errors[code].retry,
  }
}
export function presentProblem(p: ReturnType<typeof problem>) {
  return [
    p.message,
    p.status === 'unchanged' ? '' : p.dataImpact,
    p.action,
    p.incident ? 'Reference ' + p.incident : '',
  ]
    .filter(Boolean)
    .join(' ')
}

export const cacheScope = z.strictObject({
  company: z.uuid(),
  branch: z.uuid(),
  user: z.uuid(),
  device: z.uuid(),
  grants: z.string().min(1).max(128),
})
export function scopedKey(
  scope: z.input<typeof cacheScope>,
  resource: string,
  params: Readonly<Record<string, string | number | boolean>> = {},
) {
  const s = cacheScope.parse(scope)
  return ['workspace', s.company, s.branch, s.user, s.device, s.grants, resource, params] as const
}
export const freshness = { authorization: 0, record: 15000, reference: 60000, monitor: 30000 }
export const liveHint = z.strictObject({
  topic: z.enum(['records', 'policy', 'projections']),
  revision: z.int().nonnegative(),
})
export function refreshDecision(last: number | undefined, incoming: number) {
  return last === undefined || incoming < last || incoming > last + 1
    ? 'reconcile'
    : incoming === last
      ? 'ignore'
      : 'refresh'
}
export function backoff(failures: number, random = Math.random()) {
  return Math.min(30000, 1500 * 2 ** Math.min(5, Math.max(0, failures)) + Math.floor(random * 500))
}

const dependencies: Record<string, string> = {
  company:
    'companies branches members active successors devices device-branches subscriptions plans dashboard platform sessions sync',
  branch: 'companies branches members active devices device-branches sync',
  member: 'members successors branches companies sessions dashboard',
  plan: 'plans planVersions published subscriptions companies',
  subscription: 'companies subscriptions history dashboard plans devices sync',
  payment: 'payments confirmed-payments history subscriptions',
  platform: 'platform sessions',
  settings: 'settings subscriptions dashboard',
  device: 'companies devices branches device-branches sync',
  sync: 'sync',
  session: 'sessions',
  password: 'sessions',
  recovery: 'sessions',
  passkey: 'sessions',
}
export function affected(action: string) {
  const group = action.split('.')[0]!
  return new Set(['audit', ...(dependencies[group] ?? '').split(' ')])
}
