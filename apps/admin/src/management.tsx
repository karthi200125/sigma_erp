import { transientReadFailure } from '@saree/api-client'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { z } from 'zod'
import type { Row } from '@saree/api-contracts/admin'
import { Editor, useAction, type Task } from './actions'
import { CompanyPage, RecordBody, tabs, companyTab } from './resources'
import { PlanDetails } from './plan-details'
import { blocked } from './company-overview'
import { get, info } from './table'

const sections = {
  companies: 'Companies',
  plans: 'Plans & Features',
  platform: 'Platform Users',
  subscriptions: 'Subscriptions & Billing',
  settings: 'Platform Settings',
}
type Section = keyof typeof sections
type Crumb = [string, string]
function pick(row: Row, fields: string) {
  return Object.fromEntries(fields.split(' ').map((k) => [k, row[k] ?? '']))
}

export default function Management({ section }: { section: string }) {
  const { pathname } = useLocation()
  if (!(section in sections)) return <Navigate to="/dashboard" replace />
  return <Page key={pathname} section={section as Section} />
}

function Page({ section }: { section: Section }) {
  const { id, tab, child } = useParams()
  const { pathname } = useLocation()
  const navigate = useNavigate(),
    act = useAction()
  const base = '/' + section,
    detail = base + '/' + id
  const company = section === 'companies',
    branch = tab === 'branches'
  const editing =
    pathname.endsWith('/edit') || pathname.endsWith('/revision') || pathname.endsWith('/new')
  const nested = company && (!!child || (pathname.endsWith('/new') && !!id))
  const valid =
    (!id || z.uuid().safeParse(id).success) && (!child || z.uuid().safeParse(child).success)
  const record = useQuery({
    ...info(section, { recordId: id! }),
    enabled: valid && !!id,
    refetchOnWindowFocus: !editing,
    refetchInterval: editing ? false : 30000,
    refetchOnReconnect: !editing,
  })
  const related = useQuery({
    ...info(branch ? 'branches' : 'members', { companyId: id!, recordId: child! }),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: valid && nested && !!child && (branch || tab === 'users'),
  })
  const settings = useQuery({
    ...info('settings'),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    enabled: !id && section !== 'companies',
  })
  const row = record.data?.rows[0],
    sub = child ? related.data?.rows[0] : undefined,
    prefs = settings.data?.rows[0]?.value as Row | undefined
  const crumbs: Crumb[] = [[sections[section], base]]
  function frame(title: string, content: React.ReactNode, editor = false) {
    return (
      <div className="management stack">
        <div role="navigation" aria-label="Breadcrumb" className="trail">
          {crumbs.map(([label, to]) => (
            <span key={to}>
              <Link to={to}>{label}</Link>
              <ChevronRight />
            </span>
          ))}
          <span aria-current="page">{title}</span>
        </div>
        {!editor && <h1>{title}</h1>}
        {content}
      </div>
    )
  }
  function unavailable(message = 'Record unavailable') {
    return frame(
      message,
      <Link className="button" to={base}>
        Back to {sections[section]}
      </Link>,
    )
  }
  function form(task: Task, to: string) {
    return frame(
      task.title,
      <Editor page task={task} close={() => navigate(to, { replace: true })} />,
      true,
    )
  }
  if (!valid) return unavailable()
  const requests = [
    ...(id ? [record] : section === 'companies' ? [] : [settings]),
    ...(child ? [related] : []),
  ]
  const failed = requests.find(
    (q) => q.isError && !(editing && q.data && transientReadFailure(q.error)),
  )
  if (failed)
    return frame('Unable to load details', <button onClick={() => failed.refetch()}>Retry</button>)
  if (requests.some((q) => q.isLoading)) return <div className="loading">Loading details…</div>
  if (!id) {
    if (company)
      return form(
        {
          title: 'Add company',
          action: 'company.create',
          values: { branch: { isHeadOffice: true } },
        },
        base,
      )
    if (section === 'settings')
      return form(
        {
          title: 'Platform preferences',
          action: 'settings.save',
          base: { editToken: settings.data?.rows[0]?.editToken ?? null },
          values: {
            value: {
              name: 'Sigma ERP',
              offlineDays: 7,
              graceDays: 7,
              renewalDays: 7,
              trialDays: 14,
              ...prefs,
            },
          },
        },
        base,
      )
    return form(
      {
        title: 'Create plan',
        action: 'plan.save',
        values: { terms: { currency: 'INR', trialDays: prefs?.trialDays ?? 14 } },
      },
      base,
    )
  }
  if (!row) return unavailable()
  const name = get(row, 'name') || get(row, 'fullName')
  if (company) {
    if (!tab) return <Navigate replace to={detail + '/overview'} />
    const scope = { companyId: id },
      archived = row.status === 'ARCHIVED'
    crumbs.push([name, detail + '/overview'])
    if (tab === 'edit') {
      if (nested) return unavailable()
      if (archived) return unavailable('Restore the company before editing')
      crumbs.push(['Settings', detail + '/settings'])
      return form(
        {
          title: 'Edit company information',
          action: 'company.edit',
          base: { ...scope, editToken: row.editToken },
          values: {
            company: pick(
              row,
              'name code legalName email phone address city district state pin country gstin',
            ),
          },
        },
        detail + '/settings',
      )
    }
    const title = tabs.find((t) => companyTab(t) === tab)
    if (!title) return unavailable()
    if (nested) {
      if (
        (!branch && tab !== 'users') ||
        archived ||
        (child && !sub) ||
        sub?.status === 'ARCHIVED' ||
        sub?.status === 'BANNED'
      )
        return unavailable()
      const back = detail + '/' + tab
      crumbs.push([title, back])
      const reason = !child && blocked(row, branch ? 'branches' : 'users')
      if (reason)
        return frame(
          title,
          <>
            <p className="action-note">{reason}</p>
            <Link className="button" to={back}>
              Back to {title}
            </Link>
          </>,
        )
      if (branch)
        return form(
          {
            title: sub ? 'Edit ' + sub.name : 'Add branch',
            action: 'branch.save',
            base: child ? { ...scope, id: child, editToken: sub?.editToken } : scope,
            values: sub
              ? { branch: pick(sub, 'name code phone email address isHeadOffice deploymentMode') }
              : {},
          },
          back,
        )
      return form(
        sub
          ? {
              title: 'Edit ' + sub.fullName,
              action: 'member.edit',
              base: { ...scope, id: child, editToken: sub?.editToken },
              values: {
                fullName: sub.fullName,
                phone: sub.phone ?? '',
                role: sub.role,
                branches: sub.branches,
              },
            }
          : {
              title: 'Add user',
              action: 'member.create',
              base: scope,
              values: { role: 'EMPLOYEE', branches: [] },
            },
        back,
      )
    }
    return frame(title, <CompanyPage row={row} tab={title} />, true)
  }
  if (section === 'plans') {
    if (!tab)
      return frame(
        name,
        <section className="detail-group">
          <PlanDetails row={row} act={act} />
        </section>,
      )
    const revise = tab === 'revision'
    if (
      revise
        ? row.status !== 'PUBLISHED' || !Number(row.everAssigned)
        : tab !== 'edit' || row.status !== 'DRAFT'
    )
      return unavailable('This plan cannot be edited in its current state')
    crumbs.push([name, detail])
    return form(
      {
        title: revise ? 'Revise ' + name : 'Edit ' + name,
        action: revise ? 'plan.revise' : 'plan.save',
        base: { id, generation: row.generation },
        values: { ...(!revise ? { name } : {}), terms: row.draftTerms ?? row.terms },
      },
      detail,
    )
  }
  if (section === 'subscriptions' && row.companyId)
    crumbs.push(['Company subscription', '/companies/' + row.companyId + '/subscription'])
  return frame(
    name,
    <section className="detail-group stack">
      <RecordBody row={row} list={section} />
    </section>,
  )
}
