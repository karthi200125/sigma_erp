import { companySettings } from '@saree/db-postgres'
import { displayOptions } from '@saree/api-contracts/devices'
import { eq, sql } from 'drizzle-orm'
import { digest, memberAccess, branches, devices } from '@saree/db-postgres'
import type { Directory, UserAccess } from '@saree/api-contracts/devices'
import { administrative, type CompanyPermission } from '@saree/permissions'
import type { Tx } from '../admin/core'

export const within = (values: string[], scope: string[]) => values.every((v) => scope.includes(v))
export async function readDirectory(
  db: Tx,
  user: UserAccess,
  recent: boolean,
  currentSession?: string,
) {
  const { companyId: c, permissions } = user,
    owner = user.roles.includes('COMPANY_OWNER')
  const branchesInScope = user.branches.map((b) => b.id)
  const allBranches = await db
    .select({ id: branches.id, name: branches.name, status: branches.status })
    .from(branches)
    .where(eq(branches.companyId, c))
    .orderBy(branches.id)
  const policies = await db
    .select()
    .from(memberAccess)
    .where(eq(memberAccess.companyId, c))
    .orderBy(memberAccess.membershipId)
  const jobs = await db
    .select({
      id: sql<string>`r.id`,
      name: sql<string>`substring(r.key from 5)`,
      permissions: sql<
        CompanyPermission[]
      >`array(select permission_key from role_permissions where company_id=r.company_id and role_id=r.id order by permission_key)`,
    })
    .from(sql`roles r`)
    .where(sql`r.company_id=${c} and left(r.key,4)='job:'`)
    .orderBy(sql`r.key`)
  const rows = await db
    .select({
      id: sql<string>`m.id`,
      name: sql<string>`u.full_name`,
      username: sql<string>`coalesce(e.username,u.email,'')`,
      pending: sql<boolean>`coalesce(e.must_change,false)`,
      editToken: sql<string>`m.xmin::text||'.'||u.xmin::text`,
      status: sql<string>`case when m.banned_at is not null then 'BANNED' when u.status<>'ACTIVE' then 'RESTRICTED' else m.status end`,
      fixed: sql<boolean>`e.username is null or exists(select 1 from platform_user_roles where user_id=u.id) or exists(select 1 from company_memberships where user_id=u.id and id<>m.id)`,
      role: sql<
        Directory['members'][number]['role']
      >`coalesce((select r.key from membership_roles mr join roles r on r.company_id=mr.company_id and r.id=mr.role_id where mr.company_id=m.company_id and mr.membership_id=m.id and r.key in ('COMPANY_OWNER','COMPANY_ADMIN') order by r.key desc limit 1),'EMPLOYEE')`,
      branches: sql<
        string[]
      >`array(select branch_id from branch_memberships where company_id=m.company_id and membership_id=m.id and status='ACTIVE' order by branch_id)`,
      base: sql<
        CompanyPermission[]
      >`array(select distinct permission_key from role_permissions rp where rp.company_id=m.company_id and rp.role_id in (select role_id from membership_roles where company_id=m.company_id and membership_id=m.id union select role_id from branch_roles where company_id=m.company_id and membership_id=m.id) order by permission_key)`,
    })
    .from(
      sql`company_memberships m join users u on u.id=m.user_id left join employee_credentials e on e.company_id=m.company_id and e.membership_id=m.id`,
    )
    .where(sql`m.company_id=${c}`)
    .orderBy(sql`m.id`)
  const members: Directory['members'] = []
  for (const row of rows) {
    const {
      fixed,
      id,
      name,
      username,
      pending,
      status,
      role,
      branches: assignedBranches,
      base,
    } = row
    const r = { id, name, username, pending, status, role, branches: assignedBranches, base }
    const policy = policies.find((p) => p.membershipId === r.id)
    const { allowed = [], denied = [], devices = [], templateId = null } = policy ?? {}
    const inherited = jobs.find((j) => j.id === templateId)?.permissions ?? []
    if (
      !owner &&
      (fixed ||
        r.role !== 'EMPLOYEE' ||
        !r.branches.length ||
        !within(r.branches, branchesInScope) ||
        devices.length ||
        !within([...allowed, ...denied, ...inherited, ...r.base], permissions))
    )
      continue
    members.push({
      ...r,
      protected:
        fixed ||
        r.role === 'COMPANY_OWNER' ||
        r.id === user.membershipId ||
        !['ACTIVE', 'INACTIVE'].includes(r.status),
      devices,
      templateId,
      allowed: allowed as CompanyPermission[],
      denied: denied as CompanyPermission[],
    })
  }
  const templates: Directory['templates'] = []
  if (owner || permissions.includes('roles.manage'))
    for (const job of jobs) {
      const assigned = policies.filter((p) => p.templateId === job.id)
      if (
        !owner &&
        (!within(job.permissions, permissions) ||
          job.permissions.some(administrative) ||
          assigned.some((p) => !members.some((m) => m.id === p.membershipId)))
      )
        continue
      templates.push({
        ...job,
        assigned: assigned.length,
        protected: assigned.some((p) =>
          members.some((m) => m.id === p.membershipId && m.protected),
        ),
      })
    }
  const inventory = await db
    .select({
      id: devices.id,
      branchId: devices.branchId,
      kind: devices.kind,
      seen: devices.lastSeenAt,
      blocked: devices.blockedAt,
      revoked: devices.revokedAt,
    })
    .from(devices)
    .where(eq(devices.companyId, c))
    .orderBy(devices.id)
  const list = inventory.map((d) => ({
    id: d.id,
    branchId: d.branchId,
    name: [
      allBranches.find((b) => b.id === d.branchId)?.name,
      d.kind === 'SERVER' ? 'Main Server' : d.kind.toLowerCase(),
      d.id.slice(-6),
    ].join(' / '),
    status: d.revoked ? 'Revoked' : d.blocked ? 'Blocked' : 'Registered',
    seen: d.seen?.toISOString() ?? null,
  }))
  const sessions = await db
    .select({
      id: sql<string>`s.id`,
      member: sql<string>`m.id`,
      device: sql<string>`d.id`,
      started: sql<string>`s.created_at::text`,
      local: sql<boolean>`s.device like 'local:%'`,
      status: sql<string>`case when s.revoked_at is not null then 'Ended' when s.expires_at<=now() then 'Expired' when d.revoked_at is not null then 'Revoked' when d.blocked_at is not null then 'Blocked' else 'Active' end`,
      used: sql<string>`s.last_used_at::text`,
      expires: sql<string>`s.expires_at::text`,
    })
    .from(
      sql`sessions s join company_memberships m on m.user_id=s.user_id join registered_devices d on d.company_id=m.company_id and s.device in ('desktop:'||d.id||':','local:'||d.id||':')`,
    )
    .where(
      sql`m.company_id=${c} and (s.membership_id=m.id or (s.membership_id is null and s.company_id is null)) and ((s.revoked_at is null and s.expires_at>now()) or (${!!currentSession} and s.last_used_at>now()-interval '7 days'))`,
    )
    .orderBy(sql`s.last_used_at desc`)
  const currentDevice = sessions.find((s) => s.id === currentSession)?.device
  const visibleSessions: Directory['sessions'] = []
  let ended = 0
  for (const s of sessions) {
    const member = members.find((m) => m.id === s.member)
    if (!member) continue
    if (
      currentSession &&
      (!member.lastLogin || Date.parse(s.started) > Date.parse(member.lastLogin))
    )
      member.lastLogin = s.started
    if (['Ended', 'Expired'].includes(s.status) && ++ended > 30) continue
    const device = list.find((d) => d.id === s.device)
    visibleSessions.push({
      id: s.id,
      member: s.member,
      device: device?.name ?? 'Desktop',
      used: s.used,
      expires: s.expires,
      ...(currentSession
        ? {
            started: s.started,
            current: s.device === currentDevice,
            local: s.local,
            status: s.status,
            branch: allBranches.find((b) => b.id === device?.branchId)?.name ?? 'Unknown',
          }
        : {}),
    })
  }
  const events = owner
    ? await db
        .select({
          id: sql<string>`a.id`,
          actor: sql<string>`coalesce(u.full_name,'Unknown')`,
          outcome: sql<string>`a.outcome`,
          branch: sql<
            string | null
          >`(select b.name from branches b where b.company_id=a.company_id and (b.id=a.branch_id or (a.event like 'settings.%' and b.id::text=a.target) or (a.branch_id is null and a.event like 'desktop.%' and exists(select 1 from registered_devices d where d.company_id=b.company_id and d.id::text=a.target and d.branch_id=b.id))) limit 1)`,
          event: sql<string>`a.event`,
          target: sql<string>`coalesce(t.full_name,case when left(a.event,8)='desktop.' then u.full_name else null end,'')`,
          reason: sql<string>`coalesce(a.reason,'')`,
          time: sql<string>`a.created_at::text`,
        })
        .from(
          sql`auth_events a left join users u on u.id=a.user_id left join company_memberships m on m.company_id=a.company_id and m.id::text=a.target left join users t on t.id=m.user_id`,
        )
        .where(
          sql`a.company_id=${c} and (a.event like 'directory.%' or a.event like 'desktop.%' or a.event like 'settings.%' or a.event in ('employee.temporary','setup.staff','setup.owner'))`,
        )
        .orderBy(sql`a.created_at desc,a.id`)
        .limit(100)
    : []
  const version = await digest(
    JSON.stringify([c, rows, policies, jobs, allBranches, list.map((d) => [d.id, d.status])]),
  )
  const data: Directory = {
    version,
    recent,
    members,
    templates,
    branches: user.branches,
    devices: owner ? list : [],
    sessions: visibleSessions,
    events: currentSession
      ? events
      : events.map(({ id, actor, target, event, time, reason }) => ({
          id,
          actor,
          target,
          event,
          time,
          reason,
        })),
  }
  if (currentSession) {
    const [ready] = await db
      .select({ ok: sql<boolean>`to_regclass('company_settings') is not null` })
      .from(sql`(select 1)t`)
    if (ready?.ok) {
      const [settings] = await db
        .select({ v: companySettings.preferences })
        .from(companySettings)
        .where(eq(companySettings.companyId, c))
      const display = displayOptions.safeParse(settings?.v)
      if (display.success) data.display = display.data
    }
  }
  return { data, rows }
}
