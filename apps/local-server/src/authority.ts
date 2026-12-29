import { createHash } from 'node:crypto'
import {
  verifyLicense,
  type OfflineBinding,
  type SignedLicense,
} from '@saree/api-contracts/devices'
import { authority } from '@saree/db-sqlite'
import type { Storage } from './storage'

// Service-side adapter only. The HTTP API never accepts pins, time, or signed grants.
export function createAuthority(
  storage: Storage,
  keys: Record<string, string>,
  clock = Date.now,
  mono = () => performance.now(),
) {
  const listeners = new Set<() => void>()
  function subscribe(fn: () => void) {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }
  function committed() {
    for (const listener of listeners)
      try {
        listener()
      } catch {
        /* Never turn a committed transaction into a failed request. */
      }
  }
  const { db } = storage
  const read = () => db.select().from(authority).get()
  const row = read()
  if (!row) throw new Error('UNPROVISIONED')
  const { companyId, branchId, serverId, installationId, licenseId } = row
  const binding: OfflineBinding = {
    companyId,
    branchId,
    licenseId,
    deviceId: serverId,
    installationId,
    kind: 'SERVER',
    deploymentMode: 'LOCAL',
  }
  let ticket: SignedLicense | undefined,
    epoch = 0,
    base = row.highWater,
    start = mono()
  const hash = (s: SignedLicense) =>
    createHash('sha256')
      .update(s.payload + '.' + s.signature)
      .digest('hex')
  function now() {
    const wall = clock()
    const floor = Math.max(read()!.highWater, base + Math.floor(mono() - start))
    if (!Number.isSafeInteger(wall) || wall + 120000 < floor) throw new Error('CLOCK')
    return Math.max(wall, floor)
  }
  function deny() {
    epoch++
    ticket = undefined
    db.update(authority).set({ denied: 1 }).run()
  }
  async function acceptOnline(signed: SignedLicense, serverTime: number) {
    const generation = ++epoch
    const saved = { ...signed }
    ticket = undefined
    db.update(authority).set({ denied: 1 }).run()
    const verified = await verifyLicense(saved, keys, binding, serverTime)
    const prior = read()!
    if (
      !verified ||
      generation !== epoch ||
      verified.issuedAt !== serverTime ||
      serverTime <= prior.issued
    )
      throw new Error('REJECTED')
    db.update(authority)
      .set({ denied: 0, issued: serverTime, grantHash: hash(saved), highWater: serverTime })
      .run()
    base = serverTime
    start = mono()
    ticket = saved
  }
  function resumeOffline(signed: SignedLicense) {
    const persisted = read()!
    if (persisted.denied || hash(signed) !== persisted.grantHash) throw new Error('REJECTED')
    epoch++
    ticket = { ...signed }
  }
  async function current() {
    const license = ticket,
      stamp = epoch
    if (!license) return null
    try {
      const grant = await verifyLicense(license, keys, binding, now())
      const t = now(),
        persisted = read()!
      if (
        !grant ||
        grant.expiresAt <= t ||
        stamp !== epoch ||
        persisted.denied ||
        persisted.grantHash !== hash(license)
      )
        return null
      db.update(authority).set({ highWater: t }).run()
      return { now: t, keys, license, binding, expiresAt: grant.expiresAt, lan: grant.lan }
    } catch {
      return null
    }
  }
  async function withWrite<T>(
    scope: { companyId: string; branchId: string; serverId: string },
    write: () => T,
  ) {
    const stamp = epoch,
      verified = await current()
    if (
      !verified ||
      stamp !== epoch ||
      companyId !== scope.companyId ||
      branchId !== scope.branchId ||
      serverId !== scope.serverId
    )
      throw new Error('DENIED')
    return db.$client
      .transaction(() => {
        if (stamp !== epoch || read()!.denied || now() >= verified.expiresAt)
          throw new Error('DENIED')
        const result = write()
        if (result instanceof Promise || stamp !== epoch || now() >= verified.expiresAt)
          throw new Error('INVALID_TRANSACTION')
        return result
      })
      .immediate()
  }
  return { acceptOnline, resumeOffline, deny, current, withWrite, storage, subscribe, committed }
}
export type Authority = ReturnType<typeof createAuthority>
