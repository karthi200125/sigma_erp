import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { sessions } from '@saree/db-postgres'
import { eq } from 'drizzle-orm'
import { secret } from './profile.mjs'
const manage = (page, change) =>
  page.evaluate(
    (change) => window.desktop.user({ action: 'manage', ...(change ? { change } : {}) }),
    change,
  )
export async function checkDirectory(page, employee, db, password) {
  const read = async () => {
    const result = await manage(page)
    assert.equal(result.state, 'management')
    assert.equal(result.error, undefined)
    assert(result.data)
    return result.data
  }
  const change = async (version, operation, error) => {
    const result = await manage(page, { operation, reason: 'Disposable test', version })
    assert.equal(result.state, 'management')
    assert.equal(result.error, error)
    return result
  }
  const first = await read()
  const admin = {
    kind: 'create',
    username: 'supervisor',
    fullName: 'Test Supervisor',
    role: 'COMPANY_ADMIN',
  }
  await db
    .update(sessions)
    .set({ createdAt: new Date(Date.now() - 310000) })
    .where(eq(sessions.id, first.sessions[0].id))
  await change(first.version, admin, 'password')
  const created = await manage(page, {
    operation: admin,
    reason: 'New administrator',
    version: first.version,
    password,
  })
  assert(created.password)
  await change(first.version, admin, 'conflict')
  const second = await read()
  await change(second.version, admin, 'capacity')
  await change(
    second.version,
    { kind: 'REVOKE', id: first.members.find((m) => m.role === 'COMPANY_OWNER').id },
    'forbidden',
  )
  const job = await change(second.version, {
    kind: 'template',
    name: 'Branch viewer',
    permissions: ['branches.read'],
  })
  const third = await read()
  const access = {
    kind: 'access',
    id: employee,
    allowed: [],
    denied: [],
    branches: [third.branches[0].id],
    devices: [third.devices[0].id],
    templateId: job.target,
  }
  await change(third.version, { ...access, branches: [randomUUID()] }, 'forbidden')
  await change(third.version, { ...access, devices: [randomUUID()] }, 'invalid')
  await change(third.version, { ...access, allowed: ['employees.read'] }, 'forbidden')
  await change(third.version, { ...access, devices: [] })
  const fourth = await read()
  await change(fourth.version, { kind: 'delete', id: job.target }, 'invalid')
  await change(fourth.version, {
    ...access,
    devices: [],
    id: created.target,
    templateId: null,
    allowed: ['employees.read', 'employees.update', 'roles.manage', 'branches.read'],
  })
  assert((await read()).events.some((v) => v.event === 'directory.access'))
  console.log(
    'Verified account creation, capacity, protection, conflict, scope and template assignment',
  )
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await page
    .getByRole('navigation', { name: 'Modules' })
    .getByText('Settings', { exact: true })
    .click()
  for (const [name, file] of [
    ['User Management', 'users'],
    ['Access & Permissions', 'access'],
    ['Role Templates', 'templates'],
    ['Sessions & Devices', 'sessions'],
    ['Activity Logs', 'activity'],
  ]) {
    await page
      .getByRole('navigation', { name: 'Pages' })
      .getByText(name, { exact: true })
      .press('Enter')
    await page.getByRole('heading', { name, exact: true }).waitFor({ timeout: 15000 })
    await page.locator('.directory table').first().waitFor({ timeout: 20000 })
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    )
    if (file === 'access') {
      const check = page.getByRole('checkbox', { name: 'View branches', exact: true })
      await check.focus()
      await page.keyboard.press('Space')
      assert.equal(await check.getAttribute('aria-checked'), 'false')
      assert.equal(await page.getByRole('checkbox', { name: 'Add branches' }).count(), 0)
      await page.getByText('Discard', { exact: true }).click()
      assert.equal(await check.getAttribute('aria-checked'), 'true')
    }
    if (process.env.SIGMA_CAPTURE) {
      for (const [width, height, deviceScaleFactor] of [
        [1280, 720, 1],
        [1920, 1080, 1],
        [1093, 614, 1.25],
        [911, 512, 1.5],
        [1366, 768, 1],
      ]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor,
          mobile: false,
        })
        await page.waitForTimeout(200)
        const issues = await page.evaluate(() =>
          Array.from(
            document.querySelectorAll(
              '.directory, .directory fieldset, .matrix, .directory-list,.editor,.table-scroll,.save-bar,.editor-body',
            ),
          )
            .filter((n) => n.scrollWidth > n.clientWidth + 2)
            .map((n) => n.className),
        )
        if (issues.length) console.log('Horizontal overflow', file, width, issues.join(','))
        await page.screenshot({
          path: join(
            import.meta.dirname,
            '../../../.turbo/' + file + (width === 1366 ? '' : '-' + width) + '.png',
          ),
        })
      }
    }
  }
  await cdp.detach()
  return created.password
}
export async function checkDelegate(page, login, password, employee) {
  await login('supervisor', password)
  await page.getByRole('heading', { name: 'Change password' }).waitFor()
  const next = secret()
  await page.locator('#password').fill(password)
  await page.locator('#next').fill(next)
  await page.locator('#confirm').fill(next)
  await page.getByRole('button', { name: 'Save password' }).click()
  await page.getByText('Password saved. Sign in to continue.').waitFor()
  await login('supervisor', next)
  await page.getByRole('navigation', { name: 'Modules' }).waitFor()
  const { data } = await manage(page)
  assert(data && data.events.length === 0 && data.devices.length === 0)
  assert(data.members.some((m) => m.id === employee))
  const result = await manage(page, {
    version: data.version,
    reason: 'Scope test',
    operation: {
      kind: 'edit',
      id: employee,
      username: 'operator',
      role: 'COMPANY_ADMIN',
      fullName: 'Test Employee',
    },
  })
  assert.equal(result.error, 'forbidden')
  const edited = await manage(page, {
    version: data.version,
    reason: 'Correct name',
    operation: {
      kind: 'edit',
      id: employee,
      username: 'operator',
      role: 'EMPLOYEE',
      fullName: 'Operator',
    },
  })
  assert(edited.target === employee)
  await page.getByRole('button', { name: 'User profile' }).click()
  await page.getByText('Sign out').click()
  await page.getByRole('heading', { name: 'Sign in' }).waitFor()
}

export async function checkTermination(page, login, password, employee) {
  await login('owner@example.org', password)
  await page.getByRole('navigation', { name: 'Modules' }).waitFor()
  const read = async () => (await manage(page)).data
  const change = async (operation) => {
    const result = await manage(page, {
      version: (await read()).version,
      reason: 'Session review',
      operation,
    })
    assert(result.target === employee)
  }
  const before = await read()
  const session = before.sessions.find((s) => s.member === employee)
  assert(session)
  await change({ kind: 'terminate', id: employee, session: session.id })
  assert(!(await read()).sessions.some((s) => s.id === session.id))
  await change({ kind: 'INACTIVE', id: employee })
  await change({ kind: 'ACTIVE', id: employee })
  await change({
    kind: 'access',
    id: employee,
    allowed: [],
    denied: ['branches.read'],
    branches: [before.branches[0].id],
    devices: [before.devices[0].id],
    templateId: before.templates[0].id,
  })
  await change({ kind: 'REVOKE', id: employee })
  assert((await read()).events.some((e) => e.event === 'directory.terminate'))
  console.log(
    'Verified scoped session termination, deactivation, restoration and device assignment',
  )
}
