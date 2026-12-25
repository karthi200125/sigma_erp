import assert from 'node:assert/strict'
export async function verifyRecords(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = async (name) => button(name).click()
  const link = (name) => page.getByRole('link', { name, exact: true }).click()
  const field = (name, value) => page.locator('dialog[open] [name="' + name + '"]').fill(value)
  const details = async (name) =>
    (name === 'Standard' ? page.locator('dialog.panel') : page)
      .getByRole('row')
      .filter({ hasText: name })
      .first()
      .getByRole('button', { name: 'View details and actions' })
      .click()
  const confirm = async (action) => {
    console.log('Checking', action)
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
  async function checkDialog() {
    const dialog = page.locator('dialog[open]').last()
    await dialog.waitFor()
    const bounds = await dialog.evaluate((el) => {
      const r = el.getBoundingClientRect(),
        body = el.querySelector('.modal-body')
      return [
        Math.abs(r.left + r.right - innerWidth),
        Math.abs(r.top + r.bottom - innerHeight),
        body.scrollWidth - body.clientWidth,
      ]
    })
    assert.ok(
      bounds.every((n) => n <= 2),
      'Dialog center and overflow ' + bounds,
    )
  }
  await button('Overview').waitFor()
  await page.setViewportSize({ width: 1366, height: 655 })
  await checkDialog()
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
    await checkDialog()
  }
  await page.setViewportSize({ width: 1366, height: 655 })
  await click('Settings')
  await click('Edit company information')
  await checkDialog()
  await field('company.city', 'Erode')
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
  await page.locator('#branch-reason').waitFor()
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
  await page.locator('#user-reason').waitFor()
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
  await details('Standard')
  await click('Assign paid plan')
  await page.locator('select[name=planId]').selectOption({ label: 'Standard' })
  await field('starts', date(-1))
  await field('ends', date(6))
  await confirm('subscription.assign')
  await details('Standard')
  await click('Record payment')
  await field('paid', date(-1))
  await field('reference', 'Receipt-101')
  await field('amount', '21.55')
  await field('method', 'Cash')
  await confirm('payment.record')
  await page.getByText('Receipt-101', { exact: true }).waitFor()
  await click('Activity')
  await page.getByText('payment.record', { exact: true }).waitFor()
  await close()
  for (const action of ['Suspend', 'Activate', 'Archive', 'Restore', 'Activate']) {
    await details('Test Textiles')
    await click(action)
    await confirm('company.status')
  }
  await page.getByRole('searchbox').fill('no-such-company')
  await click('Search')
  await page.getByText('No records found').waitFor()
  await page.getByRole('searchbox').fill('TT')
  await click('Search')
  await button('Export CSV').waitFor()
  const [download] = await Promise.all([page.waitForEvent('download'), click('Export CSV')])
  assert.equal(await download.failure(), null)
  await link('Subscriptions & Billing')
  for (const action of [
    'Suspend subscription',
    'Resume subscription',
    'Renew subscription',
    'Cancel at period end',
  ]) {
    await details('Test Textiles')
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
  }
}
