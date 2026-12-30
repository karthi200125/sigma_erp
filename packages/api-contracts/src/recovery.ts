import { z } from 'zod'
import { projection } from './sync'
export const restorePath = '/api/v1/restore'
const n = z.int().min(0).max(2147483647)
const hash = z.string().regex(/^[a-f0-9]{64}$/)
export const proof = z.strictObject({
  version: z.literal(1),
  events: n,
  changes: n,
  files: n,
  checksum: hash,
})
export type Proof = z.infer<typeof proof>
export const manifest = proof.extend({
  companyId: z.uuid(),
  branchId: z.uuid(),
  deviceId: z.uuid(),
  databaseId: z.uuid(),
  checkpoint: z.iso.datetime(),
})
export type Manifest = z.infer<typeof manifest>
export const total = (p: Proof) => p.events + p.changes + p.files
export const restoreRequest = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
  deviceId: z.uuid(),
  databaseId: z.uuid(),
  installationId: z.uuid(),
  licenseId: z.uuid(),
  offset: n,
  verified: hash.optional(),
  failed: z.boolean().optional(),
})
export type RestoreRequest = z.infer<typeof restoreRequest>
export const attachment = z.strictObject({
  sequence: n.positive(),
  digest: hash,
  checksum: hash,
  identity: z.string().min(1).max(256),
})
export const recoveryPage = z.strictObject({
  manifest,
  events: z.array(z.unknown()).max(16).default([]),
  changes: z.array(projection).max(16).default([]),
  file: attachment.extend({ body: z.base64().max(350000) }).optional(),
  done: z.boolean().default(false),
})
export const recoveryProgress = z.strictObject({
  stage: z.enum([
    'checking',
    'records',
    'files',
    'verifying',
    'completed',
    'interrupted',
    'waiting',
  ]),
  received: n,
  total: n,
  checkpoint: z.iso.datetime().optional(),
})
export type RecoveryProgress = z.infer<typeof recoveryProgress>
export async function checksum(data: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(data))
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
}
function stable(input: unknown): string {
  if (!input || typeof input !== 'object') return JSON.stringify(input)
  if (Array.isArray(input)) return '[' + input.map(stable).join(',') + ']'
  return (
    '{' +
    Object.entries(input)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => JSON.stringify(k) + ':' + stable(v))
      .join(',') +
    '}'
  )
}
export function extendChecksum(previous: string, part: string, value: unknown) {
  return checksum(new TextEncoder().encode(stable([previous, part, value])))
}
