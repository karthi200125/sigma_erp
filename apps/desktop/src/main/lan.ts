import { backoff, refreshDecision } from '@saree/api-contracts/reliability'
import { createPrivateKey, generateKeyPairSync, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { z } from 'zod'
import {
  verifyLicense,
  lanDigest,
  verificationKeys,
  type DesktopWorkspace,
} from '@saree/api-contracts/devices'
import { discover, reachable, pair, publicKey, WebSocket, type Access, type Link } from '@saree/lan'
import type { LanStatus } from '../bridge'

const saved = z.strictObject({
  key: z.string(),
  scope: z.string().optional(),
  pin: z.string().optional(),
  ip: z.ipv4().optional(),
})
export function workstation(
  dir: string,
  secure: Pick<Electron.SafeStorage, 'encryptString' | 'decryptString' | 'isEncryptionAvailable'>,
  config: string,
  emit: (state: LanStatus) => void,
  network = { reachable, discover, pair },
) {
  let profile: z.infer<typeof saved> | undefined,
    installation = '',
    generation = 0
  let failures = 0
  let link: Link | undefined, retry: ReturnType<typeof setTimeout> | undefined
  let state: LanStatus = { phase: 'waiting' },
    access: Access | undefined,
    start = 0
  function save(next: z.infer<typeof saved>) {
    const file = join(dir, 'lan-' + installation + '.bin'),
      temp = file + '.' + randomUUID()
    writeFileSync(temp, secure.encryptString(JSON.stringify(next)), {
      flag: 'wx',
      flush: true,
      mode: 0o600,
    })
    renameSync(temp, file)
    profile = next
  }
  function key(id: string) {
    if (!secure.isEncryptionAvailable()) throw Error('STORAGE')
    const current = z.uuid().parse(id)
    if (installation !== current) {
      stop()
      installation = current
      profile = undefined
    }
    if (!profile) {
      const file = join(dir, 'lan-' + current + '.bin')
      if (existsSync(file))
        profile = saved.parse(JSON.parse(secure.decryptString(readFileSync(file))))
      else
        save({
          key: generateKeyPairSync('ed25519')
            .privateKey.export({ format: 'pem', type: 'pkcs8' })
            .toString(),
        })
    }
    return publicKey(createPrivateKey(profile!.key))
  }
  function status(next: LanStatus) {
    state = next
    emit(next)
  }
  function reset() {
    generation++
    clearTimeout(retry)
    link?.socket.terminate()
    link = undefined
  }
  function stop() {
    reset()
    access = undefined
    status({ phase: 'waiting' })
  }
  async function search(manual?: string) {
    if (!access || !profile || (manual !== undefined && link?.socket.readyState === WebSocket.OPEN))
      return
    if (manual !== undefined && !network.reachable(manual)) {
      status({ phase: 'invalid' })
      return
    }
    reset()
    const version = generation,
      auth = access,
      local = profile
    status({ phase: manual ? 'connecting' : 'searching' })
    const ips = manual
      ? [manual]
      : [
          ...new Set(
            [local.ip, ...(await network.discover().catch(() => []))].filter(
              (ip): ip is string => !!ip && network.reachable(ip),
            ),
          ),
        ]
    if (version !== generation) return
    if (ips.length) status({ phase: 'connecting' })
    let denied = false
    const candidates = await Promise.all(
      ips.map(async (ip) => {
        try {
          const connection = await network.pair(
            ip,
            {
              ...auth,
              now: Math.floor(Math.max(Date.now(), auth.now + performance.now() - start)),
            },
            createPrivateKey(local.key),
            local.scope === auth.scope ? local.pin : undefined,
          )
          return { ip, connection }
        } catch (e) {
          if (e instanceof Error && e.message === 'LAN_DENIED') denied = true
          return null
        }
      }),
    )
    const valid = candidates.filter(
      (c): c is NonNullable<typeof c> =>
        c !== null && c.connection.socket.readyState === WebSocket.OPEN,
    )
    // Multiple interfaces on the same authenticated server are one candidate.
    const seen = new Set<string>()
    for (let i = valid.length - 1; i >= 0; i--) {
      const { connection } = valid[i]!
      if (seen.has(connection.fingerprint)) {
        connection.socket.terminate()
        valid.splice(i, 1)
      } else seen.add(connection.fingerprint)
    }
    if (version !== generation || valid.length !== 1) {
      for (const c of valid) c.connection.socket.terminate()
      if (version !== generation) return
      status({ phase: valid.length ? 'multiple' : denied ? 'denied' : 'unavailable' })
      if (!valid.length) retry = setTimeout(() => void search(), backoff(failures++))
      return
    }
    const { ip, connection } = valid[0]!
    try {
      connection.revision = await connection.read()
      if (generation !== version) {
        connection.socket.terminate()
        return
      }
      save({ ...local, scope: auth.scope, pin: connection.fingerprint, ip })
    } catch {
      connection.socket.terminate()
      if (generation === version) {
        status({ phase: 'denied' })
        retry = setTimeout(() => void search(), backoff(failures++))
      }
      return
    }
    link = connection
    failures = 0
    let last: number | undefined
    const changed = (revision: number) => {
      if (version !== generation || refreshDecision(last, revision) === 'ignore') return
      last = revision
      status({ phase: 'connected', revision })
    }
    changed(connection.revision)
    connection.watch(changed)
    connection.socket.once('close', () => {
      if (version !== generation) return
      status({ phase: 'lost' })
      retry = setTimeout(() => void search(), backoff(failures++))
    })
  }
  async function accept(data: DesktopWorkspace, id: string, now: number) {
    if (
      data.kind !== 'DESKTOP' ||
      data.deploymentMode !== 'LOCAL' ||
      data.readOnly ||
      !data.serverId ||
      !data.offlineLicense
    ) {
      stop()
      return
    }
    const keys = verificationKeys.parse(JSON.parse(config))
    const { companyId, branchId, serverId, deviceId, licenseId, kind, deploymentMode } = data
    const grant = await verifyLicense(
      data.offlineLicense,
      keys,
      { companyId, branchId, deviceId, licenseId, kind, deploymentMode, installationId: id },
      now,
    )
    if (!grant?.lan) {
      stop()
      status({ phase: 'denied' })
      return
    }
    key(id)
    if (
      access?.ticket.signature === grant.lan.signature &&
      link?.socket.readyState === WebSocket.OPEN
    )
      return
    const scope = await lanDigest(companyId, branchId, serverId)
    start = performance.now()
    access = { scope, keys, ticket: grant.lan, now }
    void search()
  }
  function unpaired(id: string, forget = false) {
    if (access || link || (installation && installation !== id)) return false
    const file = join(dir, 'lan-' + z.uuid().parse(id) + '.bin')
    try {
      const prior = saved.parse(JSON.parse(secure.decryptString(readFileSync(file))))
      if (prior.scope || prior.pin || prior.ip) return false
      if (forget) unlinkSync(file)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    if (forget) {
      stop()
      profile = undefined
      installation = ''
    }
    return true
  }
  async function user(input: unknown) {
    const active = link
    if (state.phase !== 'connected' || !active?.user) throw Error('DISCONNECTED')
    const response = await active.user(input)
    if (active !== link || !response || typeof response !== 'object' || !('result' in response))
      throw Error('DISCONNECTED')
    return response.result
  }
  return {
    key,
    accept,
    stop,
    user,
    unpaired,
    manual: (ip: string) => search(ip),
    current: () => state,
  }
}
export type Workstation = ReturnType<typeof workstation>
