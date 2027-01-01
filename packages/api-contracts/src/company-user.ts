import { z } from 'zod'
import { loginSchema, changePasswordSchema } from '@saree/validation'

export const signInInput = z
  .strictObject({
    identifier: z.string().trim().min(1).max(320),
    password: z.string().min(1).max(1024),
  })
  .transform(({ identifier, password }) =>
    identifier.includes('@') ? { email: identifier, password } : { username: identifier, password },
  )
  .pipe(loginSchema)
export const passwordInput = changePasswordSchema.refine((v) => v.newPassword !== v.currentPassword)
export const userAccess = z.strictObject({
  userId: z.uuid(),
  membershipId: z.uuid(),
  companyId: z.uuid(),
  branchId: z.uuid(),
  name: z.string().min(1),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
  branches: z.array(z.strictObject({ id: z.uuid(), name: z.string() })).nonempty(),
  readOnly: z.boolean(),
})
export type UserAccess = z.infer<typeof userAccess>

export const desktopAction = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('login'),
    identifier: z.string().trim().min(1).max(320),
    password: z.string().min(1).max(1024),
  }),
  z.strictObject({
    action: z.literal('temporary'),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9._-]{1,128}$/),
    reason: z.string().trim().min(1).max(300),
  }),
  z.strictObject({ action: z.literal('password'), ...changePasswordSchema.shape }),
  z.strictObject({ action: z.enum(['status', 'logout', 'switch', 'lock', 'activity']) }),
])
export type DesktopAction = z.infer<typeof desktopAction>
export const desktopSync = z.enum([
  'Syncing',
  'Sync needs attention',
  'Sync pending',
  'Sync disabled',
  'Cloud synced',
  'Not synced',
  'Sync unavailable',
])
export type UserScreen =
  | { state: 'temporary'; password: string }
  | {
      state: 'signedIn'
      profile: UserAccess
      offline: boolean
      sync?: z.infer<typeof desktopSync> | undefined
    }
  | {
      state:
        | 'change'
        | 'locked'
        | 'login'
        | 'invalid'
        | 'unavailable'
        | 'limited'
        | 'expired'
        | 'denied'
        | 'onlineRequired'
        | 'changed'
    }

const token = z.string().regex(/^[a-f0-9]{64}$/)
export const sessionKeys = z.strictObject({
  access: token,
  refresh: token,
  until: z.int().positive(),
  expires: z.int().positive(),
})
export const principal = z.strictObject({
  access: userAccess,
  change: z.boolean(),
  expires: z.int().positive(),
})
export const who = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
  deviceId: z.uuid(),
  licenseId: z.uuid(),
  installationId: z.uuid(),
})
export const authCommand = z.strictObject({ input: desktopAction, keys: sessionKeys.optional() })
export const authAnswer = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.literal('verified'),
    principal,
    keys: sessionKeys,
    offline: z.boolean(),
    sync: desktopSync.optional(),
  }),
  z.strictObject({ state: z.literal('temporary'), password: z.string().min(16) }),
  z.strictObject({
    state: z.enum([
      'invalid',
      'denied',
      'limited',
      'expired',
      'onlineRequired',
      'changed',
      'unavailable',
      'login',
      'locked',
    ]),
  }),
])
export const grantAnswer = z.strictObject({
  state: z.literal('grant'),
  grantId: z.uuid(),
  principal,
})
export const serverAnswer = z.union([authAnswer, grantAnswer])
export type AuthCommand = z.infer<typeof authCommand>
export type AuthAnswer = z.infer<typeof authAnswer>
export type ServerAnswer = z.infer<typeof serverAnswer>
export type UserBinding = z.infer<typeof who>

export const onlineRequest = who.extend({
  server: who.optional(),
  command: authCommand,
  grantId: z.uuid().optional(),
})
export const accessDuration = 15 * 60 * 1000
export const userDuration = 7 * 86400000
export const idleDuration = 15 * 60 * 1000
