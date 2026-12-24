import { createRoot } from 'react-dom/client'
import { HashRouter, Routes, Route } from 'react-router-dom'
import { House, Monitor } from 'lucide-react'
import { useState, useEffect } from 'react'
import { theme } from '@saree/design-tokens'
import { Card, SigmaIcon, installSigmaIcon, SigmaLogo } from '@saree/ui-desktop'
import '@fontsource-variable/inter'
import './style.css'
declare global {
  interface Window {
    desktop: { version(): Promise<string> }
  }
}
const root = document.documentElement.style
for (const [key, value] of Object.entries(theme)) root.setProperty('--' + key, value)
function Welcome() {
  const [version, setVersion] = useState('')
  useEffect(() => {
    void window.desktop.version().then(setVersion)
  }, [])
  return (
    <div className="flex min-h-screen">
      <aside className="flex flex-col gap-10 px-4 py-6">
        <div className="flex items-center gap-3 px-3 text-lg font-semibold">
          <SigmaLogo />
        </div>
        <a
          href="#/"
          aria-current="page"
          className="flex items-center gap-3 rounded-lg bg-primarySoft px-4 font-medium text-primary"
        >
          <House size={17} />
          Welcome
        </a>
        <div className="mt-auto flex items-center gap-2 px-3 text-xs text-secondary">
          <Monitor size={15} />
          Desktop {version && 'v' + version}
        </div>
      </aside>
      <main className="grid flex-1 place-items-center p-12">
        <Card className="w-full max-w-xl overflow-hidden text-center">
          <div aria-hidden className="weave" />
          <div className="px-10 py-14">
            <div className="mx-auto mb-6 w-12">
              <SigmaIcon />
            </div>
            <h1 className="font-semibold tracking-tight">Welcome to Sigma ERP</h1>
            <p className="mt-3 leading-6 text-secondary">
              Your desktop app is ready. Company and branch setup will be available in a future
              release.
            </p>
          </div>
        </Card>
      </main>
    </div>
  )
}
installSigmaIcon()
createRoot(document.getElementById('root')!).render(
  <HashRouter>
    <Routes>
      <Route path="/" element={<Welcome />} />
    </Routes>
  </HashRouter>,
)
