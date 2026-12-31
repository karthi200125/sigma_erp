import { serve } from '@hono/node-server'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { createLocalApp } from './app'
import { developmentStorage } from './config'
import { manifest, transport } from './controlled'
import { lanIdentity, publishLan, listenLan } from './lan'
import { machineSession } from './machine'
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
  const config =
    typeof __CIPHER_CI__ !== 'undefined' && __CIPHER_CI__
      ? manifest.parse(
          JSON.parse(readFileSync(join(import.meta.dirname, 'ci-binding.json'), 'utf8')),
        )
      : undefined
  if (config && existsSync(witness) && !existsSync(join(root + '-Encrypted', 'branch.sqlite')))
    throw Error('RECOVERY_REQUIRED')
  const encrypted = config ? provision(root + '-Encrypted', config.binding, 'isolated') : undefined
  const storage = config
    ? encrypted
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
  const tls =
    encrypted && config
      ? lanIdentity(encrypted.root, encrypted.machineKey(), config.binding.deviceId)
      : undefined
  let stopLan: (() => void) | undefined
  function connect() {
    if (!config || !encrypted) return
    const { origin, send } = transport(config)
    return machineSession(
      encrypted,
      encrypted.machineKey(),
      config.keys,
      origin,
      send,
      encrypted.bootstrap,
      tls?.fingerprint,
      (progress) => {
        console.log('SIGMA_RESTORE ' + JSON.stringify(progress))
      },
    )
  }
  const session = connect()
  let serving = !session
  const app = createLocalApp({
    storage,
    ...(session ? { authority: session.authority } : {}),
    tokenHash: process.env.LOCAL_API_TOKEN_SHA256,
  })
  const server = serve(
    {
      fetch: (req: Request) =>
        serving || new URL(req.url).pathname === '/api/v1/health'
          ? app.fetch(req)
          : new Response(null, { status: 503 }),
      hostname: '127.0.0.1',
      port: 3198,
    },
    () => {
      if (!session) {
        console.log('SIGMA_LISTENING')
        return
      }
      const verify = async () => {
        const res = await fetch('http://127.0.0.1:3198/api/v1/health', {
          redirect: 'error',
          signal: AbortSignal.timeout(2000),
        })
        return (
          server.listening &&
          res.ok &&
          ((await res.json()) as { service?: string }).service === 'local'
        )
      }
      void session
        .connect(verify)
        .catch(() => false)
        .then(async (ok) => {
          if (ok) {
            serving = true
            if (tls && config) {
              const closeTest = await listenLan(
                session.authority,
                tls,
                session.denied,
                '127.0.0.1',
                '255.0.0.0',
                true,
                session.users.peer,
              )
              const closePrivate = publishLan(
                session.authority,
                tls,
                session.denied,
                config.lan,
                session.users.peer,
              )
              stopLan = () => {
                closeTest()
                closePrivate()
              }
            }
            console.log('SIGMA_LISTENING')
            return
          }
          try {
            writeFileSync(join(root, 'ci-failure.txt'), 'AUTHORIZATION', { flag: 'wx' })
          } catch {
            /* Preserve previous evidence. */
          }
          process.exitCode = 1
          server.close()
        })
        .catch(() => {
          process.exitCode = 1
          server.close()
        })
    },
  )
  const stop = () => server.close()
  server.once('error', () => {
    stopLan?.()
    session?.stop()
    storage.close()
    process.exitCode = 1
    process.stdin.destroy()
  })
  server.once('close', () => {
    stopLan?.()
    session?.stop()
    storage.close()
    process.stdin.destroy()
  })
  process.stdin.once('end', stop)
  process.stdin.resume()
}
try {
  start()
} catch (error) {
  if (
    typeof __CIPHER_CI__ !== 'undefined' &&
    __CIPHER_CI__ &&
    process.env.ProgramData &&
    process.env.SIGMA_SERVICE_TEST === 'SigmaERPIsolatedCI'
  ) {
    const known = [
      'KEY_ACCESS',
      'VAULT_TIMEOUT',
      'VAULT_START',
      'VAULT_FRAME',
      'VAULT_ACCOUNT',
      'VAULT_ACL',
      'VAULT_DPAPI',
      'VAULT_ROOT',
      'VAULT_EOF',

      'ARTIFACT_INVALID',
      'KEY_PROTECTION',
      'KEY_BINDING',
      'CIPHER_ABI',
      'CIPHER_BINARY',
      'CIPHER_OPEN_FAILED',
      'RECOVERY_REQUIRED',
      'INTEGRITY',
      'BINDING_MISMATCH',
      'UNSAFE_PATH',
      'LOCAL_DISK_REQUIRED',
    ]
    const reason =
      error instanceof Error &&
      (known.includes(error.message) ||
        /^VAULT_(IO_1[0-6]_\d{1,5}|EXIT_\d{1,10})$/.test(error.message))
        ? error.message
        : 'SERVICE_START_FAILED'
    try {
      writeFileSync(join(process.env.ProgramData, 'SigmaERPIsolatedCI', 'ci-failure.txt'), reason, {
        flag: 'wx',
      })
    } catch {
      /* Keep the original failure. */
    }
  }
  console.error(JSON.stringify({ event: 'service.start.failed' }))
  process.exitCode = 1
}
