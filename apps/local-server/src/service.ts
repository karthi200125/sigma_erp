import { serve } from '@hono/node-server'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createLocalApp } from './app'
import { developmentStorage } from './config'
import { offlineBinding } from '@saree/api-contracts/devices'
import { provision } from './provision'

// This entry is bundled only for disposable service tests. Do not ship the
// development driver in the customer installer.
declare const __ISOLATED_SERVICE__: boolean
declare const __CIPHER_CI__: boolean
function start() {
  if (
    typeof __ISOLATED_SERVICE__ === 'undefined' ||
    !__ISOLATED_SERVICE__ ||
    process.env.SIGMA_SERVICE_TEST !== 'SigmaERPIsolatedCI' ||
    !process.env.ProgramData
  )
    throw Error()
  const root = join(process.env.ProgramData, 'SigmaERPIsolatedCI')
  const witness = join(root, 'test-restart-id')
  const storage =
    typeof __CIPHER_CI__ !== 'undefined' && __CIPHER_CI__
      ? provision(
          join(root, 'encrypted'),
          offlineBinding.parse(JSON.parse(readFileSync(join(root, 'ci-binding.json'), 'utf8'))),
          'isolated',
        )
      : developmentStorage({
          LOCAL_MODE: 'development',
          LOCAL_DEPLOYMENT_MODE: 'LOCAL',
          LOCAL_DEVICE_KIND: 'SERVER',
          PORT: 3198,
          DATA_DIR: root,
        })
  if (!storage) throw Error()
  // Only the service account can open the CI database. Verify continuity
  // here instead of granting the runner access to the protected subdirectory.
  const sqlite = storage.db.$client
  if (!existsSync(witness)) {
    const id = randomUUID()
    sqlite.exec('CREATE TABLE ci_restart_probe (id TEXT PRIMARY KEY)')
    sqlite.prepare('INSERT INTO ci_restart_probe VALUES (?)').run(id)
    writeFileSync(witness, id, { flag: 'wx', flush: true })
  }
  if (
    !sqlite.prepare('SELECT 1 FROM ci_restart_probe WHERE id=?').get(readFileSync(witness, 'utf8'))
  )
    throw Error()
  const app = createLocalApp({ storage, tokenHash: process.env.LOCAL_API_TOKEN_SHA256 })
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 3198 }, () =>
    console.log('SIGMA_LISTENING'),
  )
  const stop = () => server.close()
  server.once('error', () => {
    storage.close()
    process.exitCode = 1
    process.stdin.destroy()
  })
  server.once('close', () => {
    storage.close()
    process.stdin.destroy()
  })
  process.stdin.once('end', stop)
  process.stdin.resume()
}
try {
  start()
} catch {
  console.error(JSON.stringify({ event: 'service.start.failed' }))
  process.exitCode = 1
}
