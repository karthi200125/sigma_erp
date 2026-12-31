import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, linkSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { offlineBinding, type OfflineBinding } from '@saree/api-contracts/devices'
import { authority } from '@saree/db-sqlite'
import { cipherProvider, nativeRoot, derive } from './cipher'
import { publish, seal, unseal } from './artifacts'
import { openStorage, prepareRoot } from './storage'

export type Protector = (operation: 'open' | 'seal', input: Buffer) => Buffer
const machine: Protector = (op, input) => {
  const frame = Buffer.alloc(4 + input.length)
  frame.writeUInt32LE(input.length)
  input.copy(frame, 4)
  try {
    const result = spawnSync(join(nativeRoot, 'Vault.exe'), [op], {
      input: frame,
      env: {
        SystemRoot: process.env.SystemRoot,
        SystemDrive: process.env.SystemRoot?.slice(0, 2),
        ProgramData: process.env.ProgramData,
        ALLUSERSPROFILE: process.env.ProgramData,
      },
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 4096,
    })
    if (result.error)
      throw Error(
        'code' in result.error && result.error.code === 'ETIMEDOUT'
          ? 'VAULT_TIMEOUT'
          : 'VAULT_START',
      )
    if (result.status !== 0 || !result.stdout?.length) {
      result.stdout?.fill(0)
      const status = result.status ?? 1
      const stage = status >>> 16
      if (stage >= 10 && stage <= 16) throw Error('VAULT_IO_' + stage + '_' + (status & 65535))
      const reasons: Record<number, string> = {
        2: 'VAULT_FRAME',
        5: 'VAULT_ACCOUNT',
        6: 'VAULT_ACL',
        7: 'VAULT_DPAPI',
        17: 'VAULT_ROOT',
        9: 'VAULT_EOF',
      }
      throw Error(reasons[status] ?? 'VAULT_EXIT_' + (status >>> 0))
    }
    return result.stdout
  } finally {
    frame.fill(0)
  }
}
// A future cloud reconstruction uses a separate new store. Never rekey this one.
export function withMaster<T>(
  root: string,
  identity: OfflineBinding,
  protect: Protector,
  work: (key: Buffer) => T,
): T {
  const binding = offlineBinding.parse(identity)
  if (binding.kind !== 'SERVER' || binding.deploymentMode !== 'LOCAL') throw Error('NOT_AUTHORITY')
  const scope = createHash('sha256').update(JSON.stringify(binding)).digest()
  const path = join(root, 'master.dpapi')
  // A crash can leave either the flushed encrypted temporary file or two
  // links to it. Only a single authenticated, matching candidate can resume.
  const files = readdirSync(root)
  const pending = files.filter((name) => /^master\.dpapi\.[\da-f-]{36}\.pending$/.test(name))
  if (pending.length === 1 && files.length === (existsSync(path) ? 2 : 1)) {
    const temp = join(root, pending[0]!)
    const stat = lstatSync(temp, { bigint: true })
    if (!stat.isFile() || stat.size > 4096n || !stat.ino) throw Error('KEY_ACCESS')
    const candidate = protect('open', readFileSync(temp))
    try {
      if (candidate.length !== 64 || !timingSafeEqual(scope, candidate.subarray(0, 32)))
        throw Error('KEY_BINDING')
      if (!existsSync(path)) linkSync(temp, path)
      const active = lstatSync(path, { bigint: true })
      if (!active.isFile() || active.ino !== stat.ino || active.nlink !== 2n)
        throw Error('KEY_ACCESS')
      unlinkSync(temp)
    } finally {
      candidate.fill(0)
    }
  }
  if (!existsSync(path)) {
    if (readdirSync(root).length) throw Error('RECOVERY_REQUIRED')
    const plain = Buffer.alloc(64)
    try {
      scope.copy(plain)
      const key = randomBytes(32)
      key.copy(plain, 32)
      key.fill(0)
      const sealed = protect('seal', plain)
      if (!sealed.length || sealed.includes(plain.subarray(32))) throw Error('KEY_PROTECTION')
      publish(path, sealed)
    } finally {
      plain.fill(0)
    }
  }
  const info = lstatSync(path)
  if (!info.isFile() || info.nlink !== 1 || info.size > 4096) throw Error('KEY_ACCESS')
  const plain = protect('open', readFileSync(path))
  try {
    if (plain.length !== 64 || !timingSafeEqual(scope, plain.subarray(0, 32)))
      throw Error('KEY_BINDING')
    return work(plain.subarray(32))
  } finally {
    plain.fill(0)
  }
}
export function provision(root: string, binding: OfflineBinding, mode: 'customer' | 'isolated') {
  if (
    mode !== 'isolated' ||
    process.platform !== 'win32' ||
    process.env.SIGMA_SERVICE_TEST !== 'SigmaERPIsolatedCI' ||
    !process.env.ProgramData
  )
    throw Error('RECOVERY_REQUIRED')
  if (root !== join(process.env.ProgramData, 'SigmaERPIsolatedCI-Encrypted') || !existsSync(root))
    throw Error('KEY_ACCESS')
  const anchor = join(process.env.ProgramData, 'SigmaERPIsolatedCI', 'database.anchor')
  return provisionEncrypted(root, binding, anchor, machine)
}

// Both trusted hosts use the same encrypted store, marker and recovery checks.
export function provisionEncrypted(
  root: string,
  binding: OfflineBinding,
  anchor: string,
  protect: Protector,
) {
  const dir = prepareRoot(root)
  if (
    existsSync(anchor) &&
    ['master.dpapi', 'branch.sqlite', 'provisioned'].some((name) => !existsSync(join(dir, name)))
  )
    throw Error('RECOVERY_REQUIRED')
  return withMaster(dir, binding, protect, (key) => {
    const provider = cipherProvider(key)
    try {
      const marker = join(dir, 'provisioned')
      const database = join(dir, 'branch.sqlite')
      if (existsSync(marker) && !existsSync(database)) throw Error('RECOVERY_REQUIRED')
      const storage = openStorage(dir, binding, provider)
      try {
        const id = storage.db.select().from(authority).get()?.databaseId
        if (!id) throw Error('UNBOUND_DATABASE')
        if (!existsSync(marker))
          publish(marker, seal(key, 'provisioning', binding.deviceId, Buffer.from(id)))
        if (unseal(key, 'provisioning', binding.deviceId, readFileSync(marker)).toString() !== id)
          throw Error('RECOVERY_REQUIRED')
        if (!existsSync(anchor))
          publish(anchor, seal(key, 'provisioning', 'machine:' + binding.deviceId, Buffer.from(id)))
        if (
          unseal(
            key,
            'provisioning',
            'machine:' + binding.deviceId,
            readFileSync(anchor),
          ).toString() !== id
        )
          throw Error('RECOVERY_REQUIRED')
        return {
          ...storage,
          machineKey: () =>
            withMaster(dir, binding, protect, (master) => derive(master, 'machine')),
          bootstrap() {
            const bytes = protect(
              'open',
              readFileSync(join(dir + '-Enrollment', 'bootstrap.dpapi')),
            )
            try {
              if (bytes.length !== 64 || !/^[a-f0-9]{64}$/.test(bytes.toString()))
                throw Error('KEY_ACCESS')
              return bytes.toString()
            } finally {
              bytes.fill(0)
            }
          },
          close() {
            storage.close()
            provider.destroy()
          },
        }
      } catch (error) {
        storage.close()
        throw error
      }
    } catch (error) {
      provider.destroy()
      throw error
    }
  })
}
