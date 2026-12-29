import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { offlineBinding, type OfflineBinding } from '@saree/api-contracts/devices'
import { cipherProvider, nativeRoot } from './cipher'
import { publish } from './artifacts'
import { openStorage, prepareRoot } from './storage'

export type Protector = (operation: 'open' | 'seal', input: Buffer) => Buffer
const machine: Protector = (op, input) => {
  const result = spawnSync(join(nativeRoot, 'Vault.exe'), [op], {
    input,
    windowsHide: true,
    timeout: 15000,
    maxBuffer: 4096,
  })
  if (result.error || result.status !== 0 || !result.stdout?.length) throw Error('KEY_ACCESS')
  return result.stdout
}
// The future independent envelope will wrap this same master, without
// rekeying the database. Never attempt key replacement on recovery.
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
  if (
    root !== join(process.env.ProgramData, 'SigmaERPIsolatedCI', 'encrypted') ||
    !existsSync(root)
  )
    throw Error('KEY_ACCESS')
  const dir = prepareRoot(root)
  return withMaster(dir, binding, machine, (key) => {
    const provider = cipherProvider(key)
    try {
      const marker = join(dir, 'provisioned')
      const database = join(dir, 'branch.sqlite')
      if (existsSync(marker) && !existsSync(database)) throw Error('RECOVERY_REQUIRED')
      const storage = openStorage(dir, binding, provider)
      try {
        if (!existsSync(marker)) publish(marker, Buffer.from('v1'))
        return {
          ...storage,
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
