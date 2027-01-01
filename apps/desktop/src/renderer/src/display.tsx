import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Minus, Plus, RotateCcw, Settings2 } from 'lucide-react'
import { densitySizes } from '@saree/design-tokens'
import {
  defaults,
  shortcut,
  densities,
  minZoom,
  maxZoom,
  type Appearance,
  type AppearanceAction,
} from '../../appearance'
import { Dialog, Button } from './patterns'

const preferences = createContext({ zoom: 100, open: () => {} })
export function AppearanceButton({ compact = false }: { compact?: boolean }) {
  const { zoom, open } = useContext(preferences)
  return (
    <button
      type="button"
      className="appearance-trigger"
      aria-label="Appearance"
      title="Appearance"
      onClick={open}
    >
      <Settings2 />
      {!compact && 'Appearance '}
      {zoom}%
    </button>
  )
}
export function Display({ children }: { children: ReactNode }) {
  const [value, set] = useState(defaults)
  const [visible, show] = useState(false)
  const [error, fail] = useState(false)
  function receive(next: Appearance | null) {
    fail(!next)
    if (!next) return
    set(next)
    const root = document.documentElement
    root.dataset.density = next.density
    for (const [key, size] of Object.entries(densitySizes[next.density]))
      root.style.setProperty('--' + key, size + 'px')
  }
  const change = (action: AppearanceAction) =>
    void window.desktop.appearance(action).catch(() => fail(true))
  useEffect(() => {
    const stop = window.desktop.onAppearance(receive)
    void window.desktop
      .appearance('read')
      .then(receive)
      .catch(() => fail(true))
    function onKey(e: KeyboardEvent) {
      if (!e.isTrusted || e.isComposing) return
      const action = shortcut({
        control: e.ctrlKey,
        alt: e.altKey,
        meta: e.metaKey,
        key: e.key,
        code: e.code,
      })
      if (!action) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) change(action)
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      stop()
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])
  return (
    <preferences.Provider value={{ zoom: value.zoom, open: () => show(true) }}>
      {children}
      {visible &&
        createPortal(
          <div className="appearance">
            <Dialog title="Appearance" close={() => show(false)}>
              <fieldset>
                <legend>Application zoom</legend>
                <div className="zoom-row">
                  <Button
                    aria-label="Zoom out"
                    disabled={value.zoom === minZoom}
                    onClick={() => change('decrease')}
                  >
                    <Minus />
                  </Button>
                  <output aria-live="polite">{value.zoom}%</output>
                  <Button
                    aria-label="Zoom in"
                    disabled={value.zoom === maxZoom}
                    onClick={() => change('increase')}
                  >
                    <Plus />
                  </Button>
                  <Button onClick={() => change('reset')}>
                    <RotateCcw />
                    Reset zoom
                  </Button>
                </div>
                <p>Ctrl + Plus, Ctrl + Minus and Ctrl + 0</p>
              </fieldset>
              <fieldset>
                <legend>Interface density</legend>
                <div className="zoom-row">
                  {densities.map((d) => (
                    <Button key={d} aria-pressed={value.density === d} onClick={() => change(d)}>
                      {d[0]?.toUpperCase()}
                      {d.slice(1)}
                    </Button>
                  ))}
                </div>
              </fieldset>
              <p>Saved on this computer. Windows display scaling is separate.</p>
              {error && <p role="alert">Unable to save appearance. Check local storage.</p>}
            </Dialog>
          </div>,
          document.body,
        )}
    </preferences.Provider>
  )
}
