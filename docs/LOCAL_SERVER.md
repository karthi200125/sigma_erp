# Local Server foundation (Phase 2.5.1)

## Operating model

A local branch has one registered Main Server and one authoritative database. On a single PC the desktop still calls the service. Additional PCs use the paired, authenticated service API. Never share SQLite files, mount a network database or let a renderer open the database. Cloud-only branches use the cloud directly. The ordinary server binds only 127.0.0.1. Only the controlled installer enables LAN pairing.

## Windows development check

Use a new PowerShell at the repository root with the workspace dependencies installed. Use a fixed local drive and synthetic data only. Run in the foreground.

```powershell
$env:LOCAL_MODE = 'development'
$env:LOCAL_DEVICE_KIND = 'SERVER'
$env:LOCAL_DEPLOYMENT_MODE = 'LOCAL'
$env:DATA_DIR = Join-Path $env:TEMP ('sigma-dev-' + [guid]::NewGuid().ToString('N'))
$env:PORT = '3197'
pnpm --filter @saree/local-server dev
```

In a second PowerShell run the following checks.

```powershell
Invoke-RestMethod http://127.0.0.1:3197/api/v1/health
Invoke-RestMethod http://127.0.0.1:3197/api/v1/ready
curl.exe -i http://127.0.0.1:3197/api/v1/local/storage
pnpm --filter @saree/local-server test
```

Expect local/ok, available, and HTTP 401. Stop with Ctrl+C in the first terminal. Run `Get-ChildItem (Join-Path $env:DATA_DIR 'sigma-test-server') -Force` and repeat just the dev command for a restart check. Stop again, set `$env:LOCAL_MODE='diagnostic'` and restart. Health remains available and readiness returns 503. Close the temporary terminals when finished.

## Configuration and safeguards

See apps/local-server/.env.example. Default PORT is 3100. Only explicit development + SERVER + LOCAL with a DATA_DIR can initialize disposable plaintext storage. Diagnostic mode, DESKTOP and CLOUD leave storage closed. SQLite management commands require the same development settings. The private sigma-test-server subdirectory has a development marker. It never imports an older database in the parent. On Windows initial provisioning limits access to the current account and SYSTEM. Keep the parent private. Do not repurpose, rename, or delete markers or use real workspaces. On storage or migration failure preserve all files including sidecars, check space, drive, permissions and process ownership, and review a verified recovery copy in isolation. Never reset the directory as a repair step.

GET /api/v1/ready reports storage availability only. Browser requests carrying Origin or Sec-Fetch-Site are rejected. Protected routes require an independent temporary bearer token of 32 random bytes encoded as 64 lowercase hex characters. LOCAL_API_TOKEN_SHA256 is the lowercase hex SHA-256 of that UTF-8 text. Omit it to deny all protected access. Never reuse a device secret. POST /api/v1/local/authority additionally requires matching companyId, branchId and serverId and a valid service grant. The standalone executable has no enrollment path yet and denies business authorization. No HTTP caller can supply trust pins, license state or time.

## Storage and trust boundary

The development root contains branch.sqlite, files/images, files/documents, config, logs, snapshots, sync and recovery. [SQLite WAL](https://sqlite.org/wal.html) requires local coordination. The service uses exclusive ownership, FULL synchronous writes, foreign keys, migration history checks and integrity checks. A [consistent SQLite copy](https://sqlite.org/backup.html) via VACUUM INTO is verified and read for its database ID and event sequence where bound. This excludes external files. Development upgrades snapshot recognized older schemas first. Unknown or corrupt stores fail closed. Test the full restore separately.

Reserve `C:\ProgramData\SigmaERP` for installer-provisioned, machine-wide storage on a local fixed volume with a protected parent, no public inheritance or shared folder, a dedicated least-privilege service identity, restricted recovery access and separate machine/service-protected key storage. Desktop user-scoped DPAPI material cannot serve as unattended service credentials. Provision independently and never forward credentials through renderer storage, logs or general IPC.

Customer storage remains disabled. [BitLocker](https://learn.microsoft.com/en-us/windows/security/operating-system-security/data-protection/bitlocker/) protects volumes and still requires access controls on unlocked hosts. [SQLCipher Community](https://www.zetetic.net/sqlcipher/open-source/) is the approved provider with commercial use subject to its BSD-style attribution requirements. The [qualification guide](SQLCIPHER.md) describes the isolated service build. Validate signed Windows native builds against the Node ABI, Drizzle, WAL, temporary files and encrypted snapshot/restore. [Benchmark](https://www.zetetic.net/sqlcipher/performance/) key derivation at startup, commit latency, throughput and recovery on target hardware. Protect attachments and backups separately. Require authorized cloud reconstruction tests before rollout. Never fall back to plaintext when a key, provider or provisioning step fails.

## Enforcement and recovery

Trusted service code binds one database to company, branch, Main Server, installation and license. It verifies the existing signed LOCAL SERVER entitlement against pinned keys, signed time, expiry, persisted time floor and elapsed time. Offline resume requires the latest accepted grant digest. A confirmed denial persists across restarts until fresh online approval. Time and file rollback by a privileged machine administrator remain deployment risks. No employee session, desktop credential or setup claim can enroll the service in this release. See [offline rules](OFFLINE_LICENSING.md) and [mandatory recovery requirements](DATA_PROTECTION.md).

## Phase 2.5.2

The isolated Windows service now exercises a bundled Node runtime on loopback. The development SQLite driver remains prohibited for customer data. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.2A

The ordinary development command stays isolated. Only the qualification bundle loads the keyed Windows addon and validates the service vault. Never point development commands at encrypted customer storage. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Phase 2.5.2B and 2.5.2C

The isolated service verifies its registration, database anchor, protected machine state and signed grant. It can start offline after verified completion while the cached grant is valid. Normal development commands cannot install the service. Preserve the whole installation for review after missing or mismatched storage. See the [controlled setup guide](MAIN_SERVER_SETUP.md#controlled-development).

## Phase 2.5.3

Authenticated WSS and HTTPS on TCP 3199 expose only branch revision state. Workstations never create a local writer. Approved adapters advertise through UDP 5353. Production remains locked. See [LAN security and verification](LAN.md).

## Phase 2.5.4

The controlled encrypted service runs the background synchronizer after verified setup. It uses the existing credential, authority, immutable outbox and LAN notification path. Workstations never run an independent writer. See [sync policy and verification](SYNC_STRATEGY.md).

## Phase 2.5.5

The isolated service exposes health only until verified setup and uses the existing protected storage and grant. Keep the old machine intact and restore only onto a separate installation. See [cloud restoration](CLOUD_RESTORATION.md).
