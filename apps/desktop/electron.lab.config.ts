import config from './electron.vite.config'
import type { UserConfig } from 'electron-vite'
const base = config as UserConfig
export default {
  ...base,
  main: { ...base.main, define: { ...base.main?.define, __SIGMA_LAB__: 'true' } },
} satisfies UserConfig
