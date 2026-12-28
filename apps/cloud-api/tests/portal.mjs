import { verifyRecords } from './portal-workflows.mjs'
import { activate } from '../src/devices/activation.ts'
import { createApp } from '../src/auth/routes.ts'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { TOTP } from 'otpauth'
import * as s from '@saree/db-postgres'
import { companyPermissions } from '@saree/permissions'
import { admin } from '../src/admin/routes.ts'
import { adminPath } from '@saree/api-contracts/admin'
import { Hono } from 'hono'
const { chromium } = createRequire(new URL('../../desktop/package.json', import.meta.url))(
  '@playwright/test',
)
const pg = new PGlite(),
  db = drizzle(pg)
await migrate(db, { migrationsFolder: '../../packages/db-postgres/migrations' })
const userId = crypto.randomUUID(),
  email = 'test@example.com',
  password = s.randomSecret(),
  now = new Date()
await db.insert(s.users).values({
  id: userId,
  email,
  fullName: 'Test Administrator',
  passwordHash: await s.hashPassword(password),
  status: 'ACTIVE',
  createdAt: now,
  updatedAt: now,
})
await db.insert(s.platformRoles).values({ key: 'SUPER_ADMIN' })
await db.insert(s.platformUserRoles).values({ userId, roleKey: 'SUPER_ADMIN' })
await db.insert(s.permissions).values(companyPermissions.map((key) => ({ key })))
const health = createApp(() => db)
const app = new Hono().route(
  adminPath,
  admin((_, task) => db.transaction(task)),
)
const server = createServer(async (req, res) => {
  try {
    if (req.url.startsWith('/api/')) {
      const parts = []
      for await (const part of req) parts.push(part)
      const response = await (req.url === '/api/v1/health' ? health : app).request(
        origin + req.url,
        {
          headers: req.headers,
          body: parts.length ? Buffer.concat(parts) : undefined,
          method: req.method,
        },
        env,
      )
      res.writeHead(response.status, {
        'Content-Type': 'application/json',
        'Set-Cookie': response.headers.getSetCookie(),
      })
      res.end(await response.text())
      return
    }
    const asset = /^\/assets\/[a-zA-Z0-9_.-]+$/.test(req.url) ? req.url : '/index.html'
    const type = { js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2' }
    res.setHeader('Content-Type', type[asset.split('.').pop()] ?? 'text/html')
    res.end(await readFile('../admin/dist' + asset))
  } catch {
    res.writeHead(500)
    res.end()
  }
})
server.listen(0, 'localhost')
await once(server, 'listening')
const origin = 'http://localhost:' + server.address().port
const env = {
  ADMIN_ORIGIN: origin,
  ADMIN_ENROLLMENT_KEY: s.randomSecret(),
  ADMIN_MFA_KEY: btoa(s.randomSecret(16)),
}
let browser
try {
  browser = await chromium.launch(process.platform === 'win32' ? { channel: 'msedge' } : {})
  const page = await browser.newPage()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.name))
  await page.goto(origin)
  const field = (name, v) => page.locator('[name="' + name + '"]').fill(v)
  const click = (name) =>
    page
      .getByRole('button', { name, exact: true })
      .or(page.locator('main').getByRole('link', { name, exact: true }))
      .click()
  const sidebar = (name) => page.locator('aside').getByRole('link', { name, exact: true }).click()
  await page.getByText('Sign in', { exact: true }).waitFor()
  await page.screenshot({ path: '../../.turbo/login.png' })
  await field('email', email)
  await field('password', password)
  await click('Continue')
  await field('enrollmentKey', env.ADMIN_ENROLLMENT_KEY)
  await click('Continue')
  const secret = await page.locator('code').innerText()
  await field('code', new TOTP({ secret }).generate())
  await click('Verify')
  await click('I saved the codes')
  await page.getByRole('heading', { name: 'Dashboard', exact: true }).waitFor()
  await click('Create plan')
  await field('name', 'Standard')
  if (!(await page.getByRole('checkbox', { name: /Bank payments/ }).isDisabled()))
    throw Error('Planned features must be disabled')
  await page.locator('[name="terms.mobile"]').check()
  for (const key of [
    'monthly',
    'yearly',
    'trialDays',
    'maxBranches',
    'maxEmployees',
    'maxDevices',
    'storageMB',
  ])
    await field('terms.' + key, '10')
  if ((await page.locator('[name="terms.currency"]').inputValue()) !== 'INR')
    throw Error('Currency default')
  await page.getByText(/Annual savings.*110.00/).waitFor()
  await field('terms.yearly', '121')
  await page.getByText(/exceeds twelve monthly payments/).waitFor()
  await field('terms.yearly', '110')
  await page.locator('[name=storageUnit]').selectOption('GB')
  await page.getByRole('checkbox', { name: 'Unlimited devices' }).check()
  await click('Review changes')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  if ((await page.locator('[name="name"]').inputValue()) !== 'Standard') throw Error('Lost draft')
  await click('Review changes')
  await field('confirm', 'plan.save')
  await click('Confirm')
  await page.locator('dialog').first().waitFor({ state: 'hidden' })
  await sidebar('Plans & Features')
  await click('View details and actions')
  await click('Publish plan')
  await field('confirm', 'plan.status')
  await click('Confirm')
  await page.locator('dialog').first().waitFor({ state: 'hidden' })
  const details = async () => {
    await sidebar('Plans & Features')
    await click('Standard')
    await page.getByRole('heading', { name: 'Standard', exact: true }).waitFor()
  }
  const save = async (action) => {
    if (['plan.save', 'plan.revise'].includes(action)) await click('Review changes')
    await field('confirm', action)
    await click('Confirm')
    await page.locator('dialog').first().waitFor({ state: 'hidden' })
  }
  await sidebar('Plans & Features')
  await click('Features')
  await page.getByText('Feature availability').waitFor()
  await click('Plans')
  await details()
  await page.getByText('10 GB', { exact: true }).waitFor()
  await page.reload()
  await page.locator('main').getByText('Unlimited', { exact: true }).waitFor()
  if ((await page.locator('main').innerText()).includes('"maxDevices"')) throw Error('Raw terms')
  await click('Unpublish')
  await save('plan.status')
  await details()
  await click('Edit draft')
  if (!(await page.locator('[name="terms.mobile"]').isChecked()))
    throw Error('Mobile entitlement was not retained')
  await field('terms.monthly', '12.50')
  await field('terms.maxBranches', '2')
  await field('terms.maxEmployees', '2')
  await save('plan.save')
  await details()
  await click('Publish plan')
  await save('plan.status')
  await page.getByRole('link', { name: 'Companies' }).click()
  await click('Add company')
  for (const [k, v] of Object.entries({
    'company.name': 'Test Textiles',
    'company.code': 'TT',
    'owner.fullName': 'Sample Owner',
    'owner.email': 'owner@example.org',
    'branch.name': 'Main',
    'branch.code': 'HQ',
  }))
    await field(k, v)
  await page.locator('[name=manualTrial]').check()
  await page.locator('[name=planId]').selectOption({ label: 'Standard' })
  await click('Review changes')
  await field('confirm', 'company.create')
  await click('Confirm')
  await click('Done')
  await page.getByRole('button', { name: /Test Textiles/ }).waitFor()
  const companiesPath = '**/admin/companies'
  let release
  const delay = new Promise((resolve) => {
    release = resolve
  })
  await page.route(
    companiesPath,
    async (route) => {
      await delay
      await route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } })
    },
    { times: 1 },
  )
  await page.reload()
  await page
    .getByText(/Loading records/)
    .first()
    .waitFor()
  release()
  await click('Retry')
  await page.getByRole('button', { name: /Test Textiles/ }).waitFor()
  await page.screenshot({ path: '../../.turbo/companies.png' })
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw Error('Desktop layout overflow')
  await verifyRecords(page, async (code) => {
    const registered = await db.transaction((tx) =>
      activate(tx, {
        code,
        installationId: crypto.randomUUID(),
        retrySecret: s.randomSecret(),
        kind: 'COMPUTER',
      }),
    )
    if (!registered) throw new Error('Disposable desktop registration failed')
  })
  await sidebar('Plans & Features')
  await details()
  await click('Create revision')
  await field('terms.monthly', '20')
  await save('plan.revise')
  await details()
  await click('Publish revision')
  await save('plan.status')
  await details()
  await click('Version history')
  await page.locator('summary').filter({ hasText: 'Version 1' }).first().waitFor()
  await click('Archive plan')
  await save('plan.status')
  await details()
  await click('Restore plan')
  await save('plan.status')
  await details()
  await click('Duplicate plan')
  await field('name', 'Plus')
  await save('plan.duplicate')
  await sidebar('Plans & Features')
  await page.getByRole('button', { name: 'Plus', exact: true }).waitFor()
  await page.getByRole('link', { name: 'Platform Settings' }).click()
  await click('Register passkey')
  await page.getByText('Passkey saved').waitFor()
  await page.locator('.profile summary').click()
  await click('Log out')
  await field('email', email)
  await field('password', password)
  await click('Continue')
  await click('Use passkey')
  await page.getByRole('heading', { name: 'Platform Settings', exact: true }).waitFor()
  await page.setViewportSize({ width: 385, height: 810 })
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
    throw Error('Mobile layout overflow')
  await click('Toggle navigation')
  await page.getByRole('link', { name: 'Dashboard' }).click()
  await page.locator('.profile summary').click()
  await click('Log out')
  await page.getByText('Sign in', { exact: true }).waitFor()
  if (errors.length) throw Error('Browser errors: ' + errors.join(','))
  console.log('Portal browser test passed')
} finally {
  await browser?.close()
  server.close()
  await pg.close()
}
