import { browse } from './browse'
import { and, ne, eq, isNull, isNotNull, sql } from 'drizzle-orm'
import {
  activationChoice,
  deviceRequest,
  issueResult,
  entitlementResult,
} from '@saree/api-contracts/devices'
import * as s from '@saree/db-postgres'
import { Conflict, requireRow, type Tx, isAdmin } from '../admin/core'
import { settle } from '../admin/subscriptions'
import type { Principal } from '../auth/store'
import { server, agreement, customerManager, lock, record, scoped, type Scope } from './scope'
import { eligibility, slots } from './policy'

const codes = s.activationCodes,
  d = s.devices
export async function retire(db: Tx, scope: Scope, id: string, except?: string) {
  const [old] = await db
    .update(d)
    .set({ revokedAt: sql`clock_timestamp()` })
    .where(and(scoped(d, scope), eq(d.id, id), isNull(d.revokedAt)))
    .returning()
  requireRow(old)
  await db.delete(s.deviceCredentials).where(eq(s.deviceCredentials.deviceId, id))
  await db
    .update(codes)
    .set({ revokedAt: sql`clock_timestamp()` })
    .where(
      and(
        scoped(codes, scope),
        eq(codes.replaces, id),
        except ? ne(codes.id, except) : undefined,
        isNull(codes.revokedAt),
        isNull(codes.consumedAt),
      ),
    )
}

// Called by the authenticated admin router and customer session router only.
export async function manage(
  db: Tx,
  p: Principal,
  body: unknown,
  platform: boolean,
  requireReady = false,
) {
  const request = deviceRequest.safeParse(body)
  if (!request.success) return { status: 400, code: 'INVALID_REQUEST' } as const
  const { command: x, confirm, requestId } = request.data

  const actor = p.account.user.id
  if ('offset' in x) {
    if (!platform || !(await isAdmin(db, actor))) return { status: 403, code: 'FORBIDDEN' } as const
    if (x.branchId) await lock(db, { companyId: x.companyId, branchId: x.branchId })
    return { ...(await browse(db, x)), requireReady }
  }
  const { companyId, branchId } = x
  const scope = { companyId, branchId }
  const write = x.action !== 'usage' && x.action !== 'entitlements'
  if (
    write &&
    (!requestId || confirm !== x.action || (platform && x.action === 'issue' && !x.reason))
  )
    return { status: 400, code: 'INVALID_REQUEST' } as const
  if (!platform && !(await customerManager(db, p, scope)))
    return { status: 403, code: 'FORBIDDEN' } as const
  const site = await lock(db, scope)
  if (
    platform
      ? !(await isAdmin(db, actor))
      : x.action !== 'issue' || !(await customerManager(db, p, scope))
  ) {
    await record(db, undefined, 'denied', undefined, actor, undefined, undefined, true)
    return { status: 403, code: 'FORBIDDEN' } as const
  }

  if (write) await settle(db, companyId, actor)
  if (x.action === 'block' || x.action === 'unblock') {
    const block = x.action === 'block'
    requireRow(
      (
        await db
          .update(d)
          .set({ blockedAt: block ? sql`clock_timestamp()` : null })
          .where(
            and(
              scoped(d, x),
              eq(d.id, x.deviceId),
              isNull(d.revokedAt),
              block ? isNull(d.blockedAt) : isNotNull(d.blockedAt),
            ),
          )
          .returning({ id: d.id })
      )[0],
    )
    await record(db, scope, x.action, x.deviceId, actor, x.reason, requestId)
    return { ok: true }
  }
  if (x.action === 'revoke' || x.action === 'revokeCode') {
    const id = 'codeId' in x ? x.codeId : x.deviceId
    if (x.action === 'revoke') await retire(db, scope, id)
    else
      requireRow(
        (
          await db
            .update(codes)
            .set({ revokedAt: sql`clock_timestamp()` })
            .where(
              and(
                scoped(codes, x),
                eq(codes.id, id),
                sql`${codes.expiresAt}>clock_timestamp()`,
                isNull(codes.revokedAt),
                isNull(codes.consumedAt),
              ),
            )
            .returning()
        )[0],
      )
    await record(db, scope, x.action, id, actor, x.reason, requestId)
    return { ok: true }
  }
  const sub = await agreement(db, companyId)
  if (x.action === 'usage') return slots(db, companyId, sub.terms.maxDevices)
  if (x.action === 'entitlements')
    return entitlementResult.parse({ status: sub.status, terms: sub.terms, ends: sub.ends })
  if (x.action !== 'issue' && x.action !== 'replace') throw new Conflict()
  const replaces = x.action === 'replace' ? x.deviceId : null
  const kind =
    x.action === 'issue'
      ? (x.kind ?? activationChoice(site.branch.deploymentMode, !!(await server(db, scope))))
      : requireRow(
          (
            await db
              .select()
              .from(d)
              .where(and(scoped(d, x), eq(d.id, x.deviceId), isNull(d.revokedAt)))
          )[0],
        ).kind
  if (!platform && kind === 'MOBILE') throw new Conflict()
  if (!(await eligibility(db, site, sub, kind, replaces, requireReady))) throw new Conflict()
  const [license] = await db
    .insert(s.licenses)
    .values({ companyId, subscriptionId: sub.id })
    .onConflictDoNothing()
    .returning()
  if (license) await record(db, scope, 'license.created', license.id, actor)
  const licenseId =
    license?.id ??
    requireRow(
      (
        await db
          .select()
          .from(s.licenses)
          .where(and(eq(s.licenses.companyId, companyId), eq(s.licenses.subscriptionId, sub.id)))
      )[0],
    ).id
  const code = s.randomSecret()
  const [row] = await db
    .insert(codes)
    .values({
      ...scope,
      kind,
      replaces,
      issuedBy: actor,
      licenseId,
      hash: await s.digest('activation:' + code),
      expiresAt: sql`clock_timestamp()+interval '1 hour'`,
    })
    .returning()
  const issued = requireRow(row)
  await record(
    db,
    scope,
    x.action,
    issued.id,
    actor,
    'reason' in x ? x.reason : undefined,
    requestId,
  )
  return issueResult.parse({ code, codeId: issued.id, expiresAt: issued.expiresAt.toISOString() })
}
