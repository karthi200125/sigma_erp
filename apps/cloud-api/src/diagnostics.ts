import type { Context } from 'hono'
import { InvalidDatabaseBinding } from './resources'
import { PasswordServiceError } from './password-service'
import type { Env } from './auth/middleware'

export type Stage =
  | 'api'
  | 'sync'
  | 'devices'
  | 'admin.origin'
  | 'admin.mfa_key'
  | 'database.binding'
  | 'admin.transaction'
  | 'admin.throttle'
  | 'admin.setup'
  | 'login.identity'
  | 'login.password'
  | 'login.authorization'
  | 'login.audit'
  | 'login.factor'
  | 'login.passkey'
  | 'login.challenge'
  | 'login.commit'
  | 'verify.challenge'
  | 'verify.factor'
  | 'verify.session'
  | 'admin.session'
  | 'admin.reauth'
  | 'admin.request'

// Only emit fixed categories. Driver errors can contain SQL, parameters and URLs.
function category(error: unknown) {
  if (error instanceof PasswordServiceError) return error.reason
  for (let depth = 0; depth < 5 && error && typeof error === 'object'; depth++) {
    const { code, cause, message, name } = error as Record<string, unknown>
    if (typeof code === 'string') {
      if (['42P01', '42703', '42883', '3F000'].includes(code)) return 'database_schema'
      if (['28P01', '28000'].includes(code)) return 'database_auth'
      if (code === '3D000') return 'database_name'
      if (code === '42501') return 'database_permission'
      if (code === '25006') return 'database_read_only'
      if (code === '53300') return 'database_capacity'
      if (['57014', 'ETIMEDOUT'].includes(code)) return 'timeout'
      if (
        /^08[0-9A-Z]{3}$/.test(code) ||
        ['ENOTFOUND', 'ECONNRESET', 'ECONNREFUSED'].includes(code)
      )
        return 'connection'
    }
    if (
      typeof message === 'string' &&
      /iteration counts? above \d+ are not supported/i.test(message)
    )
      return 'pbkdf2_limit'
    if (name === 'OperationError' || name === 'NotSupportedError') return 'crypto_operation'
    error = cause
  }
  return 'unexpected'
}

export function unavailable(c: Context<Env>, stage: Stage, error?: unknown) {
  const incident = crypto.randomUUID()
  if (error instanceof InvalidDatabaseBinding) stage = 'database.binding'
  const reason =
    stage === 'database.binding' || stage === 'admin.origin' || stage === 'admin.mfa_key'
      ? 'invalid_binding'
      : category(error)
  console.error({ event: 'sigma.api.unavailable', incident, stage, reason })
  c.header('X-Sigma-Incident', incident)
  c.header('Cache-Control', 'no-store')
  return c.json({ code: 'UNAVAILABLE' }, 503)
}
