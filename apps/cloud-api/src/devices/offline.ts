import { z } from 'zod'
import { sql } from 'drizzle-orm'
import {
  dayMs,
  decode64,
  encode64,
  grant,
  keyId,
  signingBytes,
  lanDigest,
  lanClaims,
  lanBytes,
  type DeviceWorkspace,
} from '@saree/api-contracts/devices'
import { offlineReports } from '@saree/db-postgres'
import type { Tx } from '../admin/core'
import type { agreement } from './scope'

export async function reportsAvailable(db: Tx) {
  const [row] = await db
    .select({ ready: sql<boolean>`to_regclass('public.offline_license_reports') is not null` })
    .from(sql`(select 1) probe`)
  return row?.ready === true
}

const signingKey = z.strictObject({ kid: keyId, pkcs8: z.base64() })
export async function issueOffline(
  db: Tx,
  secret: string | undefined,
  workspace: DeviceWorkspace,
  installationId: string,
  sub: Awaited<ReturnType<typeof agreement>>,
  lanKey?: string,
) {
  if (
    !secret ||
    workspace.readOnly ||
    !workspace.entitlements.offline ||
    workspace.deploymentMode !== 'LOCAL' ||
    workspace.kind === 'MOBILE' ||
    !(await reportsAvailable(db))
  )
    return null
  const issuedAt = sub.serverTime
  const expiresAt = Math.min(issuedAt + sub.offlineDays * dayMs, sub.authorizedUntil)
  if (!(expiresAt > issuedAt) || sub.offlineDays < 1 || sub.offlineDays > 7) return null
  const { licenseId, deviceId, companyId, branchId, kind, deploymentMode } = workspace
  let signed
  try {
    const { kid, pkcs8 } = signingKey.parse(JSON.parse(secret))
    const key = await crypto.subtle.importKey('pkcs8', decode64(pkcs8), 'Ed25519', false, ['sign'])
    let lan
    if (lanKey && workspace.serverId) {
      const ticket = lanClaims.parse({
        kid,
        role: kind,
        key: lanKey,
        issuedAt,
        expiresAt,
        scope: await lanDigest(companyId, branchId, workspace.serverId),
        peer: await lanDigest(deviceId),
      })
      const payload = encode64(new TextEncoder().encode(JSON.stringify(ticket)))
      lan = {
        payload,
        signature: encode64(
          new Uint8Array(await crypto.subtle.sign('Ed25519', key, lanBytes(payload))),
        ),
      }
    }
    const claims = grant.parse({
      lan,
      version: 1,
      kid,
      licenseId,
      deviceId,
      companyId,
      branchId,
      kind,
      deploymentMode,
      installationId,
      subscriptionId: sub.id,
      planId: sub.planId,
      planVersion: sub.planVersion,
      status: sub.status,
      offline: true,
      modules: workspace.entitlements.modules,
      issuedAt,
      periodEnd: Date.parse(workspace.ends),
      authorizedUntil: sub.authorizedUntil,
      expiresAt,
    })
    const payload = encode64(new TextEncoder().encode(JSON.stringify(claims)))
    const signature = encode64(
      new Uint8Array(await crypto.subtle.sign('Ed25519', key, signingBytes(payload))),
    )
    signed = { payload, signature }
  } catch {
    // Invalid signing configuration never prevents independent online authorization.
    console.warn('sigma.offline.signing_unavailable')
    return null
  }
  const dates = { issuedAt: new Date(issuedAt), expiresAt: new Date(expiresAt) }
  await db
    .insert(offlineReports)
    .values({ deviceId, ...dates })
    .onConflictDoUpdate({
      target: offlineReports.deviceId,
      set:
        kind === 'SERVER'
          ? { ...dates, expiresAt: sql`greatest(${offlineReports.expiresAt},excluded.expires_at)` }
          : dates,
    })
  return signed
}
