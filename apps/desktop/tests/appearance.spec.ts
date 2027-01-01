import { test, expect, _electron, type ElectronApplication } from '@playwright/test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('native zoom supersedes Chromium defaults, persists and leaves a form intact', async () => {
  test.setTimeout(240000)
  const dir = await mkdtemp(join(tmpdir(), 'sigma-appearance-'))
  let app: ElectronApplication | undefined
  async function launch() {
    await app?.close()
    app = await _electron.launch({
      args: ['--user-data-dir=' + dir, '.'],
      env: { ...process.env, DESKTOP_API_ORIGIN: 'http://localhost:1' },
    })
    const page = await app.firstWindow()
    await expect(page.getByLabel('Activation code')).toBeVisible()
    return page
  }
  const zoom = () =>
    app!.evaluate(({ BrowserWindow }) =>
      Math.round(BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor() * 100),
    )
  try {
    await writeFile(join(dir, 'appearance-v1.json'), '{"zoom":999,"density":"invalid"}')
    let page = await launch()
    const native = await app!.evaluate(({ screen, BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]!.webContents.setZoomLevel(-1.5)
      return screen.getPrimaryDisplay().scaleFactor
    })
    await page.reload()
    await expect.poll(zoom).toBe(100)
    await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeCloseTo(native, 2)
    const field = page.getByLabel('Activation code')
    await field.fill('test-input')
    const draft = await field.inputValue()
    const press = async (key: string, expected: number) => {
      await page.keyboard.press('Control+' + key)
      await expect.poll(zoom).toBe(expected)
    }
    await press('=', 110)
    await press('Shift+Equal', 120)
    await press('-', 110)
    await press('0', 100)
    await press('NumpadAdd', 110)
    await press('NumpadSubtract', 100)
    await press('NumpadAdd', 110)
    await press('Numpad0', 100)
    await expect(field).toHaveValue(draft)
    await page.getByRole('button', { name: 'Appearance' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('Large', { exact: true }).click()
    await expect(field).toHaveCSS('min-height', '44px')
    await dialog.getByLabel('Zoom in').click()
    await dialog.getByLabel('Zoom in').click()
    await expect.poll(zoom).toBe(120)
    await expect.poll(() => page.evaluate(() => devicePixelRatio)).toBeCloseTo(native * 1.2, 2)
    await page.keyboard.press('Escape')
    await expect(field).toHaveValue(draft)
    page = await launch()
    await expect.poll(zoom).toBe(120)
    await expect(page.locator('html')).toHaveAttribute('data-density', 'large')
    await page.getByRole('button', { name: 'Appearance' }).click()
    await page.getByText('Compact', { exact: true }).click()
    await expect(page.getByLabel('Activation code')).toHaveCSS('min-height', '32px')
    await page.getByText('Reset zoom', { exact: true }).click()
    await expect.poll(zoom).toBe(100)
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact')
    await press('-', 90)
    await press('-', 80)
    await press('-', 80)
    await expect(page.getByLabel('Zoom out')).toBeDisabled()
    for (let n = 90; n <= 150; n += 10) await press('=', n)
    await press('=', 150)
    await expect(page.getByLabel('Zoom in')).toBeDisabled()
    await press('0', 100)
  } finally {
    await app?.close()
    await rm(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
