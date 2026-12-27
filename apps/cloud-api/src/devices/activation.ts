import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import {
  activationResult,
  desktopWorkspaceResult,
  workspaceResult,
  type ActivateRequest,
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
import { retire } from './management'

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

export async function resolve(db: Tx, token: string, desktop = false) {
  const device = await lookup(db, token)
  if (!device || (desktop && device.kind === 'MOBILE')) return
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

export async function activate(db: Tx, input: ActivateRequest) {
  const hash = await digest('activation:' + input.code)
  const [candidate] = await db
    .select({ companyId: codes.companyId, branchId: codes.branchId })
    .from(codes)
    .where(eq(codes.hash, hash))
  const reject = async (scope?: Scope, id?: string) => {
    await record(db, scope, 'rejected', id, undefined, undefined, undefined, true)
    return undefined
  }
  if (!candidate) return reject()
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
  if (!code) return reject(candidate)
  const deviceId = code.deviceId ?? crypto.randomUUID()
  const token = await credential({ ...input, kind: code.kind }, deviceId)
  if (code.consumedAt) {
    const workspace = await resolve(db, token)
    if (!workspace || workspace.deviceId !== deviceId) return reject(candidate, code.id)
    await record(db, candidate, 'retry', deviceId)
    return activationResult.parse({ credential: token, workspace })
  }
  const { companyId } = candidate
  await settle(db, companyId, code.issuedBy)
  const sub = await agreement(db, companyId)
  if (!(await eligibility(db, site, sub, code.kind, code.replaces)))
    return reject(candidate, code.id)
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
  if (waiting(sub)) await activateTrial(db, companyId, deviceId)
  if (code.replaces) await record(db, candidate, 'replaced', code.replaces, code.issuedBy)
  await record(db, candidate, 'activated', deviceId)
  return activationResult.parse({
    credential: token,
    workspace: requireRow(await resolve(db, token)),
  })
}
