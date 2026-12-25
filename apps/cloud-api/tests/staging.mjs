import assert from 'node:assert/strict'
import { request } from 'node:http'
import { unstable_dev } from 'wrangler'

// Never connect to an operator database during a routing check.
const worker = await unstable_dev('apps/cloud-api/src/app.ts', {
  config: 'wrangler.jsonc',
  local: true,
  persist: false,
  port: 0,
  inspectorPort: 0,
  envFiles: [],
  logLevel: 'error',
  vars: {
    DATABASE_URL: 'disabled',
    ADMIN_ORIGIN: 'https://staging.example.org',
    ADMIN_MFA_KEY: btoa(crypto.randomUUID().replaceAll('-', '')),
    ADMIN_ENROLLMENT_KEY: crypto.randomUUID(),
  },
  experimental: { disableExperimentalWarning: true, disableDevRegistry: true },
})

// Browser navigations send this header. Node's fetch overrides it with cors.
function visit(path, method = 'GET', headers = { 'Sec-Fetch-Mode': 'navigate' }) {
  return new Promise((resolve, reject) => {
    const req = request(
      { hostname: worker.address, port: worker.port, path, method, headers },
      (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (data) => {
          body += data
        })
        res.on('end', () => resolve({ body, headers: res.headers, status: res.statusCode }))
        res.on('error', reject)
      },
    )
    req.on('error', reject)
    req.setTimeout(30000, () => req.destroy(new Error('Worker timeout')))
    req.end(method === 'POST' ? '{}' : undefined)
  })
}

try {
  const index = await visit('/')
  assert.equal(index.status, 200)
  assert.match(index.body, /Sigma ERP/)
  assert.equal(index.headers['x-frame-options'], 'DENY')
  for (const path of ['/companies/' + crypto.randomUUID() + '/branches', '/plans/new', '/setup']) {
    const deep = await visit(path)
    assert.equal(deep.status, 200, path)
    assert.equal(deep.body, index.body, path)
  }
  const asset = index.body.match(/src="(\/assets\/[^"]+\.js)"/)?.[1]
  assert.ok(asset)
  const script = await visit(asset, 'GET', {})
  assert.equal(script.status, 200)
  assert.match(script.headers['content-type'], /javascript/)
  const health = await visit('/api/v1/health')
  assert.equal(health.status, 200)
  assert.equal(JSON.parse(health.body).service, 'cloud')
  for (const path of ['/api', '/api/v1/unknown']) {
    const missing = await visit(path)
    assert.equal(missing.status, 404, path)
    assert.doesNotMatch(missing.body, /<!doctype html/i)
  }
  for (const headers of [
    { Origin: 'https://other.example.org', 'X-Sigma-Admin': '1' },
    { Origin: 'https://staging.example.org' },
  ]) {
    const rejected = await visit('/api/v1/admin/login', 'POST', {
      'Content-Type': 'application/json',
      ...headers,
    })
    assert.equal(rejected.status, 403)
    assert.equal(rejected.headers['cache-control'], 'no-store')
  }
  console.log('Staging Worker routing, SPA, assets and CSRF checks passed')
} finally {
  await worker.stop()
}
