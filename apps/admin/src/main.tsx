import '@fontsource-variable/inter'
import './style.css'
import { createRoot } from 'react-dom/client'
import { useState, useEffect } from 'react'
import {
  BrowserRouter,
  Routes,
  Route,
  NavLink,
  Link,
  Navigate,
  useLocation,
} from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import {
  LayoutDashboard,
  Building2,
  Users,
  Layers,
  CreditCard,
  Monitor,
  Activity,
  CloudDownload,
  Headphones,
  ShieldCheck,
  DatabaseBackup,
  Settings,
  PanelLeft,
  ChevronRight,
  ChevronDown,
  LogOut,
} from 'lucide-react'
import { theme } from '@saree/design-tokens'
import { SigmaIcon, installSigmaIcon, SigmaLogo } from '@saree/ui-desktop'
import { SessionProvider, useSession, logout } from './session'
import { lazy, Suspense } from 'react'
const Pages = lazy(() => import('./pages').then(({ Pages }) => ({ default: Pages })))
import { Actions } from './actions'
const groups = [
  ['Overview', ['dashboard', 'Dashboard', LayoutDashboard]],
  ['Customers', ['companies', 'Companies', Building2], ['platform', 'Platform Users', Users]],
  [
    'Billing & Access',
    ['plans', 'Plans & Features', Layers],
    ['subscriptions', 'Subscriptions & Billing', CreditCard],
    ['licenses', 'Licenses & Devices', Monitor],
  ],
  [
    'Operations',
    ['health', 'System Health', Activity],
    ['versions', 'Versions & Updates', CloudDownload],
    ['support', 'Support', Headphones],
  ],
  [
    'Security',
    ['audit', 'Security & Audit', ShieldCheck],
    ['backup', 'Backup Status', DatabaseBackup],
  ],
  ['Settings', ['settings', 'Platform Settings', Settings]],
] as const
function AppShell() {
  const [collapsed, toggle] = useState(false),
    [drawer, open] = useState(false)
  const { pathname } = useLocation()
  const { user } = useSession()
  const group = groups.find(([, ...links]) => links.some(([key]) => pathname === '/' + key))
  const title = group
    ?.slice(1)
    .find((item) => typeof item !== 'string' && '/' + item[0] === pathname)
  useEffect(() => {
    open(false)
    document.querySelectorAll('details[open]').forEach((el) => el.removeAttribute('open'))
  }, [pathname])
  return (
    <div className={'shell ' + (collapsed ? 'collapsed ' : '') + (drawer ? 'drawer' : '')}>
      {drawer && <button aria-label="Close menu" className="shade" onClick={() => open(false)} />}
      <aside>
        <Link to="/dashboard" className="brand">
          <span>
            <SigmaLogo />
          </span>
          <span>
            <SigmaIcon />
          </span>
        </Link>
        <nav>
          {groups.map(([group, ...links]) => (
            <section key={group}>
              <h3>{group}</h3>
              {links.map(([key, name, Icon]) => (
                <NavLink key={key} to={'/' + key} title={name} onClick={() => open(false)}>
                  <Icon />
                  <span>{name}</span>
                </NavLink>
              ))}
            </section>
          ))}
        </nav>
      </aside>
      <header>
        <button
          className="icon"
          aria-label="Toggle navigation"
          onClick={() =>
            matchMedia('(max-width: 900px)').matches ? open(!drawer) : toggle(!collapsed)
          }
        >
          <PanelLeft />
        </button>
        <div className="crumb">
          {group?.[0]}
          <ChevronRight />
          {title?.[1]}
        </div>
        <details className="profile">
          <summary>
            <span className="avatar">{user.fullName.slice(0, 1)}</span>
            <span>
              {user.fullName}
              <small>Super Admin</small>
            </span>
            <ChevronDown />
          </summary>
          <div className="menu">
            <Link to="/settings">
              <Settings /> Account & security
            </Link>
            <button onClick={logout}>
              <LogOut />
              Log out
            </button>
          </div>
        </details>
      </header>
      <main>
        <Actions>
          <Routes>
            {groups.map(([, ...links]) =>
              links.map(([key, title]) => (
                <Route
                  key={key}
                  path={key}
                  element={<Pages key={key} page={key} title={title} />}
                />
              )),
            )}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Actions>
      </main>
    </div>
  )
}
for (const [key, value] of Object.entries(theme))
  document.documentElement.style.setProperty('--' + key, String(value))
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000 } } })
installSigmaIcon()
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <SessionProvider>
        <Suspense fallback={<div className="loading">Loading workspace...</div>}>
          <AppShell />
        </Suspense>
      </SessionProvider>
    </BrowserRouter>
    <Toaster />
  </QueryClientProvider>,
)
