import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  X,
  LayoutDashboard,
  FileText,
  ChevronsUpDown,
  BookOpen,
  Plus,
  Lock,
  KeyRound,
  Users,
  LogOut,
  UserRound,
} from 'lucide-react'
import { AppearanceButton } from './display'
import { SigmaLogo } from '@saree/ui-desktop'
import type { DesktopAction, UserScreen } from '@saree/api-contracts/devices'
import { navigation } from './navigation'
import { DirectoryPage } from './directory'
import { managementPages } from './navigation'
import { Page, Button, Field, Panel, DataTable } from './patterns'
import { personalPages, companyPages } from './settings-nav'
import { Personal, sidebarKey } from './personal'
import { CompanyPage, SetupPrompt } from './company-page'
import { DashboardPreview } from './dashboard'

type Session = Extract<UserScreen, { state: 'signedIn' }>
type Props = {
  session: Session
  local: boolean
  company: string
  busy: boolean
  run: (action: DesktopAction) => void
  change: () => void
}
type Registry = ReturnType<typeof navigation>

function Search({ menu, go }: { menu: Registry; go: (path: string) => void }) {
  const [term, set] = useState('')
  const [index, select] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const matches = menu.search(term)
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!document.querySelector('dialog[open]') && e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        input.current?.select()
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  function open(route: string) {
    go(route)
    set('')
  }
  return (
    <div
      className="operation-search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) set('')
      }}
    >
      <Field
        ref={input}
        aria-label="Search operations"
        placeholder="Search operations"
        type="search"
        value={term}
        maxLength={96}
        onChange={(e) => {
          set(e.target.value)
          select(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') set('')
          if (e.key === 'Enter' && matches[index]) open(matches[index].route)
          if (matches.length && ['ArrowDown', 'ArrowUp'].includes(e.key)) {
            e.preventDefault()
            select((index + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
          }
        }}
      />
      {term && (
        <div className="flyout">
          {matches.length ? (
            matches.map((p, i) => (
              <button
                key={p.id}
                className={index === i ? 'chosen' : ''}
                onClick={() => open(p.route)}
              >
                {p.title}
              </button>
            ))
          ) : (
            <p role="status">No matching pages</p>
          )}
        </div>
      )}
    </div>
  )
}
function Profile({
  session,
  go,
  change,
  run,
  busy,
  reset,
}: {
  session: Session
  go: (path: string) => void
  change: () => void
  run: Props['run']
  busy: boolean
  reset: () => void
}) {
  const [open, toggle] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const p = session.profile
  const role = p.roles.includes('COMPANY_OWNER')
    ? 'Owner'
    : p.roles.includes('COMPANY_ADMIN')
      ? 'Administrator'
      : 'Employee'
  return (
    <div
      className="profile"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) toggle(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          toggle(false)
          trigger.current?.focus()
        }
      }}
    >
      <button
        ref={trigger}
        aria-label="User profile"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        <b>{p.name[0]?.toUpperCase()}</b>
        <span>
          {p.name}
          <small>{role}</small>
        </span>
        <ChevronsUpDown />
      </button>
      {open && (
        <div className="flyout" onClick={() => toggle(false)}>
          <button onClick={() => go('/settings/my-profile')}>
            <UserRound />
            Account
          </button>
          <AppearanceButton />
          <button disabled={session.offline || busy} onClick={change}>
            <KeyRound />
            Change password
          </button>
          {role === 'Owner' && p.permissions.includes('employees.update') && !p.readOnly && (
            <button disabled={session.offline || busy} onClick={reset}>
              <KeyRound />
              User Management
            </button>
          )}
          <button disabled={busy} onClick={() => run({ action: 'lock' })}>
            <Lock />
            Lock
          </button>
          <button disabled={busy} onClick={() => run({ action: 'switch' })}>
            <Users />
            Switch user
          </button>
          <button disabled={busy} onClick={() => run({ action: 'logout' })}>
            <LogOut />
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}
function Status({ session, local, company }: Props) {
  const [version, set] = useState('')
  useEffect(() => {
    void window.desktop.version().then(set)
  }, [])
  const p = session.profile
  const branch = p.branches.find((b) => b.id === p.branchId)
  return (
    <footer aria-label="System status">
      <span className="lit">{local ? 'Main Server connected' : 'Cloud workspace'}</span>
      {session.offline && <span>Offline</span>}
      {local && !session.offline && (
        <span className={session.sync === 'Cloud synced' && !session.offline ? 'lit' : ''}>
          {session.sync ?? 'Sync unavailable'}
        </span>
      )}
      <span className="workspace-name">
        {company}, {branch?.name}
      </span>
      {version && <span>Version {version}</span>}
      <AppearanceButton compact />
    </footer>
  )
}
function Account({ session: { profile: p } }: { session: Session }) {
  return (
    <Panel title={p.name}>
      <DataTable
        columns={['Account', 'Access']}
        rows={[
          { id: 'role', cells: ['Role', p.roles.map((r) => r.replaceAll('_', ' ')).join(', ')] },
          {
            id: 'branches',
            cells: ['Authorized branches', p.branches.map((b) => b.name).join(', ')],
          },
          {
            id: 'permissions',
            cells: ['Branch permissions', p.permissions.join(', ') || 'No additional permissions'],
          },
        ]}
        empty="Access unavailable"
      />
    </Panel>
  )
}

export function Workbench(props: Props) {
  const { session, busy, run } = props
  const menu = useMemo(() => navigation(session.profile), [session.profile])
  const [path, select] = useState(''),
    [wizard, guide] = useState(false),
    [prompt, dismiss] = useState(true)
  const [collapsed, collapse] = useState(
    () =>
      matchMedia('(max-width: 760px)').matches ||
      localStorage.getItem(sidebarKey(session.profile)) === 'hidden',
  )
  useEffect(() => {
    const media = matchMedia('(max-width: 760px)')
    const update = () => collapse(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const rail = useRef<HTMLElement>(null)
  useEffect(() => {
    rail.current
      ?.querySelector('[aria-current]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [path])
  const draft = useRef(false)
  const register = useMemo(
    () => (value: boolean) => {
      draft.current = value
    },
    [],
  )
  const guard = () => !draft.current || window.confirm('Discard unsaved changes?')
  const [selectedMember, pick] = useState('')
  const page = menu.resolve(path) ?? menu.visible[0]?.groups[0]?.pages[0]
  const section = menu.visible.find((s) => s.groups.some((g) => g.pages.includes(page!)))
  if (!page || !section)
    return <button onClick={() => run({ action: 'logout' })}>Access unavailable. Sign out</button>
  const go = (route: string) => {
    if (menu.resolve(route) && guard()) {
      dismiss(false)
      guide(false)
      select(route)
      if (matchMedia('(max-width: 760px)').matches) collapse(true)
    }
  }
  const home = () => go(section.groups[0]!.pages[0]!.route)
  const overview = page.id === 'home.owner-dashboard'
  const alerts = () => go('/home/alerts')
  const actions = overview ? (
    <div className="quick">
      <Button onClick={() => go('/weaving/weaver-ledger')}>
        <BookOpen />
        Weaver ledger
      </Button>
      <Button className="primary" onClick={() => go('/weaving/fabric-received')}>
        <Plus />
        Record fabric
      </Button>
    </div>
  ) : null
  let content: ReactNode = (
    <Panel title="Page preview">
      <p className="empty">{page.title} is not implemented yet.</p>
    </Panel>
  )
  if (managementPages.includes(page.title))
    content = (
      <DirectoryPage
        page={page.title}
        user={session.profile}
        offline={session.offline}
        register={register}
        guard={guard}
        selected={selectedMember}
        pick={pick}
        configure={(id) => {
          pick(id)
          go('/settings/access-and-permissions')
        }}
      />
    )
  const start = () => {
    if (guard()) {
      dismiss(false)
      select('/settings/company-profile')
      guide(true)
    }
  }
  if (overview)
    content = (
      <>
        {prompt && !session.offline && !session.profile.readOnly && (
          <SetupPrompt start={start} dismiss={() => dismiss(false)} />
        )}
        <DashboardPreview />
      </>
    )
  if (companyPages.includes(page.title))
    content = (
      <CompanyPage
        key={String(wizard)}
        title={page.title}
        wizard={wizard}
        start={start}
        leave={() => go('/home/owner-dashboard')}
        user={session.profile}
        offline={session.offline}
        register={register}
      />
    )
  if (personalPages.includes(page.title))
    content = (
      <Personal
        title={page.title}
        user={session.profile}
        change={props.change}
        lock={() => run({ action: 'lock' })}
        offline={session.offline}
      />
    )
  if (page.id === 'settings.my-profile' || page.id === 'home.workspace')
    content = <Account session={session} />
  return createPortal(
    <div className="erp" aria-busy={busy}>
      <header>
        <div className="identity">
          <SigmaLogo />
        </div>
        <Search menu={menu} go={go} />
        <nav
          ref={rail}
          aria-label="Modules"
          onWheel={(e) => {
            if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY
          }}
        >
          {menu.visible.map(({ label, icon: Icon, groups }) => (
            <button
              key={label}
              aria-current={section.label === label ? 'page' : undefined}
              onClick={() => go(groups[0]!.pages[0]!.route)}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
      </header>
      <div className="work-area">
        <aside
          hidden={collapsed}
          id="sidebar"
          onKeyDown={(e) => {
            if (
              e.key === 'Escape' &&
              !e.defaultPrevented &&
              matchMedia('(max-width:760px)').matches
            )
              collapse(true)
          }}
        >
          <button
            className="close-sidebar"
            aria-label="Close sidebar"
            onClick={() => collapse(true)}
          >
            <X />
          </button>
          <nav aria-label="Pages">
            {section.groups.map((group) => (
              <section key={group.title}>
                <h2>{group.title}</h2>
                {group.pages.map((p) => (
                  <button
                    key={p.id}
                    aria-current={p === page ? 'page' : undefined}
                    onClick={() => go(p.route)}
                  >
                    {p.id === 'home.owner-dashboard' ? <LayoutDashboard /> : <FileText />}
                    {p.title}
                  </button>
                ))}
              </section>
            ))}
          </nav>
          <Profile {...props} go={go} reset={() => go('/settings/user-management')} />
        </aside>
        <Page
          key={page.id}
          collapsed={collapsed}
          toggle={() => collapse(!collapsed)}
          title={wizard ? 'Company setup' : page.title}
          subtitle={
            page.title === 'Access & Permissions'
              ? 'Choose what each employee can see and do'
              : undefined
          }
          moduleName={section.label}
          home={home}
          alerts={alerts}
          actions={actions}
        >
          {content}
        </Page>
      </div>
      <Status {...props} />
    </div>,
    document.body,
  )
}
