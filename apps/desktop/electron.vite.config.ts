import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
// Electron-based terminals can pass this flag to the development process.
delete process.env.ELECTRON_RUN_AS_NODE

export default defineConfig({
  main: {
    define: {
      // Keep ws on Electron's built-ins and JS fallbacks. Vite's development
      // stubs for missing optional peers throw before ws can catch them.
      'process.env.WS_NO_BUFFER_UTIL': 'true',
      'process.env.WS_NO_UTF_8_VALIDATE': 'true',
      __SIGMA_LAB__: 'false',
      __SIGMA_PUBLIC_KEYS__: JSON.stringify(process.env.DESKTOP_OFFLINE_PUBLIC_KEYS ?? ''),
      __SIGMA_ORIGIN__: JSON.stringify(process.env.DESKTOP_API_ORIGIN ?? ''),
    },
    build: {
      externalizeDeps: false,
      commonjsOptions: { ignore: ['bufferutil', 'utf-8-validate'] },
    },
  },
  preload: { build: { rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } } } },
  renderer: {
    resolve: { alias: { '@': fileURLToPath(new URL('./src/renderer/src', import.meta.url)) } },
    plugins: [react(), tailwind()],
  },
})
