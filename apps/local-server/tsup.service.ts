import { defineConfig } from 'tsup'
import { copyFileSync, cpSync } from 'node:fs'
export default defineConfig({
  entry: ['src/service.ts'],
  platform: 'node',
  format: ['esm'],
  noExternal: [/.*/],
  outDir: 'dist/service-ci/dist',
  clean: true,
  outExtension: () => ({ js: '.mjs' }),
  define: { __ISOLATED_SERVICE__: 'true' },
  banner: {
    js: "import {createRequire as loadNative} from 'node:module';const require=loadNative(import.meta.url);",
  },
  onSuccess: async () => {
    cpSync('../../packages/db-sqlite/migrations', 'dist/service-ci/dist/migrations', {
      recursive: true,
    })
    copyFileSync(
      'node_modules/better-sqlite3/build/Release/better_sqlite3.node',
      'dist/service-ci/dist/better_sqlite3.node',
    )
    copyFileSync(process.execPath, 'dist/service-ci/node.exe')
  },
})
