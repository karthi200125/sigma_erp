import { registerDesktop } from '../auth/desktop'
import { registerRelease } from './release'
import { registerOwner } from './owner'
import { registerRestore } from '../restore'
import { restorationEnabled } from '../recovery-data'
import { registerSync } from '../sync'
import type { Adapters } from '@saree/sync-core'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import {
  type ActivationIssue,
  devicePaths,
  activateRequest,
  desktopCheck,
} from '@saree/api-contracts/devices'
import { digest } from '@saree/db-postgres'
import { transaction, Conflict, type Run, type Tx } from '../admin/core'
import { authenticate, throttle, type Principal } from '../auth/store'
import { type Env, workspace } from '../auth/middleware'
import { activate, resolve, canRecover } from './activation'
import { manage } from './management'
import { record } from './scope'
import { unavailable } from '../diagnostics'
import { serviceCommand } from '@saree/api-contracts/devices'
import { serviceRequest } from './service'

export async function managementResponse(
  c: Context<Env>,
  db: Tx,
  p: Principal,
  body: unknown,
  platform: boolean,
) {
  const result = await manage(db, p, body, platform, c.env.REQUIRE_MAIN_SERVER_READY === 'true')
  if ('status' in result && 'code' in result) return c.json({ code: result.code }, result.status)
  return c.json(result)
}

export function deviceRouter(run: Run = transaction, adapters: Adapters = new Map()) {
  const app = new Hono<Env>()
  registerSync(app, run, adapters)
  registerRestore(app, run)
  app.use(
    '/api/v1/devices/*',
    async (c, next) => {
      c.header('Cache-Control', 'no-store')
      if (c.req.header('Content-Type') !== 'application/json')
        return c.json({ code: 'INVALID_REQUEST' }, 400)
      await next()
    },
    (c, next) =>
      bodyLimit({
        maxSize: c.req.path === devicePaths.user ? 16384 : 4096,
        onError: (ctx) => ctx.json({ code: 'INVALID_REQUEST' }, 400),
      })(c, next),
  )
  app.onError((error, c) => {
    if (
      error instanceof Conflict ||
      (error as { cause?: { code?: string } }).cause?.code === '23505'
    )
      return c.req.path === devicePaths.activate
        ? c.json({ code: 'ACTIVATION_DENIED' }, 401)
        : c.json({ code: 'CONFLICT' }, 409)
    return unavailable(c, 'devices', error)
  })
  registerDesktop(app, run)
  registerRelease(app, run)
  registerOwner(app, run)
  app.post(devicePaths.service, async (c) => {
    if (c.env.SERVER_ENROLLMENT_ENABLED !== 'true') return c.json({ code: 'DISABLED' }, 403)
    const input = serviceCommand.safeParse(await c.req.json().catch(() => null))
    const token = /^Service ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1]
    if (!input.success || !token) return c.json({ code: 'UNAUTHENTICATED' }, 401)
    return run(c.env, async (db) => {
      const result = await serviceRequest(
        db,
        input.data,
        token,
        c.env.OFFLINE_SIGNING_KEY,
        restorationEnabled(c.env),
      )
      return result ? c.json(result) : c.json({ code: 'UNAUTHENTICATED' }, 401)
    })
  })
  app.post(devicePaths.manage, async (c) =>
    run(c.env, async (db) => {
      const token = /^Bearer ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1]
      const p = token && (await authenticate(db, await digest(token), workspace(c)))
      if (!p || p.account.platform || p.account.mustChangePassword)
        return c.json({ code: 'UNAUTHENTICATED' }, 401)
      return managementResponse(c, db, p, await c.req.json().catch(() => null), false)
    }),
  )
  app.post(devicePaths.workspace, async (c) =>
    run(c.env, async (db) => {
      const token = /^Device ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1]
      const options = await c.req.json().catch(() => null)
      const check = desktopCheck.safeParse(options)
      if (options?.offlineVersion !== undefined && !check.success)
        return c.json({ code: 'INVALID_REQUEST' }, 400)
      const result =
        token &&
        (await resolve(
          db,
          token,
          options?.client === 'desktop',
          check.data,
          c.env.OFFLINE_SIGNING_KEY,
          c.env.SERVER_ENROLLMENT_ENABLED === 'true',
        ))
      if (result) return c.json(result)
      if (
        token &&
        check.success &&
        (await canRecover(db, check.data, c.env.REQUIRE_MAIN_SERVER_READY === 'true'))
      )
        return c.json({ code: 'RECOVERY_AVAILABLE' }, 401)
      return c.json({ code: 'UNAUTHENTICATED' }, 401)
    }),
  )
  app.post(devicePaths.activate, async (c) => {
    const ip = await digest('device-activation:' + (c.req.header('CF-Connecting-IP') ?? 'local'))
    // Commit the throttle even if registration subsequently rolls back.
    const gate = await run(c.env, async (db) => {
      if (await throttle(db, ip, 60)) return c.body(null, 204)
      await record(db, undefined, 'rate_limited', undefined, undefined, undefined, undefined, true)
      return c.json({ code: 'RATE_LIMITED' }, 429)
    })
    if (gate.status !== 204) return gate
    const input = activateRequest.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ code: 'INVALID_REQUEST' }, 400)
    return run(c.env, async (db) => {
      let reason: ActivationIssue | undefined
      const result = await activate(
        db,
        input.data,
        c.env.REQUIRE_MAIN_SERVER_READY === 'true',
        restorationEnabled(c.env),
        (value) => {
          if (input.data.kind === 'COMPUTER') reason = value
        },
        c.env.SERVER_ENROLLMENT_ENABLED === 'true',
      )
      if (result === 'pending') return c.json({ code: 'ACTIVATION_PENDING' }, 409)
      return result ? c.json(result) : c.json({ code: 'ACTIVATION_DENIED', reason }, 401)
    })
  })
  return app
}
