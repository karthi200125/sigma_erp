import { test, expect, _electron, type ElectronApplication } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID, randomBytes } from 'node:crypto'

test('activation survives interruption and relaunch in an isolated Windows profile', async () => {
  test.skip(process.platform !== 'win32', 'Requires Windows DPAPI')
  test.setTimeout(180000)
  const profile = await mkdtemp(join(tmpdir(), 'sigma-activation-'))
  const code = randomBytes(32).toString('hex'),
    credential = randomBytes(32).toString('hex')
  const workspace = {
    companyId: randomUUID(),
    branchId: randomUUID(),
    deviceId: randomUUID(),
    licenseId: randomUUID(),
    kind: 'SERVER',
    serverId: null,
    company: 'Test Mill',
    branch: 'East',
    deploymentMode: 'LOCAL',
    subscription: 'TRIAL',
    readOnly: false,
    ends: new Date(Date.now() + 86400000).toISOString(),
    entitlements: {
      maxBranches: 1,
      maxEmployees: 2,
      maxDevices: 1,
      storageMB: 1,
      offline: false,
      mobile: false,
      modules: '',
    },
  }
  const replacement = randomBytes(32).toString('hex'),
    renewed = randomBytes(32).toString('hex'),
    newId = randomUUID()
  let revoked = false,
    recoveryBody = '',
    updated = false
  let original = '',
    attempts = 0,
    blocked = false
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    res.setHeader('Content-Type', 'application/json')
    const data = JSON.parse(body)
    if (
      revoked &&
      req.url === '/api/v1/devices/workspace' &&
      req.headers.authorization === 'Device ' + credential
    ) {
      res.writeHead(401).end(JSON.stringify({ code: 'RECOVERY_AVAILABLE' }))
      return
    }
    if (req.url === '/api/v1/devices/activate' && data.recovery) {
      if (
        data.installationId !== JSON.parse(original).installationId ||
        data.recovery.deviceId !== workspace.deviceId ||
        data.recovery.companyId !== workspace.companyId ||
        data.code !== replacement
      ) {
        res.writeHead(401).end(JSON.stringify({ code: 'ACTIVATION_DENIED' }))
        return
      }
      if (!recoveryBody) {
        recoveryBody = body
        res.destroy()
        return
      }
      if (recoveryBody === body) {
        updated = true
        res.end(
          JSON.stringify({ credential: renewed, workspace: { ...workspace, deviceId: newId } }),
        )
        return
      }
    }
    if (
      updated &&
      req.url === '/api/v1/devices/workspace' &&
      req.headers.authorization === 'Device ' + renewed
    ) {
      res.end(
        JSON.stringify({ ...workspace, deviceId: newId, companyCode: 'MILL', plan: 'Starter' }),
      )
      return
    }
    if (
      req.url === '/api/v1/devices/activate' &&
      JSON.parse(body).kind === 'COMPUTER' &&
      JSON.parse(body).code === code
    ) {
      if (++attempts === 1) {
        original = body
        res.destroy()
        return
      }
      if (body === original) {
        res.end(JSON.stringify({ credential, workspace }))
        return
      }
    }
    if (
      req.url === '/api/v1/devices/workspace' &&
      req.headers.authorization === 'Device ' + credential &&
      JSON.parse(body).client === 'desktop' &&
      !blocked
    ) {
      res.end(JSON.stringify({ ...workspace, companyCode: 'MILL', plan: 'Starter' }))
      return
    }
    res.writeHead(401).end(JSON.stringify({ code: 'UNAUTHENTICATED' }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing loopback port')
  let app: ElectronApplication | undefined
  async function launch() {
    await app?.close()
    app = await _electron.launch({
      args: ['--user-data-dir=' + profile, '.'],
      env: {
        ...process.env,
        DESKTOP_API_ORIGIN: 'http://127.0.0.1:' + (typeof address === 'object' && address?.port),
      },
    })
    return app.firstWindow()
  }
  async function encrypted() {
    const file = await readFile(join(profile, 'activation-v1.bin'))
    for (const secret of [code, credential, JSON.parse(original).retrySecret])
      expect(file.includes(secret)).toBe(false)
  }
  try {
    let page = await launch()
    await expect(page.getByRole('heading')).toHaveText('Activate Sigma ERP')
    await expect(page.getByRole('button')).toBeDisabled()
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
    expect(await page.evaluate(() => Object.keys(window.desktop).sort())).toEqual([
      'activate',
      'continueSetup',
      'onProgress',
      'start',
      'version',
    ])
    const field = page.getByLabel('Activation code')
    await field.fill('bad')
    await field.press('Enter')
    await expect(page.getByRole('alert')).toContainText('64')
    await field.fill(code)
    await field.press('Enter')
    await expect(page.getByRole('heading')).toHaveText('Connection interrupted')
    await encrypted()
    page = await launch()
    await expect(page.getByRole('heading')).toHaveText('Activation successful')
    for (const value of ['Test Mill', 'MILL', 'East', 'Starter', 'Trial', 'Main Server', 'Local'])
      await expect(page.getByText(value, { exact: true })).toBeVisible()
    await encrypted()
    const display = await page.evaluate(async () =>
      JSON.stringify([await window.desktop.start(), localStorage, sessionStorage]),
    )
    expect(
      [credential, code, workspace.companyId, workspace.deviceId].some((item) =>
        display.includes(item),
      ),
    ).toBe(false)
    await page.getByText('Continue Setup').click()
    await expect(page.getByRole('heading')).toHaveText('Setup pending')
    page = await launch()
    await expect(page.getByRole('heading')).toHaveText('Setup pending')
    blocked = true
    await page.reload()
    await expect(page.getByRole('heading')).toHaveText('Device access restricted')
    const recover = page.getByText('Enter New Activation Code')
    await expect(recover).toHaveCount(0)
    blocked = false
    await page.getByText('Try again').click()
    await expect(page.getByRole('heading')).toHaveText('Setup pending')
    revoked = true
    await page.reload()
    await recover.click()
    await page.getByText('Cancel').click()
    await recover.click()
    await page.getByLabel('Activation code').fill(code)
    await page.getByText('Reactivate Software').click()
    await expect(page.getByRole('alert')).toContainText('denied')
    await page.getByLabel('Activation code').fill(replacement)
    await page.getByText('Reactivate Software').click()
    await expect(page.getByRole('heading')).toHaveText('Connection interrupted')
    page = await launch()
    await expect(page.getByRole('heading')).toHaveText('Setup pending')
    expect(updated).toBe(true)
    expect(attempts).toBe(2)
    await rm(join(profile, 'activation-v1.bin'))
    await page.reload()
    await expect(page.getByRole('heading')).toHaveText('Secure storage unavailable')
  } finally {
    await app?.close()
    server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
})
