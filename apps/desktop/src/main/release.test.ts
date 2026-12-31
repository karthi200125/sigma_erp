import { afterEach, expect, it, vi } from 'vitest'
import { randomUUID, randomBytes } from 'node:crypto'
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { activation } from './activation'
import { incomplete, profileClear } from './release'
import type { Registration } from './vault'
import type { Registered } from './offline'
const origin = 'https://example.org'
const secret = () => randomBytes(32).toString('hex')
const old: Registered = {
  version: 1,
  origin,
  phase: 'registered',
  companyId: randomUUID(),
  deviceId: randomUUID(),
  credential: secret(),
  installationId: randomUUID(),
  continued: true,
  setup: {
    mode: 'server',
    status: 'failed',
    step: 'storage',
    issue: 'protected',
    reference: 'ABCDE1234567',
    branchId: randomUUID(),
    licenseId: randomUUID(),
  },
}
afterEach(() => vi.unstubAllGlobals())
it('preserves protected files, completed setups and ambiguous checkpoints', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sigma-change-'))
  try {
    expect(await profileClear(dir, old.installationId)).toBe(true)
    for (const name of ['company.sqlite', 'pending-outbox', 'protected.bin']) {
      const file = join(dir, name)
      await writeFile(file, 'preserve')
      expect(await profileClear(dir, old.installationId)).toBe(false)
      expect(await readFile(file, 'utf8')).toBe('preserve')
      await rm(file)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  for (const status of ['complete', 'running', 'repair', 'waiting'] as const)
    expect(incomplete({ ...old, setup: { ...old.setup!, status } })).toBe(false)
  expect(incomplete({ ...old, setup: { ...old.setup!, step: 'database' } })).toBe(false)
})
it('keeps the encrypted registration until verified release and resumes interrupted new activation', async () => {
  let saved: Registration = old
  const store = {
    load: async () => saved,
    save: async (s: Registration) => {
      saved = s
    },
  }
  const clear = vi.fn(async () => true),
    forget = vi.fn(async () => {})
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const launch = () =>
    activation(origin, store, () => {}, true, undefined, undefined, undefined, { clear, forget })
  const change = { op: 'change' } as const
  clear.mockResolvedValueOnce(false)
  expect(await launch()(change)).toMatchObject({ error: 'protected' })
  expect(fetcher).not.toHaveBeenCalled()
  fetcher.mockResolvedValueOnce(Response.json({ state: 'revoke' }))
  expect(await launch()(change)).toMatchObject({ error: 'revoke' })
  expect(saved === old).toBe(true)
  const releaseId = randomUUID()
  const released = () => Response.json({ state: 'released', releaseId })
  fetcher.mockResolvedValueOnce(released()).mockResolvedValueOnce(released())
  forget.mockRejectedValueOnce(new Error('interrupted'))
  expect(await launch()(change)).toMatchObject({ error: 'protected' })
  expect(saved === old).toBe(true)
  expect(await launch()(change)).toEqual({ page: 'activate' })
  expect(saved).toEqual({
    phase: 'new',
    version: 1,
    origin,
    installationId: old.installationId,
    releaseId,
  })
  const activate = { op: 'activate', code: secret() } as const
  fetcher.mockResolvedValueOnce(
    Response.json({ code: 'ACTIVATION_DENIED', reason: 'expiredCode' }, { status: 401 }),
  )
  expect(await launch()(activate)).toEqual({ page: 'activate', error: 'expiredCode' })
  expect(saved).toMatchObject({ releaseId })
  fetcher.mockRejectedValueOnce(new Error('lost reply'))
  expect(await launch()(activate)).toMatchObject({ error: 'network' })
  const body = fetcher.mock.calls.at(-1)![1].body
  expect(JSON.parse(body)).toMatchObject({ releaseId, installationId: old.installationId })
  expect(body.includes(old.credential)).toBe(false)
  const workspace = {
    companyId: randomUUID(),
    branchId: randomUUID(),
    deviceId: randomUUID(),
    licenseId: randomUUID(),
    serverId: null,
    kind: 'DESKTOP',
    deploymentMode: 'CLOUD',
    company: 'New',
    branch: 'Office',
    subscription: 'ACTIVE',
    ends: new Date().toISOString(),
    readOnly: false,
    entitlements: {
      maxBranches: 1,
      maxEmployees: 2,
      maxDevices: 1,
      offline: false,
      mobile: false,
      modules: '',
      storageMB: 1,
    },
  }
  fetcher
    .mockResolvedValueOnce(Response.json({ credential: secret(), workspace }))
    .mockResolvedValueOnce(Response.json({ ...workspace, plan: 'Standard', companyCode: 'NEW' }))
  expect(await launch()({ op: 'start' })).toMatchObject({
    page: 'verified',
    details: { company: 'New' },
  })
  expect(fetcher.mock.calls.at(-2)![1].body === body).toBe(true)
  expect(saved).toMatchObject({
    phase: 'registered',
    companyId: workspace.companyId,
    continued: false,
  })
  expect(saved).not.toHaveProperty('setup')
  expect(saved).not.toHaveProperty('releaseId')
})
