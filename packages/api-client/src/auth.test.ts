import { expect, it } from 'vitest'
import { createClient } from './index'
it('rejects insecure remote authentication and sends bearer credentials only to the API', async () => {
  const client = createClient('https://example.org', async (input, init) => {
    expect(String(input)).toBe('https://example.org/api/v1/auth/me')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer example')
    return Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 })
  })
  await expect(client.auth.me('example')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
  await expect(createClient('http://example.org').auth.me('example')).rejects.toThrow('HTTPS')
})
