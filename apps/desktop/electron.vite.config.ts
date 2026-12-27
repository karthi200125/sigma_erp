import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
// Electron-based terminals can pass this flag to the development process.
delete process.env.ELECTRON_RUN_AS_NODE

export default defineConfig({
  main: {
    define: {
      __SIGMA_PUBLIC_KEYS__: JSON.stringify(process.env.DESKTOP_OFFLINE_PUBLIC_KEYS ?? ''),
      __SIGMA_ORIGIN__: JSON.stringify(process.env.DESKTOP_API_ORIGIN ?? ''),
    },
    build: { externalizeDeps: false },
  },
  preload: { build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: {
    resolve: { alias: { '@': fileURLToPath(new URL('./src/renderer/src', import.meta.url)) } },
    plugins: [react(), tailwind()],
  },
})
