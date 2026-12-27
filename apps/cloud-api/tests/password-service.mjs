// Run from apps/cloud-api. No application configuration or database is loaded.
import assert from 'node:assert/strict'
import { randomBytes, pbkdf2Sync } from 'node:crypto'
import { once } from 'node:events'
import process from 'node:process'
import { unstable_dev } from 'wrangler'
import { passwordDerivation } from '../src/password-service.ts'

const hosted = process.argv.includes('--hosted')
let server, worker
try {
  if (!hosted) {
    process.env.PORT = '0'
    process.env.PASSWORD_SERVICE_KEY = randomBytes(32).toString('base64')
    server = (await import('../../password-service/server.mjs')).server
    if (!server.listening) await once(server, 'listening')
  }
  const vars = {
    PASSWORD_SERVICE_ORIGIN: hosted
      ? process.env.PASSWORD_SERVICE_ORIGIN
      : 'https://test.onrender.com',
    PASSWORD_SERVICE_KEY: process.env.PASSWORD_SERVICE_KEY,
    ...(server ? { TEST_PORT: String(server.address().port) } : {}),
  }
  if (!vars.PASSWORD_SERVICE_KEY || !vars.PASSWORD_SERVICE_ORIGIN)
    throw Error('Missing test bindings')
  if (server) {
    const local = 'http://127.0.0.1:' + vars.TEST_PORT
    assert.equal(await (await fetch(local + '/health')).text(), 'pbkdf2-sha256-600000-ok')
    const original = globalThis.fetch
    const derive = passwordDerivation(vars)
    const salt = 'a'.repeat(32)
    const input = 'synthetic-password-only'
    try {
      let request, reply
      globalThis.fetch = async (url, init) => {
        assert.equal(url, vars.PASSWORD_SERVICE_ORIGIN + '/derive')
        assert.equal(init.redirect, 'manual')
        request = init
        assert.ok(!new TextDecoder().decode(init.body).includes(input))
        const response = await original(local + '/derive', init)
        reply = response.clone()
        return response
      }
      await derive(input, salt)
      assert.equal((await original(local + '/derive', request)).status, 409)
      request.body[20] ^= 1
      assert.equal((await original(local + '/derive', request)).status, 403)
      globalThis.fetch = async () => reply
      await assert.rejects(derive(input, salt), /password_service/)
      await assert.rejects(
        passwordDerivation({ ...vars, PASSWORD_SERVICE_ORIGIN: 'http://example.org' })(input, salt),
        /password_binding/,
      )
      await assert.rejects(
        passwordDerivation({ PASSWORD_SERVICE_KEY: vars.PASSWORD_SERVICE_KEY })(input, salt),
        /password_binding/,
      )
    } finally {
      globalThis.fetch = original
    }
  }
  worker = await unstable_dev('tests/password-worker.ts', {
    local: true,
    envFiles: [],
    vars,
    port: 0,
    inspectorPort: 0,
    logLevel: 'error',
    experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
  })
  const response = await worker.fetch()
  assert.equal(response.status, 200)
  const { ok, created } = await response.json()
  assert.ok(ok)
  const [scheme, count, salt, hash] = created.split('$')
  assert.equal(scheme, 'pbkdf2-sha256')
  assert.equal(count, '600000')
  assert.match(salt, /^[a-f0-9]{32}$/)
  assert.ok(
    hash === pbkdf2Sync('sigma-erp-compatibility-🧵', salt, 600000, 32, 'sha256').toString('hex'),
  )
  console.log(
    'Local workerd verified existing and new hashes with ' +
      (hosted ? 'hosted' : 'isolated local') +
      ' Node service',
  )
} finally {
  await worker?.stop()
  server?.close()
}
