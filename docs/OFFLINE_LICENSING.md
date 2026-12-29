# Phase 2.4.4 · Signed offline licensing

## Authorization rules

The platform-wide validity is 1–7 whole days, default 7. Change it under **Licenses & Devices → company → Edit offline validity** in Platform preferences. The settings command requires the existing Super Admin role, fresh MFA, confirmation, validation and audit. Changes affect subsequent issuance. The registry reports eligibility and the last verified contact, grant issuance and expiry. A timestamp does not establish current connectivity or receipt of the response.

Only a registered Desktop or Main Server in an active LOCAL branch with offline enabled in its effective subscription snapshot qualifies. Cloud-only branches, mobile, pending subscriptions, blocks, revocations, replacement predecessors, disabled branches, bans and suspensions cannot authorize offline use.

Times are UTC milliseconds. The database clock determines authorization. Expiry is exclusive at the earlier of the policy window or subscription deadline. Trials stop at period end. Ordinary paid periods include configured grace. Cancellation and pending plan changes cap issuance at cutover. Once cutover occurs use the effective agreement including any blocked downgrade. During paid grace display a warning. A disconnected device cannot learn about subsequent changes until it reconnects. Reconnect after offline expiry. Online read-only and authorized export rules after cancellation or expiry still apply. No disconnected access derives from an expired grant.

## Protocol

The existing device-authenticated POST `/api/v1/devices/workspace` accepts the desktop check with `offlineVersion: 1`. Electron sends this option only when public pins are configured. The Worker checks the registration, installation and tenant, rechecks eligibility under the company lock, and returns serverTime and offlineLicense. A null grant clears prior authorization. Existing clients can keep the original response shape. Credentials remain in main. The renderer receives only display fields.

Version 1 signs the exact UTF-8 bytes of `sigma.offline.v1.` followed by the base64 payload, using standard Ed25519. The envelope holds payload and base64 signature. The strict payload binds key ID, license, company, branch, device, installation, deployment mode, kind, subscription ID and status, plan ID and revision, module snapshot, offline flag, issue, period end, authorization end and expiry. It excludes names, contact details, password material, rates and device secrets. Module text never grants user permissions. Validation rejects unexpected formats, untrusted keys and scope mismatches.

Migration `0007_offline_reports.sql` adds one table with the device foreign key and last issuance and expiry. It contains no license contents. Registration history stays intact. A missing table or missing signing configuration leaves online checks available. Apply through the existing migration runner only on an approved database. No bootstrap, password reset or Render change is needed.

## Secure provisioning

Use separate keys for each environment. Run the following once in a protected backend provisioning environment with Node 24, pnpm and Wrangler already authenticated to the correct staging account. This command provisions a Worker secret and triggers a Worker version deployment. Only an authorized operator should run it. Skip it when the key already exists. Do not run with a shell transcript, debug logging or a public build log. Never paste a private key into chat or a frontend environment file.

```powershell
@'
const crypto = require('node:crypto')
const { spawnSync } = require('node:child_process')
const kid = 'staging-01'
const pair = crypto.generateKeyPairSync('ed25519')
const pkcs8 = pair.privateKey.export({format:'der',type:'pkcs8'}).toString('base64')
const publicKey = Buffer.from(pair.publicKey.export({format:'jwk'}).x,'base64url').toString('base64')
const result = spawnSync('pnpm --filter @saree/cloud-api exec wrangler secret put OFFLINE_SIGNING_KEY --config ../../wrangler.jsonc', {
  shell:true, input:JSON.stringify({kid,pkcs8}), stdio:['pipe','ignore','ignore']
})
if (result.status !== 0) throw new Error('Provisioning failed. Check Wrangler account and configuration.')
console.log(JSON.stringify({[kid]: publicKey}))
'@ | node
```

The script sends the signing key only through stdin and prints only the public map. Store the public output in a trusted build configuration. Do not retrieve trust anchors dynamically from the same API that issues grants. A release embeds `DESKTOP_OFFLINE_PUBLIC_KEYS` and `DESKTOP_API_ORIGIN` at build time. Development also accepts these process variables at launch. Without a pin the app remains online-only. No production signing material is included in the repository.

For rotation, generate a new pair inside backend secret management, retain the new private key there, distribute a build pinning both public keys first, then change the Worker secret to the new key ID and private key. Keep prior verification keys for the maximum outstanding grant lifetime. Remove compromised keys via a trusted app update and require online verification. Never reuse a key ID or use the MFA encryption key for signing.

## Desktop verification

From the repository root in Windows PowerShell use the public map from provisioning.

```powershell
$env:DESKTOP_API_ORIGIN = 'https://sigma-erp-staging.skarthikeyan25052001.workers.dev'
$env:DESKTOP_OFFLINE_PUBLIC_KEYS = Read-Host 'Paste the public verification JSON'
pnpm --filter @saree/desktop dev
```

1. Use a dedicated test company, LOCAL branch and eligible plan snapshot. Open an existing test registration, or follow [activation](DESKTOP_ACTIVATION.md). Check online verification and expiry against the device registry.
2. Disconnect internet and restart under the same Windows profile. Verify offline status, remaining validity and preserved setup. A one-day policy exercises the 48-hour warning on a fresh grant. Do not change a shared platform policy for testing.
3. Reconnect and use Retry Connection or await automatic verification. Check that expiry refreshes without enrolling again. Verify blocking only on a disposable device. After online denial disconnect again and confirm no offline fallback. Unblock and retry. Only eligible revocation offers a new code.
4. Use isolated automated tests for clock changes, file restoration, invalid signatures, expired terms and interrupted responses. Never manipulate a real workspace or reset its registration.

## Enforcement and limits

The main process revalidates on startup, resume, observed connectivity changes and approximately every 15 minutes when online. It checks connectivity hints every 15 seconds and retries transient errors with backoff from 30 seconds to 5 minutes. A hint never grants access. Only connection failure or temporary HTTP 500/502/503/504 may use verified offline state. Explicit denial invalidates cached authorization. A 429 does not grant fallback. Successful checks refresh eligibility. A 48-hour warning prompts reconnection. Invalid signatures, expiry, suspicious clock rollback or storage failure require recovery online. No restriction deletes local business data or onboarding progress.

Electron uses Windows DPAPI through safeStorage. Separate encrypted checkpoint and grant files use atomic rename, a matching random revision and a persisted time floor. Updates invalidate the old checkpoint first. A partial write fails closed. The trusted time floor advances using server time, wall time and process monotonic time. Backward shifts over two minutes require reconnection. Smaller shifts cannot lower the floor. A protected active Windows session, the correct time and trusted software distribution remain essential. Software cannot prevent full disk or profile rollback, privileged process modification, same-user malware, machine cloning or every form of clock manipulation. Future improvements include service-owned machine keys, TPM-backed non-exportable identity and stronger trusted time.

The current UI ends at setup pending. No textile operations, employee sign-in, installation service, discovery or synchronization ship here. The future branch service must own its own checkpoints, revocation state, pinned keys and trusted time. Its local authorization helper verifies a SERVER grant independently for each operation, intersects it with local identity, branch and operation permissions and requires matching tenant and branch. Future feature checks must explicitly map approved module IDs. Never accept a renderer assertion of access. A desktop license cannot authorize a branch server, remote writes, All Branches or exports by itself. See [branch ownership](MULTI_BRANCH_ACCESS.md).

## Phase 2.5.1

The [local service adapter](LOCAL_SERVER.md) independently verifies the signed local Main Server grant on access and rechecks expiry at commit. Only trusted service integration can accept online results or persist a denial. There is no renderer-provided time or enrollment. Service provisioning and automatic online refresh remain pending.

## Phase 2.5.2

The server renewal adapter verifies signed responses independently, persists denial and requires a valid grant for local access. The CI service has no customer grant. Customer machine enrollment and renewal are pending. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.2B and 2.5.2C

The isolated Windows workflow requires an offline-entitled local Main Server. It uses the service renewal adapter and signed grant cache under the database-specific service key. A fresh grant is mandatory for first completion. A later connection failure permits only a previously completed, still-authorized offline session. There is no online-only fallback. See the [controlled setup guide](MAIN_SERVER_SETUP.md#controlled-development).
