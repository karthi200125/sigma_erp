import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { z } from 'zod'
import {
  desktopWorkspaceResult,
  offlineBinding,
  verifyLicense,
  verificationKeys,
  type DesktopWorkspace,
  type OfflineBinding,
} from '@saree/api-client'
import type { Registration } from './vault'

export type Registered = Extract<Registration, { phase: 'registered' }>
export class LicenseError extends Error {
  constructor(readonly reason: 'invalidLicense' | 'expired' | 'clock') {
    super(reason)
  }
}
const guardSchema = z.strictObject({
  revision: z.uuid(),
  binding: offlineBinding,
  issued: z.int(),
  high: z.int(),
})
const savedSchema = z.strictObject({ revision: z.uuid(), workspace: desktopWorkspaceResult })
function binding(d: DesktopWorkspace, r: Registered): OfflineBinding {
  if (r.deviceId !== d.deviceId || r.companyId !== d.companyId)
    throw new LicenseError('invalidLicense')
  const { companyId, branchId, deviceId, licenseId, kind, deploymentMode } = d
  return {
    companyId,
    branchId,
    deviceId,
    licenseId,
    kind,
    deploymentMode,
    installationId: r.installationId,
  }
}
export type Cache = ReturnType<typeof offlineCache>
export function offlineCache(
  directory: string,
  storage: Pick<Electron.SafeStorage, 'encryptString' | 'decryptString'>,
  config: string,
  wall = Date.now,
  ticks = () => performance.now(),
) {
  const guard = join(directory, 'offline-checkpoint.bin')
  const file = join(directory, 'offline-grant.bin')
  let trusted = 0,
    at = 0,
    denied = false
  const keys = () => verificationKeys.parse(JSON.parse(config || '{}'))
  async function write(path: string, value: unknown) {
    const temp = path + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temp, storage.encryptString(JSON.stringify(value)), {
        flag: 'wx',
        mode: 0o600,
        flush: true,
      })
      await rename(temp, path)
    } finally {
      await unlink(temp).catch(() => {})
    }
  }
  async function read(path: string): Promise<unknown> {
    try {
      return JSON.parse(storage.decryptString(await readFile(path)))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw new LicenseError('invalidLicense')
    }
  }
  async function invalidate(strict = false) {
    denied = true
    // The independent checkpoint is the commit marker. A torn update cannot authorize the prior grant.
    try {
      await write(guard, null)
    } finally {
      await unlink(file).catch((error: NodeJS.ErrnoException) => {
        if (strict && error.code !== 'ENOENT') throw error
      })
    }
  }
  async function accept(d: DesktopWorkspace, r: Registered) {
    const old = await read(guard).catch(() => null)
    await invalidate()
    if (!d.offlineLicense) return undefined
    const now = d.serverTime
    if (!now || d.readOnly || !d.entitlements.offline) throw new LicenseError('invalidLicense')
    const expected = binding(d, r)
    const previous = guardSchema.safeParse(old)
    if (
      previous.success &&
      previous.data.binding.deviceId === r.deviceId &&
      now < previous.data.issued
    )
      throw new LicenseError('invalidLicense')
    const claims = await verifyLicense(d.offlineLicense, keys(), expected, now).catch(() => null)
    if (
      !claims ||
      claims.issuedAt !== now ||
      claims.status !== d.subscription ||
      claims.periodEnd !== Date.parse(d.ends)
    )
      throw new LicenseError('invalidLicense')
    const revision = randomUUID()
    await write(file, { revision, workspace: d })
    await write(guard, { revision, binding: expected, issued: now, high: now })
    trusted = now
    at = ticks()
    denied = false
    return claims.expiresAt
  }
  async function load(r: Registered) {
    if (denied) return
    const marker = await read(guard)
    if (!marker) return
    try {
      const checkpoint = guardSchema.parse(marker)
      const { revision, workspace } = savedSchema.parse(await read(file))
      const expected = binding(workspace, r)
      if (
        revision !== checkpoint.revision ||
        JSON.stringify(offlineBinding.parse(expected)) !== JSON.stringify(checkpoint.binding)
      )
        throw new LicenseError('invalidLicense')
      const utc = wall()
      const floor = Math.max(checkpoint.high, trusted ? trusted + Math.floor(ticks() - at) : 0)
      if (utc + 120000 < floor) throw new LicenseError('clock')
      const now = Math.max(utc, floor)
      const claims = await verifyLicense(workspace.offlineLicense, keys(), expected, now)
      if (!claims) throw new LicenseError('expired')
      if (
        claims.issuedAt !== checkpoint.issued ||
        workspace.readOnly ||
        !workspace.entitlements.offline
      )
        throw new LicenseError('invalidLicense')
      await write(guard, { ...checkpoint, high: now })
      trusted = now
      at = ticks()
      return {
        workspace: {
          ...workspace,
          subscription: now >= claims.periodEnd ? ('GRACE' as const) : claims.status,
        },
        expires: claims.expiresAt,
        now,
      }
    } catch (e) {
      await invalidate()
      throw e instanceof LicenseError ? e : new LicenseError('invalidLicense')
    }
  }
  return { accept, load, invalidate, configured: Boolean(config) }
}
