import { OpenAPIHono } from '@hono/zod-openapi'
import { healthRoute, specification } from '@saree/api-contracts'

const app = new OpenAPIHono()
app.openapi(healthRoute, (c) => c.json({ status: 'ok' as const, service: 'local' as const }, 200))
app.doc('/api/v1/openapi.json', specification)
export default app
