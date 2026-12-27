import { afterEach, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { activation } from './activation'
import { vault, type Registration } from './vault'

const origin = 'https://service.example'
const code = 'a'.repeat(64)
const activate = { op: 'activate', code } as const
const start = { op: 'start' } as const
function setup(initial?: Registration) {
  let state = initial
  const store = {
    load: async () => state,
    save: async (next: Registration) => {
      state = next
    },
  }
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  return { state: () => state, request, store, run: activation(origin, store, () => {}, true) }
}
afterEach(() => {
  vi.unstubAllGlobals()
})
it('guards malformed input and duplicate requests, saves before network and retries with the same identity', async () => {
  const { run, request, state } = setup()
  expect(await run(start)).toEqual({ page: 'activate' })
  expect(await run({ ...activate, code: {} })).toEqual({ page: 'activate', error: 'invalid' })
  expect(request).not.toHaveBeenCalled()
  request.mockImplementationOnce(() => {
    if (state()?.phase !== 'redeeming') return Response.json({}, { status: 503 })
    throw new Error('internal detail')
  })
  const first = run(activate)
  expect(await run(activate)).toEqual({ page: 'unavailable', error: 'busy' })
  expect(await first).toEqual({ page: 'unavailable', error: 'network' })
  request.mockResolvedValueOnce(Response.json({ code: 'ACTIVATION_DENIED' }, { status: 401 }))
  expect(await run(start)).toEqual({ page: 'activate', error: 'denied' })
  expect(request.mock.calls[0]?.[1].body === request.mock.calls[1]?.[1].body).toBe(true)
  expect(state()?.phase).toBe('new')
})
it('keeps a restricted registration and refuses to send credentials to another origin', async () => {
  const saved = {
    version: 1,
    origin,
    phase: 'registered',
    installationId: randomUUID(),
    companyId: randomUUID(),
    deviceId: randomUUID(),
    credential: code,
    continued: true,
  } as const
  const { run, store, state, request } = setup(saved)
  for (const other of ['http://localhost', 'https://other.example']) {
    expect(await activation(other, store, () => {}, true)(start)).toEqual({
      page: 'unavailable',
      error: 'configuration',
    })
  }
  expect(request).not.toHaveBeenCalled()
  request.mockResolvedValueOnce(Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 }))
  expect(await run(activate)).toEqual({ page: 'unavailable', error: 'restricted' })
  expect(state() === saved).toBe(true)
  expect(request.mock.calls[0]?.[0]).toBe(origin + '/api/v1/devices/workspace')
})
it('fails closed when secure storage is unavailable', async () => {
  const run = activation(
    origin,
    vault('.', { isEncryptionAvailable: () => false } as Electron.SafeStorage),
    () => {},
    true,
  )
  expect(await run(activate)).toEqual({ page: 'unavailable', error: 'storage' })
})
