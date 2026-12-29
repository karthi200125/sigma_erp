import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  lstatSync,
  statfsSync,
  realpathSync,
  copyFileSync,
  constants,
  openSync,
  closeSync,
  fsyncSync,
} from 'node:fs'
import type { CipherProvider } from './cipher'
import { basename, join, resolve, parse, sep } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import * as schema from '@saree/db-sqlite'
import { offlineBinding, type OfflineBinding } from '@saree/api-contracts/devices'
import { execFileSync } from 'node:child_process'

declare const __ISOLATED_SERVICE__: boolean
const native =
  typeof __ISOLATED_SERVICE__ !== 'undefined' && __ISOLATED_SERVICE__
    ? { nativeBinding: join(import.meta.dirname, 'better_sqlite3.node') }
    : {}
const migrationsFolder = join(
  import.meta.dirname,
  basename(import.meta.dirname) === 'dist'
    ? 'migrations'
    : '../../../packages/db-sqlite/migrations',
)
type Native = Database.Database
export function checkSpace(dir: string, required: number) {
  const { bavail, bsize } = statfsSync(dir)
  if (bavail * bsize < required) throw new Error('LOW_DISK')
}
export function integrity(sqlite: Native) {
  if (
    sqlite.pragma('integrity_check', { simple: true }) !== 'ok' ||
    sqlite.prepare('PRAGMA foreign_key_check').get()
  )
    throw new Error('INTEGRITY')
}
const checkedDrives = new Set<string>()
export function prepareRoot(input: string) {
  const root = resolve(input)
  if (
    !input.trim() ||
    root === parse(root).root ||
    root.startsWith('\\\\') ||
    root.startsWith('//')
  )
    throw new Error('LOCAL_DISK_REQUIRED')
  if (process.platform === 'win32') {
    const drive = parse(root).root
    if (!/^[A-Za-z]:[\\/]$/.test(drive)) throw new Error('LOCAL_DISK_REQUIRED')
    if (!checkedDrives.has(drive)) {
      const kind = execFileSync(
        join(
          process.env.SystemRoot ?? 'C:/Windows',
          'System32/WindowsPowerShell/v1.0/powershell.exe',
        ),
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "[System.IO.DriveInfo]::new('" + drive + "').DriveType.ToString()",
        ],
        { encoding: 'utf8', windowsHide: true },
      ).trim()
      if (kind !== 'Fixed') throw new Error('LOCAL_DISK_REQUIRED')
      checkedDrives.add(drive)
    }
  }
  // Windows temp paths may use 8.3 aliases. Check each component before
  // creating descendants instead of comparing short names to expanded paths.
  const volume = parse(root).root
  let current = volume
  for (const component of root.slice(volume.length).split(sep)) {
    if (!component) continue
    current = join(current, component)
    if (!lstatSync(current, { throwIfNoEntry: false })) mkdirSync(current, { mode: 0o700 })
    const info = lstatSync(current)
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('UNSAFE_PATH')
  }
  const canonical = realpathSync.native(root)
  if (parse(canonical).root.toLowerCase() !== volume.toLowerCase()) throw new Error('UNSAFE_PATH')
  return canonical
}
function paths(input: string) {
  const root = prepareRoot(input)
  for (const part of [
    'files',
    'files/images',
    'files/documents',
    'config',
    'logs',
    'snapshots',
    'sync',
    'recovery',
  ]) {
    const path = join(root, part)
    if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error('UNSAFE_PATH')
    mkdirSync(path, { recursive: true, mode: 0o700 })
  }
  const file = join(root, 'branch.sqlite')
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const path = file + suffix
    if (existsSync(path)) {
      const info = lstatSync(path)
      if (!info.isFile() || info.nlink !== 1 || !existsSync(file) || (!suffix && !info.size))
        throw new Error('UNSAFE_DATABASE')
    }
  }
  return { root, file, files: join(root, 'files') }
}
function snapshot(sqlite: Native, root: string, cipher?: CipherProvider) {
  if (sqlite.inTransaction) throw new Error('TRANSACTION_ACTIVE')
  const folder = join(root, 'snapshots')
  checkSpace(
    folder,
    Number(sqlite.pragma('page_count', { simple: true })) *
      Number(sqlite.pragma('page_size', { simple: true })) +
      1048576,
  )
  const file = join(folder, randomUUID() + '.sqlite')
  if (existsSync(file)) throw new Error('SNAPSHOT_EXISTS')
  if (cipher) {
    // The service owns the exclusive connection. No JS or other writer can
    // intervene between the synchronous checkpoint and ciphertext copy.
    if (
      sqlite.pragma('locking_mode', { simple: true }) !== 'exclusive' ||
      sqlite.pragma('wal_checkpoint(TRUNCATE)', { simple: true }) !== 0
    )
      throw Error('CHECKPOINT_BUSY')
    copyFileSync(join(root, 'branch.sqlite'), file, constants.COPYFILE_EXCL)
    const fd = openSync(file, 'r+')
    try {
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  } else sqlite.prepare('VACUUM INTO ?').run(file)
  const copy = cipher
    ? cipher.open(file, true)
    : new Database(file, { ...native, readonly: true, fileMustExist: true })
  try {
    if (cipher) {
      const errors = copy.pragma('cipher_integrity_check')
      if (!Array.isArray(errors) || errors.length) throw Error('CIPHER_INTEGRITY')
    }
    integrity(copy)
    const checkpoint = copy.prepare("SELECT 1 FROM sqlite_master WHERE name='local_outbox'").get()
      ? copy
          .prepare(
            'SELECT database_id AS databaseId,coalesce((SELECT max(sequence) FROM local_outbox),0) AS sequence FROM local_authority',
          )
          .get()
      : undefined
    return { file, checkpoint }
  } finally {
    copy.close()
  }
}

export function openStorage(input: string, binding?: OfflineBinding, cipher?: CipherProvider) {
  if (cipher && !binding) throw Error('NOT_AUTHORITY')
  if (binding) {
    offlineBinding.parse(binding)
    if (binding.kind !== 'SERVER' || binding.deploymentMode !== 'LOCAL')
      throw new Error('NOT_AUTHORITY')
  }
  const { root, file, files } = paths(input)
  checkSpace(root, 1048576)
  const existing = existsSync(file)
  const sqlite = cipher ? cipher.open(file) : new Database(file, { ...native, timeout: 3000 })
  try {
    sqlite.pragma('busy_timeout = 3000')
    sqlite.pragma('locking_mode = EXCLUSIVE')
    sqlite.pragma('foreign_keys = ON')
    sqlite.pragma('recursive_triggers = ON')
    sqlite.pragma('synchronous = FULL')
    if (existing) integrity(sqlite)
    const migrations = readMigrationFiles({ migrationsFolder })
    if (existing) {
      const history = sqlite
        .prepare('SELECT hash,created_at FROM __drizzle_migrations ORDER BY created_at')
        .all() as { hash: string; created_at: number }[]
      if (
        !history.length ||
        history.some(
          (r, i) => r.hash !== migrations[i]?.hash || r.created_at !== migrations[i]?.folderMillis,
        )
      )
        throw new Error('UNKNOWN_DATABASE')
      if (history.length < migrations.length) {
        if (binding) throw new Error('RESTORE_REVIEW_REQUIRED')
        snapshot(sqlite, root)
      }
    }
    if (sqlite.pragma('journal_mode = WAL', { simple: true }) !== 'wal')
      throw new Error('WAL_REQUIRED')
    const db = drizzle(sqlite, { schema })
    if (existing && cipher && binding) {
      const prior = db.select().from(schema.authority).get()
      if (
        !prior ||
        prior.companyId !== binding?.companyId ||
        prior.branchId !== binding.branchId ||
        prior.serverId !== binding.deviceId ||
        prior.installationId !== binding.installationId ||
        prior.licenseId !== binding.licenseId
      )
        throw Error('BINDING_MISMATCH')
    }
    migrate(db, { migrationsFolder })
    sqlite
      .transaction(() => {
        const row = db.select().from(schema.authority).get()
        if (row) {
          if (
            !binding ||
            row.companyId !== binding.companyId ||
            row.branchId !== binding.branchId ||
            row.serverId !== binding.deviceId ||
            row.installationId !== binding.installationId ||
            row.licenseId !== binding.licenseId
          )
            throw new Error('BINDING_MISMATCH')
        } else if (binding) {
          if (existing) throw new Error('UNBOUND_DATABASE')
          db.insert(schema.authority)
            .values({
              singleton: 1,
              databaseId: randomUUID(),
              companyId: binding.companyId,
              branchId: binding.branchId,
              serverId: binding.deviceId,
              licenseId: binding.licenseId,
              installationId: binding.installationId,
            })
            .run()
        }
      })
      .immediate()
    integrity(sqlite)
    return {
      db,
      files,
      root,
      snapshot: () => snapshot(sqlite, root, cipher),
      close: () => {
        if (sqlite.open) sqlite.close()
      },
    }
  } catch (error) {
    sqlite.close()
    throw error
  }
}
export type Storage = ReturnType<typeof openStorage>
