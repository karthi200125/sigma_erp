import { localUsers } from './users'
import { reconstruct } from './restore'
import { synchronizer } from './sync'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { signedLicense } from '@saree/api-contracts/devices'
import { authority as identity } from '@saree/db-sqlite'
import { seal, unseal, publish } from './artifacts'
import { createAuthority } from './authority'
import { renewal } from './renewal'
import type { Storage } from './storage'

const stateSchema = z.strictObject({
  credential: z.string().regex(/^[a-f0-9]{64}$/),
  completionId: z.uuid(),
  grant: signedLicense.nullable(),
  ready: z.boolean(),
  denied: z.array(z.base64().length(44)).optional(),
})

// The machine vault is bound to one database and is persisted before enrollment.
// A lost exchange response retries with exactly the same credential and completion ID.
export function machineSession(
  storage: Storage,
  key: Buffer,
  keys: Record<string, string>,
  origin: string,
  request: typeof fetch,
  bootstrap: () => string,
  lanKey?: string,
  progress?: (p: import('@saree/api-contracts/recovery').RecoveryProgress) => void,
) {
  const row = storage.db.select().from(identity).get()
  if (!row) throw Error('UNBOUND_DATABASE')
  const databaseId = row.databaseId
  const file = join(storage.root, 'machine.enc')
  const authority = createAuthority(storage, keys)
  function read() {
    const bytes = unseal(key, 'provisioning', databaseId, readFileSync(file))
    try {
      return stateSchema.parse(JSON.parse(bytes.toString()))
    } finally {
      bytes.fill(0)
    }
  }
  function encode(value: z.infer<typeof stateSchema>) {
    const data = Buffer.from(JSON.stringify(value))
    try {
      return seal(key, 'provisioning', databaseId, data)
    } finally {
      data.fill(0)
    }
  }
  if (!existsSync(file)) {
    if (row.issued || row.grantHash || existsSync(file + '.bound')) throw Error('RECOVERY_REQUIRED')
    const secret = randomBytes(32)
    try {
      publish(
        file,
        encode({
          credential: secret.toString('hex'),
          completionId: randomUUID(),
          ready: false,
          grant: null,
        }),
      )
    } finally {
      secret.fill(0)
    }
  }
  const state = read()
  // Do not silently mint another credential after an interrupted exchange.
  const marker = file + '.bound'
  const binding = Buffer.from(state.completionId)
  if (!existsSync(marker))
    publish(marker, seal(key, 'provisioning', 'session:' + databaseId, binding))
  if (!unseal(key, 'provisioning', 'session:' + databaseId, readFileSync(marker)).equals(binding))
    throw Error('RECOVERY_REQUIRED')
  function save() {
    const tmp = file + '.' + randomUUID() + '.pending'
    writeFileSync(tmp, encode(state), { flag: 'wx', flush: true, mode: 0o600 })
    renameSync(tmp, file)
  }
  const client = renewal(
    authority,
    origin,
    state.credential,
    async (grant, denied) => {
      if (denied) state.denied = denied
      state.grant = grant
      save()
    },
    request,
    lanKey,
  )
  const sync = synchronizer(authority, origin, state.credential, request, undefined, undefined, key)
  let started = false
  async function connect(verify: () => Promise<boolean>) {
    if (started) throw Error('ALREADY_STARTED')
    started = true
    if (state.ready && state.grant) {
      try {
        authority.resumeOffline(state.grant)
      } catch {
        /* An online refresh is mandatory. */
      }
    }
    let online = await client.refresh()
    if (!online && !state.ready) {
      online = await client.enroll(bootstrap())
      if (!online) online = await client.refresh()
    }
    if (!online) {
      if (!state.ready || !(await authority.current()) || !(await verify())) return false
    } else {
      if (
        client.needsRestore() &&
        !(await reconstruct(authority, key, origin, state.credential, request, undefined, progress))
      )
        return false
      if (
        !(await client.complete(state.completionId, verify)) &&
        !(await client.complete(state.completionId, verify))
      )
        return false
      state.ready = true
      save()
    }
    sync.start()
    client.start(online ? 900000 : 30000)
    return true
  }
  const users = localUsers(
    authority,
    key,
    join(storage.root, 'users.enc'),
    databaseId,
    origin,
    state.credential,
    request,
    (peer) => !!state.denied?.includes(peer),
    () => {
      try {
        const s = sync.status()
        return s.busy
          ? 'Syncing'
          : s.issue
            ? 'Sync needs attention'
            : s.pending || s.files
              ? 'Sync pending'
              : !s.online
                ? 'Sync unavailable'
                : s.success
                  ? 'Cloud synced'
                  : 'Not synced'
      } catch {
        return 'Sync unavailable'
      }
    },
  )
  const checkUsers = setInterval(() => void users.recheck(), 60000)
  checkUsers.unref()
  return {
    authority,
    users,
    denied: (peer: string) => !!state.denied?.includes(peer),
    connect,
    stop() {
      sync.stop()
      client.stop()
      clearInterval(checkUsers)
      key.fill(0)
    },
  }
}
