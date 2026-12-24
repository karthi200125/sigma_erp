import 'dotenv/config'
import { serve } from '@hono/node-server'
import { z } from 'zod'
import { openStorage } from './storage'
import app from './app'
const config = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3100),
    DATA_DIR: z.string().trim().min(1).default('.data'),
  })
  .parse(process.env)
const storage = openStorage(config.DATA_DIR)
const server = serve({ fetch: app.fetch, hostname: 'localhost', port: config.PORT }, () =>
  console.log('Local API on port', config.PORT),
)
server.once('close', storage.close)
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.close())
