import { z } from 'zod'
import type { TenantScope } from '@saree/types'
export const scopeSchema: z.ZodType<TenantScope> = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
})
export const healthSchema = z.strictObject({
  status: z.literal('ok'),
  service: z.enum(['local', 'cloud']),
})
export type Health = z.infer<typeof healthSchema>

export * from './auth'
export * from './session'

export {
  companyPermissions,
  administrative,
  effectivePermissions,
  managesUsers,
} from '@saree/permissions'
