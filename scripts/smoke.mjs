import { spawn, spawnSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

import { resolve } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
const temp = mkdtempSync(resolve(tmpdir(), 'saree-check-'))
async function probe(name, args, url, check) {
  const child = spawn(process.execPath, [process.env.npm_execpath, ...args], {
    cwd: resolve('apps', name),
    env: {
      ...process.env,
      CI: '1',
      EXPO_OFFLINE: '1',
      WRANGLER_SEND_METRICS: 'false',
      DATA_DIR: temp,
      LOCAL_MODE: 'development',
      LOCAL_DEVICE_KIND: 'SERVER',
      LOCAL_DEPLOYMENT_MODE: 'LOCAL',
      PORT: '3197',
    },
    stdio: 'inherit',
    detached: process.platform !== 'win32',
  })
  try {
    for (let i = 0; i < 120; i++) {
      if (child.exitCode !== null) throw Error(name + ' exited ' + child.exitCode)
      await delay(1000)
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) }).catch(
        () => undefined,
      )
      if (response?.ok) {
        await check(response)
        console.log(name, 'passed')
        return
      }
    }
    throw Error(name + ' startup timed out')
  } finally {
    if (child.exitCode === null && child.pid) {
      if (process.platform === 'win32')
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
      else process.kill(-child.pid, 'SIGTERM')
    }
  }
}
const health = (service) => async (r) => assert.deepEqual(await r.json(), { service, status: 'ok' })
try {
  await probe(
    'local-server',
    ['exec', 'tsx', 'src/main.ts'],
    'http://127.0.0.1:3197/api/v1/health',
    async (r) => {
      await health('local')(r)
      const ready = await fetch(new URL('/api/v1/ready', r.url))
      assert.equal(ready.status, 200)
      const storage = await fetch(new URL('/api/v1/local/storage', r.url))
      assert.equal(storage.status, 401)
    },
  )
  await probe(
    'cloud-api',
    ['exec', 'wrangler', 'dev', '--local', '--port', '8797'],
    'http://127.0.0.1:8797/api/v1/health',
    health('cloud'),
  )
  await probe(
    'mobile',
    ['exec', 'expo', 'start', '--localhost', '--port', '8097'],
    'http://localhost:8097/status',
    async (r) => assert.match(await r.text(), /packager-status:running/),
  )
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
}
