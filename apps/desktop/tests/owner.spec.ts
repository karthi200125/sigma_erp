import { test, expect, _electron, type ElectronApplication } from '@playwright/test'
import { createServer } from 'node:http'
import { randomUUID, randomBytes } from 'node:crypto'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('a cloud owner can resume after a lost reply without creating a second account', async () => {
  test.skip(process.platform !== 'win32', 'Requires Windows DPAPI')
  const profile = await mkdtemp(join(tmpdir(), 'sigma-owner-'))
  const secret = () => randomBytes(32).toString('hex')
  const credential = secret(),
    invitation = secret(),
    password = secret()
  const workspace = {
    companyId: randomUUID(),
    branchId: randomUUID(),
    deviceId: randomUUID(),
    licenseId: randomUUID(),
    kind: 'DESKTOP',
    serverId: null,
    company: 'Test Mill',
    branch: 'East',
    deploymentMode: 'CLOUD',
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
  let saves = 0
  const server = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/api/v1/devices/activate')
      return res.end(JSON.stringify({ credential, workspace }))
    if (req.headers.authorization !== 'Device ' + credential) return res.writeHead(403).end()
    if (req.url === '/api/v1/devices/workspace')
      return res.end(JSON.stringify({ ...workspace, plan: 'Starter', companyCode: 'TEST' }))
    if (req.url !== '/api/v1/devices/owner' || body.companyId !== workspace.companyId)
      return res.writeHead(403).end()
    const action = body.request
    if (action.action === 'status')
      return res.end(JSON.stringify({ state: saves ? 'login' : 'pending' }))
    if (action.token !== invitation || saves) return res.end(JSON.stringify({ state: 'invalid' }))
    if (action.action === 'inspect')
      return res.end(
        JSON.stringify({ state: 'verified', name: 'Invited Owner', email: 'o***@example.org' }),
      )
    if (action.action === 'complete' && action.password === password) saves++
    res.destroy()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw Error('Loopback server unavailable')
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
  try {
    let page = await launch()
    await page.getByLabel('Activation code').fill(secret())
    await page.getByText('Activate Software').click()
    await page.getByText('Continue Setup').click()
    await page.getByLabel('Private invitation link').fill(secret())
    await page.getByText('Verify invitation').click()
    await expect(page.getByRole('alert')).toContainText('unavailable')
    await page.getByLabel('Private invitation link').fill('https://example.org/setup#' + invitation)
    await page.getByText('Verify invitation').click()
    await expect(page.getByText(/Invited Owner/)).toBeVisible()
    await page.getByLabel('New password').fill(password)
    await page.getByLabel('Confirm password').fill(secret())
    await page.getByText('Save password').click()
    await expect(page.getByRole('alert')).toContainText('do not match')
    await page.getByLabel('Confirm password').fill(password)
    await page.getByText('Save password').click()
    await page.getByText('Retry account check').click()
    await expect(page.getByRole('heading')).toHaveText('Owner login')
    const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    const saved = await readFile(join(profile, 'activation-v1.bin'))
    for (const value of [credential, invitation, password])
      expect(saved.includes(value) || storage.includes(value)).toBe(false)
    page = await launch()
    await expect(page.getByRole('heading')).toHaveText('Owner login')
    await page.getByText('Use another owner invitation').click()
    await expect(page.getByLabel('Private invitation link')).toHaveValue('')
    expect(saves).toBe(1)
  } finally {
    await app?.close()
    server.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 5 })
  }
})
