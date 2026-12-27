import { sql } from 'drizzle-orm'
import type { DeviceCommand } from '@saree/api-contracts/devices'
import type { Row } from '@saree/api-contracts/admin'
import type { Tx } from '../admin/core'

// Keep projections explicit. Never serialize a code digest, installation ID or credential.
export async function browse(db: Tx, x: Extract<DeviceCommand, { offset: number }>) {
  const scope = sql`b.company_id=${x.companyId} ${x.branchId ? sql`and b.id=${x.branchId}` : sql``}`
  const branch = sql`b.id "branchId",b.name branch,b.code "branchCode"`
  const source =
    x.action === 'history'
      ? sql`
select a.id,${branch},a.event action,a.outcome status,a.created_at "createdAt",a.reason,u.full_name actor,
upper(left(a.target::text,8)) reference
from auth_events a join branches b on b.id=a.branch_id and b.company_id=a.company_id
left join users u on u.id=a.user_id where ${scope} and a.event like 'device.%'`
      : x.action === 'codes'
        ? sql`
select c.id,${branch},c.kind,c.created_at "createdAt",c.expires_at "expiresAt",c.consumed_at "consumedAt",c.revoked_at "revokedAt",
c.issued_by "issuedBy",u.full_name actor,c.replaces,c.device_id "deviceId",upper(left(c.id::text,8)) reference,
case when c.consumed_at is not null then 'REDEEMED' when c.revoked_at is not null then 'REVOKED'
when c.expires_at<=now() then 'EXPIRED' else 'UNUSED' end status
from activation_codes c join branches b on b.id=c.branch_id and b.company_id=c.company_id
left join users u on u.id=c.issued_by where ${scope}`
        : sql`
select d.id,${branch},d.kind,d.created_at "createdAt",d.last_seen_at "lastSeenAt",d.revoked_at "revokedAt",d.blocked_at "blockedAt",upper(left(d.id::text,8)) reference,
case when d.revoked_at is not null then 'REVOKED' when d.blocked_at is not null then 'BLOCKED' else 'ACTIVE' end status
from registered_devices d join branches b on b.id=d.branch_id and b.company_id=d.company_id
where ${scope} ${x.action === 'servers' ? sql`and d.kind='SERVER' and d.revoked_at is null` : sql``}`
  const [result] = await db.select({ rows: sql<Row[]>`coalesce(json_agg(records),'[]'::json)` })
    .from(sql`(select * from (${source}) t where true
${x.status ? sql`and status=${x.status}` : sql``}
${x.kind ? sql`and to_jsonb(t)->>'kind'=${x.kind}` : sql``}
${x.search ? sql`and strpos(lower(concat_ws(' ',branch,"branchCode",reference,to_jsonb(t)->>'kind',to_jsonb(t)->>'actor',to_jsonb(t)->>'action',to_jsonb(t)->>'reason')),lower(${x.search}))>0` : sql``}
order by "createdAt" desc,id limit ${x.size + 1} offset ${x.offset}) records`)
  const rows = result!.rows
  return { rows: rows.slice(0, x.size), more: rows.length > x.size }
}
