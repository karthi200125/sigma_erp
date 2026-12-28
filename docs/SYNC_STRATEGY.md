# Sync proposal

No sync engine or network protocol exists yet. Each branch needs one active writer authority. A local branch should continue committing to its service without internet. A cloud-only branch needs cloud connectivity. Cloud clients must not silently overwrite local-authority data. Remote command policy and authority transfer are open.

1. Commit the domain change and an outbox record atomically. Include tenant, branch, event ID, sequence, expected revision and payload version.
2. Deliver ordered batches with bounded retry and jitter. Authenticate the peer, validate scope and reject unsupported envelopes.
3. Deduplicate by scoped event ID in a durable inbox in the same transaction as applying the event. Acknowledge committed contiguous progress only. Replays after lost acknowledgements must be harmless.
4. Pause divergent revisions for review. Define conflict rules per future module. Avoid silent last-write-wins. Transfer attachments separately with integrity checks.
5. Test disconnects, duplicate deliveries, sequence gaps, crashes and restores before rollout. Define retention, deletion markers and full resnapshot behavior first.

## Identity projection

Cloud owns global accounts, verification, login identifiers, credentials, sessions and platform grants. Never replicate password verifiers, token digests, session rows or platform privileges. SQLite users contain only ID, display name, image reference, status and audit times. Replicate only authorized company and branch slices, required users, memberships, roles, grants and the tenant permission catalog. Preserve cloud IDs. Never seed independent replicas of a live company.

Local storage includes migration history, branch files, service authority state and pending events. See [offline licensing](OFFLINE_LICENSING.md).

## Planned offline authentication and licensing

The Node service has a local session verifier interface and a fail-closed branch grant check. There is no installed credential verifier or offline login endpoint. During authenticated enrollment provision only assigned users, signed branch grants and separately derived device-bound offline verifiers over a protected channel. Seal local material to the service account and device. Never copy cloud sessions, bearer tokens or the entire password database. Issue independent local sessions only after checking the enrolled workspace and signed license validity. Apply versioned role changes and revocations on reconnect, expire stale grants and invalidate affected sessions. Apply the approved signed validity window and require online verification after expiry.

## Multi-branch operations

The [ownership and offline requirements](MULTI_BRANCH_ACCESS.md#ownership-and-offline-behavior) apply even when the desktop is connected to a different branch. Keep one writer per branch. Replicate only permitted slices, display per-branch freshness and incomplete totals, and validate both device restrictions and user grants before serving cached data. Remote queueing and partial transaction recovery remain open decisions.

## Phase 2.5.1

The scoped v1 outbox now commits with synchronous local changes under one immediate SQLite transaction. Durable sequence, transaction/event IDs, idempotency keys, expected revision and retry/ack metadata support future delivery. Reject conflicting retries. Keep pending rows through restarts and denials. Snapshots derive their checkpoint from the copy. Follow [mandatory replication and recovery requirements](DATA_PROTECTION.md) before implementing transport.
