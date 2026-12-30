import { recoveredEvents, syncInbox } from '@saree/db-sqlite'
import type { Projection } from '@saree/api-contracts/sync'
import { createHash } from 'node:crypto'
import { and, count, desc, eq, isNull, isNotNull, lte } from 'drizzle-orm'
import { authority, outbox, syncCheckpoint as state, syncFiles } from '@saree/db-sqlite'
import { batchSize, envelope, exchange, type Exchange } from '@saree/sync-core'
import {
  features,
  issue,
  switches,
  syncPath,
  syncResponse,
  type SyncStatus,
} from '@saree/api-contracts/sync'
import type { Authority } from './authority'
import { seal, unseal } from './artifacts'

// Called inside the authorized domain transaction. Queue ciphertext only, never caller paths.
export function queueAttachment(
  db: Authority['storage']['db'],
  master: Buffer,
  id: string,
  data: Buffer,
) {
  if (data.length > 256 * 1024) throw Error('FILE_SIZE')
  const bytes = seal(master, 'attachment', id, data)
  const digest = createHash('sha256').update(bytes).digest('hex')
  db.insert(syncFiles)
    .values({ identity: id, digest, body: bytes.toString('base64') })
    .run()
  return digest
}
class Fault extends Error {
  constructor(readonly reason: NonNullable<SyncStatus['issue']>) {
    super(reason)
  }
}
export function synchronizer(
  service: Authority,
  origin: string,
  credential: string,
  send: typeof fetch,
  consumers: ReadonlyMap<
    string,
    (db: Authority['storage']['db'], value: Projection) => void
  > = new Map(),
  adapters: import('@saree/sync-core').Adapters = new Map(),
  attachmentKey?: Buffer,
) {
  if (new URL(origin).protocol !== 'https:' || new URL(origin).origin !== origin)
    throw Error('CONFIGURATION')
  const { db } = service.storage
  const {
    companyId,
    branchId,
    serverId: deviceId,
    licenseId,
    installationId,
    databaseId,
  } = db.select().from(authority).get()!
  const identity = { companyId, branchId, deviceId, licenseId, installationId, databaseId }
  db.insert(state).values({ databaseId }).onConflictDoNothing().run()
  const read = () => db.select().from(state).get()!
  const counts = () => ({
    cursor:
      db.select().from(syncInbox).orderBy(desc(syncInbox.sequence)).limit(1).get()?.sequence ?? 0,
    pending: db.select({ n: count() }).from(outbox).where(isNull(outbox.acknowledgedAt)).get()!.n,
    files: db.select({ n: count() }).from(syncFiles).get()!.n,
    checkpoint:
      db
        .select({ n: outbox.sequence })
        .from(outbox)
        .where(isNotNull(outbox.acknowledgedAt))
        .orderBy(desc(outbox.sequence))
        .limit(1)
        .get()?.n ??
      db
        .select({ n: recoveredEvents.sequence })
        .from(recoveredEvents)
        .orderBy(desc(recoveredEvents.sequence))
        .limit(1)
        .get()?.n ??
      0,
  })
  let flight: Promise<void> | undefined,
    online = false,
    stopped = false,
    timer: ReturnType<typeof setTimeout> | undefined,
    unsubscribe: (() => void) | undefined,
    again = false,
    scheduled = false,
    storageAvailable = false
  const abort = new AbortController()
  function status(): SyncStatus {
    const r = read(),
      p = r.settings ? switches.parse(JSON.parse(r.settings)) : undefined
    return {
      ...counts(),
      online,
      busy: !!flight,
      automatic: !!p?.allowed && p.automatic,
      background: storageAvailable && !!p?.allowed && p.filesAllowed && p.background,
      issue: issue.nullable().parse(r.issue),
      success: r.success,
      retry: r.retry,
    }
  }
  function schedule(ms: number) {
    if (!unsubscribe || stopped) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      scheduled = false
      void run()
    }, ms)
    timer.unref()
  }
  async function cycle() {
    let uploading = false
    try {
      const post = async (input: Exchange) => {
        if (stopped || !(await service.current())) throw new Fault('RESTRICTED')
        const response = await send(origin + syncPath, {
          method: 'POST',
          headers: { Authorization: 'Service ' + credential, 'Content-Type': 'application/json' },
          redirect: 'error',
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]),
          body: JSON.stringify(exchange.parse(input)),
        })
        online = true
        if (!response.ok)
          throw new Fault(
            response.status === 409
              ? 'CONFLICT'
              : response.status === 401 || response.status === 403
                ? 'RESTRICTED'
                : response.status < 500 && response.status !== 429
                  ? 'INVALID'
                  : 'OFFLINE',
          )
        const result = syncResponse.safeParse(await response.json())
        if (!result.success) throw new Fault('INVALID')
        if (stopped || !(await service.current())) throw new Fault('RESTRICTED')
        return result.data
      }
      const prior = read()
      const poll: Exchange = {
        ...identity,
        ...counts(),
        mode: 'poll',
        revision: prior.revision,
        issue: issue.nullable().parse(prior.issue),
        events: [],
        requestId: null,
        finish: false,
      }
      const p = await post(poll)
      if (
        p.revision < prior.revision ||
        p.head < poll.checkpoint ||
        p.head > poll.checkpoint + poll.pending
      )
        throw new Fault('CONFLICT')
      storageAvailable = p.storage
      const settings = JSON.stringify(p.settings)
      if (p.revision === prior.revision && prior.settings && settings !== prior.settings)
        throw new Fault('CONFLICT')
      db.update(state).set({ settings, revision: p.revision }).run()
      if (prior.settings !== settings) service.committed()
      const rules = features(true, p.storage, true, p.settings)
      if (!rules.sync.effective) throw new Fault('RESTRICTED')
      const mode = p.requestId
        ? 'requested'
        : read().manual
          ? 'manual'
          : rules.automatic.effective
            ? 'automatic'
            : null
      if (!mode) {
        if (prior.issue === 'OFFLINE' || prior.issue === 'RESTRICTED')
          db.update(state).set({ issue: null, retry: null, attempts: 0 }).run()
        return
      }
      const base = {
        ...poll,
        mode,
        requestId: p.requestId,
        revision: p.revision,
        issue: null,
      } as const
      for (let i = 0; i < 16; i++) {
        const current = counts()
        const rows = db
          .select()
          .from(outbox)
          .where(isNull(outbox.acknowledgedAt))
          .orderBy(outbox.sequence)
          .limit(batchSize)
          .all()
        const events: Exchange['events'] = []
        let size = 0
        for (const row of rows) {
          const e = envelope.strip().parse({ ...row, payload: JSON.parse(row.payload) })
          if (
            e.companyId !== companyId ||
            e.branchId !== branchId ||
            e.serverId !== deviceId ||
            !adapters.get(e.eventType)?.(e)
          )
            throw new Fault('INVALID')
          size += Buffer.byteLength(JSON.stringify(e))
          if (size > 450000) {
            if (!events.length) throw new Fault('INVALID')
            break
          }
          events.push(e)
        }
        if (events.length) {
          const end = events.at(-1)!.sequence
          const result = await post({ ...base, ...current, events })
          if (result.head !== end) throw new Fault('CONFLICT')
          db.update(outbox)
            .set({ acknowledgedAt: Date.now(), retryAt: null })
            .where(and(isNull(outbox.acknowledgedAt), lte(outbox.sequence, end)))
            .run()
          continue
        }
        const file = rules.files.effective ? db.select().from(syncFiles).limit(1).get() : undefined
        if (file) {
          uploading = true
          const { digest, identity, body } = file
          if (p.recoverable) {
            if (!identity || !attachmentKey) throw new Fault('FILE')
            const data = unseal(attachmentKey, 'attachment', identity, Buffer.from(body, 'base64'))
            try {
              await post({
                ...base,
                ...current,
                file: { identity, digest, body: data.toString('base64') },
              })
            } finally {
              data.fill(0)
            }
          } else await post({ ...base, ...current, file: { digest, body } })
          db.delete(syncFiles).where(eq(syncFiles.digest, file.digest)).run()
          uploading = false
          continue
        }
        const result = await post({ ...base, ...current, finish: true })
        if (result.changes.length) {
          await service.withWrite({ companyId, branchId, serverId: deviceId }, () => {
            let cursor = current.cursor
            for (const change of result.changes) {
              const apply = consumers.get(change.key)
              const last = db
                .select()
                .from(syncInbox)
                .where(eq(syncInbox.key, change.key))
                .orderBy(desc(syncInbox.sequence))
                .limit(1)
                .get()
              if (
                !apply ||
                change.companyId !== companyId ||
                change.branchId !== branchId ||
                change.sequence !== ++cursor ||
                change.revision !== (last?.revision ?? 0) + 1
              )
                throw new Fault('CONFLICT')
              const value: unknown = apply(db, change)
              if (value instanceof Promise) throw new Fault('INVALID')
              db.insert(syncInbox)
                .values({
                  key: change.key,
                  revision: change.revision,
                  sequence: cursor,
                  body: JSON.stringify(change),
                })
                .run()
            }
          })
          service.committed()
          continue
        }
        if (!result.success) throw new Fault('INVALID')
        db.update(state)
          .set({
            manual: 0,
            success: Date.parse(result.success),
            attempts: 0,
            retry: null,
            issue: null,
          })
          .run()
        return
      }
      again = true
    } catch (e) {
      if (stopped) return
      const reason = e instanceof Fault ? e.reason : uploading ? 'FILE' : 'OFFLINE'
      if (reason === 'OFFLINE' || reason === 'FILE') online = false
      const attempts = read().attempts + 1
      const retry =
        Date.now() +
        (reason === 'CONFLICT' || reason === 'INVALID'
          ? 60000
          : Math.min(300000, 1000 * 2 ** Math.min(attempts, 9)) + Math.floor(Math.random() * 1000))
      db.update(state).set({ issue: reason, attempts, retry }).run()
    }
  }
  // Internal Main Server only. A user-facing caller must authorize manual requests.
  function run(manual = false) {
    if (stopped) return Promise.resolve()
    if (manual) {
      db.update(state).set({ manual: 1 }).run()
      if (flight) again = true
    }
    flight ??= cycle().finally(() => {
      flight = undefined
      if (stopped) return
      const next = read().retry ?? 0
      schedule(next > Date.now() ? next - Date.now() : again ? 100 : 30000)
      again = false
    })
    return flight
  }
  return {
    run,
    status,
    start() {
      if (unsubscribe || stopped) return
      unsubscribe = service.subscribe(() => {
        const r = read()
        if (
          (r.retry && r.retry > Date.now()) ||
          (r.settings && !switches.parse(JSON.parse(r.settings)).automatic)
        )
          return
        if (flight) again = true
        else if (!scheduled) {
          scheduled = true
          schedule(150)
        }
      })
      schedule(Math.max(0, (read().retry ?? 0) - Date.now()))
    },
    stop() {
      stopped = true
      unsubscribe?.()
      clearTimeout(timer)
      abort.abort()
    },
  }
}
