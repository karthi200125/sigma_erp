import { and, eq, sql } from 'drizzle-orm'
import { recoveries, recoveryPoints } from '@saree/db-postgres'
import { proof, total } from '@saree/api-contracts/recovery'
import { syncPolicies as policies, syncReports as reports, branches } from '@saree/db-postgres'
import { defaults, switches, ownerSettings, type Settings } from '@saree/api-contracts/sync'
import type { Command } from '@saree/api-contracts/admin'
import { Conflict, event, type Tx } from './admin/core'
import type { Bindings } from './resources'
import { agreement, lock, customerManager, server, type Scope } from './devices/scope'
import { ready } from './devices/setup'
import { active } from './devices/policy'
import type { Principal } from './auth/store'
export const enabled = (env: Bindings) =>
  env.SYNC_ENABLED === 'true' && env.SERVER_ENROLLMENT_ENABLED === 'true'
export async function policy(db: Tx, companyId: string) {
  const [p] = await db.select().from(policies).where(eq(policies.companyId, companyId))
  return { revision: p?.revision ?? 0, settings: p ? switches.parse(p.settings) : defaults }
}
async function save(db: Tx, companyId: string, revision: number, settings: Settings) {
  if ((await policy(db, companyId)).revision !== revision) throw new Conflict()
  const update = { revision: revision + 1, settings }
  await db
    .insert(policies)
    .values({ companyId, ...update })
    .onConflictDoUpdate({ target: policies.companyId, set: update })
}
async function eligible(db: Tx, scope: Scope) {
  const site = await lock(db, scope),
    sub = await agreement(db, scope.companyId)
  if (
    !active(site) ||
    site.branch.deploymentMode !== 'LOCAL' ||
    !sub.terms.offline ||
    !['ACTIVE', 'TRIAL', 'GRACE'].includes(sub.status) ||
    !(await server(db, scope, true)) ||
    !(await ready(db, scope))
  )
    throw new Conflict()
}
// Internal service boundary. Future owner UI must supply an authenticated portal principal.
export async function configureOwner(db: Tx, env: Bindings, p: Principal, input: unknown) {
  const x = ownerSettings.parse(input)
  if (!enabled(env) || p.account.workspace || p.account.platform) throw new Conflict()
  await eligible(db, x)
  if (!(await customerManager(db, p, x))) throw new Conflict()
  const { settings } = await policy(db, x.companyId)
  if (
    !settings.allowed ||
    !settings.ownerControl ||
    (!settings.filesAllowed && x.background !== settings.background)
  )
    throw new Conflict()
  await save(db, x.companyId, x.revision, {
    ...settings,
    automatic: x.automatic,
    background: x.background,
  })
  await event(db, 'sync.owner', p.account.user.id, x.companyId, 'success', x.companyId)
}
export async function configure(
  db: Tx,
  x: Extract<Command, { action: 'sync.configure' | 'sync.request' }>,
  requestId: string,
) {
  const { companyId } = x
  if (x.action === 'sync.configure') await save(db, companyId, x.revision, x.settings)
  else {
    const scope = { companyId, branchId: x.id }
    await eligible(db, scope)
    if (!(await policy(db, companyId)).settings.allowed) throw new Conflict()
    await db
      .insert(reports)
      .values({ ...scope, requestId })
      .onConflictDoUpdate({
        target: [reports.companyId, reports.branchId],
        set: { requestId: sql`coalesce(${reports.requestId},${requestId}::uuid)` },
      })
  }
  return {}
}
export async function summary(db: Tx, env: Bindings, companyId: string) {
  if (!enabled(env)) return { enabled: false }
  const rows = await db
    .select({
      id: branches.id,
      name: branches.name,
      status: branches.status,
      reported: reports.reported,
      success: reports.success,
      pending: reports.pending,
      files: reports.files,
      issue: reports.issue,
      requested: sql<boolean>`${reports.requestId} is not null`,
      ready: sql<boolean>`exists(select 1 from registered_devices rd join server_enrollments se on se.device_id=rd.id where rd.company_id=${branches.companyId} and rd.branch_id=${branches.id} and rd.kind='SERVER' and rd.revoked_at is null and rd.blocked_at is null and se.completed_at is not null)`,
    })
    .from(branches)
    .leftJoin(
      reports,
      and(eq(branches.companyId, reports.companyId), eq(branches.id, reports.branchId)),
    )
    .where(
      and(
        eq(branches.companyId, companyId),
        eq(branches.archived, false),
        eq(branches.deploymentMode, 'LOCAL'),
      ),
    )
    .orderBy(branches.name)
  const recovery = env.RESTORE_ENABLED === 'true'
  const history = recovery
    ? await db
        .select()
        .from(recoveries)
        .where(eq(recoveries.companyId, companyId))
        .orderBy(sql`${recoveries.updated} desc`)
    : []
  const checkpoints = recovery
    ? await db.select().from(recoveryPoints).where(eq(recoveryPoints.companyId, companyId))
    : []
  return {
    enabled: true,
    recovery,
    storage: !!env.FILES && (!recovery || !!env.RECOVERY_FILE_KEY),
    ...(await policy(db, companyId)),
    rows: rows.map((row) => {
      const point = checkpoints.find((p) => p.branchId === row.id)
      return {
        ...row,
        checkpoint:
          point && row.success && point.completed.getTime() === row.success.getTime()
            ? point.completed
            : null,
        history: history
          .filter((j) => j.branchId === row.id)
          .map((j) => ({
            previous: j.previous.slice(-8),
            replacement: j.deviceId.slice(-8),
            updated: j.updated,
            checkpoint: j.checkpoint,
            status: j.status,
            received: j.received,
            total: total(proof.parse(j.proof)),
          })),
      }
    }),
  }
}
