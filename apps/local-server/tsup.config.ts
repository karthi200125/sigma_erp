import { cpSync } from 'node:fs'
import { defineConfig } from 'tsup'
export default defineConfig({
  noExternal: [/^@saree\//],
  clean: true,
  onSuccess: async () => {
    cpSync('../../packages/db-sqlite/migrations', 'dist/migrations', { recursive: true })
  },
})
