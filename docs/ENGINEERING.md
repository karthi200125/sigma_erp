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

## Integrity checks and resolution

Define each check alongside its owning module. Reuse the authoritative reader, exact arithmetic, audit, [job contract](ARCHITECTURE.md#durable-work-and-notifications) and [monitoring](#monitoring). The checker has read-only access to business data. Keep findings separate from business mutations. A successful check never repairs records.

| Check family     | Compare under a common cutoff                                                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Stock            | Opening plus posted movements against projections by item, unit, branch, lot and location. Compare reservation details with outstanding holds.  |
| Material         | Issued, in transit, returned, received and approved loss or adjustment evidence with matched source lines.                                      |
| Financial        | Debit and credit per posting and basis, source references, opening roll-forward and close totals.                                               |
| Wage             | Original measures, rates, rule version and rounding against a deterministic replay.                                                             |
| Payment          | Reused operation IDs, provider references and possible duplicate settlements. Investigate candidates before labeling them duplicates.           |
| References       | Missing parents, cross-tenant links, orphan allocations, expired approvals and duplicate sequence claims.                                       |
| Sync and restore | Scoped identity, sequence continuity, receipt and outbox coverage, projection checkpoints, attachment digests, record counts and domain totals. |

A run records check ID and version, company, authorized branches, cutoff, source revisions, actor or service, start and finish times, completeness and outcome. Missing data, unsupported rule versions, a stale replica or an interrupted scan produces an incomplete result. Never report a clean balance without complete evidence.

A finding records a stable fingerprint, run ID, severity, incident, restricted affected record references, evidence location and timestamps. Emit only aggregate counts and safe references to monitoring. Keep details behind scoped permissions. Deduplicate repeat observations without losing history. Record acknowledgement, assigned reviewer, investigation, reason, authorized corrective command reference and independent recheck. Close only with evidence and preserve false-positive decisions. Reopen recurrence. A checker never posts an adjustment. Test known discrepancies, clean runs, incomplete branches, changed snapshots, repeat runs, unauthorized access and zero business mutations.

## Upgrade and compatibility gates

1. Inventory current application, local service, database schema, encryption provider, API, LAN, sync event, checkpoint and restoration versions. Maintain a tested compatibility matrix for every supported upgrade path. Check disk headroom for migration copies, journal, attachments and rollback. Verify recoverable independent backups, integrity, keys, tenant identity and queue state before risky changes. Stop when any prerequisite fails.
2. Use reviewed append-only migrations with immutable identifiers and checksums. Serialize writers and record durable steps. Keep PostgreSQL changes backward compatible through expand, bounded resumable backfill, validation, reader cutover and later removal after old writers retire. Verify constraints, tenant links and row counts. Isolate nontransactional steps with explicit recovery checks.
3. Run SQLite and SQLCipher upgrades under the exclusive owning service. Quiesce writes, account for WAL and preserve the source. Verify SQLCipher provider and protected key before opening encrypted storage. Never fall back to plaintext. Use transactional migrations where possible. For file changes verify a separate candidate, foreign keys, integrity, ledger totals and checkpoints before a recoverable switch. On restart inspect the recorded step and actual schema before resuming. Ambiguity enters restricted recovery.
4. Negotiate supported version ranges before operational work. Test older desktop with newer service and the reverse, including offline clients returning after upgrade. Reject unsupported writes, show upgrade instructions and preserve drafts and queued events. Allow reads only when explicitly compatible and authorized. Never skip unknown events or advance their checkpoint. Retain tested version adapters for previously emitted payloads.
5. Verify signed artifacts and update manifests before installation. Test staged cohorts, monitored stop conditions and recovery from interrupted download, installation, migration and reboot. Roll application code back only when the older build understands the current schema, keys, emitted events and durable data. Otherwise use a reviewed forward fix or fenced restore with reconciliation of every subsequent write. Never assume code rollback downgrades storage.

Qualification requires disposable copies from supported older releases, repeated starts, injected failures, insufficient disk, mixed versions, revoked signatures, missing keys, retained pending work and verified recovery. These are release gates. Customer update distribution stays disabled until qualified.

## Permission editors

Project registered rights through the shared effective permission resolver. Keep overrides separate from inherited grants. Filter bulk changes by visible scope and actor authority, disclose sensitive effects and test dependency removal. Never post a display matrix as an authorization decision. Validate the existing command and expected directory version on the server. Retain the draft on a conflict, require explicit discard before reload and show success only after the mutation returns. Keep receipt secrets out of captures, caches, audit reasons and logs. Verify the five pages in the disposable lab. Use simulated scale factors for layout coverage and reserve native monitor qualification for Windows hardware.
