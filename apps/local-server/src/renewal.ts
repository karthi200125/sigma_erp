import { createHash } from 'node:crypto'
import {
  devicePaths,
  serviceCommand,
  serviceResponse,
  type SignedLicense,
} from '@saree/api-contracts/devices'
import { authority as identity } from '@saree/db-sqlite'
import { integrity } from './storage'
import type { Authority } from './authority'

// Construct only inside the provisioned service. Keys come from the service
// vault. There is deliberately no route or renderer command for these calls.
export function renewal(
  authority: Authority,
  origin: string,
  credential: string,
  cache: (license: SignedLicense | null, denied?: string[]) => Promise<void>,
  request = fetch,
  lanKey?: string,
) {
  const url = new URL(origin)
  if (url.origin !== origin || url.protocol !== 'https:' || !/^[a-f0-9]{64}$/.test(credential))
    throw Error('CONFIGURATION')
  const { db } = authority.storage
  const row = db.select().from(identity).get()
  if (!row) throw Error('UNPROVISIONED')
  const { companyId, branchId, serverId: deviceId, installationId, licenseId, databaseId } = row
  const scope = { lanKey, companyId, branchId, deviceId, installationId, licenseId }
  let restore = false
  let busy = false,
    stopped = false
  async function deny() {
    authority.deny()
    await cache(null)
    return false
  }
  async function send(command: ReturnType<typeof serviceCommand.parse>, secret: string) {
    if (stopped || busy) return false
    busy = true
    try {
      let response: Response
      try {
        response = await request(origin + devicePaths.service, {
          method: 'POST',
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          signal: AbortSignal.timeout(30000),
          headers: { Authorization: 'Service ' + secret, 'Content-Type': 'application/json' },
          body: JSON.stringify(serviceCommand.parse(command)),
        })
      } catch {
        return false
      }
      if (stopped || [500, 502, 503, 504].includes(response.status)) return false
      if (!response.ok) return await deny()
      const result = serviceResponse.safeParse(await response.json().catch(() => null))
      if (!result.success || !result.data.offlineLicense) return await deny()
      if (stopped) return false
      try {
        await authority.acceptOnline(result.data.offlineLicense, result.data.serverTime)
        restore = !!result.data.restore
        await cache(result.data.offlineLicense, result.data.deniedPeers)
        return (command.action !== 'ready' || result.data.ready) && !!(await authority.current())
      } catch {
        return await deny()
      }
    } finally {
      busy = false
    }
  }
  const refresh = () => send({ ...scope, action: 'refresh' }, credential)
  let timer: ReturnType<typeof setTimeout> | undefined
  function start(initialDelay = 0) {
    if (timer || stopped) return
    const poll = async () => {
      const ok = await refresh().catch(() => false)
      if (!stopped) timer = setTimeout(() => void poll(), ok ? 900000 : 30000)
    }
    timer = setTimeout(() => void poll(), initialDelay)
  }
  return {
    needsRestore: () => restore,
    start,
    refresh,
    stop() {
      stopped = true
      clearTimeout(timer)
    },
    enroll(bootstrap: string) {
      if (!/^[a-f0-9]{64}$/.test(bootstrap) || bootstrap === credential)
        throw Error('INVALID_ENROLLMENT')
      return send(
        {
          ...scope,
          action: 'enroll',
          credentialHash: createHash('sha256')
            .update('service:' + credential)
            .digest('hex'),
        },
        bootstrap,
      )
    },
    async complete(completionId: string, verifyInstallation: () => Promise<boolean>) {
      if (!(await verifyInstallation()) || !(await authority.current())) return false
      integrity(db.$client)
      return send({ ...scope, action: 'ready', databaseId, completionId }, credential)
    },
  }
}
