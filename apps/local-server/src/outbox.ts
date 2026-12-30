import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { outbox, recoveredEvents } from '@saree/db-sqlite'
import { eventInput, envelope, serializePayload, type EventInput } from '@saree/sync-core'
import type { Authority } from './authority'
import { checkSpace, type Storage } from './storage'

// Internal synchronous repository callbacks only, after independent user permission checks.
export async function commitEvent(
  service: Authority,
  input: EventInput,
  change: (db: Storage['db'], transactionId: string) => void,
) {
  const event = eventInput.parse(input)
  const payload = serializePayload(event.payload)
  const { db, root } = service.storage
  let inserted = false
  const committed = await service.withWrite(event, () => {
    const replay = db
      .select()
      .from(recoveredEvents)
      .where(eq(recoveredEvents.idempotencyKey, event.idempotencyKey))
      .get()
    if (replay) {
      const prior = envelope.parse(JSON.parse(replay.body))
      if (
        prior.eventType !== event.eventType ||
        prior.expectedRevision !== event.expectedRevision ||
        serializePayload(prior.payload) !== payload
      )
        throw Error('IDEMPOTENCY_CONFLICT')
      return prior
    }
    const found = db
      .select()
      .from(outbox)
      .where(eq(outbox.idempotencyKey, event.idempotencyKey))
      .get()
    if (found) {
      if (
        found.eventType !== event.eventType ||
        found.expectedRevision !== event.expectedRevision ||
        found.payload !== payload
      )
        throw new Error('IDEMPOTENCY_CONFLICT')
      return envelope.parse({
        ...event,
        transactionId: found.transactionId,
        eventId: found.eventId,
        createdAt: found.createdAt,
        sequence: found.sequence,
      })
    }
    checkSpace(root, 1048576 + Buffer.byteLength(payload) * 2)
    const transactionId = randomUUID(),
      eventId = randomUUID(),
      createdAt = Date.now()
    const { sequence } = db
      .insert(outbox)
      .values({ ...event, payload, transactionId, eventId, createdAt })
      .returning({ sequence: outbox.sequence })
      .get()
    const result: unknown = change(db, transactionId)
    if (result instanceof Promise) throw new Error('ASYNC_TRANSACTION')
    inserted = true
    return envelope.parse({ ...event, sequence, transactionId, eventId, createdAt })
  })
  if (inserted) service.committed()
  return committed
}
