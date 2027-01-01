export const densities = ['comfortable', 'compact', 'large'] as const
export type Density = (typeof densities)[number]
export type Appearance = { zoom: number; density: Density }
export type AppearanceAction = 'read' | 'increase' | 'decrease' | 'reset' | Density
export const defaults: Appearance = { zoom: 100, density: 'comfortable' }
export const minZoom = 80,
  maxZoom = 150,
  step = 10
export function parseAppearance(value: unknown): Appearance {
  if (!value || typeof value !== 'object' || !('zoom' in value) || !('density' in value))
    return defaults
  const { zoom, density } = value
  const valid = densities.find((d) => d === density)
  return valid &&
    typeof zoom === 'number' &&
    zoom >= minZoom &&
    zoom <= maxZoom &&
    zoom % step === 0
    ? { zoom, density: valid }
    : defaults
}
export function updateAppearance(current: Appearance, action: unknown): Appearance {
  const density = densities.find((d) => d === action)
  if (density) return { ...current, density }
  if (action === 'read') return current
  if (action === 'reset') return { ...current, zoom: defaults.zoom }
  if (action !== 'increase' && action !== 'decrease') throw Error('Invalid appearance command')
  return {
    ...current,
    zoom: Math.max(
      minZoom,
      Math.min(maxZoom, current.zoom + (action === 'increase' ? step : -step)),
    ),
  }
}
export function shortcut(input: Pick<Electron.Input, 'control' | 'alt' | 'meta' | 'code' | 'key'>) {
  if (!input.control || input.alt || input.meta) return
  if (['Equal', 'NumpadAdd', 'NumpadEqual'].includes(input.code) || ['+', '='].includes(input.key))
    return 'increase'
  if (['Minus', 'NumpadSubtract'].includes(input.code) || input.key === '-') return 'decrease'
  if (['Digit0', 'Numpad0'].includes(input.code) || input.key === '0') return 'reset'
}
