const asset = new URL('./sigma.png', import.meta.url).href
function Brand({ box }: { box: string }) {
  return (
    <svg
      role="img"
      aria-label="Sigma ERP"
      viewBox={box}
      style={{ width: '100%', display: 'block' }}
    >
      <image href={asset} width="1536" height="1024" />
    </svg>
  )
}
export function SigmaIcon() {
  return <Brand box="166 315 324 324" />
}
export function SigmaLogo({ tagline = false }: { tagline?: boolean }) {
  return (
    <div style={{ width: 'var(--brand)', maxWidth: '100%' }}>
      <Brand box={tagline ? '176 315 1187 400' : '192 315 1176 324'} />
    </div>
  )
}

export function installSigmaIcon() {
  const img = new Image()
  img.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    canvas.getContext('2d')?.drawImage(img, 166, 315, 324, 324, 0, 0, 64, 64)
    const icon = document.createElement('link')
    icon.rel = 'icon'
    icon.href = canvas.toDataURL()
    document.head.append(icon)
  }
  img.src = asset
}
