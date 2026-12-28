import 'dotenv/config'
import { serve } from '@hono/node-server'
import { createLocalApp } from './app'
import { config, developmentStorage } from './config'
import type { Storage } from './storage'

let storage: Storage | undefined
function log(event: string) {
  console.log(JSON.stringify({ event, service: 'local', at: new Date().toISOString() }))
}
function fail(error: unknown) {
  storage?.close()
  const code = (error as { code?: string })?.code
  const reason =
    code === 'SQLITE_FULL' ||
    code === 'ENOSPC' ||
    (error instanceof Error && error.message === 'LOW_DISK')
      ? 'disk_full'
      : code === 'SQLITE_BUSY'
        ? 'busy'
        : 'unavailable'
  log('startup.' + reason)
  process.exitCode = 1
}
try {
  const env = config.parse(process.env)
  storage = developmentStorage(env)
  const app = createLocalApp({ storage, tokenHash: env.LOCAL_API_TOKEN_SHA256 })
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: env.PORT }, () =>
    log(storage ? 'development.storage.available' : 'diagnostic.only'),
  )
  server.once('error', fail)
  server.once('close', () => {
    storage?.close()
    log('stopped')
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close())
} catch (error) {
  fail(error)
}
