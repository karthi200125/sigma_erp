import { test, expect, _electron, type ElectronApplication } from '@playwright/test'
import { createServer } from 'node:http'
import { randomUUID, randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('only a clean revoked pre-provisioning profile can switch companies', async () => {
  test.skip(process.platform !== 'win32', 'Windows service and profile checks')
  test.setTimeout(180000)
  const dir = await mkdtemp(join(tmpdir(), 'sigma-release-'))
  const key = () => randomBytes(32).toString('hex')
  const original = key(),
    newCode = key(),
    first = key(),
    second = key(),
    releaseId = randomUUID()
  const serverId = randomUUID()
  const old = {
    companyId: randomUUID(),
    branchId: randomUUID(),
    deviceId: serverId,
    licenseId: randomUUID(),
    serverId,
    kind: 'SERVER',
    deploymentMode: 'LOCAL',
    company: 'First Mill',
    branch: 'Main',
    subscription: 'ACTIVE',
    ends: new Date(Date.now() + 86400000).toISOString(),
    readOnly: false,
    entitlements: {
      maxBranches: 1,
      maxEmployees: 2,
      maxDevices: 1,
      offline: true,
      mobile: false,
      modules: '',
      storageMB: 1,
    },
  }
  const fresh = {
    ...old,
    companyId: randomUUID(),
    branchId: randomUUID(),
    deviceId: randomUUID(),
    licenseId: randomUUID(),
    serverId: null,
    kind: 'DESKTOP',
    deploymentMode: 'CLOUD',
    company: 'Second Mill',
  }
  let revoked = false,
    installation = '',
    checks = 0
  const service = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    const reply = (result: object, status = 200) =>
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(result))
    if (req.url === '/api/v1/devices/activate') {
      if (body.code === original && !revoked) {
        installation = body.installationId
        return reply({ credential: first, workspace: old })
      }
      if (
        revoked &&
        body.code === newCode &&
        body.releaseId === releaseId &&
        body.installationId === installation &&
        !body.recovery
      )
        return reply({ credential: second, workspace: fresh })
    }
    if (
      req.url === '/api/v1/devices/release' &&
      body.installationId === installation &&
      body.deviceId === serverId
    ) {
      checks++
      return reply(revoked ? { state: 'released', releaseId } : { state: 'revoke' })
    }
    if (req.url === '/api/v1/devices/workspace') {
      const prior = req.headers.authorization === 'Device ' + first
      if (prior && revoked) return reply({ code: 'RECOVERY_AVAILABLE' }, 401)
      if (prior || req.headers.authorization === 'Device ' + second)
        return reply({ ...(prior ? old : fresh), companyCode: prior ? 'ONE' : 'TWO', plan: 'Test' })
    }
    return reply({ code: 'UNAUTHENTICATED' }, 401)
  })
  await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve))
  const address = service.address()
  if (!address || typeof address === 'string') throw Error('Missing test service')
  const origin = 'http://127.0.0.1:' + address.port
  let app: ElectronApplication | undefined
  async function launch() {
    await app?.close()
    app = await _electron.launch({
      args: ['--user-data-dir=' + dir, '.'],
      env: { ...process.env, DESKTOP_API_ORIGIN: origin },
    })
    await app.evaluate(({ dialog }) => {
      dialog.showMessageBoxSync = () => 1
    })
    return app.firstWindow()
  }
  try {
    let page = await launch()
    await page.getByLabel('Activation code').fill(original)
    await page.getByText('Activate Software').click()
    await page.getByText('Continue Setup').click()
    await expect(page.getByText('Resume Setup')).toBeVisible({ timeout: 30000 })
    const change = () => page.getByRole('button', { name: 'Change Registration' }).click()
    await page.evaluate(() => window.desktop.appearance('compact'))
    const witness = join(dir, 'pending.sqlite')
    await writeFile(witness, 'unsynced')
    await change()
    await expect(page.getByRole('heading')).toHaveText('Registration change blocked')
    expect(checks).toBe(0)
    expect(await readFile(witness, 'utf8')).toBe('unsynced')
    await rm(witness)
    await page.getByText('Try again').click()
    await change()
    await expect(page.getByRole('heading')).toHaveText('Administrator revocation required')
    revoked = true
    await page.reload()
    await page.getByText('Enter New Activation Code').click()
    await change()
    await expect(page.getByRole('heading')).toHaveText('Activate Sigma ERP')
    page = await launch()
    await page.getByLabel('Activation code').fill(newCode)
    await page.getByText('Activate Software').click()
    await expect(page.getByText('Second Mill')).toBeVisible()
    await expect(page.getByText('First Mill')).toHaveCount(0)
    expect(checks).toBe(2)
  } finally {
    await app?.close()
    service.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
