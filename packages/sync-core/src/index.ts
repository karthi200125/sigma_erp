import { z } from 'zod'

// Transport independent. Monetary values travel as canonical decimal strings,
// never JSON numbers. Individual modules must define their own precision.
export const exactDecimal = z.string().regex(/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/)
const scalar = z.union([z.string(), z.boolean(), z.null()])
export const eventInput = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
  serverId: z.uuid(),
  idempotencyKey: z.uuid(),
  version: z.literal(1),
  eventType: z.string().regex(/^[a-z][a-z0-9_.-]{0,99}$/),
  expectedRevision: z.int().nonnegative(),
  payload: z.record(z.string(), scalar),
})
export const envelope = eventInput.extend({
  eventId: z.uuid(),
  transactionId: z.uuid(),
  sequence: z.int().positive(),
  createdAt: z.int().nonnegative(),
})
export type EventInput = z.infer<typeof eventInput>
export type Envelope = z.infer<typeof envelope>
export function serializePayload(payload: EventInput['payload']) {
  return JSON.stringify(
    Object.fromEntries(Object.entries(payload).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  )
}

const count = z.int().min(0).max(2147483647)
export const batchSize = 64
export const exchange = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
  deviceId: z.uuid(),
  licenseId: z.uuid(),
  installationId: z.uuid(),
  databaseId: z.uuid(),
  pending: count,
  files: count,
  issue: z.enum(['CONFLICT', 'OFFLINE', 'RESTRICTED', 'INVALID', 'FILE']).nullable(),
  mode: z.enum(['poll', 'automatic', 'manual', 'requested']),
  requestId: z.uuid().nullable(),
  revision: count,
  events: z.array(envelope).max(batchSize),
  file: z
    .strictObject({
      identity: z.string().min(1).max(256).optional(),
      digest: z.string().regex(/^[a-f0-9]{64}$/),
      body: z.base64().max(350000),
    })
    .optional(),
  finish: z.boolean(),
  cursor: count.default(0),
  checkpoint: count,
})
export type Exchange = z.infer<typeof exchange>
export type Adapters = ReadonlyMap<string, (event: Envelope) => string | undefined>
export function canonical(e: Envelope) {
  return JSON.stringify({ ...envelope.parse(e), payload: serializePayload(e.payload) })
}
