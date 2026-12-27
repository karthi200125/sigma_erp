import { afterEach, it, expect, vi } from 'vitest'
import { randomUUID, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyLicense, type DesktopWorkspace } from '@saree/api-client'
import { offlineCache } from './offline'
import { activation } from './activation'

const directories: string[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true })
})
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'sigma-grant-'))
  directories.push(dir)
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const raw = Buffer.from(publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('base64')
  const keys = { current: raw }
  const now = Date.now()
  let clock = now,
    tick = 0
  const reg = {
    phase: 'registered',
    version: 1,
    origin: 'https://worker.example',
    installationId: randomUUID(),
    deviceId: randomUUID(),
    companyId: randomUUID(),
    credential: 'a'.repeat(64),
    continued: true,
  } as const
  const { installationId, deviceId, companyId } = reg
  const scope = {
    deviceId,
    companyId,
    licenseId: randomUUID(),
    branchId: randomUUID(),
    kind: 'DESKTOP',
    deploymentMode: 'LOCAL',
  } as const
  const binding = { ...scope, installationId }
  const claims = {
    ...binding,
    version: 1,
    kid: 'current',
    subscriptionId: randomUUID(),
    planId: randomUUID(),
    planVersion: 1,
    status: 'ACTIVE',
    modules: '',
    offline: true,
    issuedAt: now,
    periodEnd: now + 500000,
    expiresAt: now + 1000000,
    authorizedUntil: now + 1200000,
  }
  function signed(extra: object = {}) {
    const payload = Buffer.from(JSON.stringify({ ...claims, ...extra })).toString('base64')
    return {
      payload,
      signature: sign(null, Buffer.from('sigma.offline.v1.' + payload), privateKey).toString(
        'base64',
      ),
    }
  }
  const data: DesktopWorkspace = {
    ...scope,
    plan: 'Starter',
    company: 'Test',
    branch: 'East',
    companyCode: 'T',
    serverId: null,
    subscription: 'ACTIVE',
    ends: new Date(claims.periodEnd).toISOString(),
    readOnly: false,
    entitlements: {
      maxBranches: 1,
      maxEmployees: 1,
      maxDevices: 1,
      storageMB: 1,
      offline: true,
      mobile: false,
      modules: '',
    },
    serverTime: now,
    offlineLicense: signed(),
  }
  const cache = () =>
    offlineCache(
      dir,
      { encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() },
      JSON.stringify(keys),
      () => clock,
      () => tick,
    )
  return {
    file: join(dir, 'offline-grant.bin'),
    reg,
    binding,
    signed,
    keys,
    now,
    data,
    cache,
    time: (n: number) => (clock = n),
    advance: (n: number) => (tick += n),
  }
}
it('pins keys, identity, format and subscription deadlines', async () => {
  const { signed, keys, binding, now } = await fixture()
  const grant = signed()
  const verify = (s: unknown) => verifyLicense(s, keys, binding, now)
  expect(await verify(grant)).toBeTruthy()
  await expect(verifyLicense(grant, {}, binding, now)).rejects.toThrow()
  expect(await verifyLicense(grant, { ...keys, next: 'unused' }, binding, now)).toBeTruthy()
  for (const change of [
    { version: 2 },
    { deviceId: randomUUID() },
    { installationId: randomUUID() },
    { companyId: randomUUID() },
    { branchId: randomUUID() },
    { expiresAt: now + 2000000 },
    { status: 'TRIAL' },
  ])
    await expect(verify(signed(change))).rejects.toThrow()
  await expect(verify({ ...grant, payload: signed({ planVersion: 2 }).payload })).rejects.toThrow()
  await expect(
    verify({ ...grant, signature: signed({ planVersion: 2 }).signature }),
  ).rejects.toThrow()
  expect(await verifyLicense(grant, keys, binding, now + 1000000)).toBeNull()
})
it('rejects stale files, interrupted updates, drift and rollback after restart', async () => {
  const { cache, reg, data, file, now, signed, time, advance } = await fixture()
  const c = cache()
  await c.accept(data, reg)
  const old = await readFile(file)
  await c.accept(
    { ...data, serverTime: now + 1, offlineLicense: signed({ issuedAt: now + 1 }) },
    reg,
  )
  await writeFile(file, old)
  await expect(cache().load(reg)).rejects.toThrow('invalidLicense')
  await c.accept(data, reg)
  await rm(file)
  await expect(cache().load(reg)).rejects.toThrow('invalidLicense')
  await c.accept(data, reg)
  advance(150000)
  await expect(c.load(reg)).rejects.toThrow('clock')
  await c.accept(data, reg)
  time(now + 600000)
  expect((await c.load(reg))?.workspace.subscription).toBe('GRACE')
  time(now)
  await expect(cache().load(reg)).rejects.toThrow('clock')
  await c.accept(data, reg)
  time(now + 1000000)
  await expect(cache().load(reg)).rejects.toThrow('expired')
})
it('permits offline startup on network and temporary errors only and persists denial', async () => {
  const { cache, reg, data } = await fixture()
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  const start = () =>
    activation(
      reg.origin,
      { load: async () => reg, save: async () => {} },
      () => {},
      true,
      cache(),
    )({ op: 'start' })
  request.mockRejectedValue(new Error())
  expect(await start()).toMatchObject({ error: 'network' })
  request.mockResolvedValueOnce(Response.json(data))
  expect(await start()).toMatchObject({ details: { offline: false } })
  expect(await start()).toMatchObject({ details: { offline: true } })
  request.mockResolvedValueOnce(Response.json({}, { status: 503 }))
  expect(await start()).toMatchObject({ details: { offline: true } })
  request.mockResolvedValueOnce(Response.json({ code: 'UNAUTHENTICATED' }, { status: 401 }))
  expect(await start()).toMatchObject({ error: 'restricted' })
  expect(await start()).toMatchObject({ error: 'network' })
})
