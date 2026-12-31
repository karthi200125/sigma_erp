import { and, eq, sql } from 'drizzle-orm'
import { authEvents, devices, digest } from '@saree/db-postgres'
import { devicePaths, releaseRequest } from '@saree/api-contracts/devices'
import type { Hono } from 'hono'
import type { Env } from '../auth/middleware'
import { throttle } from '../auth/store'
import { type Run, type Tx } from '../admin/core'
import { record, lock, scoped } from './scope'
import { active } from './policy'

type Device = typeof devices.$inferSelect
const protectedState = { state: 'protected' } as const
// Company and device locks serialize release, enrollment and same-scope recovery.
// Historical rows stay intact. The receipt never authenticates a device.
export async function checkRelease(
  db: Tx,
  old: Device,
  requireEnrollment: boolean,
  receipt?: string,
) {
  const site = await lock(db, old)
  const [device] = await db
    .select()
    .from(devices)
    .where(and(scoped(devices, old), eq(devices.id, old.id)))
    .for('update')
  if (!device || device.kind === 'MOBILE' || device.blockedAt || !active(site))
    return protectedState
  if (!device.revokedAt) return { state: 'revoke' } as const
  const { companyId, branchId, installationId, id } = device
  const history = sql`select id from registered_devices where installation_id=${installationId}`
  const [proof] = await db
    .select({
      actor: sql<string>`user_id`,
      busy: sql<boolean>`exists(select 1 from registered_devices where installation_id=${installationId} and revoked_at is null)
    or exists(select 1 from device_credentials where device_id in (${history}))
    or exists(select 1 from auth_events where event in ('device.setup.started','device.setup.ready') and target in (select id::text from registered_devices where installation_id=${installationId}))
    or exists(select 1 from activation_codes where (device_id=${id} and replaces is not null) or (replaces=${id} and consumed_at is not null))`,
      grant: sql<boolean>`exists(select 1 from offline_license_reports where device_id in (${history}) and expires_at>clock_timestamp())`,
    })
    .from(authEvents)
    .where(
      sql`company_id=${companyId} and branch_id=${branchId} and target=${id} and event='device.revoke' and outcome='success' and user_id is not null and length(trim(reason))>0`,
    )
    .limit(1)
  if (!proof || proof.busy) return protectedState
  if (proof.grant) return { state: 'grant' } as const
  // Staging may predate the disabled enrollment, sync and restore migrations.
  const tables = [
    'server_enrollments',
    'sync_reports',
    'sync_journal',
    'recoveries',
    'recovery_points',
    'recovery_files',
  ]
  const present = await db
    .select({ name: sql<string>`c.relname` })
    .from(sql`pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace`)
    .where(
      sql`n.nspname='public' and c.relname in (${sql.join(
        tables.map((t) => sql`${t}`),
        sql`,`,
      )})`,
    )
  if (requireEnrollment && !present.some((t) => t.name === 'server_enrollments'))
    return protectedState
  for (const { name } of present) {
    if (!tables.includes(name)) return protectedState
    const where =
      name === 'server_enrollments'
        ? sql`device_id in (${history})`
        : sql`company_id=${companyId} and branch_id=${branchId}`
    const rows = await db
      .select({ hit: sql<number>`1` })
      .from(sql`public.${sql.identifier(name)}`)
      .where(where)
      .limit(1)
    if (rows.length) return protectedState
  }
  const [issued] = await db
    .select({ id: authEvents.id })
    .from(authEvents)
    .where(
      sql`company_id=${companyId} and branch_id=${branchId} and event='device.registration.released' and target=${id} and outcome='success'`,
    )
    .limit(1)
  if (receipt && issued?.id !== receipt) return protectedState
  const releaseId = issued?.id ?? crypto.randomUUID()
  if (!issued)
    await record(
      db,
      device,
      'registration.released',
      id,
      undefined,
      'Confirmed prior administrator revocation',
      releaseId,
    )
  return { state: 'released', releaseId } as const
}

export function registerRelease(app: Hono<Env>, run: Run) {
  app.post(devicePaths.release, async (c) => {
    const parsed = releaseRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ code: 'INVALID_REQUEST' }, 400)
    const key = await digest('device-release:' + (c.req.header('CF-Connecting-IP') ?? 'local'))
    return run(c.env, async (db) => {
      if (!(await throttle(db, key, 60))) return c.json({ code: 'RATE_LIMITED' }, 429)
      const x = parsed.data
      const [prior] = await db
        .select()
        .from(devices)
        .where(eq(devices.installationId, x.installationId))
        .orderBy(sql`revoked_at is null desc, created_at desc`)
        .limit(1)
      if (!prior || prior.id !== x.deviceId || prior.companyId !== x.companyId)
        return c.json(protectedState)
      return c.json(await checkRelease(db, prior, c.env.SERVER_ENROLLMENT_ENABLED === 'true'))
    })
  })
}
