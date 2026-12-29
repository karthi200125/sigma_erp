import { serve } from '@hono/node-server'
import { join } from 'node:path'
import { createLocalApp } from './app'
import { developmentStorage } from './config'

// This entry is bundled only for disposable service tests. Do not ship the
// development driver in the customer installer.
declare const __ISOLATED_SERVICE__: boolean
function start() {
  if (
    typeof __ISOLATED_SERVICE__ === 'undefined' ||
    !__ISOLATED_SERVICE__ ||
    process.env.SIGMA_SERVICE_TEST !== 'SigmaERPIsolatedCI' ||
    !process.env.ProgramData
  )
    throw Error()
  const storage = developmentStorage({
    LOCAL_MODE: 'development',
    LOCAL_DEPLOYMENT_MODE: 'LOCAL',
    LOCAL_DEVICE_KIND: 'SERVER',
    PORT: 3198,
    DATA_DIR: join(process.env.ProgramData, 'SigmaERPIsolatedCI'),
  })
  if (!storage) throw Error()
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
