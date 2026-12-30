import assert from 'node:assert/strict'
export async function verifyRecords(page, registerDesktop) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = async (name) =>
    button(name)
      .or(page.locator('main').getByRole('link', { name, exact: true }))
      .click()
  const link = (name) => page.locator('aside').getByRole('link', { name, exact: true }).click()
  const field = (name, value) => page.locator('main [name="' + name + '"]').fill(value)
  const details = async (name) =>
    page
      .getByRole('row')
      .filter({ hasText: name })
      .first()
      .getByRole('button', { name: 'View details and actions' })
      .click()
  const confirm = async (action) => {
    console.log('Checking', action)
    if (
      ['company.edit', 'branch.save', 'member.create', 'member.edit', 'settings.save'].includes(
        action,
      )
    )
      await click('Review changes')
    if (await page.locator('[name=auditReason]').count())
      await field('auditReason', 'Operator verification')
    await field('confirm', action)
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/command')),
      click('Confirm'),
    ])
    assert.equal(response.status(), 200, action)
    await button('Confirm').waitFor({ state: 'hidden' })
  }
  const close = () => button('Close').last().click()
  const date = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 16)
  await page.getByRole('button', { name: /Test Textiles/ }).click()
  async function checkPage() {
    await page.locator('main h1').waitFor()
    assert.equal(await page.locator('dialog[open]').count(), 0)
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Page overflow ' + page.url(),
    )
  }
  await page.locator('.company-page').waitFor()
  await click('Branches')
  await page.reload()
  await button('Add branch').waitFor()
  await click('Users')
  await button('Add user').waitFor()
  await page.goBack()
  await button('Add branch').waitFor()
  await page.goForward()
  await button('Add user').waitFor()
  await click('Overview')
  await page.setViewportSize({ width: 1366, height: 655 })
  await checkPage()
  await page.screenshot({ path: '../../.turbo/dialog-overview.png' })
  await page.setViewportSize({ width: 385, height: 810 })
  for (const tab of [
    'Overview',
    'Branches',
    'Users',
    'Subscription',
    'Usage',
    'Devices',
    'Activity',
    'Settings',
  ]) {
    await click(tab)
    await page
      .locator('.tabs [aria-current=page]')
      .getByText(tab, { exact: true })
      .or(page.locator('.tabs [aria-current=page]').filter({ hasText: tab }))
      .first()
      .waitFor()
    await checkPage()
  }
  await page.setViewportSize({ width: 1366, height: 655 })
  await click('Devices')
  await button('Generate code').click()
  await field('reason', 'Isolated installation')
  await field('confirm', 'issue')
  await click('Confirm')
  await page.locator('.activation-value').waitFor()
  assert.match(await page.locator('.activation-value').innerText(), /^[a-f0-9]{64}$/)
  await click('Done')
  await click('Activation codes')
  await page.reload()
  await click('Revoke code')
  await field('reason', 'Invalidated by test')
  await field('confirm', 'revokeCode')
  await click('Confirm')
  await page.getByRole('table').getByText('revoked', { exact: true }).waitFor()
  await click('Device activity')
  await page.getByText('Invalidated by test', { exact: true }).waitFor()
  await click('Registered devices')
  const deviceAction = async (label, action) => {
    await click(label)
    await field('reason', 'Isolated registration check')
    await field('confirm', action)
    await click('Confirm')
    if (action === 'issue' || action === 'replace') {
      const value = page.locator('.activation-value')
      await value.waitFor()
      await registerDesktop(await value.innerText())
      await click('Done')
      await page.reload()
    } else await button('Confirm').waitFor({ state: 'hidden' })
  }
  await deviceAction('Generate code', 'issue')
  await deviceAction('Block', 'block')
  await deviceAction('Unblock', 'unblock')
  await deviceAction('Replace', 'replace')
  await deviceAction('Revoke', 'revoke')
  await page.getByLabel('Filter by status').selectOption('REVOKED')
  await page.locator('tbody .REVOKED').nth(1).waitFor()
  await click('Settings')
  await click('Edit company information')
  await page.locator('.editor-page').waitFor()
  await checkPage()
  await field('company.city', 'Erode')
  page.once('dialog', (dialog) => dialog.dismiss())
  await link('Dashboard')
  const city = page.locator('main [name="company.city"]')
  assert.equal(await city.inputValue(), 'Erode')
  await page.route(
    '**/admin/command',
    (route) => route.fulfill({ status: 409, json: { code: 'CONFLICT' } }),
    { times: 1 },
  )
  await click('Review changes')
  if (await page.locator('[name=auditReason]').count())
    await field('auditReason', 'Operator verification')
  await field('confirm', 'company.edit')
  await click('Confirm')
  await page.getByText(/Your draft is still here/).waitFor()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  assert.equal(await city.inputValue(), 'Erode')
  await confirm('company.edit')
  await click('Overview')
  await page.getByText('Erode', { exact: true }).waitFor()
  await click('Branches')
  await details('Main')
  assert.ok(await button('Deactivate').isDisabled())
  assert.ok(await button('Archive').isDisabled())
  await close()
  await click('Add branch')
  await field('branch.code', 'BR')
  await field('branch.name', 'Showroom')
  await confirm('branch.save')
  await page.locator('#capacity-reason').waitFor()
  assert.ok(await button('Add branch').isDisabled())
  await page.screenshot({ path: '../../.turbo/dialog-branches.png' })
  await details('Showroom')
  await click('Edit branch')
  await field('branch.name', 'Outlet')
  await confirm('branch.save')
  await click('Users')
  await click('Add user')
  await field('fullName', 'Employee')
  await field('username', 'sales')
  await page.getByRole('checkbox', { name: 'Outlet' }).check()
  await confirm('member.create')
  const setup = await page.locator('dialog code').innerText()
  await click('Done')
  const userPage = await page.context().browser().newPage()
  try {
    await userPage.goto(setup)
    await userPage.locator('[name=password]').fill(crypto.randomUUID())
    await userPage.getByRole('button', { name: 'Save password' }).click()
    await userPage.getByText(/Password saved/).waitFor()
  } finally {
    await userPage.close()
  }
  await page.locator('#capacity-reason').waitFor()
  assert.ok(await button('Add user').isDisabled())
  await details('sales')
  await click('Edit role & branches')
  await page.locator('select[name=role]').selectOption('COMPANY_ADMIN')
  await confirm('member.edit')
  await click('Subscription')
  await details('Standard')
  await click('Extend trial')
  await field('ends', date(28))
  await field('reason', 'Approved test extension')
  await confirm('subscription.extend')
  await click('Assign paid plan')
  await page.locator('select[name=planId]').selectOption({ label: 'Standard' })
  await field('starts', date(-1))
  await field('ends', date(6))
  await confirm('subscription.assign')
  await click('Record payment')
  await field('paid', date(-1))
  await field('reference', 'Receipt-101')
  await field('amount', '21.55')
  await field('method', 'Cash')
  await confirm('payment.record')
  await click('Company subscription')
  await page.getByText('Receipt-101', { exact: true }).waitFor()
  await click('Activity')
  await page.getByText('payment.record', { exact: true }).waitFor()
  await click('Settings')
  for (const action of ['Suspend', 'Activate', 'Archive', 'Restore', 'Activate']) {
    await click(action)
    await confirm('company.status')
  }
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByText('Companies', { exact: true })
    .click()
  await page.getByRole('searchbox').fill('no-such-company')
  await click('Search')
  await page.getByText('No records found').waitFor()
  await page.getByRole('searchbox').fill('TT')
  await click('Search')
  await button('Export CSV').waitFor()
  const [download] = await Promise.all([page.waitForEvent('download'), click('Export CSV')])
  assert.equal(await download.failure(), null)
  await link('Subscriptions & Billing')
  await details('Test Textiles')
  for (const action of [
    'Suspend subscription',
    'Resume subscription',
    'Renew subscription',
    'Cancel at period end',
  ]) {
    await click(action)
    if (action === 'Renew subscription') {
      await field('ends', date(35))
      await confirm('subscription.renew')
    } else {
      await field('reason', 'Manual review')
      await confirm('subscription.status')
    }
  }
  await link('Platform Users')
  await click('Create platform user')
  await field('fullName', 'Operator')
  await field('email', 'operator@example.org')
  await confirm('platform.invite')
  await click('Done')
  await details('Operator')
  await click('Edit profile')
  await field('phone', '123456789')
  await confirm('platform.edit')
  await link('Security & Audit')
  await page.getByText('platform.edit', { exact: true }).waitFor()
  await link('Platform Settings')
  await click('Edit profile')
  await field('phone', '987654321')
  await confirm('platform.edit')
  await page.getByText('987654321', { exact: true }).waitFor()
  await click('Edit settings')
  await field('value.email', 'support@example.org')
  await field('value.phone', '123456789')
  await field('value.currency', 'INR')
  await field('value.timezone', 'Asia/Kolkata')
  await confirm('settings.save')
  await page.getByText('support@example.org', { exact: true }).waitFor()
  for (const section of [
    'Licenses & Devices',
    'System Health',
    'Versions & Updates',
    'Support',
    'Backup Status',
  ]) {
    await link(section)
    await page.getByRole('heading', { name: section, exact: true }).waitFor()
    if (section === 'System Health') {
      await click('Check again')
      await page.getByText('ok', { exact: true }).waitFor()
    }
    if (section === 'Licenses & Devices') {
      await page
        .getByRole('button', { name: /Test Textiles/ })
        .first()
        .click()
      await page.getByRole('heading', { name: 'Registered devices' }).waitFor()
      await page.reload()
      await page.getByRole('heading', { name: 'Registered devices' }).waitFor()
      await checkPage()
    }
  }
}
