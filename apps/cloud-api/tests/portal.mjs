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
const app = new Hono().route(
  adminPath,
  admin((_, task) => db.transaction(task)),
)
const server = createServer(async (req, res) => {
  try {
    if (req.url.startsWith('/api/')) {
      const parts = []
      for await (const part of req) parts.push(part)
      const response = await app.request(
        origin + req.url,
        { headers: req.headers, body: Buffer.concat(parts), method: req.method },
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
  page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => console.error(e.message))
  await page.goto(origin)
  const field = (name, v) => page.locator('[name="' + name + '"]').fill(v)
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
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
  await field('terms.currency', 'INR')
  await field('confirm', 'plan.save')
  await click('Confirm')
  await page.locator('dialog').waitFor({ state: 'hidden' })
  await page.getByRole('link', { name: 'Plans & Features' }).click()
  await click('View details and actions')
  await click('Publish plan')
  await field('confirm', 'plan.status')
  await click('Confirm')
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Companies' }).click()
  await click('Add company')
  for (const [k, v] of Object.entries({
    'company.name': 'Test Textiles',
    'company.code': 'TT',
    'owner.fullName': 'Sample Owner',
    'owner.email': 'owner@example.org',
    'branch.name': 'Main',
    'branch.code': 'HQ',
    starts: '2026-01-01T09:00',
    ends: '2027-01-01T09:00',
    confirm: 'company.create',
  }))
    await field(k, v)
  await page.locator('[name=planId]').selectOption({ label: 'Standard' })
  await click('Confirm')
  await click('Done')
  await page.getByRole('button', { name: /Test Textiles/ }).waitFor()
  await page.reload()
  await page.getByRole('button', { name: /Test Textiles/ }).waitFor()
  await page.screenshot({ path: '../../.turbo/companies.png' })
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
  await click('Toggle navigation')
  await page.getByRole('link', { name: 'Dashboard' }).click()
  await page.locator('.profile summary').click()
  await click('Log out')
  await page.getByText('Sign in', { exact: true }).waitFor()
  console.log('Portal browser test passed')
} finally {
  await browser?.close()
  server.close()
  await pg.close()
}
