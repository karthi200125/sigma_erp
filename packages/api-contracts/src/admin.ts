import { switches } from './sync'
import { planPrice, storageInput, megabytesPerGB } from './plan-values'
export { annualComparison, features, megabytesPerGB } from './plan-values'
import { z } from 'zod'
import { emailSchema, usernameSchema, changePasswordSchema } from '@saree/validation'
export const adminPath = '/api/v1/admin'
const name = z.string().trim().min(1).max(160),
  id = z.uuid(),
  optional = z.string().trim().max(300).default('')
const contact = {
  name,
  code: name,
  address: optional,
  email: z.union([emailSchema, z.literal('')]).default(''),
  phone: optional,
}
export const company = z.strictObject({
  ...contact,
  legalName: optional,
  city: optional,
  district: optional,
  state: optional,
  pin: optional,
  country: optional,
  gstin: optional,
})
export const branch = z.strictObject({
  ...contact,
  isHeadOffice: z.boolean(),
  deploymentMode: z.enum(['LOCAL', 'CLOUD']),
})
const count = z.int().min(0).max(2147483647)
export const limit = z.union([count, z.literal('UNLIMITED')])
const decimal = planPrice
const currency = z.string().regex(/^[A-Z]{3}$/)
export const terms = z.strictObject({
  monthly: decimal,
  yearly: decimal,
  currency,
  trialDays: count,
  maxBranches: limit,
  maxEmployees: limit,
  maxDevices: limit,
  storageMB: limit,
  modules: optional,
  offline: z.boolean(),
  mobile: z.boolean(),
  description: optional,
})
const generation = count.positive().default(1)
const planInput = terms.extend({
  storageMB: z.union([limit, storageInput(megabytesPerGB)]),
  modules: z.literal('').default(''),
})
export const preferences = z.strictObject({
  name,
  email: emailSchema,
  phone: name,
  trialDays: count,
  currency,
  timezone: name.refine((v) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: v })
      return true
    } catch {
      return false
    }
  }),
  renewalDays: count.max(36500).default(7),
  offlineDays: z.int().min(1).max(7).optional(),
  graceDays: count.max(36500).default(7),
})
const dates = {
  starts: z.iso.datetime().optional(),
  ends: z.iso.datetime().optional(),
  manualTrial: z.boolean().optional(),
  pendingTrial: z.boolean().optional(),
}
const assignment = { planId: id, status: z.enum(['TRIAL', 'ACTIVE']), ...dates }
const owner = { fullName: name, email: emailSchema, phone: optional }
const roles = z.enum(['COMPANY_OWNER', 'COMPANY_ADMIN', 'EMPLOYEE'])
const member = {
  fullName: name,
  role: roles,
  branches: z.array(id).min(1).max(250),
  phone: optional,
}
const editToken = z.string().regex(/^[0-9]{1,10}(?:[.][0-9]{1,10})?$/)
const scope = { companyId: id },
  target = { ...scope, id }
export const command = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('company.create'),
    company,
    owner: z.strictObject(owner),
    branch,
    ...assignment,
  }),
  z.strictObject({
    action: z.literal('sync.configure'),
    ...scope,
    settings: switches,
    revision: z.int().nonnegative(),
  }),
  z.strictObject({ action: z.literal('sync.request'), ...scope, id }),
  z.strictObject({ action: z.literal('company.edit'), ...scope, editToken, company }),
  z.strictObject({
    action: z.literal('company.status'),
    ...scope,
    status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED', 'SUSPENDED', 'RESTORE', 'BAN', 'UNBAN']),
  }),
  z.strictObject({
    action: z.literal('branch.save'),
    ...scope,
    id: id.optional(),
    editToken: editToken.optional(),
    branch,
  }),
  z.strictObject({
    action: z.literal('branch.status'),
    ...target,
    status: z.enum(['ACTIVE', 'INACTIVE', 'ARCHIVED', 'RESTORE']),
  }),
  z.strictObject({
    action: z.literal('member.create'),
    ...scope,
    ...member,
    email: emailSchema.optional(),
    username: usernameSchema.max(128).optional(),
  }),
  z.strictObject({ action: z.literal('member.edit'), ...target, editToken, ...member }),
  z.strictObject({
    action: z.literal('member.access'),
    ...target,
    operation: z.enum([
      'ACTIVE',
      'INACTIVE',
      'REVOKE',
      'RESET',
      'TEMPORARY',
      'REMOVE',
      'BAN',
      'UNBAN',
      'TRANSFER',
    ]),
    successorId: id.optional(),
  }),
  z.strictObject({
    action: z.literal('plan.save'),
    id: id.optional(),
    generation,
    name,
    terms: planInput,
  }),
  z.strictObject({ action: z.literal('plan.revise'), id, generation, terms: planInput }),
  z.strictObject({ action: z.literal('plan.duplicate'), id, generation, name }),
  z.strictObject({
    action: z.literal('plan.status'),
    id,
    generation,
    status: z.enum(['PUBLISHED', 'ARCHIVED', 'DRAFT', 'RESTORE']),
  }),
  z.strictObject({ action: z.literal('subscription.assign'), ...scope, ...assignment }),
  z.strictObject({
    action: z.literal('subscription.status'),
    ...scope,
    revision: count.positive(),
    status: z.enum(['SUSPENDED', 'RESUME', 'CANCELLED']),
    reason: name,
  }),
  z.strictObject({
    action: z.literal('subscription.extend'),
    ...scope,
    revision: count.positive(),
    ends: z.iso.datetime(),
    reason: name,
  }),
  z.strictObject({
    action: z.literal('subscription.renew'),
    ...scope,
    revision: count.positive(),
    starts: z.iso.datetime().optional(),
    ends: z.iso.datetime(),
  }),
  z.strictObject({
    action: z.literal('subscription.change'),
    ...scope,
    revision: count.positive(),
    planId: id,
    direction: z.enum(['UPGRADE', 'DOWNGRADE']),
    reason: name.optional(),
    paymentId: id.optional(),
    ends: z.iso.datetime().optional(),
  }),
  z.strictObject({
    action: z.literal('payment.record'),
    ...scope,
    amount: decimal.refine((v) => /[1-9]/.test(v)),
    paid: z.iso.datetime(),
    method: name,
    reference: name,
  }),
  z.strictObject({ action: z.literal('platform.invite'), ...owner }),
  z.strictObject({
    action: z.literal('platform.edit'),
    id,
    editToken,
    fullName: name,
    phone: optional,
  }),
  z.strictObject({
    action: z.literal('platform.access'),
    id,
    operation: z.enum(['ACTIVE', 'INACTIVE', 'REVOKE']),
  }),
  z.strictObject({
    action: z.literal('settings.save'),
    editToken: editToken.nullable(),
    value: preferences,
  }),
  z.strictObject({ action: z.literal('session.revoke'), id }),
  z.strictObject({ action: z.literal('password.change'), ...changePasswordSchema.shape }),
  z.strictObject({ action: z.literal('recovery.replace') }),
])
export type Command = z.infer<typeof command>
export const needsReason = (action: Command['action']) =>
  [
    'sync.configure',
    'sync.request',
    'company.status',
    'branch.status',
    'member.access',
    'member.edit',
    'subscription.assign',
    'subscription.renew',
    'subscription.change',
    'platform.access',
    'branch.save',
  ].includes(action)
export const request = z
  .strictObject({
    requestId: id,
    command,
    confirm: name,
    reason: z.string().trim().min(1).max(300).optional(),
  })
  .refine(
    ({ command, reason }) =>
      !needsReason(command.action) || !!reason || ('reason' in command && !!command.reason),
  )
export const query = z.strictObject({
  recordId: id.optional(),
  page: z.int().min(1).max(1000000).default(1),
  size: z.int().min(1).max(250).default(20),
  search: optional,
  status: optional,
  planId: id.optional(),
  subscription: optional,
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  sort: z.enum(['name', 'code', 'createdAt', 'status']).default('createdAt'),
  desc: z.boolean().default(true),
  companyId: id.optional(),
  actor: id.optional(),
  renewalDays: count.max(36500).optional(),
})
export type Query = z.infer<typeof query>
export const lists = [
  'dashboard',
  'companies',
  'branches',
  'members',
  'plans',
  'planVersions',
  'subscriptions',
  'history',
  'payments',
  'platform',
  'audit',
  'settings',
  'sessions',
] as const
export const listName = z.enum(lists)
export type List = z.infer<typeof listName>
export const result = z.object({
  rows: z.array(z.record(z.string(), z.unknown())),
  total: z.number(),
})
export type Row = z.infer<typeof result>['rows'][number]
export const login = z.strictObject({
  email: emailSchema,
  password: z.string().min(1).max(1024),
  enrollmentKey: z.string().max(256).optional(),
})
export const setup = z.strictObject({
  token: z.string().regex(/^[a-f0-9]{64}$/),
  password: z.string().min(16).max(1024),
})
export const proof = z.strictObject({
  code: z.string().max(64).optional(),
  response: z.record(z.string(), z.unknown()).optional(),
})
