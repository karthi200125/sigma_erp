# Technology stack

Version lines below describe manifest choices. Use pnpm list -r --depth 0 for exact installed versions and review pnpm-lock.yaml for transitives.

| Layer           | Versions and responsibilities                                                                                                                             |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace       | Node 24, pnpm 11.22.0, Turbo 2, TypeScript 5.9, ESLint 9, Prettier 3, Vitest 4, Playwright 1 and GitHub Actions                                           |
| Desktop         | Electron 41, electron-vite 5, Vite 7, React 19.1, Tailwind 4, shadcn/ui source convention, Lucide 0.545, React Router 7, Inter variable 5                 |
| Desktop tooling | TanStack Table 8 and Virtual 3, Recharts 3, Sonner 2, date-fns 4, ExcelJS 4, Builder 26 and Updater 6 reserved for future use                             |
| Both clients    | TanStack Query 5, Zustand 5, React Hook Form 7 available for future server state, client state and forms                                                  |
| Mobile          | Expo SDK 54, Expo Router 6, React Native 0.81.5, React 19.1, Expo SQLite 16, SecureStore 15, Camera 17 and Drizzle 0.45. Native integrations are reserved |
| Shared          | Zod 4 validation and Decimal.js 10 arithmetic. Define precision and rounding per approved operation before production use                                 |
| HTTP            | Hono 4 and @hono/zod-openapi 1 for versioned handlers and specifications                                                                                  |
| Local           | Node adapter 1, better-sqlite3 12, Drizzle 0.45, Sharp 0.34 reserved for images, tsx 4 and tsup 8                                                         |
| Cloud           | Wrangler 4, Workers types 4, Neon serverless 1 over HTTP, Drizzle 0.45 and R2 binding. No Node compatibility flag needed for the health route             |

See [Expo SDK reference](https://docs.expo.dev/versions/v54.0.0/), [electron-vite](https://electron-vite.org/guide/) and [Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/).

## Installed direct dependencies at foundation verification

### saree-erp

@types/node 24.19.5, eslint 9.39.5, prettier 3.10.3, turbo 2.11.17, typescript 5.9.3, typescript-eslint 8.77.0, vitest 4.1.12

### @saree/desktop

@fontsource-variable/inter 5.3.2, @playwright/test 1.66.1, @tailwindcss/vite 4.3.5, @tanstack/react-query 5.108.9, @tanstack/react-table 8.21.3, @tanstack/react-virtual 3.15.4, @types/react 19.1.17, @types/react-dom 19.1.11, @vitejs/plugin-react 5.2.0, date-fns 4.4.0, decimal.js 10.6.0, electron 41.10.7, electron-builder 26.18.0, electron-updater 6.8.11, electron-vite 5.0.0, exceljs 4.4.0, lucide-react 0.545.0, react 19.1.0, react-dom 19.1.0, react-hook-form 7.94.0, react-is 19.1.0, react-router-dom 7.18.8, recharts 3.11.3, sonner 2.0.8, tailwindcss 4.3.5, vite 7.3.8, zod 4.6.7, zustand 5.1.1

### @saree/mobile

@babel/core 7.29.21, @tanstack/react-query 5.108.9, @types/react 19.1.17, drizzle-orm 0.45.4, expo 54.0.38, expo-camera 17.0.10, expo-constants 18.0.14, expo-linking 8.0.12, expo-router 6.0.24, expo-secure-store 15.0.8, expo-sqlite 16.0.10, expo-status-bar 3.0.9, react 19.1.0, react-dom 19.1.0, react-hook-form 7.94.0, react-native 0.81.5, react-native-safe-area-context 5.6.2, react-native-screens 4.16.0, react-native-web 0.21.4, zod 4.6.7, zustand 5.1.1

### @saree/local-server

@hono/node-server 1.19.20, @hono/zod-openapi 1.6.5, @types/better-sqlite3 7.6.13, better-sqlite3 12.11.1, dotenv 17.4.2, drizzle-orm 0.45.4, hono 4.13.27, sharp 0.34.5, tsup 8.5.1, tsx 4.23.16, zod 4.6.7

### @saree/cloud-api

@cloudflare/workers-types 4.20260702.1, @hono/zod-openapi 1.6.5, @neondatabase/serverless 1.2.2, drizzle-orm 0.45.4, hono 4.13.27, wrangler 4.176.2, zod 4.6.7

### @saree/db-sqlite

drizzle-kit 0.31.11, drizzle-orm 0.45.4

### @saree/db-postgres

drizzle-kit 0.31.11, drizzle-orm 0.45.4

### @saree/ui-desktop

@types/react 19.1.17, clsx 2.1.1, lucide-react 0.545.0, react 19.1.0, tailwind-merge 3.7.3

## Phase 2.3

The web portal uses Vite 7, React 19, Tailwind 4 and the existing shadcn-style Card alongside React Router, TanStack Query/Table, React Hook Form, Zod, Lucide, Recharts, Sonner and Inter. SimpleWebAuthn 13 handles registration and authentication ceremonies. OTPAuth 9 supplies TOTP. Worker Web Crypto protects secrets. PGlite is a disposable development test harness only.
