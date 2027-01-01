import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { WebContents } from 'electron'
import { defaults, parseAppearance, updateAppearance } from '../appearance'

// One non-sensitive file per Electron profile. Never read Chromium Preferences directly.
export function appearance(contents: WebContents, root: string) {
  const file = join(root, 'appearance-v1.json')
  function load() {
    try {
      return parseAppearance(JSON.parse(readFileSync(file, 'utf8')))
    } catch {
      return defaults
    }
  }
  let state = load()
  function apply() {
    contents.setZoomFactor(state.zoom / 100)
  }
  function change(action: unknown) {
    const next = updateAppearance(state, action)
    if (next !== state) {
      const tmp = file + '.tmp'
      writeFileSync(tmp, JSON.stringify(next), { flush: true, mode: 0o600 })
      renameSync(tmp, file)
      state = next
      apply()
      contents.send('appearance:changed', state)
    }
    return state
  }
  // Apply after navigation has restored any legacy per-origin Chromium zoom.
  contents.on('did-finish-load', apply)
  return change
}
