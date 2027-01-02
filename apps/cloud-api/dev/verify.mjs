import { checkDirectory, checkDelegate, checkTermination } from './directory.mjs'
import { devices, serverEnrollments } from '@saree/db-postgres'
import { createConnection } from 'node:net'
import { once } from 'node:events'
import { TOTP } from 'otpauth'
import { randomUUID as id } from 'node:crypto'
import { secret } from './profile.mjs'
import { strict as assert } from 'node:assert'

export async function exercise({ backend, credentials, service, args, env, play, restart }) {
  const socket = createConnection('\\\\.\\pipe\\sigma-lab-' + service.nonce)
  const reply = once(socket, 'data')
  socket.write(JSON.stringify({ capability: secret(), step: 'storage' }) + '\n')
  assert.equal((await reply)[0].toString(), 'restricted')
  socket.destroy()
  const jar = new Map()
  async function api(op, body, expected = 200) {
    const res = await fetch(backend.origin + '/api/v1/admin/' + op, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Origin: backend.origin,
        'X-Sigma-Admin': '1',
        'Content-Type': 'application/json',
        Cookie: [...jar].map(([k, v]) => k + '=' + v).join('; '),
      },
      body: JSON.stringify(body),
    })
    for (const entry of res.headers.getSetCookie()) {
      const [k, v] = entry.split(';')[0].split('=')
      jar.set(k, v)
    }
    if (res.status !== expected) {
      console.error(op, res.status)
      throw Error('LAB_API')
    }
    return res.json()
  }
  const challenge = await api('login', { email: backend.email, ...credentials })
  await api('verify', { code: new TOTP({ secret: challenge.secret }).generate() })
  const command = (action, fields, requestId = id()) =>
    api('command', {
      command: { action, ...fields },
      confirm: action,
      requestId,
      reason: 'Disposable development verification',
    })
  const planId = id(),
    companyId = id()
  await command(
    'plan.save',
    {
      name: 'Local lab',
      terms: {
        monthly: '10',
        yearly: '100',
        currency: 'INR',
        trialDays: 14,
        maxBranches: 2,
        maxEmployees: 3,
        maxDevices: 2,
        storageMB: 100,
        offline: true,
        mobile: false,
      },
    },
    planId,
  )
  await command('plan.status', { id: planId, status: 'PUBLISHED' })
  const invite = await command(
    'company.create',
    {
      company: { code: 'LAB', name: 'Disposable Mill' },
      branch: { name: 'Main', code: 'MAIN', deploymentMode: 'LOCAL', isHeadOffice: true },
      planId,
      owner: { email: 'owner@example.org', fullName: 'Test Owner' },
      status: 'TRIAL',
      pendingTrial: true,
    },
    companyId,
  )
  const branchId = (await api('branches', { companyId })).rows[0].id
  const employee = id()
  await command(
    'member.create',
    {
      companyId,
      role: 'EMPLOYEE',
      branches: [branchId],
      username: 'operator',
      fullName: 'Test Employee',
    },
    employee,
  )
  const { temporaryPassword } = await command('member.access', {
    companyId,
    id: employee,
    operation: 'TEMPORARY',
  })
  assert(temporaryPassword)
  const manage = (action, fields, status) =>
    api(
      'devices',
      {
        requestId: id(),
        confirm: action,
        command: { action, companyId, branchId, reason: 'Disposable test', ...fields },
      },
      status,
    )
  const { code } = await manage('issue', { kind: 'SERVER' })
  console.log('Verified administrator MFA and LOCAL code issuance')
  let app, page
  async function launch() {
    await app?.close()
    app = await play._electron.launch({ args, env, timeout: 90000 })
    page = await app.firstWindow()
    page.setDefaultTimeout(90000)
  }
  try {
    await launch()
    await page.getByLabel('Activation code').waitFor()
    const checkZoom = async (key, expected) => {
      await page.keyboard.press('Control+' + key)
      await page.waitForFunction(
        (percent) =>
          document.querySelector('.appearance-trigger')?.textContent?.includes(percent + '%'),
        expected,
        { timeout: 15000 },
      )
      assert.equal(
        await app.evaluate(({ BrowserWindow }) =>
          Math.round(BrowserWindow.getAllWindows()[0].webContents.getZoomFactor() * 100),
        ),
        expected,
      )
    }
    await checkZoom('-', 90)
    await checkZoom('=', 100)
    await checkZoom('Shift+Equal', 110)
    await checkZoom('0', 100)
    // Lose exactly one successful response after a real commit. No fabricated API results.
    await app.evaluate(() => {
      const originalFetch = globalThis.fetch
      globalThis.fetch = async (...args) => {
        const result = await originalFetch(...args)
        if (result.ok && result.url.endsWith('/api/v1/devices/activate')) {
          globalThis.fetch = originalFetch
          await result.arrayBuffer()
          throw new Error('Interrupted transport')
        }
        return result
      }
    })
    await page.getByLabel('Activation code').fill(code)
    await page.getByText('Activate Software').click()
    await page.getByText('Local lab unavailable').waitFor()
    // The scheduler must reuse the sealed retry secret without a second submission.
    await page.getByText('Continue Setup').waitFor()
    assert.equal((await backend.db.select({ id: devices.id }).from(devices)).length, 1)
    await manage('issue', { kind: 'SERVER' }, 409)
    await page.getByText('Continue Setup').click()
    await page.getByText('Resume Setup').waitFor()
    await app.close()
    app = undefined
    ;({ service, backend } = await restart())
    await launch()
    // An interrupted lab setup resumes from disk after fresh authorization.
    await page.getByLabel('Private invitation link').fill(invite.token)
    assert(await service.check())
    await page.getByText('Verify invitation').click()
    const password = secret()
    await page.getByLabel('New password').fill(password)
    await page.getByLabel('Confirm password').fill(password)
    await page.getByText('Save password').click()
    await page.getByRole('heading', { name: 'Sign in' }).waitFor()
    const login = async (identifier, pwd) => {
      await page.locator('#identifier').fill(identifier)
      await page.locator('#password').fill(pwd)
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    }
    await login('owner@example.org', password)
    await page.getByRole('navigation', { name: 'Modules' }).waitFor()
    await page.getByText(/Step 1 of 5/).waitFor()
    await page.getByRole('button', { name: 'Skip for Now' }).click()
    await page.getByRole('button', { name: 'Confirm', exact: true }).click()
    await page.getByRole('heading', { name: 'Owner Dashboard', exact: true }).waitFor()
    const adminPassword = await checkDirectory(page, employee, backend.db, password)
    const readId = async () =>
      (await backend.db.select({ id: serverEnrollments.databaseId }).from(serverEnrollments))[0].id
    const settings = () =>
      page.evaluate(() => window.desktop.user({ action: 'manage', settings: {} }))
    assert.equal((await settings()).configuration.paused, true)
    const original = await readId()
    assert(original)
    await app.close()
    app = undefined
    ;({ service, backend } = await restart())
    await launch()
    await page.getByRole('navigation', { name: 'Modules' }).waitFor()
    assert.equal((await settings()).configuration.paused, true)
    await page.getByRole('button', { name: 'User profile' }).click()
    await page.getByText('Switch user').click()
    await login('owner@example.org', secret())
    await page.getByRole('alert').waitFor()
    await login('owner@example.org', password)
    await page.getByRole('navigation', { name: 'Modules' }).waitFor()
    await page.getByRole('button', { name: 'User profile' }).click()
    await page.getByText('Sign out').click()
    await page.getByRole('heading', { name: 'Sign in' }).waitFor()
    await checkDelegate(page, login, adminPassword, employee)
    await login('operator', temporaryPassword)
    await page.getByRole('heading', { name: 'Change password' }).waitFor()
    const newPassword = secret()
    await page.locator('#password').fill(temporaryPassword)
    await page.locator('#next').fill(newPassword)
    await page.locator('#confirm').fill(newPassword)
    await page.getByRole('button', { name: 'Save password' }).click()
    await page.getByText('Password saved. Sign in to continue.').waitFor()
    await login('operator', newPassword)
    await page.getByRole('navigation', { name: 'Modules' }).waitFor()
    assert.equal(
      (await page.evaluate(() => window.desktop.user({ action: 'manage' }))).error,
      'forbidden',
    )
    await page.getByRole('button', { name: 'User profile' }).click()
    await page.getByText('Sign out').click()
    const send = backend.send
    backend.send = (url, init) =>
      url.endsWith('/api/v1/devices/user')
        ? Promise.reject(new TypeError('Connection lost'))
        : send(url, init)
    try {
      await login('operator', newPassword)
      await page.getByRole('navigation', { name: 'Modules' }).waitFor()
      await page.getByText('Offline', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'User profile' }).click()
      await page.getByText('Sign out').click()
    } finally {
      backend.send = send
    }
    await checkTermination(page, login, password, employee)
    assert.equal(await readId(), original)
    assert(await service.check())
    const [{ deviceId }] = await backend.db.select({ deviceId: devices.id }).from(devices)
    await manage('revoke', { deviceId })
    assert.equal(await service.check(), false)
    await page.reload()
    await page.getByText('Enter New Activation Code').waitFor()
    console.log(
      'Verified encrypted setup, interruption, duplicate prevention, owner setup, full restart and revocation',
    )
  } catch (error) {
    console.log(
      'Failure stage',
      error.name,
      await page
        ?.getByRole('heading')
        .first()
        .innerText({ timeout: 1000 })
        .catch(() => ''),
    )
    console.log('Verification location', String(error.stack).match(/verify[.]mjs:[0-9]+/)?.[0])
    throw error
  } finally {
    await app?.close()
  }
}
