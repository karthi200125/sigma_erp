import { z } from 'zod'

export const dayMs = 86400000
export const warningMs = 2 * dayMs
export const keyId = z.string().regex(/^[A-Za-z0-9_-]{1,48}$/)
export const verificationKeys = z.record(keyId, z.base64().length(44))
export const offlineBinding = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
  deviceId: z.uuid(),
  installationId: z.uuid(),
  licenseId: z.uuid(),
  kind: z.enum(['DESKTOP', 'SERVER']),
  deploymentMode: z.enum(['LOCAL', 'CLOUD']),
})
export type OfflineBinding = z.infer<typeof offlineBinding>
const timestamp = z.int().positive()
export const grant = offlineBinding.extend({
  version: z.literal(1),
  kid: keyId,
  subscriptionId: z.uuid(),
  planId: z.uuid(),
  planVersion: z.int().positive(),
  status: z.enum(['TRIAL', 'ACTIVE', 'GRACE']),
  offline: z.literal(true),
  modules: z.string().max(300),
  lan: z
    .strictObject({ payload: z.base64().max(2048), signature: z.base64().length(88) })
    .optional(),
  issuedAt: timestamp,
  periodEnd: timestamp,
  authorizedUntil: timestamp,
  expiresAt: timestamp,
})
export type Grant = z.infer<typeof grant>
export const signedLicense = z.strictObject({
  payload: z.base64().max(8192),
  signature: z.base64().length(88),
})
export type SignedLicense = z.infer<typeof signedLicense>
export const signingBytes = (payload: string) =>
  new TextEncoder().encode('sigma.offline.v1.' + payload)
export const decode64 = (value: string) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
export const encode64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

// Re-run at the point of use. A device license never substitutes for a user grant.
export async function verifyLicense(
  input: unknown,
  keys: Record<string, string>,
  binding: OfflineBinding,
  now: number,
) {
  const { payload, signature } = signedLicense.parse(input)
  const claims = grant.parse(
    JSON.parse(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(decode64(payload)),
    ),
  )
  if (!Object.hasOwn(keys, claims.kid) || !Number.isSafeInteger(now))
    throw new Error('Invalid license')
  const key = await crypto.subtle.importKey('raw', decode64(keys[claims.kid]!), 'Ed25519', false, [
    'verify',
  ])
  if (!(await crypto.subtle.verify('Ed25519', key, decode64(signature), signingBytes(payload))))
    throw new Error('Invalid license')
  const expected = offlineBinding.parse(binding)
  for (const k of Object.keys(expected) as (keyof OfflineBinding)[])
    if (claims[k] !== expected[k]) throw new Error('License mismatch')
  if (
    claims.deploymentMode !== 'LOCAL' ||
    claims.expiresAt > claims.issuedAt + 7 * dayMs ||
    claims.issuedAt > now ||
    claims.expiresAt <= claims.issuedAt ||
    claims.expiresAt > claims.authorizedUntil ||
    (claims.status === 'TRIAL' && claims.authorizedUntil > claims.periodEnd)
  )
    throw new Error('Invalid license')
  return now >= claims.expiresAt ? null : claims
}
