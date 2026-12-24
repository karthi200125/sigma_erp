import { it, expect } from 'vitest'
import app from './app'
it('publishes liveness and the contract without credentials', async () => {
  const response = await app.request('/api/v1/health')
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ status: 'ok', service: 'local' })
  expect(await (await app.request('/api/v1/openapi.json')).json()).toHaveProperty([
    'paths',
    '/api/v1/health',
    'get',
  ])
  expect((await app.request('/health')).status).toBe(404)
})
