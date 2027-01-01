import { Display, AppearanceButton } from './display'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { Monitor } from 'lucide-react'
import { useState, useEffect, useRef } from 'react'
import { desktopTheme as theme } from '@saree/design-tokens'
import { Card, SigmaLogo } from '@saree/ui-desktop'
import '@fontsource-variable/inter'
import './style.css'
import './workbench.css'
import type { DesktopBridge, Progress, Screen } from '../../bridge'
import { Checking, Activate, Unavailable, Workspace } from './screens'

declare global {
  interface Window {
    desktop: DesktopBridge
  }
}
for (const [key, value] of Object.entries(theme))
  document.documentElement.style.setProperty('--' + key, value)
const api = window.desktop
function App() {
  const [version, setVersion] = useState('')
  const [phase, setPhase] = useState<Progress>('checking')
  const [screen, setScreen] = useState<Screen>()
  const busy = useRef(false)
  async function run(request: () => Promise<Screen>) {
    if (busy.current) return
    busy.current = true
    setScreen(undefined)
    setPhase('checking')
    try {
      setScreen(await request())
    } catch {
      setScreen({ page: 'unavailable', error: 'service' })
    } finally {
      busy.current = false
    }
  }
  useEffect(() => {
    const unsubscribe = api.onProgress(setPhase)
    const stop = api.onStatus((next) => {
      if (!busy.current) setScreen(next)
    })
    void api.version().then(setVersion)
    void run(api.start)
    return () => {
      unsubscribe()
      stop()
    }
  }, [])
  const changeable =
    screen &&
    ((screen.page === 'activate' && screen.recovery) ||
      (screen.page === 'unavailable' &&
        ['recoverable', 'restricted', 'revoke', 'grant'].includes(screen.error)) ||
      (screen.page === 'pending' &&
        screen.setup?.mode === 'server' &&
        screen.setup.status === 'failed' &&
        !screen.setup.recovery) ||
      screen.page === 'verified')
  const path = '/' + (screen?.page ?? 'checking')
  return (
    <div className="shell">
      <header>
        <SigmaLogo />
        <span>Textile Business Management System</span>
        <AppearanceButton />
      </header>
      <main aria-live="polite">
        <Card className={screen && 'details' in screen ? 'wide' : ''}>
          <MemoryRouter key={path} initialEntries={[path]}>
            <Routes>
              <Route
                path={path}
                element={
                  !screen ? (
                    <Checking phase={phase} />
                  ) : screen.page === 'activate' ? (
                    <Activate
                      error={screen.error}
                      cancel={screen.recovery ? () => void run(api.start) : undefined}
                      submit={(code) => void run(() => api.activate(code))}
                    />
                  ) : screen.page === 'unavailable' ? (
                    <Unavailable
                      recover={() => setScreen({ page: 'activate', recovery: true })}
                      screen={screen}
                      retry={() => void run(api.start)}
                    />
                  ) : (
                    <Workspace
                      details={screen.details}
                      pending={screen.page === 'pending'}
                      setup={screen.setup}
                      next={() =>
                        void run(
                          screen.setup?.status === 'waiting' ||
                            screen.details.readOnly ||
                            screen.details.offline
                            ? api.start
                            : api.continueSetup,
                        )
                      }
                    />
                  )
                }
              />
            </Routes>
          </MemoryRouter>
          {changeable && (
            <button
              type="button"
              className="secondary"
              onClick={() => void run(api.changeRegistration)}
            >
              Change Registration
            </button>
          )}
        </Card>
      </main>
      <footer>
        <Monitor />
        Sigma ERP Desktop {version && 'v' + version}
      </footer>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <Display>
    <App />
  </Display>,
)
