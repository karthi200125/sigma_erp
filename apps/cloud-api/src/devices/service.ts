import { finalize, previousServer } from '../restore'
import { and, eq, sql, isNull, or, isNotNull } from 'drizzle-orm'
import { digest, serverEnrollments as enroll, devices } from '@saree/db-postgres'
import { lanDigest, serviceResponse, type serviceCommand } from '@saree/api-contracts/devices'
import type { Tx } from '../admin/core'
import { agreement, lock, record, scoped, server } from './scope'
import { active } from './policy'
import { issueOffline } from './offline'

export async function authorizeService(
  db: Tx,
  input:
    | ReturnType<typeof serviceCommand.parse>
    | (import('@saree/api-contracts/recovery').RestoreRequest & { action: 'restore' })
    | (import('@saree/sync-core').Exchange & { action: 'sync' }),
  token: string,
) {
  const { companyId, branchId, deviceId, installationId, licenseId } = input
  const scope = { companyId, branchId }
  const enrolling = input.action === 'enroll'
  const hash = await digest((enrolling ? 'enroll:' : 'service:') + token)
  const matches = and(
    eq(enroll.deviceId, deviceId),
    enrolling
      ? and(
          eq(enroll.enrollmentHash, hash),
          isNull(enroll.credentialHash),
          sql`${enroll.expiresAt}>clock_timestamp()`,
        )
      : eq(enroll.credentialHash, hash),
  )
  const [candidate] = await db
    .select({ id: enroll.deviceId })
    .from(enroll)
    .innerJoin(devices, eq(enroll.deviceId, devices.id))
    .where(and(matches, scoped(devices, scope)))
  if (!candidate) return
  const site = await lock(db, scope)
  if (
    !active(site) ||
    site.branch.deploymentMode !== 'LOCAL' ||
    (await server(db, scope, true)) !== deviceId
  )
    return
  const [row] = await db
    .select({ assignment: enroll })
    .from(enroll)
    .innerJoin(devices, eq(enroll.deviceId, devices.id))
    .where(
      and(
        matches,
        scoped(devices, scope),
        eq(devices.installationId, installationId),
        eq(devices.licenseId, licenseId),
      ),
    )
    .for('update')
  if (!row) return
  if (
    input.action === 'ready' &&
    row.assignment.completedAt &&
    (row.assignment.databaseId !== input.databaseId ||
      row.assignment.completionId !== input.completionId)
  )
    return
  const sub = await agreement(db, companyId)
  if (!sub.ends || !['TRIAL', 'ACTIVE', 'GRACE'].includes(sub.status)) return
  return { scope, row, site, sub: { ...sub, ends: sub.ends } }
}
export async function serviceRequest(
  db: Tx,
  input: ReturnType<typeof serviceCommand.parse>,
  token: string,
  key?: string,
  recovery = false,
) {
  const authorized = await authorizeService(db, input, token)
  if (!authorized) return
  const { scope, site, sub, row } = authorized,
    { deviceId, installationId, licenseId } = input
  const restore = !row.assignment.completedAt && (await previousServer(db, input))
  if (restore && !recovery) return
  const offlineLicense = await issueOffline(
    db,
    key,
    {
      ...scope,
      company: site.company.name,
      branch: site.branch.name,
      deviceId,
      licenseId,
      kind: 'SERVER',
      deploymentMode: 'LOCAL',
      serverId: deviceId,
      subscription: sub.status as 'TRIAL' | 'ACTIVE' | 'GRACE',
      ends: sub.ends,
      entitlements: sub.terms,
      readOnly: false,
    },
    installationId,
    sub,
    row.assignment.completedAt || input.action === 'ready' ? input.lanKey : undefined,
  )
  // Controlled setup has no online-only authorization mode. Keep the
  // reservation intact if the scoped grant cannot be issued.
  if (!offlineLicense) return
  if (input.action === 'enroll') {
    await db
      .update(enroll)
      .set({ credentialHash: input.credentialHash, enrollmentHash: null })
      .where(eq(enroll.deviceId, deviceId))
    await record(db, scope, 'setup.started', deviceId)
  }
  if (input.action === 'ready') {
    if (!row.assignment.completedAt) {
      if (recovery) await finalize(db, input)
      await db
        .update(enroll)
        .set({
          databaseId: input.databaseId,
          completionId: input.completionId,
          completedAt: sql`clock_timestamp()`,
        })
        .where(eq(enroll.deviceId, deviceId))
      await record(db, scope, 'setup.ready', deviceId)
    }
  }
  const denied = input.lanKey
    ? await db
        .select({ id: devices.id })
        .from(devices)
        .where(
          and(
            scoped(devices, scope),
            eq(devices.kind, 'DESKTOP'),
            or(isNotNull(devices.blockedAt), isNotNull(devices.revokedAt)),
          ),
        )
    : []
  return serviceResponse.parse({
    restore: restore && input.action !== 'ready',
    deniedPeers: input.lanKey
      ? await Promise.all(denied.map((item) => lanDigest(item.id)))
      : undefined,
    ready: !!row.assignment.completedAt || input.action === 'ready',
    serverTime: sub.serverTime,
    offlineLicense,
  })
}
