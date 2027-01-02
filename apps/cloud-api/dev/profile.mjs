import { spawnSync } from 'node:child_process'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { randomBytes, generateKeyPairSync, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, readFileSync, renameSync, lstatSync, writeFileSync } from 'node:fs'
import { prepareRoot } from '../../local-server/src/storage.ts'

export const secret = () => randomBytes(32).toString('hex')
export function protect(op, bytes) {
  const action = op === 'seal' ? 'Protect' : 'Unprotect'
  const result = spawnSync(
    join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$data=[Convert]::FromBase64String([Console]::In.ReadToEnd());[Console]::Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::" +
        action +
        "($data,$null,'CurrentUser')))",
    ],
    { input: bytes.toString('base64'), windowsHide: true, timeout: 30000 },
  )
  if (result.status !== 0 || !result.stdout.length) throw Error('DPAPI')
  return Buffer.from(result.stdout.toString(), 'base64')
}
export async function profile(name, mode) {
  if (
    process.platform !== 'win32' ||
    process.versions.node !== '24.14.0' ||
    !/^[a-z][a-z0-9-]{0,30}$/.test(name)
  )
    throw Error('PROFILE')
  const base = prepareRoot(join(process.env.LOCALAPPDATA, 'SigmaERP-Lab'))
  const lock = createServer((s) => s.destroy()).listen('\\\\.\\pipe\\sigma-lab-lock-' + name)
  await once(lock, 'listening')
  const root = join(base, name)
  const file = join(root, 'lab.dpapi')
  const fresh = !existsSync(root)
  if (fresh && (mode === 'reset' || mode === 'resume')) throw Error('MISSING')
  if (!fresh && mode === 'verify') throw Error('EXISTS')
  prepareRoot(root)
  let config
  if (fresh) {
    const pair = generateKeyPairSync('ed25519')
    config = {
      name,
      version: 1,
      keys: {
        lab: pair.publicKey
          .export({ type: 'spki', format: 'der' })
          .subarray(-32)
          .toString('base64'),
      },
      signing: JSON.stringify({
        kid: 'lab',
        pkcs8: pair.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
      }),
      mfa: randomBytes(32).toString('base64'),
    }
  } else {
    if (!lstatSync(file).isFile() || lstatSync(file).nlink !== 1) throw Error('PROFILE')
    config = JSON.parse(protect('open', readFileSync(file)).toString())
    if (
      config.version !== 1 ||
      config.name !== name ||
      !Number.isInteger(config.port) ||
      config.port < 1024
    )
      throw Error('PROFILE')
    if (mode === 'reset') {
      const target = join(base, name + '-archive-' + randomUUID())
      renameSync(root, target)
      console.log('Archived without deletion', target)
      lock.close()
      return
    }
    if (
      !existsSync(join(root, 'cloud', 'PG_VERSION')) ||
      !existsSync(join(root, 'cloud', 'global', 'pg_control'))
    )
      throw Error('CLOUD_MISSING')
    if (
      existsSync(join(root, 'database.anchor')) &&
      !existsSync(join(root, 'desktop', 'activation-v1.bin'))
    )
      throw Error('REGISTRATION_MISSING')
  }
  const detailKey = join(root, 'company-key.dpapi')
  if (!existsSync(detailKey))
    writeFileSync(detailKey, protect('seal', randomBytes(32)), { flag: 'wx', flush: true })
  if (!lstatSync(detailKey).isFile() || lstatSync(detailKey).nlink !== 1) throw Error('PROFILE')
  const companyKey = protect('open', readFileSync(detailKey)).toString('base64')
  return {
    companyKey,
    root,
    config,
    fresh,
    lock,
    save() {
      writeFileSync(file, protect('seal', Buffer.from(JSON.stringify(config))), {
        flag: 'wx',
        flush: true,
      })
    },
  }
}
