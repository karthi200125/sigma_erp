import { it, expect, vi, afterEach } from 'vitest'
import { randomUUID, randomBytes } from 'node:crypto'
import { ownerSetup } from './owner'
import type { Details, LanStatus, Screen } from '../bridge'
import type { Registration } from './vault'

afterEach(() => {
  vi.unstubAllGlobals()
})
it('checks the active LAN link, online workspace and protected checkpoint before owner setup', async () => {
  const origin = 'https://example.org'
  const setup = {
    branchId: randomUUID(),
    licenseId: randomUUID(),
    mode: 'workstation',
    status: 'waiting',
    step: 'workspace',
    reference: '123456789ABC',
  } as const
  const reg: Registration = {
    phase: 'registered',
    credential: randomBytes(32).toString('hex'),
    continued: true,
    installationId: randomUUID(),
    deviceId: randomUUID(),
    companyId: randomUUID(),
    version: 1,
    origin,
    setup,
  }
  const details: Details = {
    company: 'Test',
    companyCode: 'TEST',
    branch: 'East',
    computer: 'Test',
    plan: 'Test',
    kind: 'DESKTOP',
    subscription: 'TRIAL',
    ends: new Date().toISOString(),
    deploymentMode: 'LOCAL',
    readOnly: false,
    offline: false,
    expires: undefined,
    checkedAt: Date.now(),
  }
  const screen: Screen = { page: 'pending', setup, details }
  let link: LanStatus = { phase: 'lost' }
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const owner = ownerSetup(
    origin,
    { load: async () => reg },
    true,
    () => screen,
    () => link,
  )
  const status = { action: 'status' }
  expect(await owner(status)).toEqual({ state: 'preparing' })
  link = { phase: 'connected', revision: 4 }
  details.offline = true
  expect(await owner(status)).toEqual({ state: 'offline' })
  details.offline = false
  details.readOnly = true
  expect(await owner(status)).toEqual({ state: 'restricted' })
  details.readOnly = false
  expect(await owner({ ...status, companyId: randomUUID() })).toEqual({ state: 'restricted' })
  expect(fetcher).not.toHaveBeenCalled()
  fetcher.mockResolvedValueOnce(Response.json({ state: 'login' }))
  expect(await owner(status)).toEqual({ state: 'login' })
  fetcher.mockResolvedValueOnce(Response.json({ state: 'login', credential: reg.credential }))
  expect(await owner(status)).toEqual({ state: 'unavailable' })
  fetcher.mockRejectedValueOnce(Error('private'))
  expect(await owner(status)).toEqual({ state: 'offline' })
  reg.setup = { ...setup, reference: 'ABC123456789' }
  expect(await owner(status)).toEqual({ state: 'restricted' })
})
