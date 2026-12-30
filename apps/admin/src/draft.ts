import { useEffect, useRef } from 'react'
import { useBlocker } from 'react-router-dom'
export function useDraft(dirty: boolean, saving: boolean) {
  const saved = useRef(false)
  function leave() {
    if (saved.current) return true
    if (saving) return false
    return !dirty || window.confirm('Discard unsaved changes?')
  }
  const blocker = useBlocker(() => !leave())
  useEffect(() => {
    if (blocker.state === 'blocked') blocker.reset()
  }, [blocker])
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (!saved.current && (dirty || saving)) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [dirty, saving])
  return {
    leave,
    commit: () => {
      saved.current = true
    },
  }
}
