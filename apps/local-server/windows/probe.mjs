import { throws } from 'node:assert/strict'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { resolve } from 'node:path'
import Database from 'better-sqlite3'
const addon = createRequire(import.meta.url)(
  resolve('.turbo/sqlcipher/native/sigma_sqlcipher.node'),
)
if (addon.sigmaKeyABI !== 1) throw Error('Unqualified driver')
throws(() => new Database(':memory:', { nativeBinding: addon }), /SQLCIPHER_KEY_REQUIRED/)
const key = randomBytes(32)
const nativeBinding = {
  ...addon,
  Database: class extends addon.Database {
    constructor(...args) {
      super(...args, key)
    }
  },
}
const db = new Database(':memory:', { nativeBinding })
key.fill(0)
try {
  db.exec('CREATE TABLE test (id INTEGER)')
  const values = [
    'cipher_version',
    'cipher_status',
    'cipher_provider',
    'cipher_provider_version',
    'cipher',
    'cipher_use_hmac',
    'cipher_page_size',
  ].map((name) => db.pragma(name, { simple: true }))
  console.log('::notice::SQLCipher ' + values.join(' / '))
  if (
    values[0] !== '4.22.0 community' ||
    String(values[1]) !== '1' ||
    !String(values[3]).startsWith('OpenSSL 3.5.10 ')
  )
    throw Error('Provider check failed')
} finally {
  db.close()
}
