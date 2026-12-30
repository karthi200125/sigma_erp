# Cloud restoration foundation

Phase 2.5.5 is restricted to isolated development. Customer provisioning and live recovery remain locked. The existing signed license, service enrollment and local branch restrictions still apply. No business module adapter is enabled by default.

## Authority

A service can resume its own previously verified registration with the cached signed grant within its validity. Keep its original SQLCipher store, DPAPI anchor, key and machine vault. Missing or inconsistent evidence requires review. Never erase the root or mint a replacement identity to clear a setup error.

First setup checks for previous Main Servers, cloud data and existing database bindings. Only a new branch without prior evidence can start empty. A revoked registration without an authorized replacement chain cannot bootstrap recovery. For a replacement, use the existing Super Admin device replacement command with fresh MFA, typed confirmation and a reason. The one-time code must be redeemed for the same company, branch and server type. Redemption checks the completed synchronization point, no known backlog, the old binding, the effective plan and company policy. The activation transaction retires the old cloud authority and invalidates competing codes.

The old machine can still work while disconnected within its signed window. The server grant report retains the furthest expiry. Recovery waits for earlier server grants to expire. Preserve and isolate the old machine. Unsent transactions and files cannot be reconstructed. No reconciliation of divergent copies is implemented.

## Verification boundary

Use a different provisioned Windows installation. The existing service creates a new key under DPAPI and opens a separately bound SQLCipher database. There is no in-place replacement or automatic cleanup of old installations. Only health is exposed during construction. The service checks the signed grant throughout the download.

- The Worker seals a completed sync point with counts and an ordered SHA-256 digest of canonical journal entries, cloud projections and file descriptors. Controlled workloads use a bounded page scan when counts advance and check the earlier digest. No historical snapshot files are created.
- POST /api/v1/restore rechecks the current service credential, enrollment, scope, subscription, policy and replacement audit. The source database and destination are pinned. Return up to 16 records or one file. A page can be retried after a lost response. Reject skipped offsets. The feed prefix is fixed and later cloud changes are pulled by normal sync after readiness.
- Apply the journal in sequence, then authorized cloud projections and attachments. Commit replay markers with adapter changes inside each immediate SQLite transaction. The durable local count is the resume cursor. Future adapters must validate strict versions, dependencies, references and operation invariants, stage unresolved references if needed, and check final balances before readiness. Keep them synchronous and free of external effects. Unsupported records fail closed.
- Re-read the encrypted database, validate counts, file tags, checksums and integrity and reserve the restored outbox sequence. The original transaction and idempotency IDs remain available for duplicate detection. Only a verified completion can atomically transfer the cloud checkpoint binding and mark the replacement ready. A restart retries completion without recreating the database. The service is a trusted component. This is not independent remote attestation.
- Recovery reports show recent status, abbreviated device identifiers, source time, last successful restoration and delivery progress. Counts reflect the last report, not live presence. Super Admin cannot download customer payloads. Failed or interrupted attempts preserve the prior installation and staged pages.

## File handling

Only controlled new uploads use the recovery path. Queue immutable attachments with the service-protected attachment key and a stable identity. The service authenticates the sealed local item, sends the content over pinned HTTPS to the trusted Worker, and clears its temporary buffer. The Worker uses a separate disposable 32-byte AES-GCM key, fresh nonce, scoped authenticated data and private conditional R2 creation. Retry verifies an existing object. Restore checks both authentication and the independent plaintext checksum and seals a new local copy in SQLCipher using the replacement service key. The existing 256 KiB item cap applies. The old local key is never sent to the Worker. Legacy ciphertext has no recoverable catalogue or valid recovery point. Do not backfill an empty checkpoint for it.

The test harness alone supplies RESTORE_ENABLED, SYNC_ENABLED and SERVER_ENROLLMENT_ENABLED as true and an ephemeral base64 RECOVERY_FILE_KEY plus an in-memory FILES stand-in. Do not set them on staging. A real deployment would need key custody, rotation, recovery policy, file retention and Worker resource qualification. No bucket, live key, service or paid resource is created.

## Repeatable verification

Use a clean development checkout with Node 24 and the frozen workspace dependencies. From the root in PowerShell run the following.

```powershell
Remove-Item Env:SAREE_TEST_DATABASE_URL -ErrorAction SilentlyContinue
$env:SIGMA_RESTORE_TEST = '1'
pnpm --filter @saree/cloud-api exec vitest run tests/devices.test.ts --maxWorkers=1
Remove-Item Env:SIGMA_RESTORE_TEST
pnpm --filter @saree/local-server exec vitest run src/foundation.test.ts --maxWorkers=1 --reporter=verbose
pnpm --filter @saree/desktop exec vitest run src/main/setup.test.ts
pnpm e2e
```

Leave CI-only variables unset. SIGMA_RESTORE_TEST connects the local disposable SQLite consumer directly to the in-memory API. The process override removal selects in-memory PGlite. The API test exercises competing replacements, waiting, tampered files and subsequent sync. The local fixture interrupts 512 records, reopens the store, verifies duplicate prevention and commits sequence 513. Its ordinary local run uses disposable SQLite. GitHub's SQLCipher job runs the same exercise with encrypted storage, tests a disposable Windows service, and uses the Hono test application to reconstruct into another encrypted store. Look for SIGMA_RESTORE in the job notices. Do not install the service on a personal computer for this test.

On staging open Companies, choose the company and open Features & Sync. Expect disabled status. In a disposable enabled stack use Devices, select the Main Server and choose Replace. Confirm the reason and MFA. A replacement code retires the old server on redemption. Check the local branch in Features & Sync for waiting, progress or completion. Resume interrupted setup on the same replacement. Stop on missing data and preserve both stores. No customer installer or live cutover is authorized.

## Release blockers

Qualify real Neon, R2, network latency and Worker CPU and transaction limits. Large histories need a scalable incremental proof index. Validate signed distribution, replacement hardware, service recovery after reboot, disk capacity, upgrade of older encrypted stores and recovery key operations. Validate actual module relationships, financial and inventory totals as modules arrive. A controlled reconstruction is not a full disaster recovery test. Independent old-key recovery, backup-file restoration, historical snapshots, external SSD backup and reconciliation remain deferred.
