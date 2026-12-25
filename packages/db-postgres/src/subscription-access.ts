import { sql, type SQL } from 'drizzle-orm'

// One projection for lists, capacity, login and permission checks. Scheduled changes
// take effect at the boundary even when no administrator has opened the portal.
export const graceDays = sql`coalesce((select (value->>'graceDays')::int from platform_settings where key='general'),7)`
export const warningDays = sql`coalesce((select (value->>'renewalDays')::int from platform_settings where key='general'),7)`
export const effectiveSubscriptions = sql`(
 select e.*,case
 when e.cancelled then 'CANCELLED'
 when e.paused then 'SUSPENDED'
 when e.starts is null or statement_timestamp()<e.starts then 'PENDING'
 when statement_timestamp()<e.ends then e.kind
 when e.kind='ACTIVE' and statement_timestamp()<e.ends+${graceDays} * interval '24 hours' then 'GRACE'
 else 'EXPIRED' end status
 from (
 select id, company_id, revision + case when next_plan_id is not null and statement_timestamp()>=ends then 1 else 0 end revision, updated_at, cancel_at_end,
 suspended or status='SUSPENDED' paused, status='CANCELLED' or (cancel_at_end and statement_timestamp()>=ends) cancelled,
 case when switched then next_plan_id else plan_id end plan_id,
 case when switched then coalesce(next_plan_version,1) else plan_version end plan_version,
 case when switched then next_terms else terms end terms,
 case when switched then ends else starts end starts,
 case when switched then next_ends else ends end ends,
 case when switched then 'ACTIVE' else status end kind,
 case when not switched then next_plan_id end next_plan_id,
 case when not switched then next_terms end next_terms,
 case when not switched then next_ends end next_ends
 from (select *, next_plan_id is not null and statement_timestamp()>=ends and
 (next_terms->>'maxBranches'='UNLIMITED' or (select count(*) from branches b where b.company_id=base.company_id and not b.archived)<=nullif(next_terms->>'maxBranches','UNLIMITED')::int) and
 (next_terms->>'maxEmployees'='UNLIMITED' or (select count(*) from company_memberships m where m.company_id=base.company_id and m.status='ACTIVE')<=nullif(next_terms->>'maxEmployees','UNLIMITED')::int)
 and (next_terms->>'maxDevices'='UNLIMITED' or (select count(*) from registered_devices rd where rd.company_id=base.company_id and rd.revoked_at is null and rd.kind in ('DESKTOP','MOBILE'))<=nullif(next_terms->>'maxDevices','UNLIMITED')::int)
 switched from subscriptions base) scheduled
 ) e
)`
export function customerAccess(company: SQL, write = false) {
  return sql`exists(select 1 from ${effectiveSubscriptions} policy where policy.company_id=${company} and (not policy.paused or policy.cancelled) and policy.status in (${write ? sql`'TRIAL','ACTIVE','GRACE'` : sql`'TRIAL','ACTIVE','GRACE','EXPIRED','CANCELLED'`}))`
}
