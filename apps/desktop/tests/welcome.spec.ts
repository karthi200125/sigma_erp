import { test, expect, _electron } from '@playwright/test'
test('isolated welcome screen', async () => {
  test.setTimeout(90000)
  const app = await _electron.launch({ args: ['.'] })
  try {
    const page = await app.firstWindow()
    await expect(page.getByRole('heading')).toHaveText('Welcome to Sigma ERP')
    await expect(page.getByText(/Desktop v/)).toBeVisible()
    expect(await page.evaluate(() => typeof window.require)).toBe('undefined')
  } finally {
    await app.close()
  }
})
