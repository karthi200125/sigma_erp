# Main Server setup · Phase 2.5.2

## Release status

Customer Main Server installation remains **locked**. The desktop performs registration checks and read-only preflight. It stops before creating a customer database or installing a service. A desktop checkpoint is never proof of machine readiness. The test service is a separate build for isolated Windows verification only.

## Customer workflow

Use the existing Sigma ERP desktop for all modes. Enter a one-time activation code, verify the company, registered branch, computer, plan and deployment, then choose **Continue Setup** while online. Only the Electron main process selects the route from the authenticated workspace. Owner authentication is a placeholder with no access.

- A cloud desktop saves the workspace binding and checks [owner setup](DESKTOP_ACTIVATION.md#company-owner-setup) online. It creates no local business store.
- A local workstation saves its binding and runs [authenticated LAN discovery](LAN.md) when a signed LAN ticket is available. It cannot host a database.
- A local Main Server must match the current authoritative device. The current preflight checks Windows x64 and kernel version, known installation and data roots, service presence, readable parent, minimum SQLite startup space and loopback port 3100. The minimum is a development floor of 1 MiB. It does not establish sufficient space for installation, snapshots or growth. Windows support lifecycle, drive encryption, verified payload size, writable service ACLs, service installation rights and recovery state require privileged checks before release.

The existing encrypted registration vault saves the scope, setup operation, status and support reference by flushed temporary write and rename. Old continued registrations can resume. Power interruption during an operation leads to a retry with fresh online verification. A retry must probe real effects before proceeding. Server replacement cannot inherit setup completion. A missing profile anchor, existing service, unrecognized directory, identity mismatch or interrupted provisioning needs review. Preserve the registration, original store, WAL, recovery state and backups. Never delete them or copy a database into another installation. The support reference correlates retries in the local profile.

## Windows host and installation boundary

The approved host uses [ServiceBase](https://learn.microsoft.com/en-us/dotnet/api/system.serviceprocess.servicebase) and the Windows Service Control Manager. This keeps a fixed child executable, working directory, startup acknowledgement and shutdown protocol without an additional [WinSW](https://github.com/winsw/winsw) binary and editable wrapper configuration. A scheduled task or a desktop startup item does not provide the same SCM lifecycle. The Node HTTP process alone does not implement the SCM protocol.

The isolated runner builds the .NET Framework host, copies the matching Node executable, bundled Hono server, SQLite native module and migrations to a dedicated Program Files directory, and registers an automatic service under its own [virtual service account](https://learn.microsoft.com/en-us/windows/win32/services/service-user-accounts). The test service uses 127.0.0.1 port 3198, a dedicated ProgramData root and disposable SQLite. The separate SQLCipher workflow places encrypted test storage in a sibling service-only directory and the synthetic binding in the protected application directory. This leaves the host token directory empty for initial startup. Its machine-scope DPAPI random local access token relies on the restricted directory ACL. Node receives a digest. No token or cloud credential is given to the renderer. Closing the parent pipe requests shutdown. Unexpected child exit ends the host for bounded SCM restart. Port ownership and exclusive SQLite locking prevent competing writers. Health and storage readiness are separate from authorization.

Release requires a single signed installer containing a verified Node ABI, SQLCipher provider and all native dependencies. Current electron-builder packaging includes the desktop and icon only. Never bundle the CI build. Elevate only the fixed signed installer helper after authorization. Do not elevate Electron. Authenticate the service endpoint and desktop caller before delivering a local capability. There is no customer bootstrap channel yet. Require service-only ACLs and verify the binary publisher, payload manifest and effective path before privilege changes. Stop and verify the writer before upgrades. Require a verified independent backup, preserve service identity and test rollback. Repair must recheck binding and preserve data. Remove service registration and program binaries on authorized uninstall. Retain ProgramData, keys, backups and recovery information. No code-signing purchase or trust bypass is authorized.

## Storage decision and open release tests

| Option                                                                                                                                                      | Protection and operations                                                                                                                                                                                                                          | Recovery and limitations                                                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [SQLCipher Community](https://www.zetetic.net/sqlcipher/community/)                                                                                         | Approved target. Build the native driver against a pinned Community source with required attribution, compatible crypto provider and matching Node ABI. Validate Drizzle and [encrypted pages and WAL](https://www.zetetic.net/sqlcipher/design/). | Restore requires an independently recoverable key. Verify wrong-key failure, WAL crash recovery, temp handling, snapshots, performance and upgrade compatibility. |
| [BitLocker](https://learn.microsoft.com/en-us/windows/security/operating-system-security/data-protection/bitlocker/) or supported Windows device encryption | Useful volume protection when supported and already licensed. Retains the current driver. Unattended boot depends on unlock policy.                                                                                                                | Escrow a separate recovery key. Authorized processes on an unlocked volume can read files. Exported copies require independent encryption.                        |
| [Windows EFS](https://learn.microsoft.com/en-us/windows/win32/fileio/file-encryption)                                                                       | NTFS file protection depends on identity, filesystem and edition. Service certificates and profile loading complicate unattended operation.                                                                                                        | Recovery requires exported private keys or configured recovery agents. Copies and temporary locations need review.                                                |

The repository's ordinary better-sqlite3 build cannot be made safe by sending a key pragma. Require positive provider and format verification, rejection of plaintext opens, encrypted or memory-only temporary data, authenticated encrypted attachments and independent encrypted backup copies. Test cold KDF and steady state transaction latency on supported machines. Protect per-store keys under the service identity. Exercise reconstruction on another machine without relying on the old profile or key before accepting customer storage. See [mandatory protection](DATA_PROTECTION.md). Malware running as a trusted principal, administrators, privileged rollback and all-copy destruction remain risks.

For client Windows evaluate [Security Center health](https://learn.microsoft.com/en-us/windows/win32/api/wscapi/nf-wscapi-wscgetsecurityproviderhealth) for registered antivirus and firewall providers. Check provider availability and distinguish missing telemetry from disabled protection. Use Defender-specific status only where applicable. Surface stale or disabled protection as a warning. Security monitoring is deferred. Never disable protection or add broad exclusions.

## Enrollment and readiness

The Worker route POST /api/v1/devices/service is disabled unless SERVER_ENROLLMENT_ENABLED is exactly true. Keep it and REQUIRE_MAIN_SERVER_READY off on staging. Migration 0008 is additive and tested on disposable databases only. No staging migration, credential, signing key or registration transition is authorized.

A trusted provisioning channel must first reserve one expiring high-entropy enrollment hash for the registered server. Tests insert the reservation in disposable PostgreSQL. No public reservation API exists. A separate service secret must be securely persisted before exchange. The enrollment request presents the bootstrap secret via Service authentication and sends only the domain-separated credential digest. Redemption consumes the reservation atomically. After an interrupted response try refresh with the saved service identity before requesting repair. Never send a desktop credential as service authorization.

The service refresh adapter independently verifies signed grants using the existing authority. Confirmed denials invalidate durable state. Transient failures cannot extend expiry. The adapter retries and renews while running. Offline access needs a valid local server entitlement. The isolated workflow exercises machine credential delivery, protected grant caching and refresh. Online-only service authorization and customer delivery remain blocked. Never turn absence of a grant into offline access.

The service completion adapter requires a positive installation probe, current authorization and database integrity. A real probe must attest verified encrypted storage, matching identity, current migrations, running service and authenticated local readiness. The API rechecks live authority, tenant, branch, installation, license and subscription under locks. It records one completion per registration and database and accepts the identical retry. The service credential is a trust boundary. The Worker cannot independently inspect Windows or prove encryption. A compromised local administrator can falsify software-only evidence. Provision a credential only through the approved trusted installer. No customer completion is currently sent.

Before enabling either flag require a clean installation and recovery drill, trusted bootstrap and release signing, verified cloud reconstruction, signed license rotation and an approved transition for existing registrations. Existing valid desktops continue to work. LAN pairing is isolated to the controlled service. Customer listeners remain disabled.

## Reproducible verification

From the repository root in PowerShell with Node 24 and pnpm 11 installed, use disposable test accounts only.

```powershell
pnpm install --frozen-lockfile
$env:SAREE_TEST_DATABASE_URL = ''
pnpm --filter @saree/local-server test
pnpm --filter @saree/cloud-api exec vitest run tests/devices.test.ts
pnpm --filter @saree/desktop test
pnpm --filter @saree/desktop e2e
pnpm --filter @saree/local-server exec tsup --config tsup.service.ts
```

The desktop E2E uses a temporary Windows profile, local test API and disposable signing key. Verify interruption, resume, encrypted state, restrictions, reactivation and the setup reference. Unit tests simulate successful privileged steps. The test bundle alone never installs anything. For actual service verification inspect the Foundation workflow on a main push in a disposable GitHub-hosted Windows runner. The isolated check refuses existing names and folders, verifies identity, port, unauthorized access, duplicate starts, child termination, restart, database preservation and removal. No manual service install on a customer computer. A reboot and a signed customer installer require separate qualification.

## Phase 2.5.2A

Encrypted service verification uses a separate isolated build. The customer setup checkpoint stops before database creation until synchronization and fresh-key reconstruction are verified. Preserve the registration and retry only with a qualified installer. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Controlled development

Phase 2.5.2B and 2.5.2C exercise only a disposable Windows installation. The ordinary Electron build and local dev commands have no privileged adapter. An installed customer must never be told to run the workflow, manage a database or type an encryption key.

1. The disposable cloud test migrates PGlite through 0008 and issues a genuine activation code using an audited platform session. The desktop main-process activation controller redeems it and fetches the server workspace. Its isolated profile uses a temporary encrypted test store. The normal Electron build retains safeStorage. Setup requires a current signed grant, an offline-entitled local branch and matching server ownership.
2. The trusted test installer reserves a short-lived bootstrap digest for that device. The raw value travels through inherited stdin to the installer. The installer creates the automatic virtual-account service, prepares restricted storage and writes a machine DPAPI envelope with ACLs limited to SYSTEM and the service. A separate protected manifest pins the test endpoint and grant keys. The desktop registration credential cannot report readiness.
3. The service provisions SQLCipher and reopens the original store on retry. The database anchor in the separate service directory prevents creating an empty replacement for a previously initialized store. The service seals its random credential and stable completion ID before the first exchange. A new service checks refresh first in case a previous exchange already committed. Database ID, grant and completion state are bound together. A confirmed denial invalidates offline authority. A transient failure cannot authorize a fresh installation.
4. Only after integrity, local listener, scope and signed authorization checks does the service report completion. Identical retries reuse both IDs. The desktop checks the registered server stage and storage health before saving the final checkpoint and checking owner status. Authentication remains outside this phase.
5. A missing or mismatched master, anchor, database, credential or registration requires review. Preserve the directories and profile. Do not clear files, reset a registration or treat an empty database as recovery. Future authorized reconstruction must use synchronized Neon records and a fresh key. Unsynchronized changes cannot be reconstructed from Neon alone. See [recovery](DATA_PROTECTION.md#recovery).

### Repeat the controlled exercise

1. On GitHub open Actions, SQLCipher qualification, Run workflow, select main and run. Use only the GitHub-hosted disposable runner. No secrets or dashboard changes are needed.
2. Check that source and cipher pass. In the encrypted service step verify that the device test passes. It exercises dropped enrollment and completion responses, desktop checkpoint resumption, startup with the previous profile, duplicate server protection, offline child-process recovery and online service restart. The companion Foundation workflow covers the ordinary desktop UI and negative enrollment cases.
3. Verify staging still rejects service requests. Leave SERVER_ENROLLMENT_ENABLED and REQUIRE_MAIN_SERVER_READY disabled. Never set the workflow-only SIGMA_SETUP_CI or SIGMA_CIPHER_CI in a product environment.
4. Run pnpm --filter @saree/desktop test and pnpm --filter @saree/local-server test from the workspace root for nonprivileged regressions. These commands cannot install a Windows service.

### Reboot acceptance still required

SCM automatic start, crash recovery and stop/start verify process lifecycle. A complete Windows boot needs a separately approved disposable environment that preserves its OS disk while an independent test controller survives the reboot. Retain the same isolated cloud fixture, registration, service SID, vault, signed grant and database witness. Restart Windows, confirm automatic startup without interactive sign-in, verify the original database and single cloud enrollment, and repeat disconnected within the grant lifetime. Confirm denial after grant expiry. Do not run this test on a customer or developer PC.

## Phase 2.5.5

Controlled replacement setup reports recovery counts, errors and verified source time. Interrupted runs resume using the same installation. Stale grants and missing checkpoints prevent cutover. See [cloud restoration](CLOUD_RESTORATION.md).

## Isolated laptop exception

For Phase 2.6.1B use the [LOCAL development lab](LOCAL_LAB.md) with a fresh branch and lab-issued code. This is a separate build with a managed user process. It does not provision the normal desktop, install SCM, open firewall ports or qualify customer recovery. The earlier CI-only restriction on the Windows service still applies.
