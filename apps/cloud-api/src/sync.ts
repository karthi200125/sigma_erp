import { restorationEnabled, sealPoint, storeFile } from './recovery-data'
import { pull } from './projections'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { syncJournal as journal, syncReports as reports } from '@saree/db-postgres'
import { canonical, exchange, type Adapters, type Exchange } from '@saree/sync-core'
import { features, syncPath } from '@saree/api-contracts/sync'
import { bodyLimit } from 'hono/body-limit'
import type { Hono } from 'hono'
import type { Env } from './auth/middleware'
import { Conflict, type Run, type Tx } from './admin/core'
import { authorizeService } from './devices/service'
import { enabled, policy } from './sync-policy'
import { unavailable } from './diagnostics'

async function append(db: Tx, x: Exchange, head: number, adapters: Adapters) {
  const { companyId, branchId } = x
  const scope = and(eq(journal.companyId, companyId), eq(journal.branchId, branchId))
  const batch = x.events.map((e, i) => {
    if (
      e.companyId !== companyId ||
      e.branchId !== branchId ||
      e.serverId !== x.deviceId ||
      e.sequence !== x.checkpoint + i + 1
    )
      throw new Conflict()
    const stream = adapters.get(e.eventType)?.(e)
    if (!stream || stream.length > 200) throw new Conflict()
    return {
      companyId,
      branchId,
      sequence: e.sequence,
      eventId: e.eventId,
      transactionId: e.transactionId,
      idempotencyKey: e.idempotencyKey,
      stream,
      revision: e.expectedRevision + 1,
      body: e,
    }
  })
  if (!batch.length) return head
  if (x.checkpoint > head || x.checkpoint + batch.length < head) throw new Conflict()
  const previous = await db
    .select({ body: journal.body, sequence: journal.sequence })
    .from(journal)
    .where(
      and(
        scope,
        inArray(
          journal.sequence,
          batch.map((b) => b.sequence),
        ),
      ),
    )
  const fresh = batch.filter((b) => b.sequence > head)
  for (const b of batch)
    if (b.sequence <= head) {
      const stored = previous.find((p) => p.sequence === b.sequence)
      if (!stored || canonical(stored.body as typeof b.body) !== canonical(b.body))
        throw new Conflict()
    }
  if (fresh.length) {
    const current = await db
      .select({
        stream: journal.stream,
        last: sql<number>`max(${journal.revision})`.mapWith(Number),
      })
      .from(journal)
      .where(
        and(
          scope,
          inArray(
            journal.stream,
            fresh.map((b) => b.stream),
          ),
        ),
      )
      .groupBy(journal.stream)
    const versions = new Map(current.map((r) => [r.stream, r.last]))
    for (const b of fresh) {
      if ((versions.get(b.stream) ?? 0) + 1 !== b.revision) throw new Conflict()
      versions.set(b.stream, b.revision)
    }
    await db.insert(journal).values(fresh)
  }
  return head + fresh.length
}

async function upload(bucket: R2Bucket, x: Exchange) {
  if (!x.file) throw new Conflict()
  const { digest, body } = x.file
  const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
  if (bytes.length < 48 || atob(body.slice(0, 8)).slice(0, 4) !== 'SGM1') throw new Conflict()
  const key = ['sync', x.companyId, x.branchId, x.databaseId, digest].join('/')
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  if (Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('') !== digest)
    throw new Conflict()
  const written = await bucket.put(key, bytes, { sha256: hash, onlyIf: { etagDoesNotMatch: '*' } })
  if (!written) {
    const found = await bucket.head(key)
    if (
      !found ||
      found.size !== bytes.length ||
      !found.checksums.sha256 ||
      !new Uint8Array(found.checksums.sha256).every((v, i) => v === new Uint8Array(hash)[i])
    )
      throw new Conflict()
  }
}

export function registerSync(app: Hono<Env>, run: Run, adapters: Adapters) {
  app.post(syncPath, bodyLimit({ maxSize: 524288 }), async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!enabled(c.env)) return c.json({ code: 'DISABLED' }, 403)
    const token = /^Service ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1]
    if (!token || c.req.header('Content-Type') !== 'application/json')
      return c.json({ code: 'DENIED' }, 401)
    const parsed = exchange.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ code: 'INVALID' }, 400)
    const x = parsed.data
    try {
      return await run(c.env, async (db) => {
        const a = await authorizeService(db, { ...x, action: 'sync' }, token)
        if (
          !a?.row.assignment.completedAt ||
          a.row.assignment.databaseId !== x.databaseId ||
          !a.sub.terms.offline ||
          a.site.company.bannedAt
        )
          return c.json({ code: 'DENIED' }, 403)
        const p = await policy(db, x.companyId),
          storage = !!c.env.FILES && (!restorationEnabled(c.env) || !!c.env.RECOVERY_FILE_KEY),
          f = features(true, storage, true, p.settings)
        const [last] = await db
          .select()
          .from(reports)
          .where(and(eq(reports.companyId, x.companyId), eq(reports.branchId, x.branchId)))
        const head = last?.head ?? 0,
          requestId = last?.requestId ?? null
        if (last?.databaseId && last.databaseId !== x.databaseId) throw new Conflict()
        if (x.mode === 'poll') {
          if (x.events.length || x.file || x.finish) throw new Conflict()
        } else {
          if (
            !f.sync.effective ||
            x.revision !== p.revision ||
            (x.mode === 'automatic' && !f.automatic.effective) ||
            (x.mode === 'requested' && (!requestId || x.requestId !== requestId))
          )
            return c.json({ code: 'RESTRICTED' }, 403)
          if (x.file) {
            if (!f.files.effective || !c.env.FILES || x.events.length || x.finish)
              return c.json({ code: 'RESTRICTED' }, 403)
            if (restorationEnabled(c.env)) await storeFile(db, c.env, x)
            else {
              if (x.file.identity) throw new Conflict()
              await upload(c.env.FILES, x)
            }
          }
          if (
            x.finish &&
            (x.pending ||
              x.events.length ||
              x.checkpoint !== head ||
              x.issue ||
              (f.files.effective && x.files))
          )
            throw new Conflict()
        }
        const next = await append(db, x, head, adapters)
        const changes = x.finish ? await pull(db, a.scope, x.cursor) : []
        const complete = x.finish && !changes.length
        const update = {
          databaseId: x.databaseId,
          head: next,
          reported: new Date(),
          pending: x.pending,
          files: x.files,
          issue: x.issue,
          success: complete ? new Date() : (last?.success ?? null),
          requestId: complete && requestId === x.requestId ? null : requestId,
        }
        await db
          .insert(reports)
          .values({ ...a.scope, ...update })
          .onConflictDoUpdate({ target: [reports.companyId, reports.branchId], set: update })
        if (complete && restorationEnabled(c.env) && !x.files)
          await sealPoint(db, x, update.success!)
        return c.json({
          recoverable: restorationEnabled(c.env),
          changes,
          ...p,
          storage,
          head: next,
          requestId: update.requestId,
          success: update.success,
        })
      })
    } catch (error) {
      if (
        error instanceof Conflict ||
        (error as { cause?: { code?: string } }).cause?.code === '23505'
      )
        return c.json({ code: 'CONFLICT' }, 409)
      return unavailable(c, 'sync', error)
    }
  })
}
