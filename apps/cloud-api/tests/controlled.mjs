// Hosted Windows only. The service runs in SCM, Hono and PostgreSQL are disposable.
import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:https'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { workstation } from '../../desktop/src/main/lan.ts'
import { pair } from '../../../packages/lan/src/index.ts'
import { activation } from '../../desktop/src/main/activation.ts'
import { offlineCache } from '../../desktop/src/main/offline.ts'
import { vault } from '../../desktop/src/main/vault.ts'
import { seal, unseal } from '../../local-server/src/artifacts.ts'
import { devicePaths } from '@saree/api-contracts/devices'

function certificate() {
  const cert = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      '-',
      '-out',
      '-',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=IP:127.0.0.1',
    ],
    { windowsHide: true },
  )
  if (cert.status !== 0) throw Error('Disposable certificate unavailable')
  const pem = cert.stdout.toString()
  cert.stdout.fill(0)
  const ca = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/)?.[0]
  const key = pem.match(
    /-----BEGIN (?:RSA )?PRIVATE KEY-----[\s\S]+?-----END (?:RSA )?PRIVATE KEY-----/,
  )?.[0]
  if (!ca || !key) throw Error('Missing TLS material')
  return { cert: ca, key }
}
function installer(manifest, bootstrap) {
  const child = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-File', 'windows/verify.ps1'], {
    cwd: resolve('../local-server'),
    windowsHide: true,
    timeout: 190000,
  })
  const exit = once(child, 'exit').then(([code]) => code)
  child.stderr.resume()
  child.stdin.on('error', () => {})
  child.stdin.write(JSON.stringify({ manifest, bootstrap }) + '\n')
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  async function until(marker) {
    for (;;) {
      const { done, value } = await lines.next()
      if (done) throw Error('Installer stopped before ' + marker)
      if (/^SIGMA_PRIVATE_INTERFACES_\d+$/.test(value)) console.log(value)
      if (value === marker) return
      if (/^::error::[A-Za-z0-9 _,-]+$/.test(value)) console.log(value)
    }
  }
  return {
    until,
    signal: (message) => child.stdin.write(message + '\n'),
    close: () => child.stdin.end(),
    exit,
  }
}
export async function exercise({ code, keys, stage, route, reserve, desktopCode, block }) {
  if (process.env.RUNNER_ENVIRONMENT !== 'github-hosted' || process.platform !== 'win32')
    throw Error('Isolated Windows only')
  const tls = certificate()
  let offline = false,
    offlineRequests = 0,
    enrolled = false,
    ready = false,
    synced = false,
    reported = 0
  let reportRecovery
  const endpoint = createServer(tls, async (req, res) => {
    try {
      if (
        (req.url !== devicePaths.service &&
          req.url !== '/api/v1/sync' &&
          req.url !== '/api/v1/restore') ||
        req.method !== 'POST'
      ) {
        res.writeHead(404).end()
        return
      }
      if (offline) {
        offlineRequests++
        res.writeHead(503).end()
        return
      }
      let body = ''
      for await (const part of req) {
        body += part
        if (body.length > 524288) throw Error()
      }
      const action = JSON.parse(body).action
      const result = await route(req.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: req.headers.authorization ?? '',
        },
        body,
      })
      if (req.url === '/api/v1/restore' && reportRecovery) {
        const page = await result.clone().json()
        const p = page.manifest
        reportRecovery({
          stage:
            result.status === 425
              ? 'waiting'
              : !result.ok
                ? 'interrupted'
                : page.done
                  ? 'completed'
                  : page.file
                    ? 'files'
                    : page.events || page.changes
                      ? 'records'
                      : 'verifying',
          received: JSON.parse(body).offset,
          total: p ? p.events + p.changes + p.files : 0,
          checkpoint: p?.checkpoint,
        })
      }
      // Interrupt after the transaction committed, before delivering its response.
      if (result.ok && action === 'enroll' && !enrolled) {
        enrolled = true
        res.destroy()
        return
      }
      if (result.ok && req.url === '/api/v1/sync' && JSON.parse(body).finish) synced = true
      if (result.ok && action === 'ready') {
        reported++
        if (!ready) {
          ready = true
          res.destroy()
          return
        }
      }
      res.writeHead(result.status, { 'Content-Type': 'application/json' }).end(await result.text())
    } catch {
      res.destroy()
    }
  })
  endpoint.listen(0, '127.0.0.1')
  await once(endpoint, 'listening')
  const original = globalThis.fetch
  const dir = mkdtempSync(join(tmpdir(), 'sigma-desktop-'))
  const key = randomBytes(32)
  const profile = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => seal(key, 'document', 'test-profile', Buffer.from(value)),
    decryptString: (bytes) => unseal(key, 'document', 'test-profile', bytes).toString(),
  }
  let station
  let runner,
    interrupted = false,
    scope,
    installFailed = false
  const controlled = (data, installationId) => async (step, notify) => {
    if (step === 'storage') reportRecovery = notify
    if (
      data.kind !== 'SERVER' ||
      !data.entitlements.offline ||
      data.serverId !== data.deviceId ||
      data.deploymentMode !== 'LOCAL' ||
      data.readOnly
    )
      return 'restricted'
    const { companyId, branchId, deviceId, licenseId, kind, deploymentMode } = data
    const binding = {
      companyId,
      branchId,
      deviceId,
      licenseId,
      installationId,
      kind,
      deploymentMode,
    }
    if (scope && scope !== JSON.stringify(binding)) return 'existing'
    if (step === 'storage' && !runner) {
      scope = JSON.stringify(binding)
      const bootstrap = randomBytes(32).toString('hex')
      await reserve(deviceId, bootstrap)
      runner = installer({ binding, keys, port: endpoint.address().port, ca: tls.cert }, bootstrap)
      try {
        await runner.until('SIGMA_CONTROL_READY')
      } catch {
        installFailed = true
        return 'failed'
      }
    }
    if (installFailed) return 'failed'
    if (step === 'database' && !interrupted) {
      interrupted = true
      return 'interrupted'
    }
    if (step === 'authorize' && !enrolled) return 'restricted'
    if (step === 'connect') {
      const res = await original('http://127.0.0.1:3198/api/v1/ready', { redirect: 'error' })
      if (!res.ok || (await res.json()).status !== 'available') return 'failed'
    }
    if (step === 'report' && (!ready || (await stage()) !== 'READY')) return 'failed'
  }
  try {
    globalThis.fetch = (url, init) => route(new URL(url).pathname, init)
    const open = () =>
      activation(
        'http://localhost',
        vault(dir, profile),
        () => {},
        false,
        offlineCache(dir, profile, JSON.stringify(keys)),
        controlled,
      )
    assert.equal((await open()({ op: 'activate', code })).page, 'verified')
    assert.equal(await stage(), 'REGISTERED')
    const attempt = await open()({ op: 'continue' })
    assert.equal(attempt.setup?.issue, 'interrupted', 'Setup interrupted at ' + attempt.setup?.step)
    const resumed = await open()({ op: 'continue' })
    assert.equal(resumed.setup?.status, 'complete')
    assert.equal(resumed.setup.reference, attempt.setup.reference)
    assert.equal((await open()({ op: 'start' })).setup?.status, 'complete')
    assert.ok(enrolled && reported >= 2)
    for (let i = 0; i < 120 && !synced; i++)
      await new Promise((resolve) => setTimeout(resolve, 250))
    assert.ok(synced, 'controlled service sync')
    const workDir = join(dir, 'workstation')
    let address = '192.168.29.11'
    let multicast = false
    let previous = '',
      changes = 0
    function startStation() {
      station?.stop()
      station = workstation(
        workDir,
        profile,
        JSON.stringify(keys),
        (status) => {
          if (status.phase === 'connected' && previous !== 'connected') changes++
          previous = status.phase
        },
        {
          reachable: (ip) => ip.startsWith('192.168.29.'),
          discover: async () => (multicast ? [address] : []),
          pair: async (ip, ...args) => {
            if (ip !== address) throw Error('Old address')
            return pair('127.0.0.1', ...args)
          },
        },
      )
      return activation(
        'http://localhost',
        vault(workDir, profile),
        () => {},
        false,
        offlineCache(workDir, profile, JSON.stringify(keys)),
        undefined,
        station,
      )
    }
    const wait = async (predicate) => {
      const start = Date.now()
      while (!predicate()) {
        if (Date.now() - start > 20000) throw Error('LAN state timeout ' + previous)
        await new Promise((r) => setTimeout(r, 100))
      }
    }
    const client = startStation()
    assert.equal((await client({ op: 'activate', code: await desktopCode() })).page, 'verified')
    assert.equal((await client({ op: 'continue' })).setup?.mode, 'workstation')
    await wait(() => previous === 'unavailable')
    await station.manual('203.0.113.9')
    assert.equal(previous, 'invalid')
    await station.manual(address)
    await wait(() => changes === 1)
    multicast = true
    const workstationId = (await vault(workDir, profile).load()).deviceId
    offline = true
    globalThis.fetch = async () => {
      throw Error('Offline')
    }
    await startStation()({ op: 'start' })
    await wait(() => changes === 2)
    address = '192.168.29.12'
    runner.signal('restart')
    await runner.until('SIGMA_CONTROL_OFFLINE')
    assert.ok(offlineRequests > 0)
    await wait(() => changes >= 3)
    await block(workstationId)
    offline = false
    runner.signal('online')
    await runner.until('SIGMA_CONTROL_ONLINE')
    await wait(() => previous === 'denied')
    station.stop()
    runner.signal('finish')
    assert.equal(await runner.exit, 0)
    assert.ok(reported >= 3)
  } finally {
    station?.stop()
    globalThis.fetch = original
    runner?.close()
    endpoint.closeAllConnections()
    endpoint.close()
    key.fill(0)
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function replacementStore(binding, keys, enrolled, credential, send) {
  const { cipherProvider } = await import('../../local-server/src/cipher.ts')
  const { openStorage } = await import('../../local-server/src/storage.ts')
  const { createAuthority } = await import('../../local-server/src/authority.ts')
  const { reconstruct } = await import('../../local-server/src/restore.ts')
  const root = mkdtempSync(join(tmpdir(), 'replacement-'))
  const key = randomBytes(32),
    provider = process.env.SIGMA_CIPHER_CI === '1' ? cipherProvider(key) : undefined
  if (process.env.SIGMA_SETUP_CI === '1') assert.ok(provider)
  const storage = openStorage(root, binding, provider)
  const a = createAuthority(storage, keys)
  await a.acceptOnline(enrolled.offlineLicense, enrolled.serverTime)
  const databaseId = storage.db.$client
    .prepare('select database_id from local_authority')
    .get().database_id
  return {
    databaseId,
    async run() {
      try {
        const ok = await reconstruct(a, key, 'https://controlled.invalid', credential, send, {
          event: (_, e) => assert.equal(e.eventType, 'test.saved'),
          projection: () => assert.fail('late projection crossed checkpoint'),
          validate: (_, m) => assert.equal(m.events, 1),
        })
        assert.ok(ok)
        assert.equal(
          storage.db.$client.prepare('select count(*) as n from recovered_files').get().n,
          1,
        )
      } finally {
        storage.close()
        provider?.destroy()
        key.fill(0)
        rmSync(root, { recursive: true, force: true })
      }
    },
  }
}
