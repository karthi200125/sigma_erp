import { lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { Registered } from './offline'
import { preflight } from './preflight'

// Before provisioning, only Electron runtime state and our sealed registration
// are expected here. Unknown application storage needs human review.
const directories = new Set([
  'blob_storage',
  'Cache',
  'Code Cache',
  'DawnGraphiteCache',
  'DawnWebGPUCache',
  'GPUCache',
  'Local Storage',
  'Network',
  'Session Storage',
  'Shared Dictionary',
  'Crashpad',
  'Dictionaries',
  'ShaderCache',
  'GrShaderCache',
])
const files = new Set([
  'DevToolsActivePort',
  'DIPS',
  'DIPS-wal',
  'DIPS-shm',
  'SharedStorage',
  'SharedStorage-wal',
  'SharedStorage-shm',
  'Local State',
  'Preferences',
  'appearance-v1.json',
  'appearance-v1.json.tmp',
  'lockfile',
  'offline-checkpoint.bin',
  'offline-grant.bin',
  'activation-v1.bin',
  'installation-v1.bin',
])
async function runtimeStorageOnly(dir: string): Promise<boolean> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (
      entry.isSymbolicLink() ||
      /(?:[.](?:sqlite3?|sqlcipher|db|enc|key|vault|bak)(?:-|$)|outbox|pending-sync|database[.]anchor|workspace|protected|recovery)/i.test(
        entry.name,
      )
    )
      return false
    if (entry.isDirectory() && !(await runtimeStorageOnly(join(dir, entry.name)))) return false
  }
  return true
}
export async function profileClear(directory: string, installationId: string) {
  const root = await lstat(directory)
  if (!root.isDirectory() || root.isSymbolicLink()) return false
  const names = await readdir(directory, { withFileTypes: true })
  for (const entry of names) {
    if (entry.isSymbolicLink()) return false
    if (entry.isDirectory() && directories.has(entry.name)) {
      if (!(await runtimeStorageOnly(join(directory, entry.name)))) return false
      continue
    }
    if (
      entry.isFile() &&
      (files.has(entry.name) || entry.name === 'lan-' + installationId + '.bin')
    )
      continue
    return false
  }
  return true
}

export function incomplete(reg: Registered) {
  const s = reg.setup
  if (!s) return !reg.continued
  if (s.recovery || s.mode !== 'server') return false
  return (
    s.status === 'failed' &&
    ((s.issue === 'protected' && s.step === 'storage') || s.step === 'check')
  )
}

export async function clearForChange(dir: string, installationId: string) {
  if ((await preflight()) || !process.env.ProgramData || process.env.DATA_DIR) return false
  for (const suffix of ['SigmaERPIsolatedCI', 'SigmaERPIsolatedCI-Encrypted']) {
    try {
      await lstat(join(process.env.ProgramData, suffix))
      return false
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return profileClear(dir, installationId)
}
