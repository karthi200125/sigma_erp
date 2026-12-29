import { createHash, hkdfSync } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, basename } from 'node:path'
import Database from 'better-sqlite3'

export const nativeRoot =
  basename(import.meta.dirname) === 'dist'
    ? import.meta.dirname
    : join(import.meta.dirname, '../../../.turbo/sqlcipher/native')

type Driver = { sigmaKeyABI: number; Database: new (...args: unknown[]) => object }
function load(dir: string) {
  if (
    process.platform !== 'win32' ||
    process.arch !== 'x64' ||
    process.versions.node !== '24.14.0' ||
    process.versions.modules !== '137'
  )
    throw Error('CIPHER_ABI')
  const file = join(dir, 'sigma_sqlcipher.node')
  const expected = readFileSync(join(dir, 'sigma_sqlcipher.sha256'), 'ascii').trim()
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== expected)
    throw Error('CIPHER_BINARY')
  const addon = createRequire(import.meta.url)(file) as Driver
  if (addon.sigmaKeyABI !== 1) throw Error('CIPHER_REQUIRED')
  return addon
}

export function derive(
  master: Buffer,
  purpose: 'database' | 'document' | 'attachment' | 'backup' | 'provisioning' | 'machine',
  salt: Buffer = Buffer.alloc(0),
) {
  if (!Buffer.isBuffer(master) || master.length !== 32) throw Error('KEY_REQUIRED')
  return Buffer.from(hkdfSync('sha256', master, salt, 'sigma.local.v1.' + purpose, 32))
}

// A private copy of the stock JS wrapper passes one extra Buffer to the
// keyed native constructor. No SQL text ever contains the key.
export function cipherProvider(master: Buffer, dir = nativeRoot) {
  const addon = load(dir)
  const secret = derive(master, 'database')
  let destroyed = false
  function open(file: string, readonly = false) {
    if (destroyed) throw Error('KEY_CLOSED')
    const key = Buffer.from(secret)
    let db: Database.Database | undefined
    try {
      const nativeBinding = {
        ...addon,
        Database: class extends addon.Database {
          constructor(...args: unknown[]) {
            super(...args, key)
          }
        },
      }
      // better-sqlite3 supports addon objects at runtime. Its type declarations list only paths.
      db = new Database(file, {
        nativeBinding: nativeBinding as unknown as string,
        readonly,
        fileMustExist: readonly,
        timeout: 3000,
      })
      key.fill(0)
      const setting = (name: string) => String(db!.pragma(name, { simple: true }))
      if (
        setting('cipher_version') !== '4.22.0 community' ||
        setting('cipher_status') !== '1' ||
        setting('cipher_provider') !== 'openssl' ||
        !setting('cipher_provider_version').startsWith('OpenSSL 3.5.10 ') ||
        setting('cipher').toUpperCase() !== 'AES-256-CBC' ||
        setting('cipher_use_hmac') !== '1' ||
        !db.prepare("SELECT sqlite_compileoption_used('TEMP_STORE=3')").pluck().get()
      )
        throw Error('CIPHER_POLICY')
      db.pragma('temp_store=MEMORY')
      db.prepare('SELECT count(*) FROM sqlite_schema').get()
      return db
    } catch {
      db?.close()
      throw Error('CIPHER_OPEN_FAILED')
    } finally {
      key.fill(0)
    }
  }
  return {
    open,
    destroy() {
      destroyed = true
      secret.fill(0)
    },
  }
}
export type CipherProvider = ReturnType<typeof cipherProvider>
