import { randomBytes, pbkdf2, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { z } from 'zod'
import {
  managesUsers,
  accessDuration,
  idleDuration,
  userDuration,
  devicePaths,
  lanDigest,
  who,
  authCommand,
  principal,
  serverAnswer,
  signInInput,
  type AuthAnswer,
  type UserBinding,
  type DesktopAction,
} from '@saree/api-contracts/devices'
import { seal, unseal } from './artifacts'
import type { Authority } from './authority'

const body = who.extend({ command: authCommand })
const random = () => randomBytes(32).toString('hex')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const derive = promisify(pbkdf2)
const verifier = (password: string, salt: string) => derive(password, salt, 600000, 32, 'sha256')
const cache = z.strictObject({
  grants: z.array(
    z.strictObject({
      client: who,
      id: z.uuid(),
      identifier: z.string(),
      principal,
      salt: z.string(),
      hash: z.string(),
      deadline: z.number(),
    }),
  ),
  sessions: z.array(
    z.strictObject({
      device: z.uuid(),
      id: z.uuid(),
      access: z.string(),
      refresh: z.string(),
      until: z.number(),
      active: z.number(),
    }),
  ),
  failures: z.array(z.number()),
})
type Data = z.infer<typeof cache>
type Grant = Data['grants'][number]

export function localUsers(
  authority: Authority,
  key: Buffer,
  file: string,
  databaseId: string,
  origin: string,
  credential: string,
  request: typeof fetch,
  denied: (peer: string) => boolean,
  sync?: () => Extract<AuthAnswer, { state: 'verified' }>['sync'],
) {
  const context = 'users:' + databaseId
  function read(): Data {
    if (!existsSync(file)) return { grants: [], sessions: [], failures: [] }
    const bytes = unseal(key, 'provisioning', context, readFileSync(file))
    try {
      return cache.parse(JSON.parse(bytes.toString()))
    } finally {
      bytes.fill(0)
    }
  }
  function save(data: Data) {
    const tmp = file + '.' + random()
    const plain = Buffer.from(JSON.stringify(data))
    try {
      writeFileSync(tmp, seal(key, 'provisioning', context, plain), {
        flag: 'wx',
        flush: true,
        mode: 0o600,
      })
      renameSync(tmp, file)
    } finally {
      plain.fill(0)
    }
  }
  async function online(
    server: UserBinding,
    client: UserBinding,
    input: DesktopAction,
    grantId?: string,
  ) {
    let response: Response
    try {
      response = await request(origin + devicePaths.user, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Service ' + credential },
        body: JSON.stringify({ ...client, server, command: { input }, grantId }),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
    } catch (error) {
      if (error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError'))
        return
      throw error
    }
    if (!response.ok) return { state: response.status === 403 ? 'denied' : 'unavailable' } as const
    return serverAnswer.parse(await response.json())
  }
  let tail = Promise.resolve()
  function queue<T>(work: () => Promise<T>) {
    const task = tail.then(work)
    tail = task.then(
      () => {},
      () => {},
    )
    return task
  }
  const remove = (d: Data, predicate: (grant: Grant) => boolean) => {
    d.grants = d.grants.filter((g) => !predicate(g))
    d.sessions = d.sessions.filter((s) => d.grants.some((g) => g.id === s.id))
  }
  async function execute(
    peer: string | undefined,
    expiry: number,
    value: unknown,
  ): Promise<AuthAnswer> {
    const {
      command: { input, keys },
      ...client
    } = body.parse(value)
    const ticket = await authority.current()
    if (!ticket) return { state: 'denied' }
    const { now, binding: b } = ticket
    const server = who.parse({
      companyId: b.companyId,
      branchId: b.branchId,
      installationId: b.installationId,
      licenseId: b.licenseId,
      deviceId: b.deviceId,
    })
    const device = client.deviceId
    if (
      client.companyId !== server.companyId ||
      client.branchId !== server.branchId ||
      expiry <= now ||
      (peer
        ? denied(peer) || device === server.deviceId || (await lanDigest(device)) !== peer
        : JSON.stringify(client) !== JSON.stringify(server))
    )
      return { state: 'denied' }
    const d = read()
    remove(d, (g) => g.deadline <= now)
    d.failures = d.failures.filter((t) => now - t < 300000)
    let session = d.sessions.find((s) => s.device === device)
    let grant = d.grants.find(
      (g) => g.id === session?.id && JSON.stringify(g.client) === JSON.stringify(client),
    )
    let offline = false
    const stop = () => {
      d.sessions = d.sessions.filter((s) => s.device !== device)
      save(d)
    }
    if (input.action === 'login') {
      if (
        !signInInput.safeParse({ identifier: input.identifier, password: input.password }).success
      )
        return { state: 'invalid' }
      const identifier = digest(input.identifier.trim().toLowerCase())
      const match = (g: Grant) => g.identifier === identifier && g.client.deviceId === device
      grant = d.grants.find((g) => match(g) && JSON.stringify(g.client) === JSON.stringify(client))
      const result = await online(server, client, input)
      if (!result) {
        if (d.failures.length >= 10) return { state: 'limited' }
        const calculated = await verifier(input.password, grant?.salt ?? random())
        if (
          !grant?.hash ||
          grant.principal.change ||
          !timingSafeEqual(calculated, Buffer.from(grant.hash, 'hex'))
        ) {
          d.failures.push(now)
          save(d)
          return { state: 'invalid' }
        }
        offline = true
      } else {
        if (result.state !== 'grant') {
          if (result.state === 'invalid' && grant) {
            const prior = await online(server, client, { action: 'status' }, grant.id)
            if (
              prior?.state === 'expired' ||
              prior?.state === 'denied' ||
              (prior?.state === 'grant' &&
                JSON.stringify(prior.principal) !== JSON.stringify(grant.principal))
            ) {
              remove(d, match)
              save(d)
            }
          }
          if (result.state === 'denied') {
            remove(d, (g) => g.client.deviceId === device)
            save(d)
          }
          return result
        }
        const salt = random()
        grant = {
          client,
          identifier,
          id: result.grantId,
          salt,
          hash: result.principal.change
            ? ''
            : (await verifier(input.password, salt)).toString('hex'),
          principal: result.principal,
          deadline: Math.min(
            now + userDuration,
            expiry,
            ticket.expiresAt,
            result.principal.expires,
          ),
        }
        remove(
          d,
          (g) =>
            match(g) ||
            (g.client.deviceId === device &&
              g.principal.access.userId === result.principal.access.userId),
        )
        d.grants.push(grant)
      }
      session = undefined
      d.sessions = d.sessions.filter((s) => s.device !== device)
    } else {
      if (
        !keys ||
        !session ||
        !grant ||
        session.refresh !== digest(keys.refresh) ||
        session.access !== digest(keys.access)
      )
        return { state: 'expired' }
      if (['lock', 'switch', 'logout'].includes(input.action)) {
        stop()
        return { state: 'login' }
      }
      if (now - session.active >= idleDuration || session.active > now) {
        stop()
        return { state: 'locked' }
      }
      if (input.action === 'activity') session.active = now
      if (
        input.action === 'manage' &&
        (grant.principal.change ||
          (input.settings
            ? !!input.change ||
              !grant.principal.access.roles.some(
                (r) => r === 'COMPANY_OWNER' || r === 'COMPANY_ADMIN',
              )
            : !managesUsers(grant.principal.access)) ||
          (grant.principal.access.readOnly && (input.change || input.settings?.change)))
      )
        return { state: 'management', error: 'forbidden' }
      const result = await online(server, client, input, grant.id)
      if (!result) {
        if (grant.principal.change || input.action === 'manage' || input.action === 'password')
          return { state: 'onlineRequired' }
        offline = true
      } else if (result.state === 'management') {
        if (input.action !== 'manage') return { state: 'denied' }
        if (result.invalidate?.length) {
          const op = input.change?.operation
          remove(d, (g) =>
            op?.kind === 'terminate'
              ? g.id === op.session
              : !!result.invalidate?.includes(g.principal.access.membershipId),
          )
          save(d)
        }
        return result
      } else if (result.state !== 'grant') {
        if (['expired', 'denied', 'changed'].includes(result.state)) {
          const id = grant.principal.access.userId
          remove(d, (g) => g.principal.access.userId === id)
          save(d)
        }
        return result
      } else if (
        result.grantId !== grant.id ||
        JSON.stringify(result.principal) !== JSON.stringify(grant.principal)
      ) {
        remove(d, (g) => g.id === session?.id)
        save(d)
        return { state: 'expired' }
      }
    }
    const check = await authority.current()
    if (!check || check.now >= Math.min(expiry, grant.deadline) || (peer && denied(peer)))
      return { state: 'denied' }
    let tokens =
      keys && session ? { ...keys, until: session.until, expires: grant.deadline } : undefined
    if (!session || session.until <= check.now + 60000 || !tokens) {
      const until = Math.min(check.now + accessDuration, grant.deadline)
      tokens = { access: random(), refresh: random(), until, expires: grant.deadline }
      d.sessions = d.sessions.filter((s) => s.device !== device)
      d.sessions.push({
        device,
        id: grant.id,
        active: session?.active ?? now,
        until,
        access: digest(tokens.access),
        refresh: digest(tokens.refresh),
      })
    }
    save(d)
    return { state: 'verified', offline, sync: sync?.(), keys: tokens, principal: grant.principal }
  }
  async function refresh() {
    if (!existsSync(file)) return
    const ticket = await authority.current()
    if (!ticket) return
    const { companyId, branchId, deviceId, installationId, licenseId } = ticket.binding
    const server = { companyId, branchId, deviceId, installationId, licenseId }
    const d = read()
    let changed = false
    for (const g of [...d.grants]) {
      const result =
        g.deadline <= ticket.now || denied(await lanDigest(g.client.deviceId))
          ? { state: 'expired' as const }
          : await online(server, g.client, { action: 'status' }, g.id)
      if (!result) break
      if (
        result.state === 'expired' ||
        result.state === 'denied' ||
        (result.state === 'grant' &&
          JSON.stringify(g.principal) !== JSON.stringify(result.principal))
      ) {
        remove(d, (row) => row.id === g.id)
        changed = true
      }
    }
    if (changed) save(d)
  }
  const recheck = () => queue(refresh).catch(() => undefined)
  const run = (peer: string | undefined, expiry: number, value: unknown) =>
    queue(() => execute(peer, expiry, value)).catch(() => ({ state: 'unavailable' as const }))
  return {
    recheck,
    self: (value: unknown) => run(undefined, Infinity, value),
    peer: (id: string, expiry: number, value: unknown) => run(id, expiry, value),
  }
}
