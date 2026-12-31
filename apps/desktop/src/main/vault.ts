import { randomUUID } from 'node:crypto'
import { readFile, rename, writeFile, unlink, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { checkpoint } from '../setup'
import { z } from 'zod'

const secret = z.string().regex(/^[a-f0-9]{64}$/)
const installation = { version: z.literal(1), origin: z.string(), installationId: z.uuid() }
const previous = z.strictObject({
  credential: secret,
  deviceId: z.uuid(),
  companyId: z.uuid(),
  continued: z.boolean(),
  setup: checkpoint.optional(),
})
const registration = z.discriminatedUnion('phase', [
  z.strictObject({ ...installation, phase: z.literal('new'), releaseId: z.uuid().optional() }),
  z.strictObject({
    ...installation,
    phase: z.literal('redeeming'),
    releaseId: z.uuid().optional(),
    code: secret,
    retrySecret: secret,
    previous: previous.optional(),
  }),
  z.strictObject({
    ...installation,
    phase: z.literal('registered'),
    ...previous.shape,
  }),
])
export type Registration = z.infer<typeof registration>
export function vault(directory: string, storage: Electron.SafeStorage) {
  const file = join(directory, 'activation-v1.bin')
  // Keep the installation binding independent of the credential file. Never
  // silently allocate a fresh identity after a partial profile reset.
  const anchor = join(directory, 'installation-v1.bin')
  async function bind(state?: Registration) {
    let bytes: Buffer
    try {
      bytes = await readFile(anchor)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      if (state)
        await writeFile(anchor, storage.encryptString(state.origin + '|' + state.installationId), {
          flag: 'wx',
          mode: 0o600,
          flush: true,
        })
      return
    }
    if (!state || storage.decryptString(bytes) !== state.origin + '|' + state.installationId)
      throw new Error('Installation mismatch')
  }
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
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          await bind()
          return
        }
        throw error
      }
      const state = registration.parse(JSON.parse(storage.decryptString(bytes)))
      await bind(state)
      return state
    },
    async save(state: Registration) {
      requireEncryption()
      const bytes = storage.encryptString(JSON.stringify(registration.parse(state)))
      await mkdir(directory, { recursive: true })
      const temp = file + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(temp, bytes, { mode: 0o600, flag: 'wx', flush: true })
        await rename(temp, file)
        await bind(state)
      } finally {
        await unlink(temp).catch(() => {})
      }
    },
  }
}
