import { and, desc, ne, eq, isNull, like, sql } from 'drizzle-orm'
import {
  deviceRequest,
  issueResult,
  entitlementResult,
  type DeviceCommand,
} from '@saree/api-contracts/devices'
import * as s from '@saree/db-postgres'
import { Conflict, requireRow, type Tx, isAdmin } from '../admin/core'
import { settle } from '../admin/subscriptions'
import type { Principal } from '../auth/store'
import { agreement, customerManager, lock, record, scoped, type Scope } from './scope'
import { eligibility, slots } from './policy'

const codes = s.activationCodes,
  d = s.devices,
  h = s.authEvents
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

async function browse(db: Tx, x: Extract<DeviceCommand, { offset: number }>) {
  if (x.action === 'history')
    return db
      .select({
        id: h.id,
        action: h.event,
        target: h.target,
        userId: h.userId,
        reason: h.reason,
        createdAt: h.createdAt,
        outcome: h.outcome,
      })
      .from(h)
      .where(and(scoped(h, x), like(h.event, 'device.%')))
      .orderBy(desc(h.createdAt), desc(h.id))
      .limit(x.size)
      .offset(x.offset)
  if (x.action === 'codes')
    return db
      .select({
        id: codes.id,
        kind: codes.kind,
        issuedBy: codes.issuedBy,
        replaces: codes.replaces,
        deviceId: codes.deviceId,
        createdAt: codes.createdAt,
        expiresAt: codes.expiresAt,
        revokedAt: codes.revokedAt,
        consumedAt: codes.consumedAt,
      })
      .from(codes)
      .where(scoped(codes, x))
      .orderBy(desc(codes.createdAt), desc(codes.id))
      .limit(x.size)
      .offset(x.offset)
  return db
    .select()
    .from(d)
    .where(
      and(
        scoped(d, x),
        x.action === 'servers' ? and(eq(d.kind, 'SERVER'), isNull(d.revokedAt)) : undefined,
      ),
    )
    .orderBy(desc(d.createdAt), desc(d.id))
    .limit(x.size)
    .offset(x.offset)
}

// Called by the authenticated admin router and customer session router only.
export async function manage(db: Tx, p: Principal, body: unknown, platform: boolean) {
  const request = deviceRequest.safeParse(body)
  if (!request.success) return { status: 400, code: 'INVALID_REQUEST' } as const
  const { command: x, confirm, requestId } = request.data
  const { companyId, branchId } = x
  const scope = { companyId, branchId },
    actor = p.account.user.id
  const write = ['issue', 'replace', 'revoke', 'revokeCode'].includes(x.action)
  if (write && (!requestId || confirm !== x.action))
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
  if ('offset' in x) return { rows: await browse(db, x) }
  if (write) await settle(db, companyId, actor)
  if (x.action === 'revoke' || x.action === 'revokeCode') {
    const id = x.action === 'revoke' ? x.deviceId : x.codeId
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
      ? x.kind
      : requireRow(
          (
            await db
              .select()
              .from(d)
              .where(and(scoped(d, x), eq(d.id, x.deviceId), isNull(d.revokedAt)))
          )[0],
        ).kind
  if (!(await eligibility(db, site, sub, kind, replaces))) throw new Conflict()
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
