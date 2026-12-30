import {
  authority,
  restoration as state,
  recoveredEvents as events,
  recoveredFiles as files,
  syncInbox as changes,
  outbox,
} from '@saree/db-sqlite'
import { count, eq } from 'drizzle-orm'
import { envelope, type Envelope } from '@saree/sync-core'
import { projection, type Projection } from '@saree/api-contracts/sync'
import {
  attachment,
  checksum,
  extendChecksum,
  recoveryPage,
  restorePath,
  total,
  type RecoveryProgress,
  type Manifest,
} from '@saree/api-contracts/recovery'
import { seal, unseal } from './artifacts'
import type { Authority } from './authority'
import { integrity } from './storage'
type DB = Authority['storage']['db']
export interface Rebuilder {
  event(db: DB, event: Envelope): void
  projection(db: DB, change: Projection): void
  validate(db: DB, manifest: Manifest): void
}
const unsupported = () => {
  throw Error('ADAPTER_REQUIRED')
}
const empty: Rebuilder = { event: unsupported, projection: unsupported, validate: () => {} }
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('INCOMPLETE')
}
function sync(value: unknown) {
  check(!(value instanceof Promise))
}
const size = (db: DB, t: typeof events | typeof changes | typeof files) =>
  db.select({ n: count() }).from(t).get()!.n

async function verify(db: DB, m: Manifest, key: Buffer, adapter: Rebuilder) {
  check(
    size(db, events) === m.events && size(db, changes) === m.changes && size(db, files) === m.files,
  )
  let hash = ''
  for (let i = 1; i <= m.events; i++) {
    const e = envelope.parse(
      JSON.parse(db.select().from(events).where(eq(events.sequence, i)).get()!.body),
    )
    check(e.sequence === i && e.companyId === m.companyId && e.branchId === m.branchId)
    hash = await extendChecksum(hash, 'events', e)
  }
  for (let i = 1; i <= m.changes; i++) {
    const e = projection.parse(
      JSON.parse(db.select().from(changes).where(eq(changes.sequence, i)).get()!.body),
    )
    check(e.sequence === i && e.companyId === m.companyId && e.branchId === m.branchId)
    hash = await extendChecksum(hash, 'changes', e)
  }
  for (let i = 1; i <= m.files; i++) {
    const file = db.select().from(files).where(eq(files.sequence, i)).get()!
    const meta = attachment.parse(JSON.parse(file.metadata))
    const plain = unseal(key, 'attachment', meta.identity, Buffer.from(file.ciphertext, 'base64'))
    try {
      check(
        meta.sequence === i &&
          meta.digest === file.digest &&
          (await checksum(plain)) === meta.checksum,
      )
    } finally {
      plain.fill(0)
    }
    hash = await extendChecksum(hash, 'file', meta)
  }
  check((hash || (await checksum(new Uint8Array()))) === m.checksum)
  sync(adapter.validate(db, m))
  integrity(db.$client)
}

// Only a fresh provisioned replacement root may enter this path. No listener serves it until ready.
export async function reconstruct(
  a: Authority,
  key: Buffer,
  origin: string,
  credential: string,
  send: typeof fetch,
  adapter: Rebuilder = empty,
  notify: (p: RecoveryProgress) => void = () => {},
) {
  const { db } = a.storage
  const {
    companyId,
    branchId,
    serverId: deviceId,
    licenseId,
    installationId,
    databaseId,
  } = db.select().from(authority).get()!
  const identity = { companyId, branchId, deviceId, licenseId, installationId, databaseId }
  const scope = { companyId, branchId, serverId: deviceId }
  const offset = () => size(db, events) + size(db, changes) + size(db, files)
  let m: Manifest | undefined,
    waiting = false
  const progress = (stage: RecoveryProgress['stage']) =>
    notify({ stage, received: offset(), total: m ? total(m) : 0, checkpoint: m?.checkpoint })
  async function call(extra: object = {}) {
    check(new URL(origin).origin === origin && origin.startsWith('https://') && (await a.current()))
    const response = await send(origin + restorePath, {
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: 'Service ' + credential, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({ ...identity, offset: offset(), ...extra }),
    })
    waiting = response.status === 425
    check(response.ok && (await a.current()))
    const result = recoveryPage.parse(await response.json())
    for (const field of ['companyId', 'branchId', 'deviceId', 'databaseId'] as const)
      check(result.manifest[field] === identity[field])
    return result
  }
  try {
    progress('checking')
    check(!db.select().from(outbox).get())
    for (;;) {
      const page = await call()
      m = page.manifest
      const serialized = JSON.stringify(m)
      const previous = db.select().from(state).get()
      if (previous) check(previous.manifest === serialized)
      else {
        check(!offset())
        db.insert(state).values({ databaseId, manifest: serialized }).run()
      }
      const start = offset()
      if (start === total(m)) {
        progress('verifying')
        await verify(db, m, key, adapter)
        await a.withWrite(scope, () => {
          if (!previous?.verified) {
            check(
              !db.$client
                .prepare("SELECT seq FROM sqlite_sequence WHERE name='local_outbox'")
                .get(),
            )
            db.$client
              .prepare("INSERT INTO sqlite_sequence(name,seq) VALUES('local_outbox',?)")
              .run(m!.events)
            db.update(state).set({ verified: 1 }).run()
          }
        })
        const ack = await call({ verified: m.checksum })
        check(ack.done && JSON.stringify(ack.manifest) === serialized)
        progress('completed')
        return true
      }
      const { file } = page
      progress(file ? 'files' : 'records')
      let ciphertext = ''
      if (file) {
        const data = Buffer.from(file.body, 'base64')
        try {
          check((await checksum(data)) === file.checksum)
          ciphertext = seal(key, 'attachment', file.identity, data).toString('base64')
        } finally {
          data.fill(0)
        }
      }
      await a.withWrite(scope, () => {
        for (const raw of page.events) {
          const e = envelope.parse(raw)
          check(
            e.sequence === size(db, events) + 1 &&
              e.sequence <= m!.events &&
              e.companyId === companyId &&
              e.branchId === branchId,
          )
          sync(adapter.event(db, e))
          db.insert(events)
            .values({
              sequence: e.sequence,
              eventId: e.eventId,
              idempotencyKey: e.idempotencyKey,
              transactionId: e.transactionId,
              body: JSON.stringify(e),
            })
            .run()
        }
        for (const e of page.changes) {
          check(
            size(db, events) === m!.events &&
              e.sequence === size(db, changes) + 1 &&
              e.sequence <= m!.changes &&
              e.companyId === companyId &&
              e.branchId === branchId,
          )
          sync(adapter.projection(db, e))
          db.insert(changes)
            .values({
              sequence: e.sequence,
              key: e.key,
              revision: e.revision,
              body: JSON.stringify(e),
            })
            .run()
        }
        if (file) {
          check(
            size(db, events) === m!.events &&
              size(db, changes) === m!.changes &&
              file.sequence === size(db, files) + 1 &&
              file.sequence <= m!.files,
          )
          db.insert(files)
            .values({
              sequence: file.sequence,
              digest: file.digest,
              metadata: JSON.stringify(attachment.strip().parse(file)),
              ciphertext,
            })
            .run()
        }
        check(offset() > start)
      })
      progress(file ? 'files' : 'records')
    }
  } catch {
    progress(waiting ? 'waiting' : 'interrupted')
    if (!waiting) await call({ failed: true }).catch(() => {})
    return false
  }
}
