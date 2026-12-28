import { execFileSync } from 'node:child_process'
import { z } from 'zod'
import { existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { openStorage, prepareRoot } from './storage'

export const config = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3100),
  LOCAL_MODE: z.enum(['diagnostic', 'development']).default('diagnostic'),
  LOCAL_DEVICE_KIND: z.enum(['SERVER', 'DESKTOP']).optional(),
  LOCAL_DEPLOYMENT_MODE: z.enum(['LOCAL', 'CLOUD']).optional(),
  LOCAL_API_TOKEN_SHA256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  DATA_DIR: z.string().trim().min(1).optional(),
})
export function developmentStorage(env: z.infer<typeof config>) {
  if (
    env.LOCAL_MODE !== 'development' ||
    env.LOCAL_DEVICE_KIND !== 'SERVER' ||
    env.LOCAL_DEPLOYMENT_MODE !== 'LOCAL'
  )
    return
  if (!env.DATA_DIR) throw new Error('DATA_DIR_REQUIRED')
  const dir = prepareRoot(join(prepareRoot(env.DATA_DIR), 'sigma-test-server'))
  const marker = join(dir, '.sigma-development')
  if (!existsSync(marker)) {
    if (readdirSync(dir).length) throw new Error('NOT_EMPTY')
    if (process.platform === 'win32') {
      // Only an empty, explicitly selected development directory may be provisioned.
      const script = `
 $ErrorActionPreference='Stop'
 $acl=New-Object System.Security.AccessControl.DirectorySecurity
 $acl.SetAccessRuleProtection($true,$false)
 $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User
 foreach($who in @($sid, [System.Security.Principal.SecurityIdentifier]::new('S-1-5-18'))){
 $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($who,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
 }
 [System.IO.Directory]::SetAccessControl($env:SIGMA_TEST_DIRECTORY,$acl)
 `
      execFileSync(
        join(
          process.env.SystemRoot ?? 'C:/Windows',
          'System32/WindowsPowerShell/v1.0/powershell.exe',
        ),
        ['-NoProfile', '-NonInteractive', '-Command', script],
        {
          windowsHide: true,
          stdio: 'ignore',
          env: { SystemRoot: process.env.SystemRoot, SIGMA_TEST_DIRECTORY: dir },
        },
      )
    }
    writeFileSync(marker, 'development-only', { flag: 'wx', mode: 0o600, flush: true })
  } else if (
    !existsSync(join(dir, 'branch.sqlite')) ||
    readFileSync(marker, 'utf8') !== 'development-only'
  )
    throw new Error('INVALID_DIRECTORY')
  return openStorage(dir)
}
