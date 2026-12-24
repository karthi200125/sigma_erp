import { z } from 'zod'
import { usernameSchema, emailSchema, publicUserSchema, authContextSchema } from './auth'
const password = z.string().min(1).max(1024)
const token = z.string().regex(/^[a-f0-9]{64}$/)
export const loginSchema = z.union([
  z.strictObject({ email: emailSchema, password }),
  z.strictObject({ username: usernameSchema.max(128), password }),
])
export const refreshSchema = z.strictObject({ refreshToken: token })
export const changePasswordSchema = z.strictObject({
  currentPassword: password,
  newPassword: password.min(16),
})
export const sessionSchema = z.strictObject({
  user: publicUserSchema,
  workspace: authContextSchema.nullable(),
  mustChangePassword: z.boolean(),
  expiresAt: z.iso.datetime(),
})
export const tokensSchema = sessionSchema.extend({
  accessToken: token,
  refreshToken: token,
  accessExpiresAt: z.iso.datetime(),
})
export const doneSchema = z.strictObject({ ok: z.literal(true) })
export const authErrorSchema = z.strictObject({
  code: z.enum([
    'INVALID_REQUEST',
    'INVALID_CREDENTIALS',
    'UNAUTHENTICATED',
    'FORBIDDEN',
    'PASSWORD_CHANGE_REQUIRED',
    'RATE_LIMITED',
    'UNAVAILABLE',
  ]),
})
export type LoginRequest = z.infer<typeof loginSchema>
export type RefreshRequest = z.infer<typeof refreshSchema>
export type ChangePasswordRequest = z.infer<typeof changePasswordSchema>
export type AuthSession = z.infer<typeof sessionSchema>
export type AuthTokens = z.infer<typeof tokensSchema>
export type AuthErrorCode = z.infer<typeof authErrorSchema>['code']
