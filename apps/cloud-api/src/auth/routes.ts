import { passwordDerivation } from '../password-service'
import { deviceRouter } from '../devices/routes'
import { unavailable } from '../diagnostics'
import { admin, adminPath } from '../admin/routes'
import { OpenAPIHono } from '@hono/zod-openapi'
import { bodyLimit } from 'hono/body-limit'
import { and, eq } from 'drizzle-orm'
import {
  authPaths,
  authOperations,
  authErrorSchema,
  healthRoute,
  specification,
} from '@saree/api-contracts'
import { loginSchema, refreshSchema, changePasswordSchema, sessionSchema } from '@saree/validation'
import { digest, sessions, verifyPassword } from '@saree/db-postgres'
import { database, type Bindings } from '../resources'
import { active, audit, authenticate, identity, publicSession, throttle, type DB } from './store'
import { authenticated, workspace, fail, type Env } from './middleware'
import { changePassword, issue } from './sessions'

export function createApp(connect: (env: Bindings) => DB = database) {
  const app = new OpenAPIHono<Env>()
  app.route(adminPath, admin())
  app.route('/', deviceRouter())
  app.openapi(healthRoute, (c) => c.json({ status: 'ok' as const, service: 'cloud' as const }, 200))
  app.onError((error, c) => unavailable(c, 'api', error))
  app.use(
    '/api/v1/auth/*',
    async (c, next) => {
      c.header('Cache-Control', 'no-store')
      c.set('db', connect(c.env))
      await next()
    },
    bodyLimit({ maxSize: 16384, onError: (c) => c.json({ code: 'INVALID_REQUEST' }, 400) }),
  )
  app.post(authPaths.login, async (c) => {
    const parsed = loginSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return fail(c, 'INVALID_REQUEST', 400)
    const input = parsed.data,
      db = c.var.db,
      scope = workspace(c)
    const key =
      'email' in input
        ? 'email:' + input.email
        : 'employee:' + scope?.companyId + ':' + input.username
    const ip = c.req.header('CF-Connecting-IP') ?? 'local'
    if (
      !(await throttle(db, await digest('ip:' + ip), 60)) ||
      !(await throttle(db, await digest(key), 10))
    ) {
      await audit(db, 'rate_limited')
      return fail(c, 'RATE_LIMITED', 429)
    }
    const account =
      'email' in input
        ? await identity(db, { email: input.email })
        : scope
          ? await identity(db, { ...scope, username: input.username })
          : undefined
    if (
      !(await verifyPassword(input.password, account?.hash ?? null, passwordDerivation(c.env))) ||
      !account ||
      account.platform
    ) {
      await audit(db, 'invalid_login')
      return fail(c, 'INVALID_CREDENTIALS', 401)
    }
    return c.json((await issue(db, account))!)
  })
  app.post(authPaths.refresh, async (c) => {
    const parsed = refreshSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return fail(c, 'INVALID_REQUEST', 400)
    const hash = await digest(parsed.data.refreshToken)
    const p = await authenticate(c.var.db, hash, workspace(c), true)
    const tokens =
      p && !p.account.platform && (await issue(c.var.db, p.account, { hash, id: p.session.id }))
    if (!tokens) {
      await audit(c.var.db, 'invalid_refresh')
      return fail(c, 'UNAUTHENTICATED', 401)
    }
    return c.json(tokens)
  })
  app.get(authPaths.me, authenticated(), (c) =>
    c.json(sessionSchema.parse(publicSession(c.var.principal))),
  )
  app.post(authPaths.logout, authenticated(true), async (c) => {
    const { session, account } = c.var.principal
    const revoked = await c.var.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.id, session.id), active(session.accessHash!)))
      .returning({ id: sessions.id })
    if (!revoked.length) return fail(c, 'UNAUTHENTICATED', 401)
    await audit(c.var.db, 'logout', account)
    return c.json({ ok: true })
  })
  app.post(authPaths.changePassword, authenticated(true), async (c) => {
    const parsed = changePasswordSchema.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success || parsed.data.newPassword === parsed.data.currentPassword)
      return fail(c, 'INVALID_REQUEST', 400)
    const { account } = c.var.principal
    if (!(await throttle(c.var.db, await digest('change:' + account.user.id), 10)))
      return fail(c, 'RATE_LIMITED', 429)
    if (
      !(await verifyPassword(parsed.data.currentPassword, account.hash, passwordDerivation(c.env)))
    ) {
      await audit(c.var.db, 'invalid_change', account)
      return fail(c, 'INVALID_CREDENTIALS', 401)
    }
    if (
      !(await changePassword(
        c.var.db,
        c.var.principal,
        parsed.data.newPassword,
        passwordDerivation(c.env),
      ))
    )
      return fail(c, 'UNAUTHENTICATED', 401)
    return c.json({ ok: true })
  })
  app.openAPIRegistry.registerComponent('securitySchemes', 'bearer', {
    type: 'http',
    scheme: 'bearer',
  })
  for (const { path, input, output } of authOperations) {
    app.openAPIRegistry.registerPath({
      method: path === authPaths.me ? 'get' : 'post',
      path,
      security: path === authPaths.login || path === authPaths.refresh ? [] : [{ bearer: [] }],
      ...(input
        ? {
            request: {
              body: { required: true, content: { 'application/json': { schema: input } } },
            },
          }
        : {}),
      responses: {
        200: { description: 'Success', content: { 'application/json': { schema: output } } },
        default: {
          description: 'Authentication error',
          content: { 'application/json': { schema: authErrorSchema } },
        },
      },
    })
  }
  app.doc('/api/v1/openapi.json', specification)
  return app
}
