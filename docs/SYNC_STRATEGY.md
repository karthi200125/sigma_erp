# Cloud synchronization

Phase 2.5.4 is a controlled foundation. The installed customer service, live migrations and staging switches remain locked. This journal is neither a backup nor a complete reconstruction source. No owner sign-in or textile modules are installed.

## Permanent feature policy

Use the existing plan catalogue and subscription snapshot, not draft plan edits. Keep planned modules unavailable. New optional modules must register stable keys, validation and operation permissions before exposure. Evaluate the shared availability function on trusted inputs in this order.

1. Platform availability, including deployment, active tenant, branch and registration. Never offer a switch for authentication, signed authorization, encryption, isolation, auditing or accounting and inventory integrity.
2. Contract entitlement. Sync requires offline access on a trial, active or paid grace subscription. Only a completed LOCAL Main Server can exchange data. This adds no commercial entitlement.
3. Super Admin company restrictions can disable all sync or just files. No override can bypass steps 1 or 2.
4. Company defaults enable automatic transactions and background files when FILES is bound. Only explicit owner delegation allows changing these preferences. configureOwner takes a verified portal principal, checks active owner membership and the company and branch under lock, checks delegation, compares revisions and audits. There is no public owner endpoint.
5. Check role, branch, device and operation permissions before committing a user action or returning a projection. Service authentication conveys no employee permission. The internal manual entry point is for trusted authorized callers only.
6. Personal preferences may further limit presentation. They cannot grant access. Re-evaluate at each command and exchange. A screen is never a security boundary.

## Protocol and ownership

Use POST /api/v1/sync over authenticated HTTPS with the existing Service credential. Both SERVER_ENROLLMENT_ENABLED and SYNC_ENABLED must equal true. Both are confined to disposable tests. Locked deployments return 403 before a sync table lookup. No new secret. Recheck the active authoritative device, installation, license, tenant, local branch, completed database binding and entitlement under the existing company and branch locks. A different database requires review even after replacement.

The SQLCipher service uses one background flight. A commit schedules work after 150 ms. A poll approximately every 30 seconds checks settings, status and remote requests even when automatic transfer is paused. Errors persist across service restarts with jittered exponential backoff up to roughly five minutes. Conflict and invalid messages hold the checkpoint and retry after a minute. Immediate reconnection cannot be promised. A local transaction never awaits network I/O.

- Commit authorized local changes and a v1 event atomically via commitEvent. Register an explicit cloud adapter per supported event type. Validate strict scalar fields, canonical decimal strings and derive a stable aggregate stream key shared across related operations. No default adapter accepts business payloads. Unknown/invalid events stop progress.
- Push contiguous batches up to 64 and a bounded byte budget. The cloud appends canonical events with unique sequence, event, transaction, idempotency and stream revision constraints in the same PostgreSQL transaction as the head. Repeated delivery verifies identical content. Gaps, changed duplicates and stale revisions fail closed. Preserve evidence for manual review. No automatic merge, discard, destructive retry or remote branch write.
- Use publishProjection inside the authorized cloud transaction only for allowlisted cloud-owned fields. Supply a strict validator and a per-key consecutive revision. On drain, pull up to 16 scoped projections per response. Each authorized synchronous consumer must validate payloads again. Apply the page and inbox checkpoint together under the local authority and notify LAN readers after commit. Unknown consumers or divergent scope, sequence or revision stop the page. The policy snapshot has an independent revision so changes can arrive during a pause.
- queueAttachment seals up to 256 KiB per item with the existing attachment key derivation and identity inside the same local transaction. Retain the original encrypted local file and record its digest and identity in the module. Retry whole ciphertext objects independently by scoped SHA-256 key. R2 conditional creation and checksum verification make lost responses safe. No public bucket, plaintext fallback, restoration, multipart transfers or retention policy. A file error leaves the queue intact.
- Automatic off preserves pending rows. An authenticated remote request survives disconnection and repeated clicks coalesce. Only a matching completed drain clears it. Counts, last successful completion and error categories are reports, never presence guarantees. Super Admin has no journal or file browser.

## Disposable verification

From the repository root with the locked dependencies installed, run these checks.

```powershell
Remove-Item Env:SAREE_TEST_DATABASE_URL -ErrorAction SilentlyContinue
pnpm --filter @saree/cloud-api exec vitest run tests/devices.test.ts --maxWorkers=1
pnpm --filter @saree/local-server exec vitest run src/foundation.test.ts --maxWorkers=1 --reporter=verbose
```

The first command clears only a process override so the API suite uses in-memory PGlite. The local fixture uses a temporary database, private keys and simulated transport. The SQLCipher workflow repeats the queue exercise on encrypted storage and verifies a real Windows service against a pinned loopback API. Test records and fake storage adapters are fixture-only. Never point these tests at staging.

For an approved disposable stack with migrations, enrollment and sync enabled, sign in as Super Admin. Open Companies, choose the test company and select Features & Sync. Verify the last report and server readiness. Turn off automatic transactions, give a reason, confirm and complete fresh MFA. Request sync, verify pending while offline and reconnect the test server. Confirm the next successful drain clears the request. Disable company sync and verify requests become unavailable. Restore the setting and confirm the checkpoint continues. On locked staging only the disabled state should appear. The reusable desktop panel is deferred from the shell until authenticated workspace integration.

Before rollout qualify live Neon transactions, R2, quotas, retention, schema upgrades for bound databases, release provisioning and reconstruction. No historical backfill or branch authority transfer is implied.

## Identity projection

Cloud owns global accounts, verification, login identifiers, credentials, sessions and platform grants. Never replicate password verifiers, token digests, session rows or platform privileges. SQLite users contain only ID, display name, image reference, status and audit times. Replicate only authorized company and branch slices, required users, memberships, roles, grants and the tenant permission catalog. Preserve cloud IDs. Never seed independent replicas of a live company.

Local storage includes migration history, branch files, service authority state and pending events. See [offline licensing](OFFLINE_LICENSING.md).

## Planned offline authentication and licensing

The Node service has a local session verifier interface and a fail-closed branch grant check. There is no installed credential verifier or offline login endpoint. During authenticated enrollment provision only assigned users, signed branch grants and separately derived device-bound offline verifiers over a protected channel. Seal local material to the service account and device. Never copy cloud sessions, bearer tokens or the entire password database. Issue independent local sessions only after checking the enrolled workspace and signed license validity. Apply versioned role changes and revocations on reconnect, expire stale grants and invalidate affected sessions. Apply the approved signed validity window and require online verification after expiry.

## Multi-branch operations

The [ownership and offline requirements](MULTI_BRANCH_ACCESS.md#ownership-and-offline-behavior) apply even when the desktop is connected to a different branch. Keep one writer per branch. Replicate only permitted slices, display per-branch freshness and incomplete totals, and validate both device restrictions and user grants before serving cached data. Remote queueing and partial transaction recovery remain open decisions.

## Phase 2.5.5

Controlled recovery captures completed journal and feed prefixes. New recoverable uploads use separate Worker encryption. A verified replacement carries the existing checkpoint and idempotency history forward. No production recovery is enabled. See [cloud restoration](CLOUD_RESTORATION.md).
