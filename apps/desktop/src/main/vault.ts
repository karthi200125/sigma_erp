import { randomUUID } from 'node:crypto'
import { readFile, rename, writeFile, unlink, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

const secret = z.string().regex(/^[a-f0-9]{64}$/)
const installation = { version: z.literal(1), origin: z.string(), installationId: z.uuid() }
const registration = z.discriminatedUnion('phase', [
  z.strictObject({ ...installation, phase: z.literal('new') }),
  z.strictObject({
    ...installation,
    phase: z.literal('redeeming'),
    code: secret,
    retrySecret: secret,
  }),
  z.strictObject({
    ...installation,
    phase: z.literal('registered'),
    credential: secret,
    deviceId: z.uuid(),
    companyId: z.uuid(),
    continued: z.boolean(),
  }),
])
export type Registration = z.infer<typeof registration>
export function vault(directory: string, storage: Electron.SafeStorage) {
  const file = join(directory, 'activation-v1.bin')
  function requireEncryption() {
    if (
      !storage.isEncryptionAvailable() ||
      (process.platform === 'linux' &&
        ['basic_text', 'unknown'].includes(storage.getSelectedStorageBackend()))
    )
      throw new Error('Secure storage unavailable')
  }
  return {
    async load(): Promise<Registration | undefined> {
      requireEncryption()
      let bytes: Buffer
      try {
        bytes = await readFile(file)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
        throw error
      }
      return registration.parse(JSON.parse(storage.decryptString(bytes)))
    },
    async save(state: Registration) {
      requireEncryption()
      const bytes = storage.encryptString(JSON.stringify(registration.parse(state)))
      await mkdir(directory, { recursive: true })
      const temp = file + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(temp, bytes, { mode: 0o600, flag: 'wx', flush: true })
        await rename(temp, file)
      } finally {
        await unlink(temp).catch(() => {})
      }
    },
  }
}
