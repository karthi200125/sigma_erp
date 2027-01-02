import { test, expect, _electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('company setup resumes and shared settings fit supported displays', async () => {
  test.setTimeout(360000)
  const profile = await mkdtemp(join(tmpdir(), 'sigma-directory-'))
  const app = await _electron.launch({
    args: ['--user-data-dir=' + profile, '.'],
    env: { ...process.env, DESKTOP_API_ORIGIN: 'http://localhost:1' },
  })
  try {
    const page = await app.firstWindow()
    await page.context().setOffline(true)
    // Test-only IPC fixture exercises renderer behavior without a customer profile or server.
    await app.evaluate(({ ipcMain }) => {
      for (const channel of ['device:start', 'user:action']) ipcMain.removeHandler(channel)
      ipcMain.handle('device:start', () => ({
        page: 'pending',
        details: { company: 'Test Mill', kind: 'SERVER', deploymentMode: 'LOCAL', offline: true },
        setup: { mode: 'server', status: 'complete' },
      }))

      const branch = {
        id: crypto.randomUUID(),
        name: 'Head Office',
        code: 'HO',
        address: '',
        phone: '',
        email: '',
        deploymentMode: 'LOCAL',
        isHeadOffice: true,
        archived: false,
        status: 'ACTIVE',
      }
      const data = {
        stage: 0,
        paused: false,
        existing: false,
        version: 'a'.repeat(64),
        storage: true,
        recent: true,
        canAdd: true,
        profile: {
          name: 'Test Mill',
          code: 'TEST',
          displayName: '',
          pan: '',
          gstin: '',
          pixels: null,
          address: '',
          city: 'Salem',
          state: '',
          district: '',
          pin: '',
          country: '',
          phone: '',
          email: '',
          businessType: '',
          website: '',
          address2: '',
          legalName: '',
          alternate: '',
        },
        branches: [branch],
        preferences: {
          date: 'DD/MM/YYYY',
          zone: 'Asia/Kolkata',
          currency: 'symbol',
          numbers: 'en-IN',
        },
      }
      const profile = {
        name: 'Test Owner',
        roles: ['COMPANY_OWNER'],
        permissions: [],
        branches: [branch],
        branchId: branch.id,
        companyId: crypto.randomUUID(),
        membershipId: crypto.randomUUID(),
        readOnly: false,
      }
      ipcMain.handle('user:action', (_, req) => {
        if (req.action !== 'manage') return { state: 'signedIn', offline: false, profile }
        const change = req.settings?.change
        if (!change) return { state: 'management', configuration: data }
        if (change.advance) data.stage++
        if (change.operation.kind === 'profile')
          Object.assign(data.profile, change.operation.fields)
        return { state: 'management', target: branch.id }
      })
    })
    page.on('dialog', (d) => void d.accept())
    await page.reload()
    const cdp = await page.context().newCDPSession(page)
    const capture = async (name: string) => {
      for (const [width, height, scale] of [
        [1366, 768, 1],
        [1280, 720, 1],
        [1920, 1080, 1],
        [1366, 768, 1.25],
        [1366, 768, 1.5],
      ] as const) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: Math.round(width / scale),
          height: Math.round(height / scale),
          deviceScaleFactor: scale,
          mobile: false,
        })
        await page.waitForTimeout(80)
        expect(
          await page.locator('.erp main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        ).toBeTruthy()
        if (process.env.SIGMA_CAPTURE)
          await page.screenshot({
            path: join('../../.turbo', name + '-' + width + '-' + scale + '.png'),
          })
      }
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1366,
        height: 768,
        deviceScaleFactor: 1,
        mobile: false,
      })
    }
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    for (let i = 0; i < 5; i++) {
      await page.getByText(new RegExp('Step ' + (i + 1) + ' of 5')).waitFor()
      if (i === 1) {
        await expect(page.getByLabel('City')).toHaveValue('Salem')
        await page.getByLabel('Display name').fill('Test textiles')
      }
      await capture('setup' + i)
      await button(i === 4 ? 'Finish setup' : 'Save & Continue').press('Enter')
      if (i === 1 || i === 3) await page.getByLabel('Reason for this change *').fill('Review')
      await button('Confirm').press('Enter')
      if (i === 1) {
        await page.getByText(/Step 3 of 5/).waitFor()
        await page.reload()
      }
    }
    await page.getByRole('heading', { name: 'Owner Dashboard', exact: true }).waitFor()
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByText('Settings', { exact: true })
      .press('Enter')
    for (const title of [
      'My Profile',
      'Password & Security',
      'Appearance',
      'Personal Preferences',
      'Company Profile',
      'Branch Management',
      'Business Preferences',
    ]) {
      await page
        .getByRole('navigation', { name: 'Pages' })
        .getByText(title, { exact: true })
        .press('Enter')
      await page.getByRole('heading', { name: title, exact: true }).waitFor()
      if (title === 'Company Profile')
        await expect(page.getByLabel('Display name')).toHaveValue('Test textiles')
      await capture(title.split(' ')[0]!)
      if (title === 'Business Preferences') {
        for (const density of ['large', 'compact', 'comfortable'] as const) {
          await page.evaluate((d) => window.desktop.appearance(d), density)
          for (const percent of [80, 90, 100, 110, 120, 130, 140, 150]) {
            await app.evaluate(
              ({ BrowserWindow }, zoom) =>
                BrowserWindow.getAllWindows()[0]!.webContents.setZoomFactor(zoom),
              percent / 100,
            )
            await page.waitForTimeout(70)
            expect(
              await page
                .locator('.erp main')
                .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            ).toBeTruthy()
          }
        }
      }
      if (title === 'Branch Management') {
        await button('Add branch').press('Enter')
        await capture('AddBranch')
      }
    }
  } finally {
    await app.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
  }
})
