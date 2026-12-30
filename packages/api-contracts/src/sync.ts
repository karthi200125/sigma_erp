import { z } from 'zod'
export const syncPath = '/api/v1/sync'
export const switches = z.strictObject({
  allowed: z.boolean(),
  filesAllowed: z.boolean(),
  automatic: z.boolean(),
  background: z.boolean(),
  ownerControl: z.boolean(),
})
export const defaults = {
  allowed: true,
  filesAllowed: true,
  automatic: true,
  background: true,
  ownerControl: false,
}
export type Settings = z.infer<typeof switches>
// Optional capabilities only. Mandatory controls have no switch.
export function availability(
  platform: boolean,
  entitlement: boolean,
  permitted: boolean,
  configured = true,
  permission = true,
  preference = true,
) {
  return {
    platform,
    entitlement,
    permitted,
    configured,
    permission,
    preference,
    effective: platform && entitlement && permitted && configured && permission && preference,
  }
}
export function features(enabled: boolean, storage: boolean, eligible: boolean, s: Settings) {
  return {
    sync: availability(enabled, eligible, s.allowed),
    automatic: availability(enabled, eligible, s.allowed, s.automatic),
    files: availability(enabled && storage, eligible, s.allowed && s.filesAllowed, s.background),
  }
}
export const ownerSettings = switches
  .pick({ automatic: true, background: true })
  .extend({ companyId: z.uuid(), branchId: z.uuid(), revision: z.int().nonnegative() })
export const issue = z.enum(['CONFLICT', 'OFFLINE', 'RESTRICTED', 'INVALID', 'FILE'])
export const projection = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
  sequence: z.int().positive(),
  key: z.string().regex(/^[a-z][a-z0-9_.-]{0,99}$/),
  revision: z.int().positive(),
  version: z.literal(1),
  payload: z.record(z.string(), z.union([z.string(), z.boolean(), z.null()])),
})
export type Projection = z.infer<typeof projection>
export const syncResponse = z.strictObject({
  recoverable: z.boolean().optional(),
  changes: z.array(projection).max(16).default([]),
  revision: z.int().nonnegative(),
  settings: switches,
  storage: z.boolean(),
  requestId: z.uuid().nullable(),
  head: z.int().nonnegative(),
  success: z.iso.datetime().nullable(),
})
export type SyncResponse = z.infer<typeof syncResponse>
export type SyncStatus = {
  automatic: boolean
  background: boolean
  online: boolean
  busy: boolean
  pending: number
  files: number
  success: number | null
  retry: number | null
  issue: z.infer<typeof issue> | null
}
