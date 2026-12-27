# Sigma ERP staging

The repository is prepared for one HTTPS origin. No remote resource is created by the build, tests or dry run. Provisioning and deployment below are later operator steps. Check free-tier availability before creating resources. Never authorize a paid upgrade as part of setup.

## Clean staging install

In a fresh CI checkout, run the filtered install directly from the repository root before running any package scripts. pnpm 11 can automatically install the entire workspace when a script runs first. The trailing dots include each application's shared workspace dependencies. With the current lockfile this selects 11 of 19 projects. Transitive and peer dependencies still follow the shared lockfile.

```sh
pnpm --filter @saree/admin... --filter @saree/cloud-api... install --frozen-lockfile
pnpm staging:build
pnpm staging:smoke
```

The staging workflow checks both full and filtered frozen installs on separate clean Ubuntu runners. Only the filtered job builds and smoke-tests the combined Worker. The optional publish job additionally installs root tooling for TypeScript and Vitest. Normal desktop development continues to use the full workspace install below.

The version-specific approval in `pnpm-workspace.yaml` lets `electron-winstaller@5.4.0` copy its bundled host-specific 7-Zip executable and DLL for Windows packaging. Review that script again when changing its version. Keep pnpm's dependency script restrictions enabled.

## Verify locally

Use Node 24 and the pinned pnpm from the repository root.

```powershell
pnpm install --frozen-lockfile
pnpm staging:build
pnpm staging:smoke
```

The build runs Vite and Wrangler in dry-run mode. The smoke test runs the combined Worker on loopback with disposable test bindings and no usable database URL. It checks SPA deep links, static files, API priority, API 404s and cross-origin rejection. Continue using the two existing development commands in [development](DEVELOPMENT.md). Their local origins and emulated storage stay unchanged.

## Cloudflare dashboard

Choose a single deployment trigger. The recommended native option is Cloudflare Workers Builds with GitHub. Connecting a repository can start a deployment. Wait for release authorization before connecting, publishing or enabling triggers. When authorized, provision the staging Worker and its runtime secrets first. Use **Workers & Pages → sigma-erp-staging → Settings → Build** for the Git connection. Keep GitHub Actions deployment disabled in this mode.

| Setting                                   | Value                                                                                                                              |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Repository                                | `karthi200125/sigma_erp`                                                                                                           |
| Worker name                               | `sigma-erp-staging`                                                                                                                |
| Production branch for this staging Worker | `main`                                                                                                                             |
| Root directory                            | `/` (repository root)                                                                                                              |
| Build command                             | `pnpm --filter @saree/admin... --filter @saree/cloud-api... install --frozen-lockfile && pnpm staging:build && pnpm staging:smoke` |
| Deploy command                            | `pnpm staging:deploy`                                                                                                              |
| Non-production builds and previews        | Disabled                                                                                                                           |
| Build variables                           | `NODE_VERSION=24`, `PNPM_VERSION=11.22.0`, `SKIP_DEPENDENCY_INSTALL=1`                                                             |
| Wrangler config                           | Root `wrangler.jsonc`                                                                                                              |
| Static assets                             | `apps/admin/dist` configured in Wrangler                                                                                           |
| Host                                      | `https://sigma-erp-staging.<account-subdomain>.workers.dev`                                                                        |

For the filtered install, change the build command and add `SKIP_DEPENDENCY_INSTALL=1` together under **Settings → Build**. This [Workers Builds variable](https://developers.cloudflare.com/workers/ci-cd/builds/build-image/#skip-dependency-install) skips the platform's automatic install. The custom command performs the frozen install. If custom installation is unavailable, keep automatic installation enabled and use `pnpm staging:build && pnpm staging:smoke` for a full workspace build.

Use the actual host shown under Domains & Routes. No extra frontend project, cross-origin API URL, output-directory setting, R2 bucket or custom domain is required. Workers Builds manages its deploy token. Do not put runtime secrets in Build Variables, Vite variables, the Git repository or public files.

### Alternative automatic deployment from GitHub

The checked-in `.github/workflows/staging.yml` provides a second way to implement the same main-branch deployment when using GitHub Actions instead of Workers Builds. Leave the Cloudflare Git connection disconnected in this mode. After authorization, configure a GitHub environment named `staging` restricted to `main`. Set its secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` using a scoped Workers deployment token for the staging account. Set the **repository variable** `SIGMA_STAGING_AUTODEPLOY=true` only when ready. Future pushes to main run type checks, isolated API tests, build and smoke checks before deploying. Only the deploy step receives Cloudflare credentials. Remove the variable to disable future deployments. A head commit with `[skip staging]` skips this workflow. This marker does not control Cloudflare's native Git integration.

Neither trigger migrates, seeds or bootstraps a database. For subsequent schema changes, coordinate migrations before enabling a build that depends on them.

## Database and first administrator

Create a **new empty Neon project** for staging and a database named `sigma_erp_staging` after authorization. Do not clone customer data or branch from a populated environment. Use the Neon Connect dialog to obtain direct and pooled URLs for that same staging database, retaining TLS settings. Prefer separate operator and runtime roles, with the runtime role granted only the needed application table access. Keep the migration role local.

Use a fresh PowerShell terminal from the repository root. This procedure checks the database name and rejects pooled operator URLs. Verify the project endpoint against the Neon dashboard before continuing. Use a unique password of at least 16 characters from a password manager.

```powershell
try {
  $connection = Read-Host 'Direct staging Neon URL' -AsSecureString
  $env:DATABASE_URL = [System.Net.NetworkCredential]::new('', $connection).Password
  $target = [uri]$env:DATABASE_URL
  if ($target.AbsolutePath -ne '/sigma_erp_staging' -or $target.Host -notlike '*.neon.tech' -or $target.Host -like '*-pooler.*') {
    throw 'Expected the direct staging Neon URL'
  }
  pnpm --filter @saree/db-postgres db migrate
  if ($LASTEXITCODE) { throw 'Migration failed' }
  pnpm --filter @saree/db-postgres db seed
  if ($LASTEXITCODE) { throw 'Seed failed' }
  $env:ADMIN_EMAIL = Read-Host 'Staging Super Admin email'
  $env:ADMIN_FULL_NAME = Read-Host 'Full name'
  $username = Read-Host 'Optional username (leave blank to omit)'
  if ($username) { $env:ADMIN_USERNAME = $username }
  $password = Read-Host 'New staging password' -AsSecureString
  $env:ADMIN_PASSWORD = [System.Net.NetworkCredential]::new('', $password).Password
  pnpm --filter @saree/db-postgres db bootstrap
  if ($LASTEXITCODE) { throw 'Bootstrap failed' }
} finally {
  Remove-Item Env:DATABASE_URL,Env:ADMIN_EMAIL,Env:ADMIN_FULL_NAME,Env:ADMIN_USERNAME,Env:ADMIN_PASSWORD -ErrorAction SilentlyContinue
  Remove-Variable connection,target,password,username -ErrorAction SilentlyContinue
}
```

Seed installs the platform catalogue and permissions. Bootstrap creates the first Super Admin. Never add these operator credentials to the Worker. Do not repeat bootstrap to reset a password.

## Worker runtime secrets

Under **Settings → Variables and Secrets**, add all four as **Secret** bindings before the first application deployment. Wrangler requires these names. The origin is public but stored as a secret binding to keep account-specific values outside the code. Use unique values for this environment.

| Name                   | Value                                                                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`         | Pooled Neon connection string for `sigma_erp_staging` with TLS                                                                                                          |
| `ADMIN_ORIGIN`         | Exact HTTPS staging origin without trailing slash, port override or path                                                                                                |
| `ADMIN_MFA_KEY`        | Standard Base64 encoding of 32 cryptographically random bytes. Keep a secure backup. Replacing this key without migrating encrypted factors prevents TOTP verification. |
| `ADMIN_ENROLLMENT_KEY` | Separate high-entropy string of at least 32 characters. Use a password manager and share privately with authorized enrolling administrators.                            |

Do not set `AUTH_MODE`, `DEV_COMPANY_ID`, `DEV_BRANCH_ID` or `SAREE_TEST_DATABASE_URL` on staging. The development R2 binding is unused by the current API. The frontend makes same-origin requests with HttpOnly cookies, strict origin and custom-header checks. Use one stable hostname for passkeys.

## Workers Free password setup

Follow [the free staging password service guide](PASSWORD_SERVICE.md) before signing in on Workers Free. The two additional runtime secrets select the Node adapter. They are optional for local development. Never reuse the MFA key for this service.

## Diagnose staging sign-in

Root `wrangler.jsonc` enables [Workers Logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) on each deployment with persistent runtime and invocation logs, full sampling and traces disabled. Check Workers & Pages → sigma-erp-staging → Observability → Logs after the new version goes live. Log retention and ingestion limits still apply.

The admin client posts JSON to the current origin under `/api/v1/admin/`. Only local development uses the Vite proxy. A signed-out `me` request from the app should return 401 after opening a database transaction. This checks connectivity and key format. It cannot verify the actual encryption key, password computation or database writes.

For a 503, find `sigma.api.unavailable` at the time of the failure. Match the response header `X-Sigma-Incident` from the browser Network panel to `incident`. Share only the incident ID, stage and reason. Never share request bodies, cookies, connection strings, MFA material or network exports.

- For `invalid_binding`, check the indicated Worker runtime secret. Verify the exact HTTPS origin without a trailing slash, the original base64-encoded 32-byte MFA key and the Neon PostgreSQL connection string. Build variables alone do not supply runtime secrets.
- For `database_schema`, compare the bound Neon branch and its migration journal with the repository before considering a migration. For connection, authentication, permission or read-only errors check the endpoint and role. Never run bootstrap as a login repair.
- For `login.password` or `verify.factor`, inspect the crypto category and Worker outcome. If no application event exists, check invocation status, CPU time and platform errors using the UTC time and Cloudflare Ray ID. Keep authentication parameters unchanged.

While staging temporarily shares the development database, retain its existing MFA key and account. Skip provisioning and enrollment for existing users. A real login can update rate limits, challenges and audit records. Use isolated storage for automated sign-in tests.

## After an authorized deployment

1. Verify `/api/v1/health` returns JSON, an unknown API path returns 404 and a browser refresh of `/plans/new` loads the SPA. Health alone does not exercise Neon.
2. Sign in with the staging account and enrollment key. Enroll a new authenticator, save recovery codes privately and check the dashboard and plans. Verify passkeys, session refresh and logout on the actual host.
3. Confirm the admin cookies are host-only, Secure, HttpOnly and SameSite Strict. Verify cross-origin admin requests are rejected and session responses are not cached.
4. Check CPU and request limits with the configured password hashing work factor. If limits are exceeded, stop and review the deployment. Do not weaken authentication.

See [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/), [static asset routing](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/), [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) and [Neon connection settings](https://neon.com/docs/connect/connect-from-any-app).
