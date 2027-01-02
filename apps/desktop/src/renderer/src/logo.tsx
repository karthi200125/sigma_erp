import { useEffect, useRef, useState } from 'react'
import { decode64, encode64, type SettingsOperation } from '@saree/api-contracts/devices'
import { Button } from './patterns'
export function Logo({
  mark,
  pixels,
  enabled,
  save,
}: {
  mark: (on: boolean) => void
  pixels: string | null
  enabled: boolean
  save: (op: SettingsOperation) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [error, show] = useState('')
  const [draft, preview] = useState('')
  useEffect(() => {
    const value = draft || pixels,
      ctx = ref.current?.getContext('2d')
    if (ctx && value)
      ctx.putImageData(new ImageData(new Uint8ClampedArray(decode64(value)), 40, 40), 0, 0)
  }, [pixels, draft])
  async function read(file: File) {
    try {
      if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2097152) throw Error()
      const image = await createImageBitmap(file)
      try {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 40
        const ctx = canvas.getContext('2d')!
        const scale = 40 / Math.max(image.width, image.height),
          w = image.width * scale,
          h = image.height * scale
        ctx.drawImage(image, (40 - w) / 2, (40 - h) / 2, w, h)
        mark(true)
        preview(encode64(new Uint8Array(ctx.getImageData(0, 0, 40, 40).data)))
        show('')
      } finally {
        image.close()
      }
    } catch {
      show('Choose a valid PNG or JPEG up to 2 MB.')
    }
  }
  return (
    <div>
      {(draft || pixels) && <canvas aria-label="Company logo" ref={ref} width={40} height={40} />}
      {enabled && (
        <>
          {draft ? (
            <>
              <Button onClick={() => save({ kind: 'logo', pixels: draft })}>Save logo</Button>
              <Button
                onClick={() => {
                  mark(false)
                  preview('')
                }}
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <label className="control">
                {pixels ? 'Replace' : 'Upload'} logo
                <input
                  aria-label="Company logo file"
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) void read(file)
                    e.target.value = ''
                  }}
                />
              </label>
              {pixels && (
                <Button onClick={() => save({ kind: 'logo', pixels: null })}>Remove</Button>
              )}
            </>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
