import { createRoute } from '@hono/zod-openapi'
import { healthSchema } from '@saree/validation'
import { healthPath } from './path'
export const healthRoute = createRoute({
  method: 'get',
  path: healthPath,
  responses: {
    200: {
      description: 'Process liveness',
      content: { 'application/json': { schema: healthSchema } },
    },
  },
})
export const specification = { openapi: '3.1.0', info: { title: 'Sigma ERP', version: '1.0.0' } }
export * from './auth'

export * from './local'
