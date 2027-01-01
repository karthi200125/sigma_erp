# LOCAL Main Server on a development laptop

Phase 2.6.1B. Use only synthetic companies on a trusted, private Windows developer account. The lab has its own local Super Admin, activation records and Windows user keys. Your existing staging registration, codes, MFA and subscriptions remain separate. Leave a previously stuck installation untouched. This command cannot provision it. A new lab code is required.

## First launch

Use Windows x64, a fixed local disk, Windows PowerShell 5.1, Git for Windows with access to this repository and its Actions artifacts, Node **24.14.0 x64** (ABI 137), pnpm 11.22.0 and the [x64 Visual C++ runtime](https://aka.ms/vs/17/release/vc_redist.x64.exe). Use a normal user terminal. Only missing system prerequisites may need administrator installation. Keep the Windows profile private. Allow space for the workspace, Node modules and one PostgreSQL data directory per test profile.

```powershell
Set-Location E:\saree_erp
node -v
pnpm -v
# Only if pnpm is missing or the wrong version
# npm install --global pnpm@11.22.0
pnpm install --frozen-lockfile
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' }
.\scripts\local-lab.ps1 -Name mill -Build
```

The first preparation uses the Git credential helper for this repository to read a successful main SQLCipher qualification artifact from GitHub Actions. It verifies commit ancestry, native build inputs and archive SHA-256, keeps notices, checks the binary hash and runs the keyed-open probe. The local cache is `.turbo\sqlcipher\native`. Use a trusted checkout. If no eligible artifact remains, rerun the latest matching successful main push run of SQLCipher qualification in GitHub Actions and wait for it to finish. No SQLCipher purchase, manual DLL installation, hosted migration, router changes, service installation or firewall changes. After updates repeat with `-Build`.

For a new profile choose two distinct, new values in a password manager. Enter a lab password (16 to 1024 characters) and a separate lab enrollment key (32 to 256 characters) at the hidden prompts. Never use real credentials. Wait for **Disposable Super Admin** in the terminal and the activation form. First database initialization can take several minutes. Keep the terminal open.

## Register a fresh LOCAL branch

1. Use a separate browser profile for this lab. Open the exact printed `http://localhost:<port>` URL. Localhost cookies can be shared across ports. Use separate browser profiles for concurrent labs. Sign in as `admin@example.test` with the new password. Enter the enrollment key when prompted, enroll a dedicated authenticator entry, verify the six-digit code and store the recovery codes privately.
2. Under **Plans & Features** create and publish a test plan. For example use INR, monthly 10, annual 100, trial 14 days, 2 branches, 3 employees, 2 devices and 100 MB. Enable the offline entitlement. Confirm changes and complete MFA when prompted.
3. In **Companies** create a unique test company with a new test owner email, an active LOCAL head office and that published plan. Choose Trial and leave Start trial now unchecked. Keep the owner invitation private. Copy the link or token when shown. A separate invitation is needed if expired. No email delivery is configured.
4. In **Licenses & Devices** choose that company and branch. Select **Generate code**. Check the proposed type is Main Server. If it says Desktop, check for an existing server. Provide the reason, confirmation and fresh MFA. Use the one-time code within one hour.
5. In the lab desktop choose **Activate Software** with this code. Check the company, branch, LOCAL deployment and server role. Select **Continue Setup**. The server verifies each step and reports readiness. Only a fresh branch is eligible. Previous server history requires recovery review.
6. Continue to the account screen if prompted. Verify the private invitation and choose a new owner password. Confirm **Owner login** appears. An existing enrolled owner goes to the login entry. Stop there. Owner authentication is a later phase.

## Verify, resume or separate tests

In another PowerShell window use the following commands while the app is open.

```powershell
Set-Location E:\saree_erp
.\scripts\local-lab.ps1 -Name mill -Action logs
$lab = Join-Path $env:LOCALAPPDATA 'SigmaERP-Lab\mill'
Get-Item -LiteralPath (Join-Path $lab 'encrypted\branch.sqlite') | Select-Object Name,Length
$line = Get-Content -LiteralPath (Join-Path $lab 'setup.log') |
  Where-Object { $_ -match ' READY | Disposable profile | Stopped| Authorization withdrawn' } |
  Select-Object -Last 1
if ($line -match ' READY (http://127\.0\.0\.1:[0-9]+/api/v1/ready)$') {
  Invoke-RestMethod -Uri $Matches[1]
}
```

Look for **SQLCipher verified. Integrity and migrations OK**, then **READY**. The native provider requires a keyed open, SQLCipher 4.22.0 Community, AES-256-CBC, HMAC, memory temp storage and the pinned OpenSSL provider. The public readiness response only shows storage availability. READY in the current run also requires the authenticated authority check and the cloud setup record. Confirm Ready for the exact Main Server in the lab portal. Do not share credentials, protected files or the database.

Close the desktop window normally and wait for **Stopped**. The parent stops the local listener and renewal timers and closes both stores. Ctrl+C in the owning terminal is a fallback and can interrupt setup. Never stop all Node or Electron processes. To restart or switch profiles, run one command at a time.

```powershell
Set-Location E:\saree_erp
# Daily start, creates only if missing
.\scripts\local-lab.ps1 -Name mill
# Resume only, refuses a missing profile
.\scripts\local-lab.ps1 -Name mill -Action resume
# New isolated admin, test company and desktop
.\scripts\local-lab.ps1 -Name loom
# Independent automated test with a generated disposable name
.\scripts\local-lab.ps1 -Action verify
# Only after closing loom, type ARCHIVE-loom to confirm
.\scripts\local-lab.ps1 -Name loom -Action reset
```

Reset verifies the current Windows user's DPAPI marker and profile name, takes the exclusive launcher lock and renames the entire selected lab to a unique archive in the same directory. No files are deleted. Next start creates a separate lab. This is for disposable tests only. A reset does not revoke or decommission a hosted installation. Verification profiles remain local for inspection. Archive only the exact test name printed by the launcher.

## Configuration and safety

No user-edited environment file or external service is needed. The lab uses only the following local configuration.

| Location                                                  | Values and purpose                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `%LOCALAPPDATA%\SigmaERP-Lab\<name>\lab.dpapi`            | Current-user DPAPI protects the per-lab Ed25519 signing material, MFA key, enrollment key and stable loopback port. Never copy between accounts.                                                                                                          |
| Same profile, `cloud\`                                    | Persistent disposable PGlite with the repository Drizzle PostgreSQL migrations through 0011, admin identity, hashed password and full registration history. This development copy is not SQLCipher encrypted. Never enter customer information.           |
| Same profile, `desktop\`, `encrypted\`, `database.anchor` | Separate Electron safe storage, SQLCipher database, DPAPI master, sealed machine identity and binding marker. No plaintext business database fallback.                                                                                                    |
| Hono process memory                                       | ADMIN_ORIGIN, ADMIN_MFA_KEY, ADMIN_ENROLLMENT_KEY, OFFLINE_SIGNING_KEY, SERVER_ENROLLMENT_ENABLED and REQUIRE_MAIN_SERVER_READY are private lab bindings. Both flags are true only here. The normal Node password implementation verifies PBKDF2 locally. |
| Unpackaged lab child only                                 | DESKTOP_API_ORIGIN, DESKTOP_OFFLINE_PUBLIC_KEYS, SIGMA_LAB_PROFILE, SIGMA_LAB_PIPE and SIGMA_LAB_CAPABILITY are injected by the launcher. The pipe and capability change at each start. Do not set these yourself.                                        |

The launcher runs Hono and the managed Main Server in Node. The enrollment bootstrap lasts ten minutes, is hash-reserved for the authorized server and never reaches Electron. Service requests use the actual Hono handlers in process. The internal HTTPS request origin does not resolve over the network. The lab shares the developer Windows identity, not the production virtual service account. Protect the OS account. The desktop receives no machine key or service credential. Local Hono binds loopback on an available port. No LAN or R2 traffic is required. Existing signed license, access and device restrictions apply. Test with an offline-entitled trial, active or paid grace subscription. Known denials stop authority. Disconnected stations cannot learn new denials instantly.

## Resume after a stalled Windows console

An active console selection can stop the original Windows launcher at its first synchronous setup message. The browser may still display the portal and the port can still accept TCP connections. An offline label means the desktop verified a cached grant while the API request failed. An online authorization check is still required before provisioning.

Press Esc in the original terminal to release any selection. Close the desktop normally and wait for Stopped. Keep the same Windows account, profile and registration. Run the following once after updating.

```powershell
Set-Location E:\saree_erp
.\scripts\local-lab.ps1 -Name mill -Action resume -Build
```

Use the same command without -Build on subsequent starts. The launcher checks desktop and shared package inputs and rebuilds the separate lab bundle on changes. Close the old desktop normally before resuming. Ctrl+0 resets zoom, Ctrl+= or keypad Plus increases zoom and Ctrl+Minus decreases it. Appearance also provides buttons. Resume refuses missing profiles. Do not reset, revoke or enter another activation code for a transport interruption. A lost response reuses the protected request and installation identity. A concurrent startup observes the existing request. Authorization failures, recovery requirements and missing files remain restricted.

In another PowerShell window run the logs command above. It reports saved file presence and checks the stored loopback API port directly with a bounded health request. A healthy endpoint alone does not prove readiness. During setup follow setup.log for request outcomes, elapsed milliseconds, online or cached state, the setup reference, each confirmed step and READY. A disconnected pipe or timeout keeps the checkpoint for a verified retry. Logs omit credentials, codes, payloads and company details. Share only the failing step and support reference.

## Troubleshooting

- Driver unavailable or ABI error. Check exact Node version, Git access, archive age, matching driver version and completed workflow. Never load an unreviewed binary or disable hash checks.
- Profile missing, unreadable, in use, damaged cloud or missing anchor material. Verify the profile name and Windows user. Close the existing launcher. Preserve files for review. Do not create an empty database in an existing lab.
- Port in use. The lab keeps its original admin origin to preserve the registration. Retry when available or start a different named lab. Do not kill unrelated services.
- Activation denied. Verify the lab origin, company, branch and type, code age, subscription, active branch, signed offline entitlement and existing authority. A hosted activation code cannot work here.
- Interrupted setup. Restart the same lab. Running or interrupted lab checkpoints resume automatically after a fresh online device and grant check. If a manual retry is offered, choose **Resume Setup** and read the log. Save only the support reference and failing step. For an unused registration see [registration recovery](DESKTOP_ACTIVATION.md#change-registration-on-windows). Never clear a provisioned database to change companies.
- Manual login issue. Use the matching browser profile and local URL, check Windows time, MFA and enrollment key. Never reset a staging account for a lab issue.

## Further qualification

Use [SQLCipher qualification](../.github/workflows/sqlcipher.yml) on GitHub-hosted Windows for real SCM installation only. With explicit authorization for a disposable runner, open Actions, SQLCipher qualification, Run workflow on main. Check the encrypted service account, ACL and restart step and the desktop lab step. The disposable service uses its own automatic startup configuration, service identity, protected roots, restart checks and cleanup. Inspect the job for installation, operation after client disconnect, restart and removal results. A runner restart test does not prove boot after a physical reboot. Do not run windows/verify.ps1 or set hosted-runner flags on a laptop.

The daily lab does not advertise a LAN endpoint. Another standalone lab is a separate authority. For controlled workstation pairing use the existing [Windows qualification harness](../apps/cloud-api/tests/controlled.mjs) and [LAN guide](LAN.md). It uses a separate desktop registration in the same disposable branch, signed device and server keys, TLS, discovery or manual private IP fallback and authenticated notifications. Connecting additional physical PCs requires a reviewed LAN-enabled test host, a trusted shared test API and explicit firewall approval. Never forward a local port. Physical tests and development installer distribution remain deferred.

For sync and restoration keep this daily lab unchanged. Use [isolated sync](SYNC_STRATEGY.md) and [recovery](CLOUD_RESTORATION.md) qualification with disposable storage. Hosted tests require separate approved bindings, migration 0008 for enrollment and 0009 through 0011 for sync, projections and restoration, isolated R2 and a separate recovery file key. See [staging](STAGING.md) and [password service](PASSWORD_SERVICE.md) for DATABASE_URL, admin bindings and PASSWORD_SERVICE_ORIGIN and PASSWORD_SERVICE_KEY on Workers Free. No staging or Render changes are needed or requested for this workflow.

See [desktop sign-in](DESKTOP_AUTH.md) for existing profile resume, session recovery and disposable account checks.
