import { test, expect } from 'vitest'
import { randomUUID as id, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { idleDuration, lanDigest, userDuration } from '@saree/api-contracts/devices'
import { localUsers } from './users'
import type { Authority } from './authority'

test('Main Server bounds disconnected sign-in by signed peer, branch, password, session and grant', async () => {
  const root = mkdtempSync(join(tmpdir(), 'users-'))
  try {
    const file = join(root, 'users.enc'),
      key = randomBytes(32)
    const binding = {
      deviceId: id(),
      branchId: id(),
      companyId: id(),
      licenseId: id(),
      installationId: id(),
    }
    const client = { ...binding, deviceId: id(), installationId: id() }
    const peer = await lanDigest(client.deviceId)
    let now = Date.now(),
      online = true,
      blocked = false,
      revoked = false
    const expiresAt = now + userDuration
    const authority = { current: async () => ({ now, binding, expiresAt }) } as unknown as Authority
    const grantId = id(),
      access = {
        companyId: binding.companyId,
        branchId: binding.branchId,
        name: 'Test',
        userId: id(),
        membershipId: id(),
        roles: ['EMPLOYEE'],
        permissions: [],
        branches: [{ id: binding.branchId, name: 'Test' }],
        readOnly: false,
      }
    const password = randomBytes(20).toString('hex')
    const login = { action: 'login', identifier: 'operator', password }
    const request: typeof fetch = async (_, init) => {
      if (!online) throw new TypeError('Disconnected')
      const {
        command: { input },
      } = JSON.parse(String(init?.body))
      return Response.json(
        revoked
          ? { state: 'expired' }
          : input.action === 'login' && input.password !== password
            ? { state: 'invalid' }
            : { state: 'grant', grantId, principal: { change: false, expires: expiresAt, access } },
      )
    }
    const start = () =>
      localUsers(
        authority,
        key,
        file,
        idForDB,
        'https://example.invalid',
        '',
        request,
        () => blocked,
      )
    const idForDB = id()
    let users = start()
    const expiry = now + 3600000
    const send = (input: unknown, keys?: unknown) =>
      users.peer(peer, expiry, { ...client, command: { input, keys } })
    const first = await send(login)
    if (first.state !== 'verified') throw Error('LOGIN')
    expect(readFileSync(file).includes(password)).toBe(false)
    await send({ action: 'switch' }, first.keys)
    online = false
    users = start()
    expect((await send({ action: 'status' }, first.keys)).state).toBe('expired')
    expect((await send({ ...login, password: 'incorrect' })).state).toBe('invalid')
    expect(
      (await users.peer(peer, expiry, { ...client, companyId: id(), command: { input: login } }))
        .state,
    ).toBe('denied')
    expect(
      (await users.peer(peer, expiry, { ...client, deviceId: id(), command: { input: login } }))
        .state,
    ).toBe('denied')
    blocked = true
    expect((await send(login)).state).toBe('denied')
    blocked = false
    const next = await send(login)
    if (next.state !== 'verified' || !next.offline) throw Error('OFFLINE')
    expect(await send({ action: 'manage' }, next.keys)).toEqual({
      state: 'management',
      error: 'forbidden',
    })
    now += idleDuration
    expect((await send({ action: 'status' }, next.keys)).state).toBe('locked')
    online = revoked = true
    await users.recheck()
    online = false
    expect((await send(login)).state).toBe('invalid')
    online = true
    revoked = false
    const active = await send(login)
    if (active.state !== 'verified') throw Error('LOGIN')
    access.roles = ['COMPANY_ADMIN']
    await users.recheck()
    online = false
    expect((await send({ action: 'status' }, active.keys)).state).toBe('expired')
    expect((await send(login)).state).toBe('invalid')
    now = expiry
    expect((await send(login)).state).toBe('denied')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}, 60000)
