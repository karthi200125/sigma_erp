import { restorePath } from '@saree/api-contracts/recovery'
import { syncPath } from '@saree/api-contracts/sync'
import { request } from 'node:https'
import { z } from 'zod'
import { offlineBinding, devicePaths } from '@saree/api-contracts/devices'

// Only the disposable service build consumes the protected installer manifest.
// Restrict its transport to the pinned loopback test instance.
export const manifest = z.strictObject({
  binding: offlineBinding,
  lan: z.array(z.string().min(1)).default([]),
  port: z.int().min(1024).max(65535),
  ca: z.string().startsWith('-----BEGIN CERTIFICATE-----'),
  keys: z.record(z.string(), z.string()),
})
export function transport({ port, ca }: z.infer<typeof manifest>) {
  const origin = 'https://127.0.0.1:' + port
  const send: typeof fetch = async (url, init) => {
    if (
      (url !== origin + devicePaths.service &&
        url !== origin + syncPath &&
        url !== origin + restorePath) ||
      init?.method !== 'POST' ||
      typeof init.body !== 'string'
    )
      throw Error('CONFIGURATION')
    const body = init.body
    return new Promise<Response>((resolve, reject) => {
      const req = request(
        url,
        {
          method: 'POST',
          headers: Object.fromEntries(new Headers(init.headers).entries()),
          ca,
          agent: false,
          rejectUnauthorized: true,
          signal: init.signal ?? undefined,
        },
        (res) => {
          const chunks: Buffer[] = []
          let count = 0
          res.on('data', (chunk: Buffer) => {
            count += chunk.length
            if (count > (url === origin + restorePath ? 8388608 : 32768))
              res.destroy(Error('INVALID_RESPONSE'))
            else chunks.push(chunk)
          })
          res.on('error', reject)
          res.on('end', () =>
            resolve(new Response(Buffer.concat(chunks), { status: res.statusCode ?? 500 })),
          )
        },
      )
      req.on('error', reject)
      req.end(body)
    })
  }
  return { origin, send }
}
