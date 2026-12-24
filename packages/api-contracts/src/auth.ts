import { authPaths } from './path'
import {
  loginSchema,
  refreshSchema,
  changePasswordSchema,
  tokensSchema,
  sessionSchema,
  doneSchema,
  authErrorSchema,
} from '@saree/validation'
export { authPaths }
export const authOperations = [
  { path: authPaths.login, input: loginSchema, output: tokensSchema },
  { path: authPaths.refresh, input: refreshSchema, output: tokensSchema },
  { path: authPaths.logout, input: null, output: doneSchema },
  { path: authPaths.me, input: null, output: sessionSchema },
  { path: authPaths.changePassword, input: changePasswordSchema, output: doneSchema },
] as const
export { authErrorSchema }
