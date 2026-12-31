import { createServer } from 'node:net'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { join } from 'node:path'
import { existsSync, readdirSync, lstatSync } from 'node:fs'
import { offlineBinding } from '@saree/api-contracts/devices'
import { serverEnrollments as enroll, digest } from '@saree/db-postgres'
import { eq, isNull } from 'drizzle-orm'
import { resolve } from '../src/devices/activation.ts'
import { ready } from '../src/devices/setup.ts'
import { previousServer } from '../src/restore.ts'
import { provisionEncrypted } from '../../local-server/src/provision.ts'
import { prepareRoot, integrity } from '../../local-server/src/storage.ts'
import { machineSession } from '../../local-server/src/machine.ts'
import { createLocalApp } from '../../local-server/src/app.ts'
import { secret, protect } from './profile.mjs'
const { serve } = createRequire(new URL('../../local-server/package.json', import.meta.url))(
  '@hono/node-server',
)
const internal = 'https://lab.invalid'
export async function host(profile, cloud, log, interruptOnce = false) {
  const { root, config } = profile
  const { db } = cloud
  const nonce = secret(),
    capability = secret(),
    token = secret()
  const dir = join(root, 'encrypted'),
    anchor = join(root, 'database.anchor')
  let deviceSecret,
    binding,
    storage,
    session,
    listener,
    address,
    busy = false,
    connected = false
  function shutdown() {
    listener?.close()
    listener?.closeAllConnections()
    session?.stop()
    storage?.close()
    session = listener = storage = address = undefined
    connected = false
  }
  async function verify() {
    const { companyId, branchId, deviceId: serverId } = binding
    const r = await fetch(address + '/api/v1/local/authority', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ companyId, branchId, serverId }),
    })
    return r.ok && (await r.json()).status === 'available'
  }
  async function valid(tx, b, credential) {
    const w = await resolve(tx, credential, true, { ...b, offlineVersion: 1 }, config.signing)
    return (
      !!w?.offlineLicense &&
      !w.readOnly &&
      w.serverId === b.deviceId &&
      w.kind === 'SERVER' &&
      w.deploymentMode === 'LOCAL' &&
      w.branchId === b.branchId &&
      w.licenseId === b.licenseId &&
      !(await previousServer(tx, b))
    )
  }
  async function perform({ binding: input, step, credential }) {
    const b = offlineBinding.parse(input)
    if (b.kind !== 'SERVER' || b.deploymentMode !== 'LOCAL' || !/^[a-f0-9]{64}$/.test(credential))
      return 'restricted'
    if (binding && JSON.stringify(binding) !== JSON.stringify(b)) return 'existing'
    if (!(await db.transaction((tx) => valid(tx, b, credential)))) {
      shutdown()
      return 'restricted'
    }
    if (step === 'check') {
      const [row] = await db.select().from(enroll).where(eq(enroll.deviceId, b.deviceId))
      if (
        (row || existsSync(anchor)) &&
        (!existsSync(anchor) ||
          !['master.dpapi', 'provisioned', 'branch.sqlite'].every((n) => existsSync(join(dir, n))))
      )
        return 'existing'
      if (existsSync(anchor) && (!lstatSync(anchor).isFile() || lstatSync(anchor).nlink !== 1))
        return 'existing'
      if (existsSync(dir)) {
        prepareRoot(dir)
        if (readdirSync(dir, { withFileTypes: true }).some((d) => d.isSymbolicLink()))
          return 'existing'
      }
      binding = b
      deviceSecret = credential
      return 'ok'
    }
    if (!binding) return 'restricted'
    if (step === 'storage') {
      storage ??= provisionEncrypted(dir, b, anchor, protect)
    } else if (!storage) return 'interrupted'
    else if (step === 'database') {
      const sql = storage.db.$client
      integrity(sql)
      if (String(sql.pragma('cipher_status', { simple: true })) !== '1') return 'failed'
      log('SQLCipher verified. Integrity and migrations OK')
      if (interruptOnce) {
        interruptOnce = false
        return 'interrupted'
      }
    } else if (step === 'service' && !session) {
      const bootstrap = secret()
      await db.transaction(async (tx) => {
        if (!(await valid(tx, b, credential))) throw Error()
        const reservation = {
          enrollmentHash: await digest('enroll:' + bootstrap),
          expiresAt: new Date(Date.now() + 600000),
        }
        await tx
          .insert(enroll)
          .values({ ...reservation, deviceId: b.deviceId })
          .onConflictDoUpdate({
            target: enroll.deviceId,
            set: reservation,
            setWhere: isNull(enroll.credentialHash),
          })
      })
      // Direct in-process Hono transport. Service credentials never go to an external origin.
      const send = (url, init) => cloud.send(url, init)
      session = machineSession(
        storage,
        storage.machineKey(),
        config.keys,
        internal,
        send,
        () => bootstrap,
      )
      const api = createLocalApp({
        storage,
        authority: session.authority,
        tokenHash: createHash('sha256').update(token).digest('hex'),
      })
      listener = serve({ fetch: api.fetch, hostname: '127.0.0.1', port: 0 })
      await once(listener, 'listening')
      address = 'http://127.0.0.1:' + listener.address().port
    } else if (!session) return 'interrupted'
    else if (step === 'authorize') {
      if (!connected) connected = await session.connect(verify)
      if (!connected || !(await session.authority.current())) return 'restricted'
    } else if (step === 'connect') {
      if (!connected || !(await verify())) return 'restricted'
    } else if (step === 'report') {
      if (!connected || !(await verify()) || !(await ready(db, b))) return 'restricted'
      log('READY ' + address + '/api/v1/ready')
    } else if (step !== 'service') return 'restricted'
    return 'ok'
  }
  const pipe = createServer((socket) => {
    let body = ''
    socket.on('error', () => {})
    socket.setTimeout(90000, () => socket.destroy())
    socket.on('data', async (chunk) => {
      body += chunk
      if (body.length > 16384) return socket.destroy()
      if (!body.endsWith('\n')) return
      socket.pause()
      let input
      try {
        input = JSON.parse(body)
      } catch {
        return socket.destroy()
      }
      if (input?.capability !== capability) {
        log('Setup connection rejected')
        return socket.end('restricted')
      }
      if (input.step === 'user') {
        try {
          if (!busy && connected && session && (await verify()))
            return socket.end(JSON.stringify(await session.users.self(input.body)))
        } catch {}
        return socket.end(JSON.stringify({ state: 'unavailable' }))
      }
      if (busy) return socket.end('interrupted')
      busy = true
      let result = 'failed'
      try {
        if (
          ['check', 'storage', 'database', 'service', 'authorize', 'connect', 'report'].includes(
            input.step,
          )
        ) {
          if (socket.destroyed) return
          log('Checking ' + input.step)
          result = await perform(input)
        }
      } catch (e) {
        if (
          [
            'KEY_BINDING',
            'RECOVERY_REQUIRED',
            'KEY_ACCESS',
            'UNSAFE_PATH',
            'UNBOUND_DATABASE',
          ].includes(e.message)
        )
          result = 'existing'
        if (
          [
            'KEY_BINDING',
            'RECOVERY_REQUIRED',
            'KEY_ACCESS',
            'UNSAFE_PATH',
            'UNBOUND_DATABASE',
            'CIPHER_OPEN_FAILED',
            'CIPHER_POLICY',
            'DPAPI',
            'INTEGRITY',
            'LOW_DISK',
            'CIPHER_BINARY',
            'CIPHER_ABI',
          ].includes(e.message)
        )
          log(e.message)
      } finally {
        if (result !== 'ok') {
          log('Stopped ' + result)
          shutdown()
        }
        busy = false
        socket.end(result)
      }
    })
  }).listen('\\\\.\\pipe\\sigma-lab-' + nonce)
  await once(pipe, 'listening')
  log('Private setup connection listening')
  cloud.onChange = async () => {
    if (!session || !binding) return
    if (!(await db.transaction((tx) => valid(tx, binding, deviceSecret)).catch(() => false))) {
      session?.authority.deny()
      if (!busy) shutdown()
      log('Authorization withdrawn')
    } else void session.users.recheck()
  }
  return {
    nonce,
    capability,
    async check() {
      return connected && (await verify())
    },
    async stop() {
      pipe.close()
      while (busy) await new Promise((r) => setTimeout(r, 50))
      shutdown()
    },
  }
}
