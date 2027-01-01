import { lanKey } from './lan'
export * from './lan'
export * from './company-user'
import { signedLicense } from './offline'
export * from './offline'
import { z } from 'zod'
import { terms, limit, setup } from './admin'

export const devicePaths = {
  user: '/api/v1/devices/user',
  service: '/api/v1/devices/service',
  release: '/api/v1/devices/release',
  owner: '/api/v1/devices/owner',
  admin: '/api/v1/admin/devices',
  manage: '/api/v1/devices/manage',
  activate: '/api/v1/devices/activate',
  workspace: '/api/v1/devices/workspace',
} as const

export const deviceKind = z.enum(['SERVER', 'DESKTOP', 'MOBILE'])
export type DeviceKind = z.infer<typeof deviceKind>
const id = z.uuid()
const scope = { companyId: id, branchId: id }
const serviceIdentity = {
  ...scope,
  lanKey: lanKey.optional(),
  deviceId: id,
  installationId: id,
  licenseId: id,
}
export const serviceCommand = z.discriminatedUnion('action', [
  z.strictObject({
    ...serviceIdentity,
    action: z.literal('enroll'),
    credentialHash: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  z.strictObject({ ...serviceIdentity, action: z.literal('refresh') }),
  z.strictObject({
    ...serviceIdentity,
    action: z.literal('ready'),
    databaseId: id,
    completionId: id,
  }),
])
export const serviceResponse = z.strictObject({
  restore: z.boolean().optional(),
  ready: z.boolean(),
  deniedPeers: z.array(lanKey).optional(),
  serverTime: z.int().positive(),
  offlineLicense: signedLicense.nullable(),
})
const page = {
  offset: z.int().nonnegative().max(2147483647).default(0),
  size: z.int().min(1).max(100).default(25),
  search: z.string().trim().max(100).optional(),
  status: z
    .enum(['ACTIVE', 'BLOCKED', 'REVOKED', 'EXPIRED', 'REDEEMED', 'UNUSED', 'success', 'failure'])
    .optional(),
  kind: deviceKind.optional(),
}
const reason = z.string().trim().min(1).max(300)
export const deviceCommand = z.discriminatedUnion('action', [
  z.strictObject({
    ...scope,
    action: z.literal('issue'),
    kind: deviceKind.optional(),
    reason: reason.optional(),
  }),
  z.strictObject({ ...scope, action: z.literal('replace'), deviceId: id, reason }),
  z.strictObject({ ...scope, action: z.literal('revokeCode'), codeId: id, reason }),
  z.strictObject({
    ...scope,
    action: z.enum(['revoke', 'block', 'unblock']),
    deviceId: id,
    reason,
  }),
  z.strictObject({
    companyId: id,
    branchId: id.optional(),
    ...page,
    action: z.enum(['list', 'history', 'servers', 'codes']),
  }),
  z.strictObject({ ...scope, action: z.enum(['usage', 'entitlements']) }),
])
export type DeviceCommand = z.infer<typeof deviceCommand>
export const deviceRequest = z.strictObject({
  command: deviceCommand,
  confirm: z.string().optional(),
  requestId: id.optional(),
})
export type DeviceRequest = z.infer<typeof deviceRequest>
const secret = z.string().regex(/^[0-9a-f]{64}$/)
export const recoveryRef = z.strictObject({ deviceId: id, companyId: id })
export const desktopCheck = recoveryRef.extend({
  client: z.literal('desktop'),
  installationId: id,
  offlineVersion: z.literal(1).optional(),
  lanKey: lanKey.optional(),
})
export type DesktopCheck = z.infer<typeof desktopCheck>
export const releaseRequest = recoveryRef.extend({ installationId: id })
export const releaseResult = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('released'), releaseId: id }),
  z.strictObject({ state: z.enum(['revoke', 'protected', 'grant']) }),
])
export const activationIssue = z.enum([
  'scope',
  'invalidCode',
  'expiredCode',
  'revokedCode',
  'usedCode',
  'capacity',
  'serverConflict',
  'serverPending',
])
export type ActivationIssue = z.infer<typeof activationIssue>
export const activateRequest = z
  .strictObject({
    code: secret,
    installationId: id,
    // COMPUTER is a redemption hint. Persist only the authorized kind.
    kind: deviceKind.or(z.literal('COMPUTER')),
    retrySecret: secret,
    recovery: recoveryRef.optional(),
    releaseId: id.optional(),
  })
  .refine((input) => !input.releaseId || (!input.recovery && input.kind === 'COMPUTER'))
  .refine((input) => !input.recovery || input.kind === 'COMPUTER')
  .refine((input) => input.code !== input.retrySecret)
export type ActivateRequest = z.infer<typeof activateRequest>
export const issueResult = z.strictObject({ code: secret, codeId: id, expiresAt: z.iso.datetime() })
export const deviceUsage = z.strictObject({
  used: z.int().nonnegative(),
  maximum: limit,
  available: limit,
})
export const deviceEntitlements = terms
  .pick({
    maxBranches: true,
    maxEmployees: true,
    maxDevices: true,
    storageMB: true,
    modules: true,
    offline: true,
    mobile: true,
  })
  .strip()
export const entitlementResult = z.strictObject({
  status: z.enum(['TRIAL', 'ACTIVE', 'PENDING', 'GRACE', 'EXPIRED', 'SUSPENDED', 'CANCELLED']),
  terms,
  ends: z.iso.datetime().nullable(),
})
export const workspaceResult = z.strictObject({
  ...scope,
  company: z.string(),
  branch: z.string(),
  deploymentMode: z.enum(['LOCAL', 'CLOUD']),
  licenseId: id,
  deviceId: id,
  kind: deviceKind,
  serverId: id.nullable(),
  subscription: z.enum(['TRIAL', 'ACTIVE', 'GRACE', 'EXPIRED', 'CANCELLED']),
  readOnly: z.boolean(),
  ends: z.iso.datetime(),
  entitlements: deviceEntitlements,
})
export type DeviceWorkspace = z.infer<typeof workspaceResult>
export const desktopWorkspaceResult = workspaceResult.extend({
  kind: z.enum(['SERVER', 'DESKTOP']),
  companyCode: z.string().min(1),
  offlineLicense: signedLicense.nullable().optional(),
  serverTime: z.int().positive().optional(),
  plan: z.string().min(1),
})
export type DesktopWorkspace = z.infer<typeof desktopWorkspaceResult>
export const activationResult = z.strictObject({ credential: secret, workspace: workspaceResult })
export type ActivationResult = z.infer<typeof activationResult>

export const serverStage = z.enum([
  'CLOUD',
  'UNREGISTERED',
  'ACTIVATION_PENDING',
  'REGISTERED',
  'SETUP_INCOMPLETE',
  'READY',
  'BLOCKED',
  'REVOKED',
  'REPLACED',
])
export function activationChoice(mode: unknown, hasServer: boolean): 'SERVER' | 'DESKTOP' {
  return mode === 'LOCAL' && !hasServer ? 'SERVER' : 'DESKTOP'
}

export const ownerAction = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('status') }),
  setup.pick({ token: true }).extend({ action: z.literal('inspect') }),
  setup.extend({ action: z.literal('complete') }),
])
export type OwnerAction = z.infer<typeof ownerAction>
export const ownerRequest = desktopCheck
  .omit({ offlineVersion: true, lanKey: true })
  .extend({ branchId: id, licenseId: id, request: ownerAction })
export const ownerResponse = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.enum(['login', 'pending', 'reissue', 'invalid', 'completed', 'preparing']),
  }),
  z.strictObject({ state: z.literal('verified'), name: z.string(), email: z.string() }),
])
export type OwnerResponse = z.infer<typeof ownerResponse>

export * from './directory'
