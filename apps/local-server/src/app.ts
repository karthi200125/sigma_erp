import { OpenAPIHono } from '@hono/zod-openapi'
import {
  healthRoute,
  specification,
  readinessRoute,
  localPaths,
  localScope,
  localError,
} from '@saree/api-contracts'
import { createHash, timingSafeEqual } from 'node:crypto'
import type { Authority } from './authority'
import type { Storage } from './storage'
import { bodyLimit } from 'hono/body-limit'

export function createLocalApp({
  storage,
  authority,
  tokenHash,
}: { storage?: Storage | undefined; authority?: Authority; tokenHash?: string | undefined } = {}) {
  const app = new OpenAPIHono()
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    if (
      c.req.header('Origin') ||
      c.req.header('Sec-Fetch-Site') ||
      !['localhost', '127.0.0.1', '[::1]'].includes(new URL(c.req.url).hostname)
    )
      return c.json({ code: 'FORBIDDEN' }, 403)
    await next()
  })
  app.onError((_error, c) => {
    console.error(JSON.stringify({ event: 'local.request.failed' }))
    return c.json(localError.parse({ code: 'UNAVAILABLE' }), 503)
  })
  app.notFound((c) => c.json({ code: 'NOT_FOUND' }, 404))
  app.openapi(healthRoute, (c) => c.json({ status: 'ok' as const, service: 'local' as const }, 200))
  app.openapi(readinessRoute, (c) =>
    storage?.db.$client.open
      ? c.json({ status: 'available' as const }, 200)
      : c.json({ status: 'unavailable' as const }, 503),
  )
  app.doc('/api/v1/openapi.json', specification)
  app.use(
    '/api/v1/local/*',
    async (c, next) => {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1]
      if (
        !token ||
        !tokenHash ||
        !/^[a-f0-9]{64}$/.test(tokenHash) ||
        !timingSafeEqual(createHash('sha256').update(token).digest(), Buffer.from(tokenHash, 'hex'))
      )
        return c.json({ code: 'UNAUTHORIZED' }, 401)
      if (!storage?.db.$client.open) return c.json({ code: 'UNAVAILABLE' }, 503)
      await next()
    },
    bodyLimit({ maxSize: 2048, onError: (c) => c.json({ code: 'INVALID_REQUEST' }, 400) }),
  )
  app.get(localPaths.storage, (c) => c.json({ status: 'available' }))
  app.post(localPaths.authority, async (c) => {
    const scope = localScope.safeParse(await c.req.json().catch(() => null))
    if (!scope.success) return c.json({ code: 'INVALID_REQUEST' }, 400)
    const grant = authority?.storage === storage ? await authority?.current() : null
    if (
      !grant ||
      grant.binding.companyId !== scope.data.companyId ||
      grant.binding.branchId !== scope.data.branchId ||
      grant.binding.deviceId !== scope.data.serverId
    )
      return c.json({ code: 'FORBIDDEN' }, 403)
    return c.json({ status: 'available' })
  })
  return app
}
export default createLocalApp()
