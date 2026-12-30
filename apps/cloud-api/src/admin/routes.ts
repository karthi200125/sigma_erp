import { enabled, summary } from '../sync-policy'
import { passwordDerivation } from '../password-service'
import { managementResponse } from '../devices/routes'
import { Hono } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { and, eq, gt, sql } from 'drizzle-orm'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import {
  adminPath,
  login,
  proof,
  setup,
  request,
  listName,
  query,
} from '@saree/api-contracts/admin'
import {
  digest,
  randomSecret,
  verifyPassword,
  factors,
  challenges,
  sessions,
  authEvents,
} from '@saree/db-postgres'
import { identity, authenticate, throttle } from '../auth/store'
import { issue } from '../auth/sessions'
import { fail, type Env } from '../auth/middleware'
import { Conflict, event, isAdmin, transaction, type Run } from './core'
import { newSecret, protect, checkFactor } from './mfa'
import { execute, redeem } from './commands'
import { read } from './read'
import { unavailable, type Stage } from '../diagnostics'

function validKey(key: string) {
  try {
    return atob(key).length === 32
  } catch {
    return false
  }
}

export function admin(run: Run = transaction) {
  const app = new Hono<Env>()
  app.use('*', bodyLimit({ maxSize: 32768, onError: (c) => fail(c, 'INVALID_REQUEST', 400) }))
  app.post('/:op', async (c) => {
    c.header('Cache-Control', 'no-store')
    const origin = c.env?.ADMIN_ORIGIN,
      key = c.env?.ADMIN_MFA_KEY
    if (!origin) return unavailable(c, 'admin.origin')
    let url: URL
    try {
      url = new URL(origin)
    } catch {
      return unavailable(c, 'admin.origin')
    }
    if (!key || !validKey(key)) return unavailable(c, 'admin.mfa_key')
    const local = url.protocol === 'http:' && url.hostname === 'localhost'
    if (
      (!local && url.protocol !== 'https:') ||
      url.origin !== origin ||
      c.req.header('Origin') !== origin ||
      c.req.header('X-Sigma-Admin') !== '1' ||
      c.req.header('Content-Type') !== 'application/json'
    )
      return fail(c, 'FORBIDDEN', 403)
    const cookie = (k: string) => (local ? '' : '__Host-') + 'sigma-' + k
    const put = (k: string, v: string, maxAge: number) =>
      setCookie(c, cookie(k), v, {
        secure: !local,
        path: '/',
        httpOnly: true,
        sameSite: 'Strict',
        maxAge,
      })
    const hash = (k: string) => digest(getCookie(c, cookie(k)) ?? '')
    const op = c.req.param('op'),
      body = await c.req.json().catch(() => null)
    const invalid = () => fail(c, 'INVALID_REQUEST', 400),
      denied = () => fail(c, 'UNAUTHENTICATED', 401)
    const derive = passwordDerivation(c.env)
    const rpID = url.hostname
    let stage: Stage = 'admin.transaction'
    try {
      return await run(c.env, async (db) => {
        stage = 'admin.throttle'
        const rate = async (k: string, max = 10) => throttle(db, await digest('admin:' + k), max)
        const limited = async () => {
          await event(db, 'admin.rate_limited', undefined, undefined, 'failure')
          return fail(c, 'RATE_LIMITED', 429)
        }
        if (
          ['login', 'setup', 'verify'].includes(op) &&
          !(await rate('ip:' + (c.req.header('CF-Connecting-IP') ?? 'local'), 60))
        )
          return limited()
        if (op === 'setup') {
          stage = 'admin.setup'
          const data = setup.safeParse(body)
          if (!data.success) return invalid()
          return (await redeem(db, data.data, derive)) ? c.json({ ok: true }) : denied()
        }
        if (op === 'login') {
          const input = login.safeParse(body)
          if (!input.success) return invalid()
          const { email, password, enrollmentKey } = input.data
          if (!(await rate(email))) return limited()
          stage = 'login.identity'
          const a = await identity(db, { email })
          stage = 'login.password'
          const valid = await verifyPassword(password, a?.hash ?? null, derive)
          stage = 'login.authorization'
          if (!valid || !a || a.mustChangePassword || !(await isAdmin(db, a.user.id))) {
            stage = 'login.audit'
            await event(db, 'admin.login', undefined, undefined, 'failure')
            return fail(c, 'INVALID_CREDENTIALS', 401)
          }
          const userId = a.user.id
          stage = 'login.factor'
          const [f] = await db.select().from(factors).where(eq(factors.userId, userId))
          if (
            !f &&
            (!c.env.ADMIN_ENROLLMENT_KEY ||
              c.env.ADMIN_ENROLLMENT_KEY.length < 32 ||
              enrollmentKey !== c.env.ADMIN_ENROLLMENT_KEY)
          ) {
            await event(db, 'admin.enrollment_denied', userId, undefined, 'failure')
            return c.json({ code: 'ENROLLMENT_KEY_REQUIRED' }, 403)
          }
          stage = 'login.passkey'
          const options = await generateAuthenticationOptions({
            rpID,
            userVerification: 'required',
            allowCredentials: f?.keyId ? [{ id: f.keyId }] : [],
          })
          stage = 'login.challenge'
          const secret = f ? null : newSecret(),
            ticket = randomSecret()
          await db.insert(challenges).values({
            hash: await digest(ticket),
            userId,
            version: a.version,
            challenge: options.challenge,
            secret: secret ? await protect(key, secret) : null,
          })
          put('challenge', ticket, 300)
          stage = 'login.commit'
          return c.json({ secret, options: f?.keyId ? options : null })
        }
        if (op === 'verify') {
          stage = 'verify.challenge'
          const input = proof.safeParse(body)
          if (!input.success) return invalid()
          const [t] = await db
            .delete(challenges)
            .where(
              and(
                eq(challenges.hash, await hash('challenge')),
                gt(challenges.createdAt, sql`now()-interval '5 minutes'`),
              ),
            )
            .returning()
          if (!t) return denied()
          const a = await identity(db, { userId: t.userId })
          if (!a || a.version !== t.version || !(await isAdmin(db, t.userId))) return denied()
          stage = 'verify.factor'
          const result = await checkFactor(
            db,
            t.userId,
            key,
            origin,
            input.data,
            t.challenge,
            t.secret,
          )
          if (!result) {
            await event(db, 'admin.mfa', t.userId, undefined, 'failure')
            return denied()
          }
          stage = 'verify.session'
          const pair = (await issue(db, a))!
          await db
            .update(sessions)
            .set({ mfaAt: new Date() })
            .where(eq(sessions.accessHash, await digest(pair.accessToken)))
          await event(db, 'admin.' + result.method, t.userId)
          put('challenge', '', 0)
          put('access', pair.accessToken, 900)
          put('refresh', pair.refreshToken, 604800)
          return c.json({ codes: result.codes ?? [] })
        }
        stage = 'admin.session'
        const refresh = op === 'refresh' || op === 'logout'
        const token = await hash(refresh ? 'refresh' : 'access')
        const p = await authenticate(db, token, undefined, refresh)
        if (
          !p?.session.mfaAt ||
          p.account.workspace ||
          p.account.mustChangePassword ||
          !(await isAdmin(db, p.account.user.id))
        )
          return denied()
        const userId = p.account.user.id,
          sid = p.session.id
        if (op === 'logout') {
          await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, sid))
          await event(db, 'admin.logout', userId, sid)
          put('access', '', 0)
          put('refresh', '', 0)
          return c.json({ ok: true })
        }
        if (op === 'refresh') {
          const pair = await issue(db, p.account, { hash: token, id: sid })
          if (!pair) return denied()
          put('access', pair.accessToken, 900)
          put('refresh', pair.refreshToken, 604800)
          return c.json({ ok: true })
        }
        const fresh = Date.now() - p.session.mfaAt.getTime() < 300000
        if (op === 'me')
          return c.json({
            user: p.account.user,
            expiresAt: p.session.expiresAt.toISOString(),
            fresh,
            sid,
          })
        if (op === 'reauth') {
          stage = 'admin.reauth'
          if (!(await rate('reauth:' + userId))) return limited()
          const data = proof.safeParse(body)
          if (!data.success || !(await checkFactor(db, userId, key, origin, data.data))) {
            await event(db, 'admin.reauth', userId, sid, 'failure')
            return fail(c, 'INVALID_CREDENTIALS', 403)
          }
          await db.update(sessions).set({ mfaAt: new Date() }).where(eq(sessions.id, sid))
          await event(db, 'admin.reauth', userId, sid)
          return c.json({ ok: true })
        }
        stage = 'admin.request'
        if (op === 'sync') {
          const q = query.safeParse(body)
          if (!q.success || !q.data.companyId) return invalid()
          return c.json(await summary(db, c.env, q.data.companyId))
        }
        const list = listName.safeParse(op)
        if (list.success) {
          const filter = query.safeParse(body)
          return filter.success ? c.json(await read(db, list.data, filter.data, userId)) : invalid()
        }
        if (!fresh) return c.json({ code: 'FRESH_MFA_REQUIRED' }, 403)
        if (op === 'devices') return managementResponse(c, db, p, body, true)
        if (op === 'passkey') {
          const options = await generateRegistrationOptions({
            rpID,
            rpName: 'Sigma ERP',
            userName: p.account.user.fullName,
            userID: Uint8Array.from(new TextEncoder().encode(userId)),
            authenticatorSelection: { userVerification: 'required' },
          })
          await db.insert(challenges).values({
            userId,
            version: p.account.version,
            hash: await digest('register:' + sid + options.challenge),
            challenge: options.challenge,
          })
          return c.json(options)
        }
        if (op === 'register') {
          if (typeof body?.challenge !== 'string') return invalid()
          const [t] = await db
            .delete(challenges)
            .where(
              and(
                eq(challenges.hash, await digest('register:' + sid + body.challenge)),
                gt(challenges.createdAt, sql`now()-interval '5 minutes'`),
              ),
            )
            .returning()
          if (!t) return invalid()
          const check = await verifyRegistrationResponse({
            response: body.response as RegistrationResponseJSON,
            expectedChallenge: t.challenge,
            expectedOrigin: origin,
            expectedRPID: rpID,
            requireUserVerification: true,
          }).catch(() => null)
          if (!check?.verified) return invalid()
          const { credential } = check.registrationInfo
          await db
            .update(factors)
            .set({
              keyId: credential.id,
              publicKey: isoBase64URL.fromBuffer(credential.publicKey),
              counter: credential.counter,
            })
            .where(eq(factors.userId, userId))
          await event(db, 'admin.passkey_registered', userId)
          return c.json({ ok: true })
        }
        if (op !== 'command') return invalid()
        const data = request.safeParse(body)
        if (!data.success) return invalid()
        const { command, confirm, requestId } = data.data
        if (command.action === 'password.change' && !(await rate('password:' + userId)))
          return limited()
        const companyId = 'companyId' in command ? command.companyId : undefined
        const target =
          (command.action === 'plan.duplicate'
            ? requestId
            : 'id' in command
              ? command.id
              : undefined) ??
          ([
            'member.create',
            'branch.save',
            'payment.record',
            'company.create',
            'plan.save',
            'platform.invite',
          ].includes(command.action)
            ? requestId
            : (companyId ?? userId))
        if (command.action.startsWith('sync.') && !enabled(c.env)) return fail(c, 'FORBIDDEN', 403)
        if (confirm !== command.action) return invalid()
        if ((await db.select().from(authEvents).where(eq(authEvents.id, requestId))).length)
          throw new Conflict()
        const output = await execute(db, p, command, requestId, derive)
        if ('invalidPassword' in output) {
          await event(db, command.action, userId, target, 'failure')
          return fail(c, 'INVALID_CREDENTIALS', 403)
        }
        if (command.action === 'member.access' && command.operation === 'TRANSFER')
          await event(
            db,
            'member.ownership.received',
            userId,
            command.successorId,
            'success',
            companyId,
            undefined,
            data.data.reason,
          )
        await event(
          db,
          [
            command.action,
            'operation' in command
              ? command.operation
              : 'direction' in command
                ? command.direction
                : 'status' in command
                  ? command.status
                  : 'role' in command
                    ? command.role
                    : undefined,
          ]
            .filter(Boolean)
            .join('.'),
          userId,
          target,
          'success',
          companyId ?? (command.action === 'company.create' ? requestId : undefined),
          requestId,
          ('reason' in command ? command.reason : undefined) ?? data.data.reason,
        )
        return c.json({ ok: true, ...output })
      })
    } catch (e) {
      const cause = (e as { cause?: { code?: string } } | null)?.cause
      if (e instanceof Conflict || cause?.code === '23505') return c.json({ code: 'CONFLICT' }, 409)
      return unavailable(c, stage, e)
    }
  })
  return app
}
export { adminPath }
