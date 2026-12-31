import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import {
  activationResult,
  desktopWorkspaceResult,
  workspaceResult,
  type ActivationIssue,
  type ActivateRequest,
  type DesktopCheck,
} from '@saree/api-contracts/devices'
import {
  activationCodes as codes,
  devices,
  plans,
  deviceCredentials as credentials,
  digest,
} from '@saree/db-postgres'
import { Conflict, requireRow, type Tx } from '../admin/core'
import { activateTrial, settle } from '../admin/subscriptions'
import { active, eligibility, waiting } from './policy'
import { agreement, lock, record, server, scoped, type Scope } from './scope'
import { checkRelease } from './release'
import { ready } from './setup'
import { issueOffline } from './offline'
import { retire } from './management'

// Installation identifiers only qualify a recovery prompt. A fresh code authorizes enrollment.
async function latest(db: Tx, installationId: string) {
  const [row] = await db
    .select()
    .from(devices)
    .where(eq(devices.installationId, installationId))
    .orderBy(desc(sql<boolean>`${devices.revokedAt} is null`), desc(devices.createdAt))
    .limit(1)
  return row
}
export async function canRecover(db: Tx, check: DesktopCheck, requireReady = false) {
  const prior = await latest(db, check.installationId)
  if (
    !prior?.revokedAt ||
    prior.id !== check.deviceId ||
    prior.companyId !== check.companyId ||
    prior.kind === 'MOBILE'
  )
    return false
  const site = await lock(db, prior)
  if (!active(site)) return false
  return eligibility(db, site, await agreement(db, prior.companyId), prior.kind, null, requireReady)
}
async function lookup(db: Tx, token: string) {
  const [row] = await db
    .select({ device: devices })
    .from(credentials)
    .innerJoin(devices, eq(credentials.deviceId, devices.id))
    .where(
      and(
        eq(credentials.hash, await digest('device:' + token)),
        isNull(devices.revokedAt),
        isNull(devices.blockedAt),
      ),
    )
  return row?.device
}

export async function resolve(
  db: Tx,
  token: string,
  desktop = false,
  check?: DesktopCheck,
  signingKey?: string,
  allowLan = false,
) {
  const device = await lookup(db, token)
  if (!device || (desktop && device.kind === 'MOBILE')) return
  if (
    check &&
    (check.deviceId !== device.id ||
      check.installationId !== device.installationId ||
      check.companyId !== device.companyId)
  )
    return
  const scope = { companyId: device.companyId, branchId: device.branchId }
  const site = await lock(db, scope)
  if (!active(site) || !(await lookup(db, token))) return
  const sub = await agreement(db, scope.companyId)
  if (!sub.ends || !['ACTIVE', 'TRIAL', 'GRACE', 'EXPIRED', 'CANCELLED'].includes(sub.status))
    return
  await db
    .update(devices)
    .set({ lastSeenAt: sql`clock_timestamp()` })
    .where(and(scoped(devices, scope), eq(devices.id, device.id)))
  const workspace = workspaceResult.parse({
    ...scope,
    company: site.company.name,
    branch: site.branch.name,
    deploymentMode: site.branch.deploymentMode,
    licenseId: device.licenseId,
    deviceId: device.id,
    kind: device.kind,
    serverId: await server(db, scope, true),
    subscription: sub.status,
    readOnly: ['EXPIRED', 'CANCELLED'].includes(sub.status),
    ends: sub.ends,
    entitlements: sub.terms,
  })
  if (!desktop) return workspace
  const [plan] = await db.select({ name: plans.name }).from(plans).where(eq(plans.id, sub.planId))
  return desktopWorkspaceResult.parse({
    ...workspace,
    companyCode: site.company.code,
    plan: requireRow(plan).name,
    ...(check?.offlineVersion === 1
      ? {
          serverTime: sub.serverTime,
          offlineLicense: await issueOffline(
            db,
            signingKey,
            workspace,
            device.installationId,
            sub,
            allowLan &&
              device.kind === 'DESKTOP' &&
              check.lanKey &&
              workspace.serverId &&
              (await ready(db, scope))
              ? check.lanKey
              : undefined,
          ),
        }
      : {}),
  })
}

// Recovery requires both secrets and the same installation, and never rotates the credential.
async function credential(input: ActivateRequest, deviceId: string) {
  return digest(
    [
      'sigma-device-v1',
      deviceId,
      input.installationId,
      input.kind,
      input.retrySecret,
      input.code,
    ].join(':'),
  )
}

import { sourcePoint, previousServer } from '../restore'
export async function activate(
  db: Tx,
  input: ActivateRequest,
  requireReady = false,
  recovery = false,
  explain?: (reason: ActivationIssue) => void,
  requireEnrollment = false,
) {
  const hash = await digest('activation:' + input.code)
  const [candidate] = await db
    .select({ companyId: codes.companyId, branchId: codes.branchId })
    .from(codes)
    .where(eq(codes.hash, hash))
  const reject = async (scope?: Scope, id?: string) => {
    await record(db, scope, 'rejected', id, undefined, undefined, undefined, true)
    return undefined
  }
  if (!candidate) {
    explain?.('invalidCode')
    return reject()
  }
  const site = await lock(db, candidate)
  const valid = and(
    scoped(codes, candidate),
    eq(codes.hash, hash),
    input.kind === 'COMPUTER'
      ? inArray(codes.kind, ['DESKTOP', 'SERVER'])
      : eq(codes.kind, input.kind),
    isNull(codes.revokedAt),
    sql`${codes.expiresAt}>clock_timestamp()`,
  )
  const [code] = await db.select().from(codes).where(valid).for('update')
  if (!code) {
    const [cause] = await db
      .select({
        revoked: codes.revokedAt,
        expired: sql<boolean>`${codes.expiresAt}<=clock_timestamp()`,
      })
      .from(codes)
      .where(and(scoped(codes, candidate), eq(codes.hash, hash)))
    explain?.(cause?.revoked ? 'revokedCode' : cause?.expired ? 'expiredCode' : 'invalidCode')
    return reject(candidate)
  }
  const deviceId = code.deviceId ?? crypto.randomUUID()
  const token = await credential({ ...input, kind: code.kind }, deviceId)
  if (code.consumedAt) {
    const workspace = await resolve(db, token)
    if (!workspace || workspace.deviceId !== deviceId) {
      // Preserve pending retry inputs if access was suspended after the commit.
      const [match] = await db
        .select({ id: credentials.deviceId })
        .from(credentials)
        .where(
          and(
            eq(credentials.deviceId, deviceId),
            eq(credentials.hash, await digest('device:' + token)),
          ),
        )
      if (match && (input.recovery || input.releaseId)) return 'pending' as const
      if (!match) explain?.('usedCode')
      return reject(candidate, code.id)
    }
    await record(db, candidate, 'retry', deviceId)
    return activationResult.parse({ credential: token, workspace })
  }
  const prior = await latest(db, input.installationId)
  if (input.releaseId) {
    if (
      !prior ||
      code.replaces ||
      (await checkRelease(db, prior, requireEnrollment, input.releaseId)).state !== 'released'
    )
      return reject(candidate, code.id)
  } else if (prior) {
    const sameScope =
      prior.companyId === candidate.companyId &&
      prior.branchId === candidate.branchId &&
      prior.kind === code.kind
    const authorized = prior.revokedAt
      ? !code.replaces &&
        input.recovery?.deviceId === prior.id &&
        input.recovery.companyId === prior.companyId
      : !input.recovery && !prior.blockedAt && code.replaces === prior.id
    if (!sameScope && input.recovery) explain?.('scope')
    if (!sameScope || !authorized) return reject(candidate, code.id)
  } else if (input.recovery) return reject(candidate, code.id)
  const { companyId } = candidate
  await settle(db, companyId, code.issuedBy)
  const sub = await agreement(db, companyId)
  if (!(await eligibility(db, site, sub, code.kind, code.replaces, requireReady, explain)))
    return reject(candidate, code.id)
  if (recovery && code.kind === 'SERVER') {
    if (code.replaces) await sourcePoint(db, candidate, code.replaces)
    else if (await previousServer(db, { ...candidate, deviceId })) return reject(candidate, code.id)
  }
  if (code.replaces) await retire(db, candidate, code.replaces, code.id)
  await db.insert(devices).values({
    ...candidate,
    id: deviceId,
    licenseId: code.licenseId,
    installationId: input.installationId,
    kind: code.kind,
  })
  await db.insert(credentials).values({ deviceId, hash: await digest('device:' + token) })
  const [consumed] = await db
    .update(codes)
    .set({ consumedAt: sql`clock_timestamp()`, deviceId })
    .where(and(valid, isNull(codes.consumedAt)))
    .returning({ id: codes.id })
  if (!consumed) throw new Conflict()
  if (code.kind === 'SERVER') {
    const invalidated = await db
      .update(codes)
      .set({ revokedAt: sql`clock_timestamp()` })
      .where(
        and(
          scoped(codes, candidate),
          eq(codes.kind, 'SERVER'),
          isNull(codes.consumedAt),
          isNull(codes.revokedAt),
          sql`${codes.expiresAt}>clock_timestamp()`,
        ),
      )
      .returning({ id: codes.id })
    for (const row of invalidated) await record(db, candidate, 'code.superseded', row.id)
  }
  if (waiting(sub)) await activateTrial(db, companyId, deviceId)
  if (code.replaces) await record(db, candidate, 'replaced', code.replaces, code.issuedBy)
  if (input.releaseId) await record(db, candidate, 'registration.changed', deviceId, code.issuedBy)
  if (input.recovery)
    await record(db, candidate, 'recovered', input.recovery.deviceId, code.issuedBy)
  await record(db, candidate, 'activated', deviceId)
  return activationResult.parse({
    credential: token,
    workspace: requireRow(await resolve(db, token)),
  })
}
