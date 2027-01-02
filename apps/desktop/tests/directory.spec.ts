import { test, expect, _electron } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('large and empty employee lists, keyboard editing and conflict recovery', async () => {
  test.setTimeout(180000)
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
      const branch = { id: crypto.randomUUID(), name: 'Long branch name '.repeat(6) }
      const members = Array.from({ length: 300 }, (_, i) => ({
        id: crypto.randomUUID(),
        name: 'Employee ' + i + ' ' + 'Long name '.repeat(7),
        username: 'account' + i,
        status: 'ACTIVE',
        role: 'EMPLOYEE',
        pending: false,
        protected: false,
        branches: [branch.id],
        devices: [],
        base: [],
        allowed: [],
        denied: [],
        templateId: null,
      }))
      ipcMain.handle('user:action', (_, req) =>
        req.action === 'manage'
          ? req.change
            ? { state: 'management', error: 'conflict' }
            : {
                state: 'management',
                data: {
                  members,
                  branches: [branch],
                  recent: true,
                  templates: [],
                  devices: [],
                  sessions: [],
                  events: [],
                  version: 'a'.repeat(64),
                },
              }
          : {
              state: 'signedIn',
              offline: false,
              profile: {
                name: 'Owner',
                roles: ['COMPANY_OWNER'],
                permissions: [],
                branchId: branch.id,
                branches: [branch],
              },
            },
      )
    })
    await page.reload()
    await page
      .getByRole('navigation', { name: 'Modules' })
      .getByText('Settings', { exact: true })
      .click()
    await page.getByRole('navigation', { name: 'Pages' }).getByText('Access & Permissions').click()
    const whole = page.getByRole('checkbox', { name: 'Branches whole page' })
    await whole.click()
    await expect(page.getByRole('checkbox', { name: 'Add branches' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await whole.click()
    await expect(
      page.getByRole('checkbox', { name: 'View branches', exact: true }),
    ).toHaveAttribute('aria-checked', 'false')
    for (const tab of [
      'Allowed Branches',
      'Allowed Devices',
      'Other Restrictions',
      'Page & Action Access',
    ]) {
      await page.getByRole('button', { name: tab, exact: true }).click()
      if (tab === 'Allowed Devices')
        await expect(page.getByRole('checkbox', { name: /Tablets/ })).toBeDisabled()
      if (tab === 'Other Restrictions')
        await expect(page.getByRole('checkbox', { name: /Working hours/ })).toBeDisabled()
    }
    const find = page.getByPlaceholder('Search employee')
    await find.fill('none found')
    await expect(page.getByText('No matching employees.')).toBeVisible()
    await find.fill('account299')
    await page.locator('.person').click()
    const view = page.getByRole('checkbox', { name: 'View branches', exact: true })
    await view.focus()
    await page.keyboard.press('Space')
    await expect(view).toHaveAttribute('aria-checked', 'true')
    await page.getByText('Save Changes', { exact: true }).click()
    await page.getByLabel('Reason').fill('Test concurrent update')
    await page.getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('draft is still open')
    await page.keyboard.press('Escape')
    await expect(view).toHaveAttribute('aria-checked', 'true')
    await page.getByText('Discard', { exact: true }).click()
    await expect(view).toHaveAttribute('aria-checked', 'false')
    await expect(find).toHaveValue('account299')
    await page.getByRole('navigation', { name: 'Pages' }).getByText('User Management').click()
    await page.getByPlaceholder('Search employee').fill('no results')
    await expect(page.getByText(/No matching employees. Try/)).toBeVisible()
  } finally {
    await app.close()
    await rm(profile, { recursive: true, force: true, maxRetries: 3 })
  }
})
