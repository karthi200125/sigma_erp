import { release } from 'node:os'
import { lstat, statfs, access, constants } from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:net'
import type { Issue } from '../setup'

export function requirement(input: {
  supported: boolean
  available: number
  required: number
  existing: boolean
  accessible: boolean
  port: boolean
}): Issue | undefined {
  if (!input.supported) return 'unsupported'
  if (input.existing) return 'existing'
  if (!input.accessible) return 'permissions'
  if (input.available < input.required) return 'space'
  if (!input.port) return 'port'
}
export async function portAvailable(port: number) {
  const server = createServer()
  return new Promise<boolean>((resolve) => {
    server.once('error', () => resolve(false))
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () =>
      server.close(() => resolve(true)),
    )
  })
}
export async function preflight(): Promise<Issue | undefined> {
  if (
    process.platform !== 'win32' ||
    process.arch !== 'x64' ||
    Number(release().split('.')[0]) < 10
  )
    return 'unsupported'
  const root = process.env.ProgramData,
    programs = process.env.ProgramFiles,
    windows = process.env.SystemRoot
  if (!root || !programs || !windows || ![root, programs, windows].every(isAbsolute))
    return 'permissions'
  try {
    // Read-only checks here. The elevated installer must repeat all checks.
    await access(root, constants.R_OK)
    for (const dir of [join(root, 'SigmaERP'), join(programs, 'SigmaERP', 'Server')]) {
      try {
        await lstat(dir)
        return 'existing'
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
      }
    }
    try {
      await promisify(execFile)(join(windows, 'System32', 'sc.exe'), ['query', 'SigmaERPMain'], {
        windowsHide: true,
        timeout: 10000,
      })
      return 'existing'
    } catch (e) {
      if ((e as { code?: number }).code !== 1060) throw e
    }
    const disk = await statfs(root)
    return requirement({
      supported: true,
      available: disk.bavail * disk.bsize,
      required: 1024 * 1024,
      accessible: true,
      existing: false,
      port: await portAvailable(3100),
    })
  } catch {
    return 'permissions'
  }
}
