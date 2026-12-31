import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { Hono } from 'hono'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { companyPermissions } from '@saree/permissions'
import * as s from '@saree/db-postgres'
import { admin } from '../src/admin/routes.ts'
import { deviceRouter } from '../src/devices/routes.ts'
import { createApp } from '../src/auth/routes.ts'
import { prepareRoot } from '../../local-server/src/storage.ts'

export async function cloud(profile, credentials) {
  const { root, config, fresh } = profile
  const pg = new PGlite(prepareRoot(join(root, 'cloud')))
  const db = drizzle(pg)
  await migrate(db, {
    migrationsFolder: join(import.meta.dirname, '../../../packages/db-postgres/migrations'),
  })
  const email = 'admin@example.test'
  if (fresh) {
    const userId = crypto.randomUUID(),
      now = new Date()
    if (credentials.password.length < 16 || credentials.enrollmentKey.length < 32)
      throw Error('CREDENTIALS')
    await db.transaction(async (tx) => {
      await tx.insert(s.users).values({
        id: userId,
        email,
        fullName: 'Lab Administrator',
        passwordHash: await s.hashPassword(credentials.password),
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      })
      await tx.insert(s.platformRoles).values({ key: 'SUPER_ADMIN' }).onConflictDoNothing()
      await tx.insert(s.platformUserRoles).values({ userId, roleKey: 'SUPER_ADMIN' })
      await tx
        .insert(s.permissions)
        .values(companyPermissions.map((key) => ({ key })))
        .onConflictDoNothing()
    })
    config.enrollment = credentials.enrollmentKey
  }
  const run = (_, work) => db.transaction(work)
  const api = new Hono().route('/api/v1/admin', admin(run)).route('/', deviceRouter(run))
  const health = createApp(() => db)
  let origin, env
  const server = createServer(async (req, res) => {
    try {
      if (
        !origin ||
        req.headers.host !== new URL(origin).host ||
        !['127.0.0.1', '::1'].includes(req.socket.remoteAddress) ||
        req.headers['cf-connecting-ip']
      ) {
        res.writeHead(403).end()
        return
      }
      res.setHeader('Cache-Control', 'no-store')
      if (req.url.startsWith('/api/')) {
        const parts = []
        let size = 0
        for await (const part of req) {
          size += part.length
          if (size > 65536) throw Error()
          parts.push(part)
        }
        const result = await (req.url === '/api/v1/health' ? health : api).request(
          origin + req.url,
          {
            headers: req.headers,
            method: req.method,
            body: parts.length ? Buffer.concat(parts) : undefined,
          },
          env,
        )
        if (result.ok && ['/api/v1/admin/devices', '/api/v1/admin/command'].includes(req.url))
          await instance.onChange?.()
        res.writeHead(result.status, {
          'Content-Type': 'application/json',
          'Set-Cookie': result.headers.getSetCookie(),
        })
        res.end(await result.text())
        return
      }
      const asset = /^\/assets\/[a-zA-Z0-9_.-]+$/.test(req.url) ? req.url : '/index.html'
      res.setHeader(
        'Content-Type',
        { js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2' }[
          asset.split('.').pop()
        ] ?? 'text/html',
      )
      res.end(await readFile(join(import.meta.dirname, '../../admin/dist', asset)))
    } catch {
      res.writeHead(500).end()
    }
  })
  server.listen(config.port ?? 0, '127.0.0.1')
  await once(server, 'listening')
  config.port = server.address().port
  origin = 'http://localhost:' + config.port
  env = {
    ADMIN_ORIGIN: origin,
    ADMIN_MFA_KEY: config.mfa,
    ADMIN_ENROLLMENT_KEY: config.enrollment,
    SERVER_ENROLLMENT_ENABLED: 'true',
    REQUIRE_MAIN_SERVER_READY: 'true',
    OFFLINE_SIGNING_KEY: config.signing,
  }
  if (fresh) profile.save()
  const instance = {
    db,
    origin,
    email,
    send: (url, init) => api.request(url, init, env),
    async stop() {
      server.close()
      server.closeAllConnections()
      await pg.close()
    },
  }
  return instance
}
