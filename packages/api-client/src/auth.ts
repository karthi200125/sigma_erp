import { authPaths } from '@saree/api-contracts/path'
import {
  loginSchema,
  refreshSchema,
  changePasswordSchema,
  tokensSchema,
  sessionSchema,
  doneSchema,
  authErrorSchema,
  type LoginRequest,
  type RefreshRequest,
  type ChangePasswordRequest,
  type AuthErrorCode,
} from '@saree/validation'
export class AuthError extends Error {
  constructor(
    readonly code: AuthErrorCode,
    readonly status: number,
  ) {
    super(code)
  }
}
export function authClient(base: URL, request: typeof fetch) {
  async function call<T>(
    path: string,
    schema: { parse(value: unknown): T },
    body?: unknown,
    access?: string,
  ) {
    if (base.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
      throw new TypeError('HTTPS required')
    const response = await request(new URL(path, base).href, {
      method: path === authPaths.me ? 'GET' : 'POST',
      redirect: 'error',
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(access ? { Authorization: 'Bearer ' + access } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    const json: unknown = await response.json()
    if (!response.ok) throw new AuthError(authErrorSchema.parse(json).code, response.status)
    return schema.parse(json)
  }
  return {
    login: (input: LoginRequest) => call(authPaths.login, tokensSchema, loginSchema.parse(input)),
    refresh: (input: RefreshRequest) =>
      call(authPaths.refresh, tokensSchema, refreshSchema.parse(input)),
    logout: (access: string) => call(authPaths.logout, doneSchema, undefined, access),
    me: (access: string) => call(authPaths.me, sessionSchema, undefined, access),
    changePassword: (access: string, input: ChangePasswordRequest) =>
      call(authPaths.changePassword, doneSchema, changePasswordSchema.parse(input), access),
  }
}
