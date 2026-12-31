import { z } from 'zod'
import { errorCode, type ErrorCode } from './reliability'
const key = z.string().regex(/^[a-z][a-z0-9.-]{0,79}$/)
export const feature = z.strictObject({
  version: z.literal(1),
  id: key,
  title: z.string().min(1),
  aliases: z.object({ en: z.array(z.string()).min(1), ta: z.array(z.string()).min(1) }),
  route: z.string().regex(/^\/[a-z-]+(?:\/[a-z:-]+)*$/),
  permission: z.string().min(1),
  help: z.string().regex(/^docs\/[A-Z0-9_]+\.md$/),
  actions: z.array(
    z.strictObject({ id: key, permission: z.string().min(1), freshMfa: z.boolean() }),
  ),
  errors: z.array(errorCode),
  steps: z.array(z.string().min(1)),
  availability: z.enum(['enabled', 'controlled']),
})
export type Feature = z.infer<typeof feature>
export function registry(input: unknown) {
  const rows = z.array(feature).parse(input)
  if (new Set(rows.map((r) => r.id)).size !== rows.length) throw Error('DUPLICATE_FEATURE')
  return rows
}
const admin = 'SUPER_ADMIN'
function entry(
  id: string,
  title: string,
  route: string,
  help: string,
  en: string[],
  ta: string[],
  actions: string[],
  steps: string[],
  errors: ErrorCode[] = ['CONFLICT', 'UNAVAILABLE'],
  controlled = false,
) {
  return {
    version: 1,
    id,
    title,
    route,
    help: 'docs/' + help + '.md',
    permission: admin,
    aliases: { en, ta },
    actions: actions.map((id) => ({ id, permission: admin, freshMfa: true })),
    steps,
    errors,
    availability: controlled ? 'controlled' : 'enabled',
  }
}
export const catalogue = registry([
  {
    version: 1,
    id: 'owner-setup',
    title: 'Company owner setup',
    route: '/pending',
    permission: 'device.workspace.ready',
    help: 'docs/DESKTOP_ACTIVATION.md',
    aliases: {
      en: ['owner invitation', 'create password'],
      ta: ['\u0b89\u0bb0\u0bbf\u0bae\u0bc8\u0baf\u0bbe\u0bb3\u0bb0\u0bcd'],
    },
    actions: [{ id: 'owner.complete', permission: 'owner.invitation', freshMfa: false }],
    errors: ['OFFLINE', 'RESTRICTED', 'RATE_LIMITED'],
    steps: [
      'Verify the private owner invitation online.',
      'Check the owner identity.',
      'Create and confirm a password.',
    ],
    availability: 'controlled',
  },
  entry(
    'overview',
    'Dashboard',
    '/dashboard',
    'PHASE_2_3',
    ['overview'],
    ['சுருக்கம்'],
    [],
    ['Review company and subscription totals.'],
  ),
  entry(
    'companies',
    'Companies',
    '/companies',
    'PHASE_2_3',
    ['customers', 'branches', 'members'],
    ['நிறுவனம்', 'கிளை', 'ஊழியர்'],
    ['company.edit', 'branch.save', 'member.edit'],
    ['Select a company.', 'Open Branches or Users.', 'Review changes before confirming.'],
  ),
  entry(
    'plans',
    'Plans and features',
    '/plans',
    'PHASE_2_3',
    ['pricing', 'plans'],
    ['திட்டம்'],
    ['plan.save', 'plan.revise'],
    ['Select a plan.', 'Check usage and version.'],
  ),
  entry(
    'billing',
    'Subscriptions and billing',
    '/subscriptions',
    'PHASE_2_3',
    ['payment', 'renewal'],
    ['சந்தா', 'கட்டணம்'],
    ['subscription.renew', 'payment.record'],
    ['Check the current term and payment history.'],
  ),
  entry(
    'devices',
    'Licenses and devices',
    '/licenses',
    'PHASE_2_4_2',
    ['activation', 'registration'],
    ['சாதனம்', 'உரிமம்'],
    ['issue', 'replace'],
    ['Select a company and branch.', 'Verify the device type.'],
  ),
  entry(
    'sync',
    'Features and sync',
    '/companies/:id/features-sync',
    'SYNC_STRATEGY',
    ['synchronization', 'offline'],
    ['ஒத்திசைவு'],
    ['sync.configure', 'sync.request'],
    ['Select the company.', 'Review last reported branch status.'],
    ['OFFLINE', 'CONFLICT', 'FILE'],
    true,
  ),
  entry(
    'recovery',
    'Cloud restoration',
    '/companies/:id/features-sync',
    'CLOUD_RESTORATION',
    ['recovery', 'restore'],
    ['மீட்பு'],
    ['replace'],
    ['Check the last successful sync.', 'Preserve the previous server.'],
    ['RESTRICTED', 'FILE'],
    true,
  ),
  entry(
    'settings',
    'Platform settings',
    '/settings',
    'PHASE_2_3',
    ['preferences', 'security'],
    ['அமைப்புகள்'],
    ['settings.save'],
    ['Review the current defaults.'],
  ),
  entry(
    'audit',
    'Security and audit',
    '/audit',
    'SECURITY',
    ['history'],
    ['தணிக்கை'],
    [],
    ['Filter events by scope and time.'],
  ),
  entry(
    'health',
    'System health',
    '/health',
    'ENGINEERING',
    ['monitoring', 'errors'],
    ['நிலை'],
    [],
    ['Check the API indicator and incident reference.'],
    ['UNAVAILABLE'],
  ),
  entry(
    'platform',
    'Platform users',
    '/platform',
    'PHASE_2_3',
    ['administrator'],
    ['நிர்வாகி'],
    ['platform.invite'],
    ['Review administrator access.'],
  ),
])
const normalize = (s: string) => s.normalize('NFC').trim().toLowerCase()
function near(a: string, b: string) {
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length === b.length)
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    )
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i)
}
export function discover(
  text: string,
  allowed: (item: Feature, action?: Feature['actions'][number]) => boolean,
  rows = catalogue,
) {
  const term = normalize(text)
  if (!term || term.length > 96) return []
  return rows
    .filter(
      (r) =>
        allowed(r) &&
        [r.title, ...r.aliases.en, ...r.aliases.ta, ...r.errors].some(
          (s) =>
            normalize(s).includes(term) ||
            normalize(s)
              .split(/\s+/)
              .some((w) => near(term, w)),
        ),
    )
    .map((r) => ({ ...r, actions: r.actions.filter((a) => allowed(r, a)) }))
}
// Only trusted in-process handlers may resolve structured intents. No SQL or free-form execution.
export interface QueryHandler<Principal, Input, Result> {
  feature: string
  intent: 'records' | 'summary' | 'forecast' | 'recommendation'
  input: z.ZodType<Input>
  authorize: (principal: Principal, input: Input) => Promise<boolean>
  read: (principal: Principal, input: Input) => Promise<Result>
}
export async function resolveQuery<P, I, R>(
  handler: QueryHandler<P, I, R>,
  principal: P,
  raw: unknown,
) {
  const input = handler.input.parse(raw)
  if (!(await handler.authorize(principal, input))) throw Error('FORBIDDEN')
  return handler.read(principal, input)
}
