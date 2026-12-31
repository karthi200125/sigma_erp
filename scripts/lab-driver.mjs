// Run explicitly from the repository root. Never send git credentials to an artifact CDN.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  readFileSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  renameSync,
  mkdtempSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], ...options })
async function prepare() {
  if (process.platform !== 'win32' || process.versions.node !== '24.14.0') throw Error()
  const target = '.turbo/sqlcipher/native'
  if (!existsSync(target)) {
    const credential = run('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\n\n',
    })
    const token = credential.match(/^password=(.+)$/m)?.[1].trim()
    if (!token) throw Error()
    const call = async (path) => {
      const res = await fetch(
        'https://api.github.com/repos/karthi200125/sigma_erp/actions/' + path,
        { headers: { Authorization: 'Bearer ' + token }, redirect: 'manual' },
      )
      if (!res.ok && res.status !== 302) throw Error()
      return res
    }
    const runs = await (
      await call('workflows/sqlcipher.yml/runs?branch=main&event=push&status=success&per_page=10')
    ).json()
    for (const r of runs.workflow_runs) {
      if (
        r.head_repository.full_name !== 'karthi200125/sigma_erp' ||
        !r.head_sha.match(/^[a-f0-9]{40}$/)
      )
        continue
      try {
        run('git', ['merge-base', '--is-ancestor', r.head_sha, 'HEAD'])
        run('git', [
          'diff',
          '--quiet',
          r.head_sha,
          '--',
          'apps/local-server/windows',
          '.github/workflows/sqlcipher.yml',
          'pnpm-lock.yaml',
        ])
      } catch {
        continue
      }
      const a = (await (await call('runs/' + r.id + '/artifacts')).json()).artifacts.find(
        (a) => a.name === 'sigma-dev-win32-x64-137' && !a.expired,
      )
      if (!a) continue
      const url = new URL((await call('artifacts/' + a.id + '/zip')).headers.get('location'))
      if (url.protocol !== 'https:') throw Error()
      const bytes = Buffer.from(await (await fetch(url)).arrayBuffer())
      if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== a.digest) throw Error()
      const file = join(mkdtempSync(join(tmpdir(), 'sigma-driver-')), 'driver.zip')
      writeFileSync(file, bytes, { flag: 'wx' })
      const tar = join(process.env.SystemRoot, 'System32/tar.exe')
      for (const name of run(tar, ['-tf', file]).trim().split(/\r?\n/)) {
        if (!/^(?:sigma_sqlcipher\.(node|sha256)|licenses\/(?:[\w-]+\.(md|txt))?)$/i.test(name))
          throw Error()
      }
      mkdirSync('.turbo/sqlcipher', { recursive: true })
      const dir = mkdtempSync('.turbo/sqlcipher/download-')
      run(tar, ['-xf', file, '-C', dir])
      renameSync(dir, target)
      console.log('Verified development driver from', r.head_sha)
      break
    }
  }
  const hash = createHash('sha256')
    .update(readFileSync(join(target, 'sigma_sqlcipher.node')))
    .digest('hex')
  if (hash !== readFileSync(join(target, 'sigma_sqlcipher.sha256'), 'ascii').trim()) throw Error()
  run(process.execPath, ['apps/local-server/windows/probe.mjs'], { stdio: 'inherit' })
}
prepare().catch(() => {
  console.error(
    'Driver unavailable. Check Node, repository authentication and the latest successful SQLCipher main build.',
  )
  process.exitCode = 1
})
