# Engineering and reliability standard

Phase 2.6.0 establishes reusable contracts. Apply [the feature checklist](../AGENTS.md) to every change. [Decisions](DECISIONS.md) owns business rules. [Security](SECURITY.md) and [data protection](DATA_PROTECTION.md) own access and retention requirements.

## Implement now

### Write and recovery protocol

1. Parse an allowlisted command and bound its size. Infer the actor from verified credentials. Recheck tenant, authoritative branch, device, effective permissions, MFA, subscription and record state on the backend. A selected branch, search hit, cached session or signed device grant alone cannot authorize a user.
2. Use the existing domain service. Lock in consistent order, check invariants, enforce database constraints and commit changes with required audit and durable outbox entries. Return success only after commit. A local commit and a cloud acknowledgement are separate facts. Never silently fall back to a second database.
3. For retryable writes scope a durable operation ID to principal, company, branch and operation. Bind it to canonical validated input. Return the prior authorized outcome on identical replay, reject changed payloads and race-test the constraint. Do not replay credentials or store secrets in deduplication records. Commands without durable replay protection require reconciliation after an uncertain response.
4. On interruption resume from verified checkpoints. Test before commit, after commit before reply and mid-transfer. Keep prior usable state until verified cutover. Never discard a pending queue or create an empty replacement to clear an error.

### Viewing and editing

Active admin lists and routed detail views use bounded foreground refresh (typically 30 seconds) plus targeted invalidation. This gives eventual updates across browsers. For core editors retain the original React Hook Form values and version while editing. Guard navigation and close, preserve inputs on failure and compare against the latest authorized record in another tab. Reapply reviewed fields there. No generic overwrite or automatic merge. Drafts are memory-only. Browser termination and security logout can discard them.

Company, branch, membership, platform profile and general settings commands compare PostgreSQL row versions within the write transaction. Membership checks include the user row. Absent settings use a conditional insert. Treat xmin as a short-lived opaque equality check within one database. It can wrap or change after restoration. Discard cached forms across database replacement and use durable revisions for long-lived work. Tokens confer no permission. Retain plan generations, subscription and sync revisions, existing payment protections and independent status checks. New clients and handlers must roll out together. Reload an older client before editing.

Only merge independent fields with an approved domain-specific rule and a fresh transactional check. Reject archived, missing and unauthorized targets. For stock, approvals, accounting and payments recheck balances, quantities, exact amounts, constraints and posting state under transaction locks. A successful form comparison alone never permits posting.

### Errors

Use api-contracts/reliability problem and presentProblem across clients. Its code, severity, retry advice, data impact, action and optional UUID reference are safe for display. Use the existing Worker stage, reason and incident diagnostic path for support. Never send exception text, SQL, stacks, tokens, file names, customer fields or raw request data to a UI or telemetry sink.

| Outcome   | Example                   | Recovery                                                                                                     |
| --------- | ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| unchanged | Read failed               | Label stale content when safe. Retry transient reads with bounded backoff.                                   |
| rejected  | Edit conflict             | Keep the draft. Check permissions, limits and current values before resubmission.                            |
| unknown   | Write response lost       | Inspect the authoritative record and audit history first. Only retry automatically with durable idempotency. |
| pending   | File transfer interrupted | Preserve the queue. Resume from the acknowledged checkpoint.                                                 |

A retry hint does not grant permission. Respect throttling, lockouts and network state. Show a support reference when available. Never automatically repeat a denied action.

### Cache and change delivery

- Reuse TanStack Query with one private client per admin session. Include all filters, sorting and pagination in keys. Use scopedKey for future workspace queries with company, authorized branch, user, device and grant revision. Encode the effective authorized branch set for aggregate views. Never reuse a broader result for a narrower permission set.
- Deduplicate simultaneous reads by key. Default record freshness is 15 seconds, monitoring 30 seconds and reference data 60 seconds. Authorization freshness is zero. Apply specific exceptions deliberately. Use affected resource groups after writes. Avoid background polling on hidden screens and full-table downloads. Use indexes, cursor pages and delta checkpoints. Cache derived totals only by input revision.
- Clear private caches and cancel outstanding reads on logout or identity changes. On known grant change, revocation or denial immediately restrict access, disconnect and remove inaccessible projections before reopening. Never erase authoritative business records or unsent transactions as cache cleanup. Revalidate security, stock and financial decisions at the authority.
- Keep desktop operational reads on the designated LAN Main Server. SQLCipher and sync checkpoints own durable local state. Future mobile caches require encrypted storage, protected keys, per-scope expiry, bounded eviction, offline eligibility and visible last-sync status. Cache authorized document and image derivatives by scope, content version and size with byte budgets, integrity checks and revocation cleanup. Never cache signed URLs as access rights.
- Reuse one authenticated LAN link per active pairing. Batch post-commit hints, suppress duplicates, stop timers and subscriptions on disconnect, and retry with jitter and a 30 second cap. Verify current state on reconnect and reconcile gaps or regressions against durable checkpoints. The existing revision hint covers outbox/recovered progress, inbound projections and policy revision. It is a refresh signal only. Future liveHint topics should invalidate only affected visible queries. Never send business rows or rely on a socket for durable delivery.
- Future cloud push may use [Cloudflare Durable Objects with WebSocket Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/). Qualify isolation, wake-up authorization, fan-out, limits, reconnect storms and cost first. LAN must remain independent.

## Implement alongside individual features

### Knowledge

Follow [the feature guide](FEATURES.md). Register versioned metadata, bilingual aliases, routes, permission-filtered actions, help, errors and walkthrough steps in api-contracts/knowledge. Use stable IDs and explicit migrations for incompatible versions. The deterministic matcher normalizes Unicode and supports short edit distances. Apply availability and permission checks to both features and actions before presentation. Reauthorize at execution including fresh MFA.

Map future English and Tamil phrases to allowlisted typed intents. Resolve ambiguity before acting. Pass authenticated scope and validated arguments to authorized domain reads through resolveQuery. Use bounded result pages. Forecasts and production suggestions require approved deterministic formulas, actual scoped inputs, timestamps and an explanation. Never accept executable SQL, train on customer data or provide canned business answers.

### Monitoring

System Health measures the browser round trip to the health endpoint. It cannot certify database access, sign-in or overall uptime. Use existing audit, device last-seen, sync and recovery records for investigation. Keep offline status labelled last reported with UTC time. No background provider collection or alert delivery is enabled.

Use api-contracts/monitoring v1 for numeric observations. Only authorized scope IDs and allowlisted fields may cross the boundary. Track queue depth and age, conflicts, restoration progress and failures, server/device connectivity, LAN and socket latency, API error counts and duration, cache hits and avoided requests, storage, database use and integration availability. Distinguish providers (Workers, Durable Objects, Neon, R2 and future integrations), measured samples, estimates and unavailable values. Missing evidence is null. Expenses require currency and integer minor units. Never mix currencies.

Provider limits are platform-wide. Subscription limits are tenant-scoped. Report used, limit, remaining and reset timestamp where known. Unknown and unlimited require separate source evidence. For each approved scoped threshold configure metric, unit, severity and evaluation window. Evaluate only comparable observations. Group repeat alerts by rule, scope, service, metric and reset period. Update occurrence count and last seen. An authorized acknowledgement records actor, UTC time and reason without clearing the condition. Resolve after confirmed recovery or reviewed closure, preserve history and reopen on recurrence. Missing samples cannot resolve alerts. Persistence, delivery and provider adapters belong to future operations work.

## Before production

### Performance qualification goals

These are proposed engineering budgets, with no benchmark or SLA claim. Measure p50, p95 and p99, concurrency, throughput, failures, memory, CPU, bytes and query counts on documented reference hardware. Compare equivalent builds, datasets, network and cache states. Investigate budget misses or repeatable regressions above 10 percent before release.

| Scenario                                                 | Goal at p95     |
| -------------------------------------------------------- | --------------- |
| Cold desktop start to usable shell                       | 5 s             |
| Indexed local search / first page                        | 150 ms / 500 ms |
| Normal Main Server transaction through commit            | 300 ms          |
| LAN commit to refreshed peer                             | 500 ms          |
| Warm cloud API read / ordinary write                     | 500 ms / 1 s    |
| Sync of 100 small events to acknowledgement at 50 ms RTT | 5 s             |
| Restore 1 GiB at 100 Mbps through integrity check        | 10 min          |
| Large report first page / 100,000-row export             | 2 s / 60 s      |
| Universal feature match / scoped first result page       | 100 ms / 500 ms |

Use disposable fixtures at 800, 2,500 and 5,000 looms with 10, 50 and 100 simultaneous users across branches. Model shift starts, skewed hot records, concurrent posting, large histories, reports during writes, offline backlog, partial files, power loss and reconnect bursts. Warm up, repeat steady and burst runs and record sample counts. Check invariants, totals, audit continuity, queue drain and resource ceilings after each run. Separate real hardware from simulations.

Require unit validation and calculations, transactional integration and negative tenant tests, browser or desktop workflows, simultaneous stale writers, duplicate requests, malformed inputs, permission loss, dropped acknowledgements, offline expiry, interruption recovery and performance baselines where applicable. Record skipped coverage explicitly. Keep prior production gates including signed installation, secure storage and key handling, physical LAN and reboot tests, real provider and disaster recovery qualification.
