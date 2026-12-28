import { sql } from 'drizzle-orm'
import type { Tx } from '../admin/core'
import type { Scope } from './scope'

// Only a future trusted service enrollment may record completion. Registration,
// activity, offline license issuance and a workstation assertion are insufficient.
export const serverStage = sql`case
 when rd.revoked_at is not null then case when exists(select 1 from activation_codes repl where repl.replaces=rd.id and repl.consumed_at is not null) then 'REPLACED' else 'REVOKED' end
 when rd.blocked_at is not null then 'BLOCKED'
 when exists(select 1 from auth_events ev where ev.company_id=rd.company_id and ev.branch_id=rd.branch_id and ev.target=rd.id::text and ev.event='device.setup.ready' and ev.outcome='success') then 'READY'
 when exists(select 1 from auth_events ev where ev.company_id=rd.company_id and ev.branch_id=rd.branch_id and ev.target=rd.id::text and ev.event='device.setup.started' and ev.outcome='success') then 'SETUP_INCOMPLETE'
 else 'REGISTERED' end`
export const branchStage = sql`case when b.deployment_mode='CLOUD' then 'CLOUD' else coalesce(
 (select ${serverStage} from registered_devices rd where rd.company_id=b.company_id and rd.branch_id=b.id and rd.kind='SERVER' and rd.revoked_at is null),
 case when exists(select 1 from activation_codes ac where ac.company_id=b.company_id and ac.branch_id=b.id and ac.kind='SERVER' and ac.replaces is null and ac.consumed_at is null and ac.revoked_at is null and ac.expires_at>statement_timestamp()) then 'ACTIVATION_PENDING'
 when exists(select 1 from registered_devices rd where rd.company_id=b.company_id and rd.branch_id=b.id and rd.kind='SERVER') then 'REVOKED' else 'UNREGISTERED' end) end`
export async function ready(db: Tx, scope: Scope) {
  const [row] = await db
    .select({ stage: sql<string>`${serverStage}` })
    .from(sql`registered_devices rd`)
    .where(
      sql`rd.company_id=${scope.companyId} and rd.branch_id=${scope.branchId} and rd.kind='SERVER' and rd.revoked_at is null`,
    )
  return row?.stage === 'READY'
}
