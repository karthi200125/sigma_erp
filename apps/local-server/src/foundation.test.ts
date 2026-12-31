import { randomUUID, generateKeyPairSync, sign, createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import Database from 'better-sqlite3'
import { X509Certificate } from 'node:crypto'
import { lanDigest, lanBytes } from '@saree/api-contracts/devices'
import {
  advertise,
  discover,
  pair,
  pin,
  publicKey,
  sameSubnet,
  WebSocket,
  type Link,
} from '@saree/lan'
import { certificate, listenLan } from './lan'
import { machineSession } from './machine'
import { renewal } from './renewal'
import { cipherProvider } from './cipher'
import { seal, unseal } from './artifacts'
import { afterEach, expect, it } from 'vitest'
import { outbox } from '@saree/db-sqlite'
import { localPaths } from '@saree/api-contracts'
import { exactDecimal } from '@saree/sync-core'
import { commitEvent } from './outbox'
import { createAuthority } from './authority'
import { openStorage, checkSpace, type Storage } from './storage'
import { createLocalApp } from './app'
import { developmentStorage, config } from './config'

it('renews from signed responses and persists an explicit service rejection', async () => {
  const f = fixture(),
    service = f.start()
  let calls = 0
  const poller = renewal(
    service,
    'https://example.org',
    randomBytes(32).toString('hex'),
    async () => {},
    async () => {
      calls++
      if (calls === 3) return Response.json({}, { status: 401 })
      const serverTime = f.now + calls
      return Response.json({
        serverTime,
        offlineLicense: f.issue({ issuedAt: serverTime }),
        ready: calls === 2,
      })
    },
  )
  expect(await poller.refresh()).toBe(true)
  expect(await poller.complete(id(), async () => false)).toBe(false)
  expect(await poller.complete(id(), async () => true)).toBe(true)
  const signed = (await service.current())!.license
  expect(await poller.refresh()).toBe(false)
  service.storage.close()
  expect(() => f.start().resumeOffline(signed)).toThrow('REJECTED')
}, 60000)
const roots: string[] = [],
  stores: Storage[] = []
function temp() {
  const dir = mkdtempSync(join(tmpdir(), 'sigma-local-'))
  roots.push(dir)
  return dir
}
afterEach(() => {
  for (const s of stores.splice(0)) s.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 4 })
})
const id = randomUUID
function fixture(cipher?: ReturnType<typeof cipherProvider>) {
  const dir = temp(),
    now = Date.now()
  const binding = {
    companyId: id(),
    branchId: id(),
    deviceId: id(),
    licenseId: id(),
    installationId: id(),
    kind: 'SERVER',
    deploymentMode: 'LOCAL',
  } as const
  const scope = {
    companyId: binding.companyId,
    branchId: binding.branchId,
    serverId: binding.deviceId,
  }
  const pair = generateKeyPairSync('ed25519')
  const keys = {
    test: Buffer.from(pair.publicKey.export({ format: 'jwk' }).x!, 'base64url').toString('base64'),
  }
  function issue(changes: object = {}) {
    const payload = Buffer.from(
      JSON.stringify({
        ...binding,
        version: 1,
        kid: 'test',
        subscriptionId: id(),
        planId: id(),
        planVersion: 1,
        status: 'TRIAL',
        offline: true,
        modules: '',
        issuedAt: now,
        expiresAt: now + 600000,
        authorizedUntil: now + 600000,
        periodEnd: now + 600000,
        ...changes,
      }),
    ).toString('base64')
    return {
      payload,
      signature: sign(null, Buffer.from('sigma.offline.v1.' + payload), pair.privateKey).toString(
        'base64',
      ),
    }
  }
  let utc = now
  function start() {
    const storage = openStorage(dir, binding, cipher)
    stores.push(storage)
    return createAuthority(
      storage,
      keys,
      () => utc,
      () => 0,
    )
  }
  const event = () => ({
    ...scope,
    idempotencyKey: id(),
    eventType: 'test.saved',
    version: 1 as const,
    expectedRevision: 0,
    payload: { amount: exactDecimal.parse('9007199254740993.12') },
  })
  return {
    start,
    binding,
    event,
    scope,
    dir,
    issue,
    now,
    keys,
    signer: pair.privateKey,
    set: (v: number) => (utc = v),
  }
}
it.each(process.env.SIGMA_CIPHER_CI === '1' ? ['SQLite', 'SQLCipher'] : ['SQLite'])(
  '%s commits exact values and ordered events atomically across retries, snapshots and restarts',
  async (engine) => {
    const master = randomBytes(32)
    const cipher = engine === 'SQLCipher' ? cipherProvider(master) : undefined
    const f = fixture(cipher),
      service = f.start(),
      ticket = f.issue()
    const { db, close, snapshot } = service.storage
    const sql = db.$client
    sql.exec('CREATE TABLE test_rows (id TEXT PRIMARY KEY,amount TEXT NOT NULL)')
    const input = f.event()
    const save = () =>
      commitEvent(service, input, (_, transactionId) => {
        sql.prepare('insert into test_rows values(?,?)').run(transactionId, input.payload.amount)
      })
    await expect(save()).rejects.toThrow()
    await service.acceptOnline(ticket, f.now)
    const [first, second] = await Promise.all([save(), save()])
    expect(second).toEqual(first)
    expect(sql.prepare('select amount from test_rows').get()).toEqual(input.payload)
    await expect(
      commitEvent(service, { ...input, payload: { amount: '2' } }, () => {}),
    ).rejects.toThrow('IDEMPOTENCY')
    await expect(
      commitEvent(service, f.event(), () => {
        sql.exec("insert into test_rows values('rollback','1')")
        throw new Error('rollback')
      }),
    ).rejects.toThrow('rollback')
    expect(sql.prepare('select count(*) as n from test_rows').get()).toEqual({ n: 1 })
    expect(db.select().from(outbox).all()).toHaveLength(1)
    for (const key of ['companyId', 'branchId', 'serverId'])
      await expect(commitEvent(service, { ...f.event(), [key]: id() }, () => {})).rejects.toThrow(
        'DENIED',
      )
    expect(() => sql.exec('delete from local_outbox')).toThrow()
    expect(() => sql.exec("update local_outbox set payload='{}'")).toThrow()
    expect(() =>
      sql.exec(
        "insert into local_outbox select 99,'other',branch_id,server_id,'event','tx','idem',1,event_type,payload,expected_revision,created_at,0,null,null from local_outbox",
      ),
    ).toThrow(/foreign key/i)
    const copy = snapshot()
    expect(copy.checkpoint).toMatchObject({ sequence: 1 })
    const events = await Promise.all(
      Array.from({ length: 5 }, () => commitEvent(service, f.event(), () => {})),
    )
    expect(events.map((x) => x.sequence).sort()).toEqual([2, 3, 4, 5, 6])
    if (cipher) {
      const sealed = seal(master, 'backup', f.binding.deviceId, readFileSync(copy.file))
      const recovered = join(f.dir, 'restored.sqlite')
      writeFileSync(recovered, unseal(master, 'backup', f.binding.deviceId, sealed), { flag: 'wx' })
      copy.file = recovered
    }
    const restored = cipher
      ? cipher.open(copy.file, true)
      : new Database(copy.file, { readonly: true })
    try {
      expect(restored.prepare('select count(*) as n from local_outbox').get()).toEqual({ n: 1 })
    } finally {
      restored.close()
    }
    close()
    for (const field of ['deviceId', 'companyId', 'branchId'])
      expect(() => openStorage(f.dir, { ...f.binding, [field]: id() }, cipher)).toThrow('BINDING')
    const again = f.start()
    again.resumeOffline(ticket)
    expect(
      await commitEvent(again, input, () => {
        throw new Error('duplicate')
      }),
    ).toEqual(first)
    expect(again.storage.db.select().from(outbox).all()).toHaveLength(6)
    f.set(f.now + 600000)
    await expect(commitEvent(again, f.event(), () => {})).rejects.toThrow('DENIED')
    expect(again.storage.db.select().from(outbox).all()).toHaveLength(6)
    cipher?.destroy()
    master.fill(0)
  },
  90000,
)

it('checks local callers, scope and independently signed server authorization, retaining denial after restart', async () => {
  const f = fixture(),
    service = f.start(),
    ticket = f.issue()
  const token = randomBytes(32).toString('hex')
  const app = createLocalApp({
    authority: service,
    storage: service.storage,
    tokenHash: createHash('sha256').update(token).digest('hex'),
  })
  const probe = (scope = f.scope, auth = token, origin = '') =>
    app.request(localPaths.authority, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + auth, ...(origin ? { Origin: origin } : {}) },
      body: JSON.stringify(scope),
    })
  expect((await probe(f.scope, 'wrong')).status).toBe(401)
  expect((await probe(f.scope, token, 'https://untrusted.example')).status).toBe(403)
  expect((await probe()).status).toBe(403)
  for (const grant of [
    f.issue({ companyId: id() }),
    f.issue({ deviceId: id() }),
    f.issue({ offline: false }),
    f.issue({ kind: 'DESKTOP' }),
    f.issue({ expiresAt: f.now }),
    { ...ticket, signature: f.issue().signature },
  ])
    await expect(service.acceptOnline(grant, f.now)).rejects.toThrow()
  await service.acceptOnline(ticket, f.now)
  expect((await probe()).status).toBe(200)
  expect((await probe({ ...f.scope, branchId: id() })).status).toBe(403)
  service.deny()
  expect((await probe()).status).toBe(403)
  service.storage.close()
  const reopened = f.start()
  expect(() => reopened.resumeOffline(ticket)).toThrow('REJECTED')
  await expect(reopened.acceptOnline(ticket, f.now)).rejects.toThrow()
  expect(await reopened.current()).toBeNull()
}, 60000)

it('leaves foreign, corrupt and mismatched files untouched and refuses storage for cloud or client roles', () => {
  const f = fixture()
  for (const role of [
    { LOCAL_DEVICE_KIND: 'DESKTOP', LOCAL_DEPLOYMENT_MODE: 'LOCAL' },
    { LOCAL_DEVICE_KIND: 'SERVER', LOCAL_DEPLOYMENT_MODE: 'CLOUD' },
  ]) {
    expect(
      developmentStorage(config.parse({ ...role, LOCAL_MODE: 'development', DATA_DIR: f.dir })),
    ).toBeUndefined()
  }
  expect(() => openStorage(f.dir, { ...f.binding, kind: 'DESKTOP' })).toThrow()
  const file = join(f.dir, 'branch.sqlite')
  expect(existsSync(file)).toBe(false)
  expect(() => checkSpace(f.dir, Number.MAX_SAFE_INTEGER)).toThrow('LOW_DISK')
  const db = new Database(file)
  db.exec('create table unrelated (id text)')
  db.close()
  for (const data of [readFileSync(file), Buffer.from('corrupt'), Buffer.alloc(0)]) {
    writeFileSync(file, data)
    expect(() => openStorage(f.dir)).toThrow()
    expect(readFileSync(file)).toEqual(data)
  }
  expect(() => exactDecimal.parse(0.1)).toThrow()
}, 60000)

it('recovers interrupted activation and readiness, then enforces cached grant and durable denial', async () => {
  const f = fixture(),
    key = randomBytes(32),
    bootstrap = randomBytes(32).toString('hex')
  let mode: 'normal' | 'offline' | 'deny' = 'normal',
    reserved = '',
    completion = '',
    time = f.now
  const request: typeof fetch = async (_, init) => {
    if (mode === 'offline') return new Response(null, { status: 503 })
    const cmd = JSON.parse(String(init?.body))
    const secret = new Headers(init?.headers).get('Authorization')!.slice(8)
    if (cmd.action === 'enroll' && !reserved && secret === bootstrap) {
      reserved = cmd.credentialHash
      throw Error('Lost enrollment response')
    }
    if (
      mode === 'deny' ||
      createHash('sha256')
        .update('service:' + secret)
        .digest('hex') !== reserved
    )
      return new Response(null, { status: 401 })
    if (cmd.action === 'ready') {
      if (!completion) {
        completion = cmd.completionId
        throw Error('Lost completion response')
      }
      if (cmd.completionId !== completion) return new Response(null, { status: 401 })
    }
    const serverTime = ++time
    return Response.json({
      serverTime,
      ready: !!completion,
      offlineLicense: f.issue({ issuedAt: serverTime }),
    })
  }
  function start() {
    const { storage } = f.start()
    try {
      const machine = machineSession(
        storage,
        Buffer.from(key),
        f.keys,
        'https://example.org',
        request,
        () => bootstrap,
      )
      return {
        machine,
        close() {
          machine.stop()
          storage.close()
        },
      }
    } catch (error) {
      storage.close()
      throw error
    }
  }
  for (const [phase, allowed] of [
    ['normal', true],
    ['offline', true],
    ['deny', false],
    ['offline', false],
  ] as const) {
    mode = phase
    const { machine, close } = start()
    try {
      expect(await machine.connect(async () => true)).toBe(allowed)
      expect(!!(await machine.authority.current())).toBe(allowed)
    } finally {
      close()
    }
  }
  const path = join(f.dir, 'machine.enc')
  const bytes = readFileSync(path)
  expect(bytes.includes(bootstrap)).toBe(false)
  bytes[40] = bytes[40]! ^ 1
  writeFileSync(path, bytes)
  expect(start).toThrow('ARTIFACT_INVALID')
  rmSync(path)
  expect(start).toThrow('RECOVERY_REQUIRED')
  key.fill(0)
}, 60000)

it('pairs three workstations offline and refreshes committed revisions over TLS', async () => {
  const provider = process.env.SIGMA_CIPHER_CI === '1' ? cipherProvider(randomBytes(32)) : undefined
  const f = fixture(provider),
    a = f.start(),
    tls = certificate(),
    ip = '127.0.0.1'
  const serverPin = pin(new X509Certificate(tls.cert).raw)
  const scope = await lanDigest(f.binding.companyId, f.binding.branchId, f.binding.deviceId)
  const make = (role: string, key: string, target = scope, expiry = f.now + 600000) => {
    const payload = Buffer.from(
      JSON.stringify({
        key,
        role,
        kid: 'test',
        scope: target,
        peer: randomBytes(32).toString('base64'),
        issuedAt: f.now,
        expiresAt: expiry,
      }),
    ).toString('base64')
    return { payload, signature: sign(null, lanBytes(payload), f.signer).toString('base64') }
  }
  await a.acceptOnline(f.issue({ lan: make('SERVER', serverPin) }), f.now)
  let blocked = false
  const listen = () =>
    listenLan(
      a,
      tls,
      () => blocked,
      ip,
      '255.0.0.0',
      true,
      async (peer, expires, body) => {
        if (
          !peer ||
          expires <= f.now ||
          JSON.stringify(body) !== JSON.stringify({ command: { input: { action: 'status' } } })
        )
          return { state: 'denied' }
        return { state: 'expired' }
      },
    )
  let close = await listen()
  const links: Link[] = []
  const keys = Array.from({ length: 3 }, () => generateKeyPairSync('ed25519').privateKey)
  const access = (key: (typeof keys)[number]) => ({
    scope,
    keys: f.keys,
    now: Date.now(),
    ticket: make('DESKTOP', publicKey(key)),
  })
  const wait = async (ready: () => boolean) => {
    const t = performance.now()
    while (!ready()) {
      if (performance.now() - t > 8000) throw Error('Update timeout')
      await new Promise((resolve) => setTimeout(resolve, 3))
    }
  }
  try {
    expect(sameSubnet('8.8.8.8', '192.168.1.2', '255.255.255.0')).toBe(false)
    expect(sameSubnet('192.168.1.4', '192.168.1.2', '255.255.255.0')).toBe(true)
    const key = keys[0]!
    const valid = access(key)
    await expect(pair(ip, valid, keys[1]!)).rejects.toThrow()
    await expect(pair(ip, valid, key, 'wrong')).rejects.toThrow()
    const foreign = await lanDigest(id(), f.binding.branchId, f.binding.deviceId)
    await expect(
      pair(ip, { ...valid, scope: foreign, ticket: make('DESKTOP', publicKey(key), foreign) }, key),
    ).rejects.toThrow()
    await expect(
      pair(ip, { ...valid, ticket: make('DESKTOP', publicKey(key), scope, f.now) }, key),
    ).rejects.toThrow()
    blocked = true
    await expect(pair(ip, valid, key)).rejects.toThrow()
    blocked = false
    const t = performance.now()
    links.push(...(await Promise.all(keys.map((k) => pair(ip, access(k), k)))))
    for (const link of links)
      expect(await link.user?.({ command: { input: { action: 'status' } } })).toEqual({
        result: { state: 'expired' },
      })
    const connected = performance.now() - t
    expect(await links[0]!.read()).toBe(0)
    const latest = [-1, -1, -1]
    links.forEach((l, i) =>
      l.watch((v) => {
        latest[i] = v
      }),
    )
    await wait(() => latest.every((n) => n === 0))
    const samples: number[] = []
    for (let n = 1; n <= 20; n++) {
      const start = performance.now()
      await commitEvent(a, f.event(), () => {})
      await wait(() => latest.every((v) => v === n))
      samples.push(performance.now() - start)
    }
    const failed = f.event()
    await expect(
      commitEvent(a, failed, () => {
        throw Error('Rollback')
      }),
    ).rejects.toThrow()
    const repeat = f.event()
    await Promise.all(
      [repeat, repeat, ...Array.from({ length: 9 }, () => f.event())].map((e) =>
        commitEvent(a, e, () => {}),
      ),
    )
    await wait(() => latest.every((v) => v === 30))
    expect(a.storage.db.select().from(outbox).all()).toHaveLength(30)
    close()
    await wait(() => links.every((l) => l.socket.readyState === WebSocket.CLOSED))
    await commitEvent(a, f.event(), () => {})
    close = await listen()
    const reconnected = await pair(ip, valid, key, serverPin)
    links.push(reconnected)
    expect(reconnected.revision).toBe(31)
    expect(await reconnected.read()).toBe(31)
    await expect(links[0]!.read()).rejects.toThrow('DISCONNECTED')
    blocked = true
    await expect(reconnected.read()).rejects.toThrow('LAN_DENIED')
    await commitEvent(a, f.event(), () => {})
    await wait(() => reconnected.socket.readyState === WebSocket.CLOSED)
    samples.sort((x, y) => x - y)
    console.log(
      'SIGMA_LAN ' +
        JSON.stringify({ threeConnectionsMs: connected, medianMs: samples[9], p95Ms: samples[18] }),
    )
  } finally {
    for (const l of links) l.socket.terminate()
    close()
    a.storage.close()
    provider?.destroy()
  }
}, 60000)

it('discovers a DNS-SD advertisement over isolated multicast loopback', async () => {
  const address = '127.0.0.1'
  const stop = advertise(address)
  try {
    const found = await discover((ip) => ip === address, 1500, [address])
    expect(found).toContain(address)
  } finally {
    stop()
  }
}, 15000)

import { synchronizer, queueAttachment } from './sync'
import { defaults, availability, features } from '@saree/api-contracts/sync'
import { exchange } from '@saree/sync-core'
it('applies restrictive feature layers and keeps manual sync independent', () => {
  for (let i = 0; i < 6; i++) {
    const flags = [true, true, true, true, true, true] as const
    expect(
      availability(
        ...(flags.map((_, n) => n !== i) as [boolean, boolean, boolean, boolean, boolean, boolean]),
      ).effective,
    ).toBe(false)
  }
  expect(features(true, true, true, { ...defaults, automatic: false }).sync.effective).toBe(true)
  expect(features(true, true, false, defaults).files.effective).toBe(false)
})
it('recovers durable sync, batches, paused manual work and interrupted encrypted files', async () => {
  const provider = process.env.SIGMA_CIPHER_CI === '1' ? cipherProvider(randomBytes(32)) : undefined
  const f = fixture(provider),
    a = f.start(),
    grant = f.issue()
  await a.acceptOnline(grant, f.now)
  let down = true,
    head = 0,
    revision = 0,
    automatic = true,
    fail = true,
    fileFail = true,
    batches = 0
  const uploads = new Set<string>()
  const send: typeof fetch = async (_, init) => {
    if (down) throw Error('offline')
    const x = exchange.parse(JSON.parse(String(init!.body)))
    if (x.events.length) {
      batches++
      expect(x.mode === 'manual' || automatic).toBe(true)
      for (const e of x.events) {
        expect(e.sequence).toBeLessThanOrEqual(head + 1)
        head = Math.max(head, e.sequence)
      }
      if (fail) {
        fail = false
        throw Error('interrupted')
      }
    }
    if (x.file) {
      expect(Buffer.from(x.file.body, 'base64').includes(Buffer.from('private'))).toBe(false)
      uploads.add(x.file.digest)
      if (fileFail) {
        fileFail = false
        throw Error('lost')
      }
    }
    return Response.json({
      revision,
      changes:
        x.finish && !x.cursor
          ? [
              {
                companyId: x.companyId,
                branchId: x.branchId,
                sequence: 1,
                revision: 1,
                version: 1,
                key: 'test',
                payload: { name: 'Example' },
              },
            ]
          : [],
      settings: { ...defaults, automatic },
      storage: true,
      head,
      requestId: null,
      success: x.finish ? new Date().toISOString() : null,
    })
  }
  let applied = 0
  const start = (service: typeof a) =>
    synchronizer(
      service,
      'https://example.org',
      randomBytes(32).toString('hex'),
      send,
      new Map([
        [
          'test',
          () => {
            applied++
          },
        ],
      ]),
      new Map([['test.saved', () => 'test']]),
    )
  const client = start(a)
  const before = performance.now()
  for (let i = 0; i < 512; i++)
    await commitEvent(a, f.event(), (db) => {
      if (!i) queueAttachment(db, randomBytes(32), id(), Buffer.from('private'))
    })
  const committed = performance.now()
  await client.run()
  expect(client.status()).toMatchObject({ pending: 512, online: false, files: 1 })
  down = false
  await Promise.all([client.run(), client.run()])
  expect(head).toBe(64)
  expect(client.status().pending).toBe(512)
  client.stop()
  a.storage.close()
  const opened = f.start()
  opened.resumeOffline(grant)
  const resumed = start(opened)
  const begin = performance.now()
  await resumed.run()
  expect(resumed.status()).toMatchObject({ pending: 0, files: 1, issue: 'FILE' })
  expect(batches).toBe(9)
  console.log(
    'SIGMA_SYNC records=512 commitMs=' +
      Math.round(committed - before) +
      ' replayDrainMs=' +
      Math.round(performance.now() - begin) +
      ' batches=' +
      batches +
      ' mockTransport=true',
  )
  await resumed.run()
  expect(uploads.size).toBe(1)
  expect(resumed.status().success).toBeTruthy()
  automatic = false
  revision++
  await commitEvent(opened, f.event(), () => {})
  await resumed.run()
  expect(resumed.status().pending).toBe(1)
  await Promise.all([resumed.run(true), resumed.run(true)])
  expect(head).toBe(513)
  await commitEvent(opened, f.event(), () => {})
  automatic = true
  revision++
  await resumed.run()
  expect(applied).toBe(1)
  expect(head).toBe(514)
  opened.deny()
  await resumed.run()
  expect(resumed.status().issue).toBe('RESTRICTED')
  resumed.stop()
  provider?.destroy()
}, 120000)

import { reconstruct, type Rebuilder } from './restore'
import { extendChecksum, checksum, restoreRequest } from '@saree/api-contracts/recovery'
import { recoveredEvents, recoveredFiles } from '@saree/db-sqlite'
it('reconstructs a separate encrypted workspace from verified pages and resumes at the next sequence', async () => {
  const oldKey = randomBytes(32),
    newKey = randomBytes(32)
  const encrypted = process.env.SIGMA_CIPHER_CI === '1'
  const oldProvider = encrypted ? cipherProvider(oldKey) : undefined,
    newProvider = encrypted ? cipherProvider(newKey) : undefined
  const original = fixture(oldProvider),
    old = original.start()
  await old.acceptOnline(original.issue(), original.now)
  const first = await commitEvent(old, original.event(), () => {})
  const f = fixture(newProvider)
  Object.assign(f.binding, { companyId: first.companyId, branchId: first.branchId })
  Object.assign(f.scope, { companyId: first.companyId, branchId: first.branchId })
  const grant = f.issue()
  let a = f.start()
  await a.acceptOnline(grant, f.now)
  const records = Array.from({ length: 512 }, (_, i) =>
    i === 0
      ? first
      : {
          ...first,
          sequence: i + 1,
          expectedRevision: i,
          eventId: id(),
          transactionId: id(),
          idempotencyKey: id(),
        },
  )
  let hash = ''
  for (const e of records) hash = await extendChecksum(hash, 'events', e)
  const body = Buffer.from('Verified attachment')
  const meta = {
    sequence: 1,
    identity: id(),
    digest: await checksum(randomBytes(16)),
    checksum: await checksum(body),
  }
  const root = await extendChecksum(hash, 'file', meta)
  let stop = true,
    broken = true,
    wrong = true
  const send: typeof fetch = async (_, init) => {
    const x = restoreRequest.parse(JSON.parse(String(init!.body)))
    if (x.failed) return Response.json({}, { status: 409 })
    if (x.offset === 128 && stop) {
      stop = false
      throw Error('disconnected')
    }
    const manifest = {
      version: 1,
      companyId: x.companyId,
      branchId: x.branchId,
      databaseId: x.databaseId,
      deviceId: x.deviceId,
      events: records.length,
      changes: 0,
      files: 1,
      checkpoint: new Date(f.now).toISOString(),
      checksum: root,
    }
    return Response.json({
      manifest,
      events:
        x.offset === 0 && wrong
          ? [{ ...first, companyId: id() }]
          : records.slice(x.offset, x.offset + 16),
      file:
        x.offset === records.length
          ? { ...meta, body: broken ? 'AA==' : body.toString('base64') }
          : undefined,
      done: x.verified === root,
    })
  }
  const handlers: Rebuilder = {
    event: (_, e) => {
      if (e.expectedRevision !== e.sequence - 1) throw Error()
    },
    projection: () => {
      throw Error()
    },
    validate: (_, m) => {
      if (m.events !== records.length) throw Error()
    },
  }
  const run = () => reconstruct(a, newKey, 'https://example.org', 'test', send, handlers)
  expect(await run()).toBe(false)
  expect(a.storage.db.select().from(recoveredEvents).all()).toHaveLength(0)
  wrong = false
  const start = performance.now()
  expect(await run()).toBe(false)
  expect(a.storage.db.select().from(recoveredEvents).all()).toHaveLength(128)
  a.storage.close()
  a = f.start()
  a.resumeOffline(grant)
  expect(await run()).toBe(false)
  expect(a.storage.db.select().from(recoveredFiles).all()).toHaveLength(0)
  broken = false
  expect(await run()).toBe(true)
  console.log(
    'SIGMA_RESTORE records=512 interruptedMs=' +
      Math.round(performance.now() - start) +
      ' encrypted=' +
      encrypted +
      ' mockTransport=true',
  )
  expect(await run()).toBe(true)
  const file = a.storage.db.select().from(recoveredFiles).get()!
  const bytes = Buffer.from(file.ciphertext, 'base64')
  expect(unseal(newKey, 'attachment', meta.identity, bytes)).toEqual(body)
  expect(() => unseal(oldKey, 'attachment', meta.identity, bytes)).toThrow()
  expect(
    (
      await commitEvent(a, { ...f.event(), idempotencyKey: first.idempotencyKey }, () => {
        throw Error()
      })
    ).eventId,
  ).toBe(first.eventId)
  expect((await commitEvent(a, f.event(), () => {})).sequence).toBe(513)
  expect(old.storage.db.select().from(outbox).all()).toHaveLength(1)
  a.storage.close()
  old.storage.close()
  oldProvider?.destroy()
  newProvider?.destroy()
}, 120000)
