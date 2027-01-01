// Hash only tracked source locations. Never inspect profile data or environment files.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const digest = createHash('sha256')
function add(file) {
  const bytes = readFileSync(file)
  digest.update(file + '\0' + bytes.length + '\0').update(bytes)
}
function source(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) source(path)
    else if (entry.isFile() && !entry.name.startsWith('.') && !entry.name.endsWith('.test.ts'))
      add(path)
  }
}
for (const file of [
  'pnpm-lock.yaml',
  'apps/desktop/electron.lab.config.ts',
  'apps/desktop/electron.vite.config.ts',
  'scripts/lab-desktop-inputs.mjs',
])
  add(file)
for (const folder of [
  'apps/desktop',
  ...[
    'api-client',
    'api-contracts',
    'design-tokens',
    'domain',
    'lan',
    'permissions',
    'sync-core',
    'types',
    'ui-desktop',
    'utils',
    'validation',
  ].map((name) => 'packages/' + name),
]) {
  add(join(folder, 'package.json'))
  source(join(folder, 'src'))
}
console.log(digest.digest('hex'))
