# Development

Start with the root README. pnpm dev starts all five long-running processes. On small machines run one filter at a time. Use pnpm.cmd if PowerShell blocks ps1 shims. Keep the lockfile and use pnpm install --frozen-lockfile for repeat installations.

## Configuration

- Branch defaults to loopback port 3100 in diagnostic mode. See [development storage](LOCAL_SERVER.md).
- Cloud runs with wrangler dev --local. The R2 name is for emulation. Only copy apps/cloud-api/.dev.vars.example to .dev.vars when testing the optional adapter with an authorized development database. Never deploy this configuration as-is.
- Mobile uses Metro. Open the QR code with an SDK-compatible Expo Go client or a development build on the same trusted network. For native Android work install Android Studio and JDK 17. iOS builds require a Mac or a separate build service.
- Electron needs an interactive desktop. SQLite and Sharp load only under Node. If a native download fails check Node architecture, proxy access to release assets and availability of Windows C++ build tools and Python before rebuilding.

## Checks

From the root, run `pnpm staging:build` then `pnpm staging:smoke` for the combined admin and API Worker. These commands package assets and test the Worker locally without publishing or running migrations. See [staging setup](STAGING.md) before enabling any remote trigger.

Run pnpm format, pnpm typecheck, pnpm lint, pnpm test and pnpm build from root. Production checks compile Electron and Node, export Android JS/assets and dry-run the Worker. No upload, signing or native installer build is involved. Run pnpm e2e for Playwright against the built Electron entry. Run pnpm smoke with ports 3197, 8797 and 8097 free for branch, Worker and Metro startup probes. Stop dev servers with Ctrl+C.

For Expo run pnpm --filter @saree/mobile exec expo install --check and pnpm --filter @saree/mobile exec expo config --type public. Upgrade SDK, React and React Native together. Keep desktop and mobile React peer versions consistent.

Use strict ESM TypeScript, explicit public exports and schema validation. Prefer pure functions with fixture tests. Add contract tests on both backends for shared routes. Regenerate documentation when changing the stack or boundaries.

On machines with limited memory, Turbo runs builds, tests, lint and type checks serially. The desktop Vite config removes an inherited ELECTRON_RUN_AS_NODE flag for its process. If installation was interrupted before native binaries were built, install the Visual C++ runtime, then run pnpm -r rebuild electron better-sqlite3 sharp workerd esbuild and pnpm install --frozen-lockfile.

## Identity database commands

Run from the root after installing dependencies. Review generated SQL before applying it. Use fresh development databases. Set the development role, mode and scratch directory per [local setup](LOCAL_SERVER.md). The SQLite seed command also opens and migrates storage.

```powershell
pnpm --filter @saree/db-sqlite generate
pnpm --filter @saree/db-postgres generate
pnpm --filter @saree/local-server db migrate
pnpm --filter @saree/local-server db seed
pnpm --filter @saree/db-postgres db migrate
pnpm --filter @saree/db-postgres db seed
```

For either seed command append an existing company UUID to install its development templates. See [fixture policy](DATABASE.md). PostgreSQL commands require DATABASE_URL in the operator process environment pointing at a direct connection. Use authenticated TLS outside loopback. After migration and catalog seeding, inject ADMIN_EMAIL, ADMIN_FULL_NAME and a unique random ADMIN_PASSWORD of at least 16 characters via a secret manager and run `pnpm --filter @saree/db-postgres db bootstrap` once. ADMIN_USERNAME is optional. Repeating with matching credentials leaves the account unchanged or upgrades a matching legacy scrypt hash. No account is elevated or reset. Remove those variables afterwards. Never put passwords on command lines.

For PostgreSQL integration testing set SAREE_TEST_DATABASE_URL to a fresh disposable database whose name begins with saree_test_ and run `pnpm --filter @saree/db-postgres test`. Tests write fixtures and leave them in place. Use a new database each run. The integration case skips without the variable.

## Cloud authentication

Migrate and seed PostgreSQL, then run the Super Admin bootstrap as above. Point DATABASE_URL in ignored apps/cloud-api/.dev.vars at the same authorized Neon development database. The Worker uses Neon HTTP. A plain local PostgreSQL TCP URL works in the operator CLI and tests, not directly in the Worker. Run pnpm --filter @saree/cloud-api dev. Keep local services on loopback.

For a provisioned employee set AUTH_MODE=local-development, DEV_COMPANY_ID and DEV_BRANCH_ID in the same ignored file. Both IDs must be valid UUIDs matching an active membership and branch assignment. The override works only on localhost or loopback hostnames. Do not deploy these settings. Changing the configured workspace invalidates access there to other workspace sessions. The seed does not create employees.

| Method and path                   | Request                                              | Success                      |
| --------------------------------- | ---------------------------------------------------- | ---------------------------- |
| POST /api/v1/auth/login           | email and password, or username and password         | Token pair and session       |
| POST /api/v1/auth/refresh         | refreshToken                                         | Replacement pair and session |
| GET /api/v1/auth/me               | Bearer access token                                  | Public profile and session   |
| POST /api/v1/auth/change-password | Bearer access token, currentPassword and newPassword | ok, sign in again            |
| POST /api/v1/auth/logout          | Bearer access token                                  | ok                           |

Send JSON with Content-Type application/json. Pass bearer tokens in Authorization. Use createClient(origin).auth for validated requests. The client does not persist tokens. Replace both tokens together after refresh. Inspect /api/v1/openapi.json for response shapes and errors. Use authenticated() before superAdmin(permission) or tenant(level, requirement). Tenant routes use companyId and optionally branchId path parameters. Apply the verified tenant context to each resource query. Never return the internal principal.

For cloud integration tests use a second fresh disposable saree_test_ database via SAREE_TEST_DATABASE_URL and run pnpm --filter @saree/cloud-api test. The test injects a Node PostgreSQL adapter while exercising real Hono requests and SQL. No deployed database is required.

## Sigma ERP admin portal

Run the PostgreSQL migration, seed and bootstrap commands above against a dedicated development database. Use the direct connection for the operator. The Worker needs a Neon connection supporting WebSockets. Configure the ignored apps/cloud-api/.dev.vars with DATABASE_URL, ADMIN_ORIGIN=http://localhost:5173, ADMIN_MFA_KEY (a random 32-byte key encoded in standard base64) and ADMIN_ENROLLMENT_KEY (a separate high-entropy operator secret of at least 32 characters). Use a secret manager and retain the encryption key. Remove or rotate the enrollment binding after enrollment.

Run pnpm --filter @saree/cloud-api dev and pnpm --filter @saree/admin dev in separate terminals. Visit http://localhost:5173 using that exact host. Vite proxies /api to Wrangler. Enter the operator key when prompted, enroll your authenticator and store recovery codes securely. Register a passkey in Platform Settings. Create and publish a plan before adding a company. Deliver the resulting setup link through a verified private channel.

All paths below use POST under /api/v1/admin with JSON, Origin and X-Sigma-Admin set to 1. Shared schemas are in packages/api-contracts/src/admin.ts. Authentication paths are login, verify, setup, me, refresh, logout, reauth, passkey and register. Lists are dashboard, companies, branches, members, platform, plans, subscriptions, history, payments, sessions, settings and audit. Lists use a 1-based page, up to 250 rows, and scoped filters. The command endpoint accepts a requestId UUID, a strict action-specific command and confirm equal to the action. Use the browser client to rotate sessions. Admin routes are described here and in shared schemas, outside the customer OpenAPI document.

Run pnpm --filter @saree/cloud-api test to migrate disposable PGlite and test Hono. For the local Worker probe run node tests/probe.mjs from apps/cloud-api. For the browser test build admin first, then from apps/cloud-api run ../../packages/db-postgres/node_modules/.bin/tsx tests/portal.mjs with Edge installed on Windows or Playwright Chromium elsewhere. This test uses an ephemeral loopback server and test-only accounts.

### Phase 2.3 database checks

The cloud test command runs sequentially to bound memory for PGlite. Without SAREE_TEST_DATABASE_URL the subscription suite uses PGlite. To check row locking with separate connections, point that variable at a freshly created disposable PostgreSQL database whose name begins with saree_test_ and run pnpm --filter @saree/cloud-api test. Use another fresh database for pnpm --filter @saree/db-postgres test. Each suite applies migrations and creates test records. Never use a shared development database. See [verification results](PHASE_2_3.md).

## Phase 2.4.1

Review migration 0004_device_activation before updating an existing backend. Follow [activation setup and tests](ACTIVATION.md). Device registration is online only. Use the operator portal to issue codes and follow the [Windows launch and verification instructions](DESKTOP_ACTIVATION.md).

## Phase 2.4.2

Review [the management walkthrough](PHASE_2_4_2.md) and migration 0006 before starting the new API. The admin command envelope accepts reason. The shared needsReason rule requires it on critical changes unless the command already carries its own reason. For member.access TRANSFER, supply successorId identifying another enrolled owner membership. BAN and UNBAN are distinct company.status and member.access operations. Device requests use their own [contract](ACTIVATION.md).

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

Use the backend provisioning and Windows launch instructions linked above. The test suite creates isolated ephemeral key pairs. No staging keys are needed to run it.

## Phase 2.5.1

Use the [exact disposable Windows commands](LOCAL_SERVER.md) for local database work. Leave REQUIRE_MAIN_SERVER_READY disabled on cloud-api until trusted setup exists.

## Phase 2.5.2

Verify automatic setup with temporary profiles and the disposable hosted Windows workflow. Never install the CI service on a development or customer machine. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.2A

Use the SQLCipher qualification workflow for a Windows x64 native build, encrypted storage tests, performance comparison and service-account verification. The normal workspace suite does not require native build tools. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Phase 2.5.2B and 2.5.2C

Use the SQLCipher qualification workflow on main for the isolated activation-to-ready exercise. No user credentials, customer database, local administrator installation or external API account is required. See the [controlled setup guide](MAIN_SERVER_SETUP.md#controlled-development).

## Reliability regression checks

Run pnpm --filter @saree/api-client test for contracts, pnpm --filter @saree/cloud-api test for disposable transactional tests and the browser workflow above for draft protection. In two authorized disposable tabs edit the same company. Commit in one and confirm the second rejects stale values while retaining the draft. Decline navigation and check the form. Review [performance qualification](ENGINEERING.md) before recording timings.

## Phase 2.6.0B checks

Run pnpm --filter @saree/domain test and pnpm --filter @saree/api-client test. Verify cancellation of large opposite values preserves small remaining fractions and rejects malformed decimal strings. Check directory export with multiline cells, formula-like prefixes, changed counts, duplicates and incomplete pages. The isolated browser workflow downloads a Companies CSV. For real business reports require [snapshot and job checks](ARCHITECTURE.md#shared-file-and-print-operations). Review the [delivery register](PROJECT_PLAN.md#delivery-register) at the beginning and end of each task.

## Desktop development startup

Run pnpm --filter @saree/desktop dev from the workspace root. After changing Electron main-process build settings, stop the previous development process and restart it. Confirm the Sigma ERP window opens in development as well as in the built Electron tests. The desktop main bundle uses the built-in and JavaScript WebSocket paths. Keep the optional bufferutil and utf-8-validate imports out of Vite's development bundle. They require no separate installation.

## LOCAL desktop lab

Use [the Windows lab](LOCAL_LAB.md) to exercise a complete local branch setup. The first launch uses `.\scripts\local-lab.ps1 -Name mill -Build` from the repository root. The regular Electron command still uses the ordinary activation profile.
