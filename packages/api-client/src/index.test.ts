import { it, expect } from 'vitest'
import { createClient } from '.'
it('uses the versioned path and validates external responses', async () => {
  const api = createClient('https://example.test', async (url) => {
    expect(url).toBe('https://example.test/api/v1/health')
    return Response.json({ status: 'ok', service: 'unknown' })
  })
  await expect(api.health()).rejects.toThrow()
})
