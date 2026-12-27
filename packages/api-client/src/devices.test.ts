import { expect, it, vi } from 'vitest'
import { deviceClient } from './devices'
it('requires a dedicated origin', () => {
  for (const url of ['http://example.com', 'https://user@example.com', 'https://example.com/path'])
    expect(() => deviceClient(url)).toThrow()
})
it.each([
  [429, 'limited'],
  [503, 'temporary'],
  [200, 'service'],
  [401, 'restricted'],
] as const)('sanitizes HTTP %i and prohibits redirects', async (status, message) => {
  const request = vi.fn(async () => Response.json({ detail: 'private' }, { status }))
  const client = deviceClient('https://example.com', request)
  await expect(client.workspace('a'.repeat(64))).rejects.toMatchObject({ message })
  expect(request).toHaveBeenCalledWith(
    'https://example.com/api/v1/devices/workspace',
    expect.objectContaining({ redirect: 'error', credentials: 'omit', cache: 'no-store' }),
  )
})
