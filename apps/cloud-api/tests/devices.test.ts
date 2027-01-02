import { checkSettings } from './company-settings'
import { publishProjection } from '../src/projections'
import { configureOwner } from '../src/sync-policy'
import { redeem } from '../src/admin/members'
import { Hono } from 'hono'
import { admin } from '../src/admin/routes'
import type { Run } from '../src/admin/core'
import type { Env } from '../src/auth/middleware'
import { deviceRouter } from '../src/devices/routes'
import {
  encode64,
  verifyLicense,
  dayMs,
  activationResult,
  devicePaths as paths,
} from '@saree/api-contracts/devices'
import { it, expect } from 'vitest'
import { env } from 'node:process'
import { drizzle as postgres } from 'drizzle-orm/node-postgres'
import { migrate as migratePostgres } from 'drizzle-orm/node-postgres/migrator'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { eq } from 'drizzle-orm'
import * as s from '@saree/db-postgres'
import { companyPermissions } from '@saree/permissions'
import { command, query, type List } from '@saree/api-contracts/admin'
import { execute } from '../src/admin/commands'
import { Conflict } from '../src/admin/core'
import { read } from '../src/admin/read'
import { authenticate, identity } from '../src/auth/store'
import { issue } from '../src/auth/sessions'

it.each(env.SAREE_TEST_DATABASE_URL ? [false] : [false, true])(
  'isolates registration, retries, revocation, competing devices and trial activation (restore %s)',
  verifyLifecycle,
  300000,
)
async function verifyLifecycle(recoveryTest: boolean) {
  if (env.SIGMA_SETUP_CI === '1' && env.SAREE_TEST_DATABASE_URL) throw Error('In-memory only')
  const url = env.SAREE_TEST_DATABASE_URL
  if (url && !new URL(url).pathname.startsWith('/saree_test_'))
    throw new Error('Disposable database required')
  const remote = url ? postgres(url) : undefined
  const pg = remote ? undefined : new PGlite()
  try {
    const config = { migrationsFolder: '../../packages/db-postgres/migrations' }
    const local = pg && drizzle(pg)
    if (remote) await migratePostgres(remote, config)
    else await migrate(local!, config)
    const db = remote ?? local!
    const id = () => crypto.randomUUID(),
      actor = id(),
      now = new Date()
    await db.insert(s.users).values({
      id: actor,
      email: 'device-admin@example.org',
      fullName: 'Admin',
      status: 'ACTIVE',
      passwordHash: await s.hashPassword(id()),
      createdAt: now,
      updatedAt: now,
    })
    await db.insert(s.platformRoles).values({ key: 'SUPER_ADMIN' }).onConflictDoNothing()
    await db.insert(s.platformUserRoles).values({ roleKey: 'SUPER_ADMIN', userId: actor })
    await db
      .insert(s.permissions)
      .values(companyPermissions.map((key) => ({ key })))
      .onConflictDoNothing()
    const account = (await identity(db, { userId: actor }))!
    const tokens = (await issue(db, account))!
    const principal = (await authenticate(db, await s.digest(tokens.accessToken), undefined))!
    const run = (action: string, data: object, key: string = id()) =>
      db.transaction((tx) => execute(tx, principal, command.parse({ action, ...data }), key))
    const deny = async (action: string, data: object) =>
      expect(run(action, data)).rejects.toBeInstanceOf(Conflict)
    const list = (name: List, scope = {}) => read(db, name, query.parse(scope), actor)
    const planId = id(),
      companyId = id(),
      other = id()
    const terms = {
      monthly: '10',
      yearly: '100',
      currency: 'INR',
      trialDays: 14,
      maxBranches: 3,
      maxEmployees: 4,
      maxDevices: 1,
      storageMB: 1,
      offline: true,
      mobile: true,
    }
    await run('plan.save', { name: planId, terms }, planId)
    await run('plan.status', { id: planId, status: 'PUBLISHED' })
    const branch = { name: 'Store', code: 'ST', deploymentMode: 'LOCAL', isHeadOffice: true }
    const invites = new Map<string, string>()
    const incompleteCompany = id()
    for (const key of [companyId, other, incompleteCompany]) {
      const invitation = await run(
        'company.create',
        {
          company: { code: key.slice(0, 8), name: 'Textiles' },
          branch: key === other ? { ...branch, deploymentMode: 'CLOUD' } : branch,
          planId,
          owner: { email: key + '@example.org', fullName: 'Owner' },
          status: 'TRIAL',
          pendingTrial: true,
        },
        key,
      )
      if (!('token' in invitation) || !invitation.token) throw Error('Missing invitation')
      invites.set(key, String(invitation.token))
    }
    const branchId = String((await list('branches', { companyId })).rows[0]!.id)
    const scope = { companyId, branchId }
    const cloud = id()
    await run(
      'branch.save',
      {
        companyId,
        branch: { ...branch, code: 'CL', deploymentMode: 'CLOUD', isHeadOffice: false },
      },
      cloud,
    )
    const sub = async () => (await list('subscriptions', { companyId })).rows[0]!
    expect((await sub()).status).toBe('PENDING')
    expect((await sub()).starts).toBeNull()
    const tx: Run = (_, work) => db.transaction(work)
    const app = new Hono<Env>()
      .route('/api/v1/admin', admin(tx))
      .route(
        '/',
        deviceRouter(
          tx,
          new Map([
            [
              'test.saved',
              (e) =>
                Object.keys(e.payload).length === 1 && typeof e.payload.value === 'string'
                  ? 'test'
                  : undefined,
            ],
          ]),
        ),
      )
    const origin = 'http://localhost'
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
      'sign',
      'verify',
    ])) as CryptoKeyPair
    async function encodedKey(format: 'pkcs8' | 'raw', key: CryptoKey) {
      const bytes = await crypto.subtle.exportKey(format, key)
      if (!(bytes instanceof ArrayBuffer)) throw new Error('Expected binary key')
      return encode64(new Uint8Array(bytes))
    }
    const keys = {
      test: await encodedKey('raw', pair.publicKey),
    }
    const envVars = {
      RESTORE_ENABLED: recoveryTest || env.SIGMA_SETUP_CI === '1' ? 'true' : 'false',
      RECOVERY_FILE_KEY: btoa(s.randomSecret(16)),
      SYNC_ENABLED: recoveryTest || env.SIGMA_SETUP_CI === '1' ? 'true' : 'false',
      SERVER_ENROLLMENT_ENABLED: 'false',
      REQUIRE_MAIN_SERVER_READY: 'false',
      OFFLINE_SIGNING_KEY: JSON.stringify({
        kid: 'test',
        pkcs8: await encodedKey('pkcs8', pair.privateKey),
      }),
      AUTH_MODE: 'local-development' as const,
      DEV_COMPANY_ID: companyId,
      DEV_BRANCH_ID: branchId,
      ADMIN_ORIGIN: origin,
      ADMIN_MFA_KEY: btoa(s.randomSecret(16)),
    }
    const call = async (path: string, body: unknown, auth = '', expected = 200) => {
      const response = await app.request(
        origin + path,
        {
          method: 'POST',
          headers: {
            Origin: origin,
            'Content-Type': 'application/json',
            'X-Sigma-Admin': '1',
            Authorization: auth,
            cookie: path.startsWith('/api/v1/admin/') ? 'sigma-access=' + tokens.accessToken : '',
          },
          body: JSON.stringify(body),
        },
        envVars,
      )
      if (expected) expect(response.status, path).toBe(expected)
      return { status: response.status, data: (await response.json()) as Record<string, unknown> }
    }
    const operation = (action: string, fields: object = {}) => ({
      requestId: id(),
      confirm: action,
      command: {
        action,
        ...scope,
        ...(action === 'issue' ? { reason: 'Test activation' } : {}),
        ...fields,
      },
    })
    const manage = async (action: string, fields: object = {}, expected = 200) =>
      (await call(paths.admin, operation(action, fields), '', expected)).data
    await manage('list', {}, 401)
    await db
      .update(s.sessions)
      .set({ mfaAt: new Date() })
      .where(eq(s.sessions.id, principal.session.id))
    await manage('issue', { kind: 'DESKTOP', reason: '' }, 400)
    await call(
      paths.admin,
      { ...operation('issue', { kind: 'SERVER' }), confirm: 'wrong' },
      '',
      400,
    )
    await manage('issue', { companyId: other, kind: 'SERVER' }, 409)
    await manage('issue', { branchId: cloud, kind: 'SERVER' }, 409)
    await manage('issue', { kind: 'MOBILE' }, 409)
    const input = (code: unknown, kind = 'DESKTOP') => ({
      kind,
      code,
      installationId: id(),
      retrySecret: s.randomSecret(),
    })
    const provision = async (kind = 'DESKTOP') =>
      input((await manage('issue', { kind })).code, kind)
    const register = (body: unknown, status = 200) => call(paths.activate, body, '', status)
    const workspace = (credential: unknown, status = 200) =>
      call(paths.workspace, {}, 'Device ' + credential, status)
    await register(input(s.randomSecret()), 401)
    const stale = await provision()
    envVars.REQUIRE_MAIN_SERVER_READY = 'true'
    await manage('issue', { kind: 'DESKTOP' }, 409)
    await register(stale, 401)
    const stage = async () =>
      (await list('branches', { companyId, recordId: branchId })).rows[0]!.serverStage
    expect(await stage()).toBe('UNREGISTERED')
    const expired = await manage('issue')
    expect(await stage()).toBe('ACTIVATION_PENDING')
    await db
      .update(s.activationCodes)
      .set({ createdAt: new Date(Date.now() - 7200000), expiresAt: new Date(Date.now() - 10000) })
      .where(eq(s.activationCodes.id, String(expired.codeId)))
    await register(input(expired.code, 'SERVER'), 401)
    const cancelled = await manage('issue', { kind: 'SERVER' })
    await manage('revokeCode', { codeId: cancelled.codeId, reason: 'Cancelled' })
    await register(input(cancelled.code, 'SERVER'), 401)
    expect((await sub()).status).toBe('PENDING')
    if (!recoveryTest && env.SIGMA_SETUP_CI === '1') {
      if (!pg || env.RUNNER_ENVIRONMENT !== 'github-hosted' || env.RUNNER_OS !== 'Windows')
        throw Error('Disposable Windows required')
      envVars.SERVER_ENROLLMENT_ENABLED = 'true'
      const harness = './controlled.mjs'
      const { exercise } = await import(harness)
      await exercise({
        code: (await provision('SERVER')).code,
        desktopCode: async () => (await provision('DESKTOP')).code,
        block: async (deviceId: string) =>
          manage('block', { deviceId, reason: 'Controlled LAN denial test' }),
        keys,
        stage,
        route: (path: string, init: RequestInit) => app.request(origin + path, init, envVars),
        reserve: async (deviceId: string, bootstrap: string) => {
          await db.insert(s.serverEnrollments).values({
            deviceId,
            enrollmentHash: await s.digest('enroll:' + bootstrap),
            expiresAt: new Date(Date.now() + 600000),
          })
        },
      })
      expect(await stage()).toBe('READY')
      await manage('issue', { kind: 'SERVER' }, 409)
      await manage('issue', { kind: 'DESKTOP' }, 409)
      return
    }
    const first = { ...(await provision('SERVER')), kind: 'COMPUTER' },
      second = { ...(await provision('SERVER')), kind: 'COMPUTER' }
    const race = await Promise.all([register(first, 0), register(second, 0)])
    expect(race.map((x) => x.status).sort()).toEqual([200, 401])
    const server = race.find((x) => x.status === 200)!
    const original = race[0]!.status === 200 ? first : second
    const serverId = activationResult.parse(server.data).workspace.deviceId
    expect(await stage()).toBe('REGISTERED')
    await register(stale, 401)

    const bootstrap = s.randomSecret(),
      machine = s.randomSecret()
    const identityFields = {
      companyId,
      branchId,
      deviceId: serverId,
      installationId: original.installationId,
      licenseId: activationResult.parse(server.data).workspace.licenseId,
    }
    const ownerCall = async (request: object = { action: 'status' }, status = 200, extra = {}) =>
      (
        await call(
          paths.owner,
          { client: 'desktop', ...identityFields, ...extra, request },
          'Device ' + server.data.credential,
          status,
        )
      ).data
    expect(await ownerCall()).toEqual({ state: 'preparing' })
    const enroll = {
      ...identityFields,
      action: 'enroll',
      credentialHash: await s.digest('service:' + machine),
    }
    const complete = { ...identityFields, action: 'ready', databaseId: id(), completionId: id() }
    const report = (expected = 200, extra = {}) =>
      call(paths.service, { ...complete, ...extra }, 'Service ' + machine, expected)
    await report(403)
    envVars.SERVER_ENROLLMENT_ENABLED = 'true'
    await report(401)
    await db.insert(s.serverEnrollments).values({
      deviceId: serverId,
      enrollmentHash: await s.digest('enroll:' + bootstrap),
      expiresAt: new Date(Date.now() + 600000),
    })
    await call(paths.service, enroll, 'Device ' + server.data.credential, 401)
    const signing = envVars.OFFLINE_SIGNING_KEY
    envVars.OFFLINE_SIGNING_KEY = ''
    await call(paths.service, enroll, 'Service ' + bootstrap, 401)
    envVars.OFFLINE_SIGNING_KEY = signing
    await call(paths.service, enroll, 'Service ' + bootstrap)
    await call(paths.service, enroll, 'Service ' + bootstrap, 401)
    await report(401, { companyId: other })
    await report(401, { branchId: cloud })
    await call(paths.service, { ...identityFields, action: 'refresh' }, 'Service ' + machine)
    expect(await stage()).toBe('SETUP_INCOMPLETE')
    await manage('issue', { kind: 'DESKTOP' }, 409)
    const cloudCode = await manage('issue', { branchId: cloud })
    const cloudInput = input(cloudCode.code)
    const cloudClient = activationResult.parse((await register(cloudInput)).data)
    {
      const staffId = id()
      await run(
        'member.create',
        {
          companyId,
          role: 'EMPLOYEE',
          branches: [cloud],
          username: 'cloudstaff',
          fullName: 'Cloud Staff',
        },
        staffId,
      )
      const reset = await run('member.access', { companyId, id: staffId, operation: 'TEMPORARY' })
      if (!('temporaryPassword' in reset)) throw Error('Temporary password required')
      const desktop = async (input: object, keys?: unknown, extra = {}) =>
        (
          await call(
            paths.user,
            {
              companyId,
              branchId: cloud,
              installationId: cloudInput.installationId,
              deviceId: cloudClient.workspace.deviceId,
              licenseId: cloudClient.workspace.licenseId,
              command: { input, keys },
              ...extra,
            },
            'Device ' + cloudClient.credential,
          )
        ).data
      const attempt = {
        action: 'login',
        identifier: 'cloudstaff',
        password: reset.temporaryPassword,
      }
      expect((await desktop(attempt, undefined, { companyId: other })).state).toBe('denied')
      expect((await desktop(attempt, undefined, { branchId })).state).toBe('denied')
      const provisional = await desktop(attempt)
      expect(provisional.principal).toMatchObject({ change: true })
      const updated = id()
      expect(
        (
          await desktop(
            { action: 'password', currentPassword: attempt.password, newPassword: updated },
            provisional.keys,
          )
        ).state,
      ).toBe('changed')
      expect((await desktop(attempt)).state).toBe('invalid')
      const signed = await desktop({ ...attempt, password: updated })
      expect(signed.principal).toMatchObject({
        change: false,
        access: { companyId, branchId: cloud },
      })
      expect((await desktop({ action: 'manage', settings: {} }, signed.keys)).error).toBe(
        'forbidden',
      )
      await run('member.access', { companyId, id: staffId, operation: 'REVOKE' })
      expect((await desktop({ action: 'status' }, signed.keys)).state).toBe('expired')
      await run('member.access', { companyId, id: staffId, operation: 'INACTIVE' })
    }
    expect(cloudClient.workspace.deploymentMode).toBe('CLOUD')
    await manage('revoke', {
      branchId: cloud,
      deviceId: cloudClient.workspace.deviceId,
      reason: 'End cloud check',
    })
    envVars.OFFLINE_SIGNING_KEY = ''
    await report(401)
    expect(await stage()).toBe('SETUP_INCOMPLETE')
    envVars.OFFLINE_SIGNING_KEY = signing
    await report()
    await report()

    const syncBody = {
      ...identityFields,
      databaseId: complete.databaseId,
      mode: 'automatic',
      revision: 0,
      pending: 1,
      files: 0,
      events: [],
      finish: false,
      issue: null,
      requestId: null,
      checkpoint: 0,
    }
    const syncCall = (patch: object = {}, status = 200) =>
      call('/api/v1/sync', { ...syncBody, ...patch }, 'Service ' + machine, status)
    if (!recoveryTest) await syncCall({}, 403)
    envVars.SYNC_ENABLED = 'true'
    await syncCall({ branchId: cloud }, 403)
    await syncCall({ databaseId: id() }, 403)
    await syncCall({ companyId: other }, 403)
    await call('/api/v1/sync', syncBody, 'Device ' + machine, 401)
    const sampleEntry = {
      companyId,
      branchId,
      serverId,
      eventType: 'test.saved',
      expectedRevision: 0,
      sequence: 1,
      version: 1,
      eventId: id(),
      transactionId: id(),
      createdAt: Date.now(),
      idempotencyKey: id(),
      payload: { value: '9007199254740993.12' },
    }
    if (recoveryTest) {
      const bucket = new Map<string, Uint8Array>()
      Object.assign(envVars, {
        FILES: {
          put: async (k: string, v: Uint8Array) => {
            if (bucket.has(k)) return null
            bucket.set(k, v)
            return {}
          },
          get: async (k: string) => {
            const b = bucket.get(k)
            return b ? { size: b.length, arrayBuffer: async () => b.slice().buffer } : null
          },
        },
      })
      const bytes = new TextEncoder().encode('private document')
      const item = {
        identity: 'controlled',
        digest: await s.digest('controlled file'),
        body: encode64(bytes),
      }
      await syncCall({ file: item })
      await syncCall({ file: item })
      const [object] = [...bucket.values()]
      expect(new TextDecoder().decode(object)).not.toContain('private document')
      await syncCall({ events: [sampleEntry] })
      const makeReplacement = () =>
        manage('replace', { deviceId: serverId, reason: 'Controlled replacement' })
      const firstCode = await makeReplacement()
      await register(input(firstCode.code, 'SERVER'), 401)
      await syncCall({ checkpoint: 1, pending: 0, finish: true })
      const secondCode = await makeReplacement()
      const attempts = [input(firstCode.code, 'SERVER'), input(secondCode.code, 'SERVER')]
      const responses = await Promise.all(attempts.map((x) => register(x, 0)))
      expect(responses.map((r) => r.status).sort()).toEqual([200, 401])
      const index = responses.findIndex((r) => r.status === 200)
      const newId = activationResult.parse(responses[index]!.data).workspace.deviceId
      await syncCall({ mode: 'poll' }, 403)
      const replacement = {
        ...identityFields,
        deviceId: newId,
        installationId: attempts[index]!.installationId,
      }
      const password = s.randomSecret(),
        secret = s.randomSecret(),
        auth = 'Service ' + password
      await db.insert(s.serverEnrollments).values({
        deviceId: newId,
        enrollmentHash: await s.digest('enroll:' + secret),
        expiresAt: new Date(Date.now() + 600000),
      })
      const enrolled = (
        await call(
          paths.service,
          {
            ...replacement,
            action: 'enroll',
            credentialHash: await s.digest('service:' + password),
          },
          'Service ' + secret,
        )
      ).data
      expect(enrolled.restore).toBe(true)
      let databaseId = id()
      let controlledRestore
      if (env.SIGMA_SETUP_CI === '1' || env.SIGMA_RESTORE_TEST === '1') {
        const harness = './controlled.mjs'
        controlledRestore = await (
          await import(harness)
        ).replacementStore(
          { ...replacement, kind: 'SERVER', deploymentMode: 'LOCAL' },
          keys,
          enrolled,
          password,
          (url: string, init: RequestInit) => app.request(url, init, envVars),
        )
        databaseId = controlledRestore.databaseId
      }
      const ready = { ...replacement, action: 'ready', databaseId, completionId: id() }
      const fetchPage = (offset: number, patch = {}, status = 200) =>
        call('/api/v1/restore', { ...replacement, databaseId, offset, ...patch }, auth, status)
      await fetchPage(0, { companyId: other }, 403)
      await fetchPage(0, { branchId: cloud }, 403)
      await fetchPage(0, {}, 425)
      await call(paths.service, ready, auth, 409)
      await db
        .update(s.offlineReports)
        .set({ issuedAt: new Date(Date.now() - 5000), expiresAt: new Date(Date.now() - 1000) })
        .where(eq(s.offlineReports.deviceId, serverId))
      await fetchPage(2, {}, 409)
      const [saved] = await db
        .delete(s.syncJournal)
        .where(eq(s.syncJournal.companyId, companyId))
        .returning()
      await fetchPage(0, {}, 409)
      await db.insert(s.syncJournal).values({ ...saved!, body: { ...sampleEntry, version: 2 } })
      await fetchPage(0, {}, 409)
      await db
        .update(s.syncJournal)
        .set({ body: sampleEntry })
        .where(eq(s.syncJournal.companyId, companyId))
      const result = await fetchPage(0)
      expect(result.data.events).toEqual([sampleEntry])
      expect((await fetchPage(0)).data).toEqual(result.data)
      await fetchPage(0, { databaseId: id() }, 403)
      await db.transaction((tx) =>
        publishProjection(tx, { companyId, branchId }, 'test', 1, () => ({ name: 'late' }), {}),
      )
      const name = [...bucket.keys()][0]!
      bucket.delete(name)
      await fetchPage(1, {}, 409)
      bucket.set(name, new Uint8Array(48))
      await fetchPage(1, {}, 409)
      bucket.set(name, object!)
      expect((await fetchPage(1)).data.file).toMatchObject(item)
      expect((await fetchPage(2)).data).toMatchObject({
        done: false,
        manifest: result.data.manifest,
      })
      await fetchPage(2, { verified: '0'.repeat(64) }, 409)
      const verified = (result.data.manifest as { checksum: string }).checksum
      if (controlledRestore) await controlledRestore.run()
      else await fetchPage(2, { verified })
      await call(paths.service, ready, auth)
      await call(paths.service, ready, auth)
      await fetchPage(0, {}, 403)
      const resume = {
        ...syncBody,
        ...replacement,
        databaseId,
        pending: 0,
        checkpoint: 1,
        finish: true,
      }
      expect((await call('/api/v1/sync', resume, auth)).data.changes).toMatchObject([
        { sequence: 1 },
      ])
      await call('/api/v1/sync', { ...resume, cursor: 1 }, auth)
      await syncCall({ mode: 'poll' }, 403)
      return
    }
    await syncCall({ events: [{ ...sampleEntry, version: 2 }] }, 400)
    await syncCall({ events: [{ ...sampleEntry, sequence: 2 }] }, 409)
    await syncCall({ events: [{ ...sampleEntry, branchId: cloud }] }, 409)
    await syncCall({ events: [{ ...sampleEntry, eventType: 'unsupported' }] }, 409)
    await syncCall({ events: [sampleEntry, { ...sampleEntry, sequence: 2 }] }, 409)
    expect((await syncCall()).data.head).toBe(0)
    await Promise.all([syncCall({ events: [sampleEntry] }), syncCall({ events: [sampleEntry] })])
    await syncCall({ events: [{ ...sampleEntry, payload: { value: '0' } }] }, 409)
    expect(
      await db.select().from(s.syncJournal).where(eq(s.syncJournal.companyId, companyId)),
    ).toHaveLength(1)
    const settings = {
      allowed: true,
      automatic: false,
      background: true,
      filesAllowed: true,
      ownerControl: false,
    }
    const adminSync = {
      requestId: id(),
      confirm: 'sync.configure',
      command: { action: 'sync.configure', companyId, revision: 0, settings },
    }
    await call('/api/v1/admin/command', adminSync, '', 400)
    await call('/api/v1/admin/command', { ...adminSync, reason: 'Controlled test' })
    const summary = await call('/api/v1/admin/sync', { companyId })
    expect(summary.data).toMatchObject({ enabled: true, revision: 1, settings })
    expect(JSON.stringify(summary.data)).not.toContain(sampleEntry.payload.value)
    await deny('sync.configure', { companyId, revision: 0, settings })
    await syncCall({ revision: 1 }, 403)
    await run('sync.request', { companyId, id: branchId })
    const requestedSync = (await syncCall({ mode: 'poll' })).data.requestId
    expect(requestedSync).toBeTruthy()
    await db.transaction((tx) =>
      publishProjection(tx, { companyId, branchId }, 'test', 1, () => ({ name: 'Example' }), {}),
    )
    await expect(
      db.transaction((tx) =>
        publishProjection(tx, { companyId, branchId }, 'test', 3, () => ({}), {}),
      ),
    ).rejects.toBeInstanceOf(Conflict)
    const finish = {
      mode: 'requested',
      requestId: requestedSync,
      revision: 1,
      pending: 0,
      checkpoint: 1,
      finish: true,
    }
    const response = await syncCall(finish)
    expect(response.data.changes).toMatchObject([{ companyId, branchId, key: 'test', sequence: 1 }])
    expect(response.data.requestId).toBe(requestedSync)
    await syncCall({ ...finish, cursor: 2 }, 409)
    await expect(
      db.transaction((tx) =>
        configureOwner(tx, envVars, principal, {
          companyId,
          branchId,
          automatic: true,
          background: true,
          revision: 1,
        }),
      ),
    ).rejects.toBeInstanceOf(Conflict)
    const bytes = new Uint8Array(64)
    bytes.set(new TextEncoder().encode('SGM1'))
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    const file = {
      digest: Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join(''),
      body: encode64(bytes),
    }
    const upload = { mode: 'manual', revision: 1, file }
    await syncCall(upload, 403)
    const objects = new Set<string>()
    Object.assign(envVars, {
      FILES: {
        put: async (k: string, _bytes: Uint8Array, opts: R2PutOptions) => {
          if (
            opts.onlyIf &&
            'etagDoesNotMatch' in opts.onlyIf &&
            opts.onlyIf.etagDoesNotMatch === '*' &&
            objects.has(k)
          )
            return null
          objects.add(k)
          return {}
        },
        head: async () => ({ size: bytes.length, checksums: { sha256: hash } }),
      },
    })
    await syncCall({ ...upload, file: { ...file, digest: '0'.repeat(64) } }, 409)
    await syncCall(upload)
    await syncCall(upload)
    expect([...objects]).toEqual([
      ['sync', companyId, branchId, complete.databaseId, file.digest].join('/'),
    ])

    expect(
      (
        await syncCall({
          mode: 'requested',
          requestId: requestedSync,
          revision: 1,
          pending: 0,
          cursor: 1,
          checkpoint: 1,
          finish: true,
        })
      ).data.requestId,
    ).toBeNull()
    await syncCall({ mode: 'requested', requestId: requestedSync, revision: 1 }, 403)
    await syncCall({ mode: 'manual', revision: 1 })
    await run('sync.configure', {
      companyId,
      revision: 1,
      settings: { ...settings, allowed: false },
    })
    await syncCall({ mode: 'manual', revision: 2 }, 403)
    await report(401, { databaseId: id() })
    await report(401, { completionId: id() })
    expect(await stage()).toBe('READY')
    await manage('issue', { kind: 'DESKTOP' })
    envVars.REQUIRE_MAIN_SERVER_READY = 'false'
    const retry = await register(original)
    const profile = await call(
      paths.workspace,
      { client: 'desktop' },
      'Device ' + server.data.credential,
    )
    expect(profile.data).toMatchObject({
      companyCode: companyId.slice(0, 8),
      plan: planId,
      kind: 'SERVER',
      branch: 'Store',
      subscription: 'TRIAL',
    })
    expect((await workspace(server.data.credential)).data).not.toHaveProperty('plan')
    expect(
      (await register({ ...original, kind: 'SERVER' })).data.credential === server.data.credential,
    ).toBe(true)
    expect(retry.data.credential === server.data.credential).toBe(true)
    await register({ ...original, retrySecret: s.randomSecret() }, 401)
    await register({ ...original, installationId: id() }, 401)
    await manage('issue', { kind: 'SERVER' }, 409)
    expect((await manage('servers')).rows).toHaveLength(1)
    expect((await manage('usage')).used).toBe(0)
    const trial = await sub()
    expect(trial.status).toBe('TRIAL')
    expect((await manage('entitlements')).status).toBe('TRIAL')
    expect(Date.parse(String(trial.ends)) - Date.parse(String(trial.starts))).toBe(14 * 86400000)
    // Issue customer sessions independently of the device that started the trial.
    const owner = (
      await db
        .select()
        .from(s.users)
        .where(eq(s.users.email, companyId + '@example.org'))
    )[0]!
    expect(await ownerCall()).toEqual({ state: 'pending' })
    await ownerCall(undefined, 403, { branchId: cloud })
    await ownerCall(undefined, 403, { companyId: other })
    await ownerCall(undefined, 403, { installationId: id() })
    const finishOwner = { action: 'complete', password: id(), token: invites.get(companyId)! }
    expect(await ownerCall({ ...finishOwner, token: invites.get(other) })).toEqual({
      state: 'invalid',
    })
    await ownerCall({ ...finishOwner, password: 'short' }, 400)
    const [pending] = await db
      .select()
      .from(s.invitations)
      .where(eq(s.invitations.userId, owner.id))
    await db
      .update(s.invitations)
      .set({ createdAt: new Date(Date.now() - 25 * 3600000) })
      .where(eq(s.invitations.userId, owner.id))
    expect(await ownerCall()).toEqual({ state: 'reissue' })
    expect(await ownerCall(finishOwner)).toEqual({ state: 'invalid' })
    const replaceLink = async () => {
      const issued = await run('member.access', {
        companyId,
        id: pending!.membershipId,
        operation: 'RESET',
      })
      if (!('token' in issued)) throw Error('No link')
      return String(issued.token)
    }
    const superseded = await replaceLink()
    finishOwner.token = await replaceLink()
    expect(await ownerCall({ ...finishOwner, token: superseded })).toEqual({ state: 'invalid' })
    const verified = await ownerCall({ action: 'inspect', token: finishOwner.token })
    expect(verified).toEqual({
      state: 'verified',
      name: 'Owner',
      email: companyId[0] + '***@example.org',
    })
    const results = await Promise.all([ownerCall(finishOwner), ownerCall(finishOwner)])
    expect(results.map((r) => r.state).sort()).toEqual(['completed', 'invalid'])
    expect(await ownerCall({ ...finishOwner, password: id() })).toEqual({ state: 'invalid' })
    expect(await ownerCall()).toEqual({ state: 'login' })
    const setupEvents = await db
      .select()
      .from(s.authEvents)
      .where(eq(s.authEvents.event, 'setup.owner'))
    expect(setupEvents.filter((e) => e.userId === owner.id)).toHaveLength(1)
    expect(JSON.stringify(setupEvents)).not.toContain(finishOwner.password)
    const ownerSession = (await issue(db, (await identity(db, { userId: owner.id }))!))!
    const signedOwner = (await authenticate(
      db,
      await s.digest(ownerSession.accessToken),
      undefined,
    ))!
    await db.transaction((tx) => checkSettings(tx, signedOwner, companyId, branchId))
    const issueAs = (token: string, fields: object = {}, expected = 200) =>
      call(
        paths.manage,
        operation('issue', { kind: 'DESKTOP', ...fields }),
        'Bearer ' + token,
        expected,
      )
    await issueAs(ownerSession.accessToken)
    const serverAccess = activationResult.parse(server.data)
    const binding = {
      companyId,
      branchId,
      kind: 'SERVER' as const,
      deploymentMode: 'LOCAL' as const,
      licenseId: serverAccess.workspace.licenseId,
      deviceId: serverAccess.workspace.deviceId,
      installationId: original.installationId,
    }
    const offline = async (expected = 200, overrides = {}) =>
      (
        await call(
          paths.workspace,
          {
            client: 'desktop',
            offlineVersion: 1,
            companyId,
            deviceId: binding.deviceId,
            installationId: binding.installationId,
            ...overrides,
          },
          'Device ' + serverAccess.credential,
          expected,
        )
      ).data
    const granted = await offline()
    const signed = await verifyLicense(
      granted.offlineLicense,
      keys,
      binding,
      Number(granted.serverTime),
    )
    expect(signed?.status).toBe('TRIAL')
    expect(signed?.authorizedUntil).toBe(Date.parse(String(granted.ends)))
    expect(signed!.expiresAt - signed!.issuedAt).toBe(7 * dayMs)
    await offline(401, { installationId: id() })
    await offline(401, { companyId: other })
    await db.update(s.branches).set({ status: 'INACTIVE' }).where(eq(s.branches.id, branchId))
    await offline(401)
    await db.update(s.branches).set({ status: 'ACTIVE' }).where(eq(s.branches.id, branchId))
    const renewed = await offline()
    expect(Number(renewed.serverTime)).toBeGreaterThan(signed!.issuedAt)
    expect((await manage('servers')).rows).toMatchObject([
      { offlineDays: 7, offlinePermitted: true, offlineIssuedAt: expect.any(String) },
    ])
    const blockedServer = {
      deviceId: serverAccess.workspace.deviceId,
      reason: 'Server access test',
    }
    const recovery = { deviceId: blockedServer.deviceId, companyId }
    const checkRecovery = async () =>
      (
        await call(
          paths.workspace,
          { client: 'desktop', installationId: original.installationId, ...recovery },
          'Device ' + serverAccess.credential,
          401,
        )
      ).data.code
    const spare = await provision()
    await manage('block', blockedServer)
    await ownerCall(undefined, 403)
    await syncCall({ mode: 'poll' }, 403)
    await report(401)
    expect(await stage()).toBe('BLOCKED')
    await offline(401)
    expect(await checkRecovery()).toBe('UNAUTHENTICATED')
    await register({ ...spare, installationId: original.installationId }, 401)
    await register(
      { ...spare, kind: 'COMPUTER', installationId: original.installationId, recovery },
      401,
    )
    await workspace(serverAccess.credential, 401)
    await manage('issue', { kind: 'SERVER' }, 409)
    expect((await manage('servers')).rows).toMatchObject([{ status: 'BLOCKED' }])
    await manage('unblock', blockedServer)
    expect(await stage()).toBe('READY')
    await workspace(serverAccess.credential)
    await issueAs(ownerSession.accessToken, { branchId: cloud }, 403)
    await issueAs(ownerSession.accessToken, { companyId: other }, 403)
    await call(paths.manage, operation('list'), 'Bearer ' + ownerSession.accessToken, 403)
    await issueAs(tokens.accessToken, {}, 401)
    for (const role of ['COMPANY_ADMIN', 'EMPLOYEE']) {
      const username = role.toLowerCase()
      const setup = await run('member.create', {
        companyId,
        fullName: role,
        username,
        role,
        branches: [branchId],
      })
      if (!('token' in setup) || !setup.token) throw Error('Missing invitation')
      expect(await ownerCall({ ...finishOwner, token: setup.token })).toEqual({ state: 'invalid' })
      await db.transaction((tx) => redeem(tx, { token: String(setup.token), password: id() }))
      const employee = (await identity(db, { companyId, branchId, username }))!
      const credentials = (await issue(db, employee))!
      await issueAs(credentials.accessToken, {}, role === 'COMPANY_ADMIN' ? 200 : 403)
      await issueAs(credentials.accessToken, { branchId: cloud }, 403)
    }
    await register({ ...original, companyId: other }, 400)
    const otherBranch = String((await list('branches', { companyId: other })).rows[0]!.id)
    const otherCode = await manage('issue', {
      companyId: other,
      branchId: otherBranch,
      kind: 'DESKTOP',
    })
    const remoteInput = input(otherCode.code)
    const otherDevice = activationResult.parse((await register(remoteInput)).data)
    const remoteOwner = async (request: object, expected = 200) =>
      (
        await call(
          paths.owner,
          {
            client: 'desktop',
            companyId: other,
            branchId: otherBranch,
            deviceId: otherDevice.workspace.deviceId,
            licenseId: otherDevice.workspace.licenseId,
            installationId: remoteInput.installationId,
            request,
          },
          'Device ' + otherDevice.credential,
          expected,
        )
      ).data
    const statusRequest = { action: 'status' }
    expect(await remoteOwner(statusRequest)).toEqual({ state: 'pending' })
    expect(await remoteOwner({ ...finishOwner, token: invites.get(other) })).toEqual({
      state: 'completed',
    })
    const extraOwner = await run('member.create', {
      companyId: other,
      role: 'COMPANY_OWNER',
      email: id() + '@example.org',
      fullName: 'Another owner',
      branches: [otherBranch],
    })
    if (!('token' in extraOwner)) throw Error('Missing second invitation')
    expect(await remoteOwner(statusRequest)).toEqual({ state: 'login' })
    expect(await remoteOwner({ ...finishOwner, token: extraOwner.token })).toEqual({
      state: 'completed',
    })
    await run('company.status', { companyId: other, status: 'BAN' })
    await remoteOwner(statusRequest, 403)
    await run('company.status', { companyId: other, status: 'UNBAN' })
    await remoteOwner(statusRequest, 403)
    await run('company.status', { companyId: other, status: 'ACTIVE' })
    expect(otherDevice.workspace.subscription).toBe('TRIAL')
    await manage(
      'revoke',
      { deviceId: otherDevice.workspace.deviceId, reason: 'Wrong tenant' },
      409,
    )
    await workspace(otherDevice.credential)
    const emptySite = {
      companyId: incompleteCompany,
      branchId: String((await list('branches', { companyId: incompleteCompany })).rows[0]!.id),
    }
    const initial = input(
      (await manage('issue', { ...emptySite, kind: 'SERVER' })).code,
      'COMPUTER',
    )
    const abandoned = activationResult.parse((await register(initial)).data)
    const old = {
      companyId: incompleteCompany,
      deviceId: abandoned.workspace.deviceId,
      installationId: initial.installationId,
    }
    const release = async (fields: object = {}) =>
      (await call(paths.release, { ...old, ...fields })).data
    expect(await release()).toEqual({ state: 'revoke' })
    expect(await release({ companyId: other })).toEqual({ state: 'protected' })
    await manage('revoke', { ...emptySite, deviceId: old.deviceId, reason: 'Unused setup' })
    await workspace(abandoned.credential, 401)
    await db.insert(s.syncReports).values({ ...emptySite, pending: 1 })
    expect(await release()).toEqual({ state: 'protected' })
    await db.delete(s.syncReports).where(eq(s.syncReports.branchId, emptySite.branchId))
    const receipt = await release()
    expect(receipt.state).toBe('released')
    expect(await release()).toEqual(receipt)
    const newSite = { companyId: other, branchId: otherBranch }
    await manage('revoke', {
      ...newSite,
      deviceId: otherDevice.workspace.deviceId,
      reason: 'Unused slot',
    })
    const freshCode = await manage('issue', { ...newSite, kind: 'DESKTOP' })
    const newActivation = {
      ...input(freshCode.code, 'COMPUTER'),
      installationId: old.installationId,
    }
    expect(
      (
        await register(
          { ...newActivation, recovery: { deviceId: old.deviceId, companyId: old.companyId } },
          401,
        )
      ).data.reason,
    ).toBe('scope')
    await register({ ...newActivation, releaseId: id() }, 401)
    await register(newActivation, 401)
    const authorizedChange = { ...newActivation, releaseId: receipt.releaseId }
    const changed = activationResult.parse((await register(authorizedChange)).data)
    expect(changed.workspace).toMatchObject({
      ...newSite,
      kind: 'DESKTOP',
      deploymentMode: 'CLOUD',
    })
    expect((await register(authorizedChange)).data.credential === changed.credential).toBe(true)
    await workspace(abandoned.credential, 401)
    await remoteOwner(statusRequest, 403)
    expect(await release()).toEqual({ state: 'protected' })
    expect((await manage('usage', newSite)).available).toBe(0)
    const one = { ...(await provision()), kind: 'COMPUTER' },
      two = await provision('MOBILE')
    expect((await manage('usage')).available).toBe(1)
    await register({ ...two, kind: 'COMPUTER' }, 401)
    const contests = await Promise.all([register(one, 0), register(two, 0)])
    expect(contests.map((x) => x.status).sort()).toEqual([200, 401])
    const accepted = contests[0]!.status === 200 ? one : two
    const current = activationResult.parse(contests.find((x) => x.status === 200)!.data)
    expect(current.workspace.entitlements).not.toHaveProperty('monthly')
    expect(current.workspace.serverId).toBe(activationResult.parse(server.data).workspace.deviceId)
    expect((await manage('usage', { branchId: cloud })).available).toBe(0)
    await manage('issue', { branchId: cloud, kind: 'DESKTOP' }, 409)
    await workspace(tokens.accessToken, 401)
    await call(
      paths.manage,
      operation('issue', { kind: 'SERVER' }),
      'Bearer ' + current.credential,
      401,
    )
    const deviceId = current.workspace.deviceId
    const peerKey = encode64(crypto.getRandomValues(new Uint8Array(32)))
    const checkLan = async () => {
      const identity = { companyId, installationId: accepted.installationId, deviceId }
      const response = (
        await call(
          paths.workspace,
          { ...identity, client: 'desktop', offlineVersion: 1, lanKey: peerKey },
          'Device ' + current.credential,
        )
      ).data
      return (
        await verifyLicense(
          response.offlineLicense,
          keys,
          {
            ...identity,
            branchId,
            licenseId: current.workspace.licenseId,
            kind: 'DESKTOP',
            deploymentMode: 'LOCAL',
          },
          Number(response.serverTime),
        )
      )?.lan
    }
    envVars.SERVER_ENROLLMENT_ENABLED = 'false'
    expect(await checkLan()).toBeUndefined()
    envVars.SERVER_ENROLLMENT_ENABLED = 'true'
    expect(await checkLan()).toBeDefined()
    await manage('revoke', { branchId: cloud, deviceId, reason: 'Wrong branch' }, 409)
    const replacement = await manage('replace', { deviceId, reason: 'New installation' })
    await workspace(current.credential)
    const replaceInput = input(replacement.code, current.workspace.kind)
    const block = { deviceId, reason: 'Lost equipment' }
    await manage('block', { ...block, companyId: other, branchId: otherBranch }, 409)
    await manage('block', { ...block, reason: ' ' }, 400)
    await manage('block', block)
    await manage('block', block, 409)
    expect((await manage('usage')).available).toBe(0)
    await workspace(current.credential, 401)
    await register(accepted, 401)
    await register(replaceInput, 401)
    await manage('replace', block, 409)
    const filtered = await manage('list', {
      branchId: undefined,
      search: 'store',
      status: 'BLOCKED',
      kind: current.workspace.kind,
    })
    expect(filtered.rows).toMatchObject([
      { id: deviceId, status: 'BLOCKED', lastSeenAt: expect.any(String) },
    ])
    expect(JSON.stringify(filtered)).not.toContain(accepted.installationId)
    expect((await manage('list', { size: 1 })).more).toBe(true)
    await manage('unblock', block)
    await register({ ...replaceInput, kind: 'SERVER' }, 401)
    await workspace(current.credential)
    await register({ ...replaceInput, installationId: original.installationId }, 401)
    await workspace(current.credential)
    const fresh = activationResult.parse((await register(replaceInput)).data)
    await workspace(current.credential, 401)
    await register(accepted, 401)
    await workspace(fresh.credential)
    expect((await manage('usage')).used).toBe(1)
    expect((await manage('list')).rows).toHaveLength(3)
    const logs = JSON.stringify([
      await manage('history', { size: 100 }),
      await manage('codes'),
      await manage('list'),
    ])
    expect(logs).toContain('device.replaced')
    expect(logs).toContain('device.license.created')
    for (const value of [
      original.code,
      original.retrySecret,
      current.credential,
      replacement.code,
      fresh.credential,
    ])
      expect(logs.includes(String(value))).toBe(false)
    const change = async (status: string) =>
      run('subscription.status', {
        companyId,
        status,
        reason: 'Testing',
        revision: (await sub()).revision,
      })
    await change('SUSPENDED')
    await syncCall({ mode: 'poll' }, 403)
    await workspace(fresh.credential, 401)
    await change('RESUME')
    const date = (days: number) => new Date(Date.now() + days * 86400000)
    await run('subscription.assign', {
      companyId,
      planId,
      status: 'ACTIVE',
      starts: date(-30).toISOString(),
      ends: date(5).toISOString(),
    })
    await run('subscription.renew', {
      companyId,
      revision: (await sub()).revision,
      ends: date(30).toISOString(),
    })
    await workspace(fresh.credential)
    const upgrade = id()
    await run('plan.save', { name: upgrade, terms: { ...terms, maxDevices: 'UNLIMITED' } }, upgrade)
    await run('plan.status', { id: upgrade, status: 'PUBLISHED' })
    await run('subscription.change', {
      companyId,
      revision: (await sub()).revision,
      planId: upgrade,
      direction: 'UPGRADE',
      reason: 'Authorized upgrade',
    })
    expect((await manage('usage')).available).toBe('UNLIMITED')
    expect((await workspace(fresh.credential)).data.licenseId).toBe(fresh.workspace.licenseId)
    const smaller = id()
    await run('plan.save', { name: smaller, terms: { ...terms, maxDevices: 0 } }, smaller)
    await run('plan.status', { id: smaller, status: 'PUBLISHED' })
    const down = {
      companyId,
      direction: 'DOWNGRADE',
      revision: (await sub()).revision,
      planId: smaller,
      ends: date(40).toISOString(),
    }
    await deny('subscription.change', down)
    await manage('block', { deviceId: fresh.workspace.deviceId, reason: 'Disabled' })
    await manage('revoke', { deviceId: fresh.workspace.deviceId, reason: 'Retired' })
    await manage('unblock', { deviceId: fresh.workspace.deviceId, reason: 'Invalid' }, 409)
    await workspace(fresh.credential, 401)
    await run('subscription.change', down)
    await manage('revoke', blockedServer)
    expect(
      (
        await call(paths.release, {
          companyId,
          deviceId: serverId,
          installationId: original.installationId,
        })
      ).data,
    ).toEqual({ state: 'protected' })
    await report(401)
    expect(await stage()).toBe('REVOKED')
    await register(original === first ? second : first, 401)
    await offline(401)
    expect(await checkRecovery()).toBe('RECOVERY_AVAILABLE')
    const recover = {
      ...(await provision('SERVER')),
      kind: 'COMPUTER',
      installationId: original.installationId,
      recovery,
    }
    await register({ ...recover, recovery: undefined }, 401)
    await register({ ...recover, recovery: { ...recovery, companyId: other } }, 401)
    await register({ ...recover, code: spare.code }, 401)
    const restored = activationResult.parse((await register(recover)).data)
    expect(restored.workspace.deviceId).not.toBe(recovery.deviceId)
    expect(restored.credential === serverAccess.credential).toBe(false)
    expect((await register(recover)).data.credential === restored.credential).toBe(true)
    await workspace(serverAccess.credential, 401)
    expect(await checkRecovery()).toBe('UNAUTHENTICATED')
    const restoredRef = { deviceId: restored.workspace.deviceId, reason: 'Temporary' }
    await manage('block', restoredRef)
    await register(recover, 409)
    await manage('unblock', restoredRef)
    await workspace(restored.credential)
    const entry = await provision()
    const desktop = activationResult.parse((await register(entry)).data)
    const refresh = async (expected = 200) =>
      (
        await call(
          paths.workspace,
          {
            client: 'desktop',
            offlineVersion: 1,
            companyId,
            deviceId: desktop.workspace.deviceId,
            installationId: entry.installationId,
          },
          'Device ' + desktop.credential,
          expected,
        )
      ).data
    const age = async (days: number) =>
      db
        .update(s.subscriptions)
        .set({ ends: date(days) })
        .where(eq(s.subscriptions.companyId, companyId))
    await age(-1)
    const grace = await refresh()
    const graceGrant = await verifyLicense(
      grace.offlineLicense,
      keys,
      {
        ...binding,
        kind: 'DESKTOP',
        installationId: entry.installationId,
        deviceId: desktop.workspace.deviceId,
      },
      Number(grace.serverTime),
    )
    expect(graceGrant?.expiresAt).toBe(Date.parse(String(grace.ends)) + 7 * dayMs)
    expect((await sub()).downgradeBlocked).toBe(true)
    expect((await workspace(desktop.credential)).data.subscription).toBe('GRACE')
    await manage('issue', { kind: 'SERVER', branchId: cloud }, 409)
    await age(-9)
    await call(
      paths.owner,
      {
        client: 'desktop',
        ...identityFields,
        deviceId: desktop.workspace.deviceId,
        installationId: entry.installationId,
        request: statusRequest,
      },
      'Device ' + desktop.credential,
      403,
    )
    expect((await refresh()).offlineLicense).toBeNull()
    expect((await workspace(desktop.credential)).data.readOnly).toBe(true)
    await manage('replace', { deviceId: desktop.workspace.deviceId, reason: 'Expired' }, 409)
    await run('company.status', { companyId, status: 'BAN' })
    await refresh(401)
    await workspace(desktop.credential, 401)
    await run('company.status', { companyId, status: 'UNBAN' })
    await workspace(desktop.credential, 401)
    await run('company.status', { companyId, status: 'ACTIVE' })
    await issueAs(ownerSession.accessToken, {}, 401)
    await run('company.status', { companyId, status: 'SUSPENDED' })
    await workspace(desktop.credential, 401)
    expect(
      (await list('history', { companyId })).rows.filter(
        (row) => (row.snapshot as { action: string }).action === 'subscription.trial.started',
      ),
    ).toHaveLength(1)
    await db
      .update(s.loginLimits)
      .set({ attempts: 60, resetAt: date(1) })
      .where(eq(s.loginLimits.key, await s.digest('device-activation:local')))
    await register(input(s.randomSecret()), 429)
  } finally {
    await pg?.close()
    await remote?.$client.end()
  }
}
