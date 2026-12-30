import { and, count, eq, ne, sql } from 'drizzle-orm'
import {
  activationCodes as codes,
  authEvents,
  serverEnrollments as enroll,
  devices,
  offlineReports,
  recoveries as jobs,
  recoveryPoints as points,
  syncReports as reports,
  syncJournal,
  syncFeed,
  recoveryFiles,
} from '@saree/db-postgres'
import { checksum, proof, restorePath, restoreRequest, total } from '@saree/api-contracts/recovery'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { Conflict, type Tx, type Run } from './admin/core'
import type { Env } from './auth/middleware'
import { authorizeService } from './devices/service'
import { record, scoped, type Scope } from './devices/scope'
import { at, readPage, restorationEnabled } from './recovery-data'
import { policy } from './sync-policy'
type Identity = Scope & { deviceId: string }
export async function previousServer(db: Tx, s: Identity) {
  const [old] = await db
    .select({ id: devices.id })
    .from(devices)
    .where(and(scoped(devices, s), eq(devices.kind, 'SERVER'), ne(devices.id, s.deviceId)))
    .limit(1)
  return !!old
}
const whereReport = (s: Scope) =>
  and(eq(reports.companyId, s.companyId), eq(reports.branchId, s.branchId))
export async function sourcePoint(db: Tx, s: Scope, previous: string) {
  const [p] = await db.select().from(points).where(at(points, s))
  const [r] = await db.select().from(reports).where(whereReport(s))
  const [old] = await db.select().from(enroll).where(eq(enroll.deviceId, previous))
  const settings = (await policy(db, s.companyId)).settings
  const [grant] = await db
    .select()
    .from(offlineReports)
    .where(eq(offlineReports.deviceId, previous))
  const [fileCount] = await db
    .select({ n: count() })
    .from(recoveryFiles)
    .where(at(recoveryFiles, s))
  if (
    !p ||
    !grant ||
    proof.parse(p.proof).files !== fileCount?.n ||
    !old?.completedAt ||
    p.databaseId !== old.databaseId ||
    r?.databaseId !== p.databaseId ||
    r.issue ||
    r.pending !== 0 ||
    r.files !== 0 ||
    !r.success ||
    r.success.getTime() !== p.completed.getTime() ||
    proof.parse(p.proof).events !== r.head ||
    !settings.allowed ||
    (!settings.filesAllowed && proof.parse(p.proof).files > 0)
  )
    throw new Conflict()
  return p
}
async function source(db: Tx, s: Identity) {
  const [code] = await db
    .select()
    .from(codes)
    .where(and(scoped(codes, s), eq(codes.deviceId, s.deviceId), eq(codes.kind, 'SERVER')))
  if (!code?.consumedAt || !code.replaces) throw new Conflict()
  const [audit] = await db
    .select()
    .from(authEvents)
    .where(
      and(
        scoped(authEvents, s),
        eq(authEvents.event, 'device.replace'),
        eq(authEvents.target, code.id),
        eq(authEvents.userId, code.issuedBy),
        eq(authEvents.outcome, 'success'),
      ),
    )
  if (!audit?.reason) throw new Conflict()
  const point = await sourcePoint(db, s, code.replaces)
  const [live] = await db
    .select({ id: devices.id })
    .from(devices)
    .innerJoin(offlineReports, eq(devices.id, offlineReports.deviceId))
    .where(
      and(
        scoped(devices, s),
        ne(devices.id, s.deviceId),
        eq(devices.kind, 'SERVER'),
        sql`${offlineReports.expiresAt}>clock_timestamp()`,
      ),
    )
    .limit(1)
  return { previous: code.replaces, point, waiting: !!live }
}
export async function finalize(db: Tx, s: Identity & { databaseId: string }) {
  const { companyId, branchId, databaseId } = s
  if (!(await previousServer(db, s))) {
    for (const table of [points, syncJournal, syncFeed, recoveryFiles] as const) {
      if (
        (await db.select({ branch: table.branchId }).from(table).where(at(table, s)).limit(1))
          .length
      )
        throw new Conflict()
    }
    const [reported] = await db.select().from(reports).where(whereReport(s))
    if (reported?.databaseId) throw new Conflict()
    await db.insert(points).values({
      companyId,
      branchId,
      databaseId,
      completed: new Date(),
      proof: {
        version: 1,
        events: 0,
        changes: 0,
        files: 0,
        checksum: await checksum(new Uint8Array()),
      },
    })
    return
  }
  const [job] = await db.select().from(jobs).where(eq(jobs.deviceId, s.deviceId))
  const { point, waiting } = await source(db, s)
  if (
    waiting ||
    !job ||
    job.status !== 'VERIFIED' ||
    job.databaseId !== databaseId ||
    job.source !== point.databaseId ||
    proof.parse(job.proof).checksum !== proof.parse(point.proof).checksum
  )
    throw new Conflict()
  await db.update(points).set({ databaseId }).where(at(points, s))
  await db.update(reports).set({ databaseId }).where(whereReport(s))
  await db
    .update(jobs)
    .set({ status: 'COMPLETE', updated: new Date() })
    .where(eq(jobs.deviceId, s.deviceId))
  await record(db, s, 'restore.complete', s.deviceId)
}

export function registerRestore(app: Hono<Env>, run: Run) {
  app.post(restorePath, bodyLimit({ maxSize: 4096 }), async (c) => {
    c.header('Cache-Control', 'no-store')
    if (!restorationEnabled(c.env)) return c.json({ code: 'DISABLED' }, 403)
    const token = /^Service ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1]
    const parsed = restoreRequest.safeParse(await c.req.json().catch(() => null))
    if (!token || !parsed.success || c.req.header('Content-Type') !== 'application/json')
      return c.json({ code: 'INVALID' }, 400)
    const x = parsed.data
    return run(c.env, async (db) => {
      const a = await authorizeService(db, { ...x, action: 'restore' }, token)
      if (!a || a.row.assignment.completedAt || !a.sub.terms.offline || a.site.company.bannedAt)
        return c.json({ code: 'DENIED' }, 403)
      const { scope } = a
      const [job] = await db.select().from(jobs).where(eq(jobs.deviceId, x.deviceId))
      if (job && job.databaseId !== x.databaseId) return c.json({ code: 'DENIED' }, 403)
      try {
        const { previous, point, waiting } = await source(db, x)
        const p = proof.parse(point.proof)
        if (
          x.databaseId === point.databaseId ||
          (job && job.source !== point.databaseId) ||
          x.offset > total(p) ||
          x.offset > (job?.received ?? 0)
        )
          throw new Conflict()
        const base = { ...scope, deviceId: x.deviceId, databaseId: x.databaseId }
        const manifest = { ...base, ...p, checkpoint: point.completed.toISOString() }
        if (!job) {
          await db.insert(jobs).values({
            ...base,
            previous,
            source: point.databaseId,
            checkpoint: point.completed,
            proof: p,
            updated: new Date(),
            status: 'AUTHORIZED',
          })
          await record(db, scope, 'restore.authorized', x.deviceId)
        }
        if (x.failed || (x.verified && (x.offset !== total(p) || x.verified !== p.checksum)))
          throw new Conflict()
        const status = waiting ? 'WAITING' : x.verified ? 'VERIFIED' : 'RESTORING'
        const data = waiting || x.verified ? {} : await readPage(db, scope, p, x.offset, c.env)
        const sent =
          x.offset +
          ('events' in data
            ? data.events!.length
            : 'changes' in data
              ? data.changes!.length
              : 'file' in data
                ? 1
                : 0)
        if (job?.status !== status || sent > (job?.received ?? 0))
          await record(
            db,
            scope,
            'restore.' + status.toLowerCase(),
            x.deviceId,
            undefined,
            'Delivered ' + sent + ' of ' + total(p),
          )
        await db
          .update(jobs)
          .set({ status, received: Math.max(job?.received ?? 0, sent), updated: new Date() })
          .where(eq(jobs.deviceId, x.deviceId))
        if (waiting) return c.json({ code: 'WAITING' }, 425)
        return c.json({ manifest, ...data, done: !!x.verified })
      } catch {
        await db
          .update(jobs)
          .set({ status: 'INTERRUPTED', updated: new Date() })
          .where(eq(jobs.deviceId, x.deviceId))
        await record(db, scope, 'restore.failed', x.deviceId, undefined, undefined, undefined, true)
        return c.json({ code: 'INCOMPLETE' }, 409)
      }
    })
  })
}
