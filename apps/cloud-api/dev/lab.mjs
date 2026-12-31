import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { once } from 'node:events'
import { appendFileSync } from 'node:fs'
import { profile, secret } from './profile.mjs'
import { cloud } from './cloud.mjs'
import { host } from './server.mjs'
import { prepareRoot } from '../../local-server/src/storage.ts'

const requireDesktop = createRequire(new URL('../../desktop/package.json', import.meta.url))
const [mode, name] = process.argv.slice(2)
async function main() {
  if (!['verify', 'start', 'resume', 'reset'].includes(mode)) throw Error('MODE')
  if (mode === 'reset' && process.argv[4] !== 'ARCHIVE-' + name) throw Error('CONFIRM')
  let workspace = await profile(name, mode)
  if (!workspace) return
  const { root, config, fresh } = workspace
  const credentials = { password: secret(), enrollmentKey: secret() }
  if (fresh && mode !== 'verify') {
    let input = ''
    for await (const chunk of process.stdin) input += chunk
    Object.assign(credentials, JSON.parse(Buffer.from(input.trim(), 'base64').toString('utf8')))
  }
  const log = (message) => {
    console.log(message)
    appendFileSync(join(root, 'setup.log'), new Date().toISOString() + ' ' + message + '\n')
  }
  log('Disposable profile ' + name)
  let backend = await cloud(workspace, credentials)
  let service = await host(workspace, backend, log, mode === 'verify')
  const directory = prepareRoot(join(root, 'desktop'))
  const args = [
    '--user-data-dir=' + directory,
    join(import.meta.dirname, '../../desktop/.data/lab/main/index.js'),
  ]
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(?:SYSTEMROOT|COMSPEC|WINDIR|SYSTEMDRIVE|LOCALAPPDATA|APPDATA|USERPROFILE|USERDOMAIN|USERNAME|TEMP|TMP|PATH|PATHEXT|PROGRAMFILES(?:\(X86\))?|PROGRAMDATA|HOMEDRIVE|HOMEPATH|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS)$/i.test(
        key,
      ),
    ),
  )
  const env = {
    ...inherited,
    DESKTOP_API_ORIGIN: backend.origin,
    DESKTOP_OFFLINE_PUBLIC_KEYS: JSON.stringify(config.keys),
    SIGMA_LAB_CAPABILITY: service.capability,
    SIGMA_LAB_PIPE: service.nonce,
    SIGMA_LAB_PROFILE: directory,
  }

  console.log('Disposable Super Admin', backend.origin, backend.email)
  let child, closing
  function close() {
    return (closing ??= (async () => {
      await service.stop()
      await backend.stop()
      workspace.lock.close()
      log('Stopped')
    })())
  }
  try {
    if (mode === 'verify') {
      const { exercise } = await import('./verify.mjs')
      await exercise({
        backend,
        credentials,
        service,
        args,
        env,
        play: requireDesktop('@playwright/test'),
        restart: async () => {
          await close()
          workspace = await profile(name, 'resume')
          backend = await cloud(workspace, credentials)
          service = await host(workspace, backend, log)
          closing = undefined
          env.SIGMA_LAB_PIPE = service.nonce
          env.SIGMA_LAB_CAPABILITY = service.capability
          return { service, backend }
        },
      })
    } else {
      child = spawn(requireDesktop('electron'), args, { env, stdio: 'ignore' })
      process.once('SIGINT', () => {
        if (child.exitCode === null) child.kill()
      })
      const [code] = await once(child, 'exit')
      if (code) throw Error('DESKTOP_EXIT')
    }
  } finally {
    await close()
  }
}
main().catch((e) => {
  console.error(
    'Lab stopped',
    e.code ?? (/^[A-Z_]{3,40}$/.test(e.message) ? e.message : 'CHECK_SETUP'),
    e.stack
      ?.split('\n')
      .find((s) => s.includes('/dev/') && s.trim().startsWith('at '))
      ?.slice(-102) ?? '',
  )
  process.exit(1)
})
