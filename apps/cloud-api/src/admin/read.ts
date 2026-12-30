import { branchStage } from '../devices/setup'
import { catalogue, previousVersions } from './plans'
import { sql, type SQL } from 'drizzle-orm'
import { effectiveSubscriptions, warningDays, graceDays } from '@saree/db-postgres'
import type { List, Query, Row } from '@saree/api-contracts/admin'
import type { Tx } from './core'
import { Conflict } from './core'
const companies = sql`select c.xmin::text "editToken",c.id,c.name,c.code,c.legal_name "legalName",c.phone,c.email,c.address,c.city,c.district,c.state,c.pin,c.country,c.gstin,c.created_at "createdAt",
case when c.banned_at is not null then 'BANNED' when c.archived then 'ARCHIVED' when c.suspended then 'SUSPENDED' else c.status end status,
o.owner,o.contact,coalesce(o.setup,'UNASSIGNED') setup,p.name plan,p.id "planId",s.status subscription,s.ends "licenseEnds",s.kind "licenseKind",s.terms->'mobile' "mobileEnabled",s.terms->'offline' "offlineEnabled", (select created_at from licenses where company_id=c.id) "licensedAt",
s.plan_version "planVersion",s.terms->'maxBranches' "maxBranches",s.terms->'maxEmployees' "maxEmployees",s.terms->'maxDevices' "maxDevices",
(select count(*) from registered_devices where company_id=c.id and revoked_at is null and kind in ('DESKTOP','MOBILE')) devices,
(select count(*) from branches where company_id=c.id and not archived and status='ACTIVE') "activeBranches",
(select count(*) from branches where company_id=c.id and not archived) branches,
(select count(*) from company_memberships where company_id=c.id and status='ACTIVE') users
from companies c left join ${effectiveSubscriptions} s on s.company_id=c.id left join plans p on p.id=s.plan_id
left join lateral (select string_agg(u.full_name,', ') owner,string_agg(concat_ws(' ',u.email,u.phone),', ') contact,
case when bool_or(u.password_hash is not null) then 'READY' else 'PENDING' end setup
from company_memberships m join users u on m.user_id=u.id join membership_roles mr on mr.membership_id=m.id and mr.company_id=m.company_id join roles r on r.id=mr.role_id and r.company_id=m.company_id
where m.company_id=c.id and m.status='ACTIVE' and r.key='COMPANY_OWNER' group by m.company_id) o on true`
const subscription = sql`select s.id,s.company_id "companyId",c.name,p.name plan,s.plan_version "planVersion",s.plan_id "planId",s.starts,s.ends,s.status,s.kind,c.archived "companyArchived",now()>=s.ends+${graceDays}*interval '24 hours' as "lateRenewal",s.revision,s.terms,s.cancel_at_end "cancelAtEnd",case when now()<s.ends then s.next_plan_id end "nextPlanId",s.next_plan_id is not null and now()>=s.ends as "downgradeBlocked",s.next_ends "nextEnds",case when s.kind='ACTIVE' then s.ends+${graceDays}*interval '24 hours' else s.ends end as "graceEnds",s.updated_at "createdAt" from ${effectiveSubscriptions} s join companies c on s.company_id=c.id join plans p on s.plan_id=p.id`
const upcoming = (days?: number) =>
  sql`ends>now() and ends<=now()+${days ?? warningDays}::integer * interval '24 hours' and status in ('ACTIVE','TRIAL')`
function dashboard(q: Query) {
  return sql`select count(*) companies,count(*) filter(where status='ACTIVE') active,count(*) filter(where suspended) suspended,
(select count(distinct user_id) from company_memberships) users,
(select count(*) from ${effectiveSubscriptions} sub where status='TRIAL') trials,
(select count(*) from ${effectiveSubscriptions} sub where status='ACTIVE') subscriptions,
(select count(*) from ${effectiveSubscriptions} sub where status='EXPIRED') expired,
${sql`(select count(*) from ${effectiveSubscriptions} sub where ${upcoming(q.renewalDays)})`} upcoming,
(select json_agg(t) from (select to_char(created_at at time zone 'UTC','YYYY-MM') as "month",count(*) registrations from companies group by 1 order by 1) t) trend,
(select json_agg(t) from (select status,count(*) total from ${effectiveSubscriptions} sub group by status) t) breakdown from companies`
}
function source(list: List, q: Query, actor: string) {
  const cid = q.companyId
  if (['branches', 'members', 'history', 'payments'].includes(list) && !cid) throw new Conflict()
  switch (list) {
    case 'dashboard':
      return dashboard(q)
    case 'companies':
      return companies
    case 'subscriptions':
      return subscription
    case 'plans':
      return catalogue
    case 'planVersions':
      return previousVersions(q.planId)
    case 'payments':
      return sql`select id,amount,currency,method,reference,paid,created_at "createdAt" from manual_payments where company_id=${cid}`
    case 'history':
      return sql`select id,snapshot,created_at "createdAt" from subscription_history where company_id=${cid}`
    case 'settings':
      return sql`select xmin::text "editToken",value from platform_settings where key='general'`
    case 'sessions':
      return sql`select id,created_at "createdAt",last_used_at "lastUsed",expires_at "expiresAt" from sessions where user_id=${actor} and mfa_at is not null and revoked_at is null and expires_at>now() and credential_version=(select version from users where id=${actor})`
    case 'audit':
      return sql`select a.id,u.full_name actor,a.event action,a.target,a.reason,a.outcome,a.company_id "companyId",a.user_id "userId",a.created_at "createdAt" from auth_events a left join users u on a.user_id=u.id`
    case 'platform':
      return sql`select u.xmin::text "editToken",u.id,u.full_name "fullName",u.email,u.phone,u.status,u.created_at "createdAt",u.password_hash is null as pending,u.last_login_at "lastLogin",r.role_key role,f.user_id is not null mfa,f.key_id is not null passkey from platform_user_roles r join users u on u.id=r.user_id left join admin_factors f on f.user_id=u.id where role_key='SUPER_ADMIN'`
    case 'branches':
      return sql`select b.xmin::text "editToken",b.id,b.name,b.code,b.address,b.phone,b.email,b.deployment_mode "deploymentMode",${branchStage} "serverStage",b.is_head_office "isHeadOffice",exists(select 1 from registered_devices rd where rd.company_id=b.company_id and rd.branch_id=b.id and rd.kind='SERVER' and rd.revoked_at is null) "hasServer",case when b.archived then 'ARCHIVED' else b.status end status,b.created_at "createdAt",
(select string_agg(u.full_name,', ') from branch_memberships bm join company_memberships m on m.company_id=bm.company_id and m.id=bm.membership_id join users u on u.id=m.user_id where bm.branch_id=b.id and bm.company_id=b.company_id and bm.status='ACTIVE' and m.status='ACTIVE') assigned from branches b where b.company_id=${cid}`
    case 'members':
      return sql`select concat(m.xmin::text,'.',u.xmin::text) "editToken",m.id,u.full_name "fullName",u.email,u.phone,e.username,case when m.banned_at is not null then 'BANNED' else m.status end status,u.password_hash is not null and u.status='ACTIVE' as enrolled,exists(select 1 from setup_invitations i where i.membership_id=m.id and i.company_id=m.company_id and i.created_at>now()-interval '24 hours') as invited,m.created_at "createdAt",
 exists(select 1 from company_memberships other join users ou on ou.id=other.user_id
 join membership_roles g on g.membership_id=other.id and g.company_id=other.company_id
 join roles r on r.company_id=g.company_id and r.id=g.role_id
 where other.company_id=m.company_id and other.id<>m.id and other.status='ACTIVE' and ou.status='ACTIVE'
 and ou.password_hash is not null and r.key='COMPANY_OWNER') "otherOwner",
 exists(select 1 from company_memberships other where other.user_id=m.user_id and other.company_id<>m.company_id) "sharedAccount",
 coalesce((select r.key from membership_roles mr join roles r on r.id=mr.role_id and r.company_id=mr.company_id where mr.membership_id=m.id and mr.company_id=m.company_id and r.key in ('COMPANY_OWNER','COMPANY_ADMIN') order by r.key desc limit 1),'EMPLOYEE') role,
 array(select branch_id from branch_memberships where membership_id=m.id and company_id=m.company_id and status='ACTIVE') branches from company_memberships m join users u on u.id=m.user_id left join employee_credentials e on e.company_id=m.company_id and e.membership_id=m.id where m.company_id=${cid}`
  }
}
export async function read(db: Tx, list: List, q: Query, actor: string) {
  const conditions: SQL[] = [sql`true`]
  if (q.recordId) {
    if (!['companies', 'plans', 'platform', 'subscriptions', 'branches', 'members'].includes(list))
      throw new Conflict()
    conditions.push(sql`id=${q.recordId}`)
  }
  if (q.search)
    conditions.push(
      list === 'companies'
        ? sql`strpos(lower(concat_ws(' ',name,code,owner,email,phone,contact)),lower(${q.search}))>0`
        : sql`strpos(lower(row_to_json(d)::text),lower(${q.search}))>0`,
    )
  if (q.status) {
    if (list === 'audit') conditions.push(sql`outcome=${q.status}`)
    else if (
      ['companies', 'branches', 'subscriptions', 'members', 'plans', 'platform'].includes(list)
    )
      conditions.push(sql`status=${q.status}`)
  }
  if (q.companyId) {
    if (list === 'companies') conditions.push(sql`id=${q.companyId}`)
    if (list === 'subscriptions' || list === 'audit')
      conditions.push(sql`"companyId"=${q.companyId}`)
  }
  if (q.actor && list === 'audit') conditions.push(sql`"userId"=${q.actor}`)
  if (list === 'companies' && q.subscription) conditions.push(sql`subscription=${q.subscription}`)
  if (q.planId && ['companies', 'subscriptions'].includes(list))
    conditions.push(sql`"planId"=${q.planId}`)
  if (list === 'subscriptions' && q.renewalDays !== undefined)
    conditions.push(upcoming(q.renewalDays))
  if (q.from && list !== 'dashboard' && list !== 'settings')
    conditions.push(sql`"createdAt">=${q.from}::date`)
  if (q.to && list !== 'dashboard' && list !== 'settings')
    conditions.push(sql`"createdAt"<${q.to}::date+1`)
  const order =
    list === 'settings' || list === 'dashboard'
      ? sql`1`
      : sql`${sql.identifier(list === 'companies' ? q.sort : 'createdAt')} ${q.desc ? sql`desc` : sql`asc`},id`
  const data = sql`(select * from (${source(list, q, actor)}) d where ${sql.join(conditions, sql` and `)}) filtered`
  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      rows: sql<
        Row[]
      >`coalesce((select json_agg(t) from (select * from ${data} order by ${order} limit ${q.size} offset ${(q.page - 1) * q.size}) t),'[]'::json)`,
    })
    .from(data)
  return row!
}
