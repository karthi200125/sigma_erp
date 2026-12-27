import { afterEach, expect, it, vi } from 'vitest'
import { admin } from '../src/admin/routes'
import app from '../src/app'

const origin = 'https://staging.example.org'
const env = { ADMIN_ORIGIN: origin, ADMIN_MFA_KEY: btoa('x'.repeat(32)) }
const request = {
  method: 'POST',
  headers: {
    Origin: origin,
    'Content-Type': 'application/json',
    'X-Sigma-Admin': '1',
    Cookie: 'private=redact',
  },
  body: JSON.stringify({ email: 'private@example.org', password: 'redact' }),
}

afterEach(() => {
  vi.restoreAllMocks()
})

it('correlates a failing transaction without emitting driver or request data', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const router = admin(async () => {
    throw new Error('private SQL parameters', {
      cause: { code: '42703', message: 'private connection string' },
    })
  })
  const response = await router.request('/login', request, env)
  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ code: 'UNAVAILABLE' })
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  const incident = response.headers.get('X-Sigma-Incident')
  expect(incident).toMatch(/^[a-f0-9-]{36}$/)
  expect(log.mock.calls).toEqual([
    [
      {
        event: 'sigma.api.unavailable',
        incident,
        stage: 'admin.transaction',
        reason: 'database_schema',
      },
    ],
  ])
})

it.each([
  ['admin.origin', { ADMIN_ORIGIN: 'invalid' }],
  ['admin.mfa_key', { ADMIN_MFA_KEY: '!' }],
  ['database.binding', { DATABASE_URL: 'disabled' }],
] as const)('identifies %s without disclosing its value', async (stage, binding) => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const response = await app.request('/api/v1/admin/me', request, { ...env, ...binding })
  expect(response.status).toBe(503)
  expect(log.mock.calls).toEqual([
    [
      {
        event: 'sigma.api.unavailable',
        incident: response.headers.get('X-Sigma-Incident'),
        stage,
        reason: 'invalid_binding',
      },
    ],
  ])
})

it('rejects cross-origin calls before connecting without reporting an outage', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const response = await app.request(
    '/api/v1/admin/me',
    { ...request, headers: { ...request.headers, Origin: 'https://other.example.org' } },
    env,
  )
  expect(response.status).toBe(403)
  expect(log).not.toHaveBeenCalled()
})
