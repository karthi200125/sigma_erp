import { sql } from 'drizzle-orm'
import { digest } from '@saree/db-postgres'
import { ownerRequest, devicePaths, type OwnerResponse } from '@saree/api-contracts/devices'
import type { Hono } from 'hono'
import type { Env } from '../auth/middleware'
import { throttle } from '../auth/store'
import { redeem } from '../admin/members'
import type { Run } from '../admin/core'
import { passwordDerivation } from '../password-service'
import { resolve } from './activation'
import { ready } from './setup'

export function registerOwner(app: Hono<Env>, run: Run) {
  app.post(devicePaths.owner, async (c) => {
    const token = /^Device ([a-f0-9]{64})$/.exec(c.req.header('Authorization') ?? '')?.[1]
    if (!token) return c.json({ code: 'UNAUTHENTICATED' }, 401)
    const parsed = ownerRequest.safeParse(await c.req.json().catch(() => null))
    if (!parsed.success) return c.json({ code: 'INVALID_REQUEST' }, 400)
    const input = parsed.data,
      action = input.request
    const bucket = await digest('owner-setup:' + (c.req.header('CF-Connecting-IP') ?? 'local'))
    const gate = await run(c.env, async (db) =>
      (await throttle(db, bucket, 60)) ? c.body(null, 204) : c.json({ code: 'RATE_LIMITED' }, 429),
    )
    if (gate.status !== 204) return gate
    return run(c.env, async (db) => {
      const reply = (result: OwnerResponse) => c.json(result)
      // Resolve again on every operation. The company lock spans invitation consumption.
      const site = await resolve(db, token, false, input)
      if (
        !site ||
        site.kind === 'MOBILE' ||
        site.readOnly ||
        site.branchId !== input.branchId ||
        site.licenseId !== input.licenseId
      )
        return c.json({ code: 'FORBIDDEN' }, 403)
      if (
        site.deploymentMode === 'LOCAL' &&
        (c.env.SERVER_ENROLLMENT_ENABLED !== 'true' ||
          !site.serverId ||
          (site.kind === 'SERVER' && site.serverId !== site.deviceId) ||
          !(await ready(db, site)))
      )
        return reply({ state: 'preparing' })
      const owners = sql`company_memberships m join users u on u.id=m.user_id
    join membership_roles mr on mr.company_id=m.company_id and mr.membership_id=m.id
    join roles r on r.id=mr.role_id and r.company_id=m.company_id and r.key='COMPANY_OWNER'
    left join setup_invitations i on i.membership_id=m.id and i.company_id=m.company_id and i.user_id=u.id and i.kind='owner' and i.created_at>clock_timestamp()-interval '24 hours'`
      const eligible = sql`m.company_id=${site.companyId} and m.status='ACTIVE' and m.banned_at is null and u.status='ACTIVE' and u.email is not null and not exists(select 1 from platform_user_roles p where p.user_id=u.id)`
      if (action.action === 'status') {
        const [summary] = await db
          .select({
            enrolled: sql<boolean>`bool_or(u.password_hash is not null)`,
            pending: sql<boolean>`bool_or(i.hash is not null and u.password_hash is null)`,
          })
          .from(owners)
          .where(eligible)
        return reply({
          state: summary?.enrolled ? 'login' : summary?.pending ? 'pending' : 'reissue',
        })
      }
      const [owner] = await db
        .select({ name: sql<string>`u.full_name`, email: sql<string>`u.email` })
        .from(owners)
        .where(
          sql`${eligible} and u.password_hash is null and i.hash=${await digest(action.token)} and (select count(*) from company_memberships where user_id=u.id)=1`,
        )
        .limit(1)
      if (!owner) return reply({ state: 'invalid' })
      if (action.action === 'inspect')
        return reply({
          state: 'verified',
          name: owner.name,
          email: owner.email.slice(0, 1) + '***@' + owner.email.split('@').at(-1),
        })
      return reply({
        state: (await redeem(db, action, passwordDerivation(c.env), site.companyId))
          ? 'completed'
          : 'invalid',
      })
    })
  })
}
