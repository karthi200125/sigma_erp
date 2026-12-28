import { createRoute, z } from '@hono/zod-openapi'
export const localStatus = z.strictObject({ status: z.enum(['available', 'unavailable']) })
export const readinessRoute = createRoute({
  method: 'get',
  path: '/api/v1/ready',
  responses: {
    200: {
      description: 'Local storage initialized, separate from server enrollment',
      content: { 'application/json': { schema: localStatus } },
    },
    503: {
      description: 'Storage unavailable',
      content: { 'application/json': { schema: localStatus } },
    },
  },
})
export const localPaths = {
  storage: '/api/v1/local/storage',
  authority: '/api/v1/local/authority',
} as const
export const localScope = z.strictObject({
  companyId: z.uuid(),
  branchId: z.uuid(),
  serverId: z.uuid(),
})
export const localError = z.strictObject({
  code: z.enum(['UNAUTHORIZED', 'FORBIDDEN', 'UNAVAILABLE', 'INVALID_REQUEST', 'NOT_FOUND']),
})
