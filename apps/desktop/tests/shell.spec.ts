import { test, expect, _electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('offline shell fits desktop sizes and filters navigation on account change', async () => {
  test.setTimeout(240000)
  const profile = await mkdtemp(join(tmpdir(), 'sigma-visual-'))
  const app = await _electron.launch({
    args: ['--user-data-dir=' + profile, '.'],
    env: { ...process.env, DESKTOP_API_ORIGIN: 'http://localhost:1' },
  })
  try {
    const page = await app.firstWindow()
    const failures: string[] = []
    page.on('pageerror', (e) => failures.push(e.message))
    await page.context().setOffline(true)
    // Test-only renderer fixture. No credentials, server calls or activation records.
    await app.evaluate(({ ipcMain }) => {
      for (const channel of ['device:start', 'user:action']) ipcMain.removeHandler(channel)
      ipcMain.handle('device:start', () => ({
        page: 'pending',
        details: { company: 'Test Mill', kind: 'SERVER', deploymentMode: 'LOCAL', offline: true },
        setup: { mode: 'server', status: 'complete' },
      }))
      let owner = true
      ipcMain.handle('user:action', (_, request) => {
        if (request.action === 'switch') owner = false
        if (request.action === 'lock') return { state: 'locked' }
        return {
          state: 'signedIn',
          offline: true,
          profile: {
            name: owner ? 'Karthikeyan' : 'Test Employee',
            roles: owner ? ['COMPANY_OWNER'] : ['EMPLOYEE'],
            permissions: [],
            branchId: 'test',
            branches: [{ id: 'test', name: 'Main Branch' }],
          },
        }
      })
    })
    await page.reload()
    const modules = page.getByRole('navigation', { name: 'Modules' })
    await expect(modules).toBeVisible()
    await expect(modules.getByRole('button')).toHaveCount(12)
    const client = await page.context().newCDPSession(page)
    for (const [width, height, scale] of [
      [1366, 768, 1],
      [1280, 720, 1],
      [1920, 1080, 1],
      [1093, 614, 1.25],
      [911, 512, 1.5],
    ] as const) {
      await client.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: scale,
        mobile: false,
      })
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise(requestAnimationFrame)
      })
      const metrics = await page.evaluate(() => {
        const nav = document.querySelector('header nav')!
        const main = document.querySelector('.erp main')!
        const header = document.querySelector('.erp header')!
        return {
          width: document.documentElement.scrollWidth,
          top: main.getBoundingClientRect().top,
          nav: nav.getBoundingClientRect().left,
          overflow: nav.scrollWidth - nav.clientWidth,
          header: header.scrollWidth,
        }
      })
      if (width === 1366) {
        expect(metrics.nav).toBeGreaterThan(398)
        expect(
          await page.locator('.erp main').evaluate((el) => el.scrollHeight > el.clientHeight),
        ).toBe(true)
      }
      expect(metrics.width).toBe(width)
      expect(metrics.top).toBe(68)
      expect(metrics.header).toBeLessThanOrEqual(width)
      if (width >= 1280) expect(metrics.overflow).toBeLessThanOrEqual(1)
      await page.screenshot({ path: join('../../.turbo', 'shell-' + width + '.png') })
    }
    const toggle = page.getByLabel('Toggle sidebar')
    await toggle.click()
    await expect(page.locator('#sidebar')).toBeHidden()
    await toggle.click()
    await expect(page.locator('#sidebar')).toBeVisible()
    const content = page.locator('.erp main')
    await content.focus()
    await page.keyboard.press('End')
    await expect.poll(() => content.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
    await modules.getByText('Settings').click()
    await expect(page.getByRole('heading', { name: 'My Profile', exact: true })).toBeVisible()
    await page.keyboard.press('Control+k')
    await page.keyboard.type('weaver ledger')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { name: 'Weaver Ledger' })).toBeVisible()
    await page.getByRole('button', { name: 'User profile' }).click()
    await page.locator('.profile').getByLabel('Appearance').click()
    await page.getByText('Large', { exact: true }).click()
    await page.keyboard.press('Escape')
    const zoom = () =>
      app.evaluate(({ BrowserWindow }) =>
        Math.round(BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor() * 100),
      )
    for (const [w, h, dpi, percent] of [
      [1280, 720, 1, 80],
      [1366, 768, 1.25, 120],
      [1920, 1080, 1.5, 150],
      [1280, 720, 1.5, 150],
      [520, 420, 1, 150],
    ] as const) {
      await page.keyboard.press('Control+0')
      for (let step = 0; step < Math.abs(percent - 100) / 10; step++)
        await page.keyboard.press(percent > 100 ? 'Control+=' : 'Control+-')
      await expect.poll(zoom).toBe(percent)
      await client.send('Emulation.setDeviceMetricsOverride', {
        width: Math.round(w / dpi),
        height: Math.round(h / dpi),
        deviceScaleFactor: dpi,
        mobile: false,
      })
      await page.evaluate(() => new Promise(requestAnimationFrame))
      const bounds = await page.evaluate(() => ({
        full: document.documentElement.scrollWidth,
        width: innerWidth,
        main: document.querySelector('.erp main')!.clientHeight,
      }))
      expect(bounds.full).toBeLessThanOrEqual(bounds.width + 1)
      expect(bounds.main).toBeGreaterThan(80)
      await expect(page.getByRole('heading', { name: 'Weaver Ledger' })).toBeVisible()
    }
    await page.keyboard.press('Control+0')
    await client.send('Emulation.clearDeviceMetricsOverride')
    await expect(page.locator('#sidebar')).toBeVisible()
    await page.getByRole('button', { name: 'User profile' }).click()
    await page.getByText('Switch user').click()
    await expect(modules.getByText('Weaving')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Workspace', exact: true })).toBeVisible()
    await page.getByPlaceholder('Search operations').fill('Weaver')
    await expect(page.getByText('No matching pages')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'User profile' }).click()
    await page.getByText('Lock', { exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Session locked' })).toBeVisible()
    expect(failures).toEqual([])
  } finally {
    await app.close()
    await rm(profile, { force: true, recursive: true, maxRetries: 5 })
  }
})
