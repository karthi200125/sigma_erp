# Identity and tenancy

Phase 2.2 adds cloud authentication and scoped branch grants.

```mermaid
erDiagram
  users ||--o{ company_memberships : joins
  companies ||--o{ company_memberships : has
  companies ||--o{ branches : operates
  branches ||--o{ branch_memberships : permits
  company_memberships ||--o{ branch_memberships : receives
  companies ||--o{ roles : defines
  company_memberships ||--o{ membership_roles : receives
  roles ||--o{ membership_roles : grants
  roles ||--o{ role_permissions : contains
  permissions ||--o{ role_permissions : identifies
  company_memberships ||--o| employee_credentials : authenticates
  branch_memberships ||--o{ branch_roles : receives
  roles ||--o{ branch_roles : grants
  users o|--o{ auth_events : records
  users ||--o{ sessions : opens
  users ||--o{ platform_user_roles : receives
  platform_roles ||--o{ platform_user_roles : grants
  platform_roles ||--o{ platform_role_permissions : contains
  platform_permissions ||--o{ platform_role_permissions : identifies
```

## Ownership

One global user can join many companies, once per company. Company codes are globally unique. Branch codes and role keys are unique within a company. Codes are case-sensitive. No head office count rule is assumed. Branches declare LOCAL or CLOUD authority. Each tenant join carries company_id. Composite foreign keys pair it with each branch, membership and role ID. Use the same pattern on new branch data. Reverse indexes support membership and grant lookups.

A company membership can have many roles and explicit branch assignments. A role does not confer branch membership. The tenant permission catalog is global reference data. The platform catalog, grants and sessions exist only in PostgreSQL. Platform assignments have no implicit company access. See [security](SECURITY.md) for pending read protection.

Use application-generated UUIDs (crypto.randomUUID on Node) for entities. Join tables use composite identities and catalogs use stable keys. Preserve IDs across replicas. Write UTC instants at millisecond precision as timestamptz(3) on PostgreSQL and epoch milliseconds on SQLite. Writers supply creation, join and update times, and advance updated_at on changes. Exchange ISO UTC strings over the wire. Status is ACTIVE or INACTIVE. No lifecycle transitions are automated.

## Authentication migration

0001 preserves existing rows and makes users.email, username and password_hash nullable. Email remains unique. The old global username is a legacy profile field. Global sign-in requires an email verifier pair. PostgreSQL employee_credentials references a company membership, with a unique company and username pair and independent version, verifier and temporary-password flag. Existing employee records require explicit provisioning. Sessions carry optional composite workspace references, access digests and credential versions. Legacy unversioned sessions cannot authenticate. login_limits is a global throttle and auth_events stores security events.

Both dialects add branch_roles referencing a specific assignment and same-company role. COMPANY_OWNER and COMPANY_ADMIN come from membership_roles. Other keys, including custom roles, require branch_roles. Earlier non-company role assignments are retained but no longer grant access until an operator explicitly assigns the intended branches. No branch is inferred. Even owners need explicit branch membership for branch access.

## Development fixtures

The platform catalog maps SUPER_ADMIN to companies.create, companies.read and companies.update. The shared templates are COMPANY_OWNER, COMPANY_ADMIN, BRANCH_MANAGER, ACCOUNTANT, DATA_ENTRY_OPERATOR and INVENTORY_MANAGER. With an explicit existing company UUID the seed creates tenant roles. Only a newly inserted COMPANY_OWNER receives branches and employees create/read/update plus roles.manage. Other templates have no initial grants pending policy approval. Existing tenant roles and edited grants are preserved. Additional role keys can be defined per company. Without a company argument only catalogs and applicable platform mappings are seeded. No company, user or membership is synthesized.

## Schema changes

In development Node owns branch.sqlite and files under DATA_DIR/sigma-test-server. Keep them on a local disk with restricted ACLs. Each open enables WAL and foreign keys and runs pending SQLite migrations. The build copies migrations beside the server. PostgreSQL migrations are explicit operator actions. See [commands](DEVELOPMENT.md). Review SQL and commit metadata with each dialect. Test upgrades and restore before release. Backup automation is pending. Avoid SQLite REAL for money.

## 0002_admin

Review the additive migration and Drizzle snapshot. Existing rows retain their flags. Company suspension and archival both set status INACTIVE so previous cloud guards deny access. Restoring returns to inactive for explicit activation. Branch authority is immutable here. The setup indicator derives from active owners with a password. Admin MFA timestamps extend sessions. Factors, expiring challenges, invitations, preferences, plan terms, subscription snapshots, manual payments and audit fields live only in PostgreSQL.

Prices and manual amounts are validated decimal strings with up to two fractional digits. Extra digits are rejected. There is no automatic rounding, conversion, tax, invoice or collection. Manual references are unique per company and amounts must be positive. The command UUID is also the audit primary key and prevents duplicate commits. Retries with the same key conflict. Read back before retrying with another key. Assignments copy terms and record a history snapshot. Ordinary renewal retains those terms.

Review migration 0003_subscription_policy before starting the updated API. It extends subscriptions and audit events. Apply migrations through the existing migration runner. Existing databases were not migrated during isolated verification.

The company row serializes administrative changes. The subscription revision guards stale transitions. The effective subscription query projects expiry, cancellation and scheduled plan changes at database time. The first successful company mutation after cutover persists the outcome and writes history. Branches and active memberships must be counted under the same lock before writes. See [approved rules](DECISIONS.md#approved-subscription-and-capacity-rules).

## Migration 0004_device_activation

Review and apply this migration before running the updated cloud backend. It allows null subscription dates only as a pair for a pending trial. Existing dated agreements stay unchanged. A company license links to the existing scoped subscription and is allocated with the first code.

The registered_devices table also represents branch server registrations. A partial unique index enforces one active SERVER per branch. Another prevents duplicate active installations. Device credentials are separate and deleted on retirement. The registration remains for history. Composite foreign keys on activation_codes preserve company, branch and type for both the resulting and replaced devices. The scoped auth_events index supports activation and revocation history. The existing subscription history records trial start.

Use the normal operator migration command. No new seed or bootstrap is required. Test restoration from a backup before production use.

## Plan revisions

Apply migration 0005_plan_revisions after 0004 with the existing database migrator before running the updated API. This adds plan_versions with a unique plan and version pair, version and generation counters, revision drafts, publication and archive metadata, and current and scheduled subscription version references. Existing plan IDs, prices, module strings and agreement snapshots stay intact. Existing agreements and legacy scheduled changes resolve to version 1. Unknown historical publication dates remain null.

Assignment reads the published row under a shared lock. Mutations lock the same row for update, check the generation and then check current, scheduled and historical references when required. Publication saves the previous terms and advances the active version in one transaction. Customer counts exclude cancelled subscriptions and include expired agreements that remain assigned. Historical usage counts distinct companies across current, scheduled and recorded past references.

## Migration 0006_admin_controls

Four nullable timestamps with time zone record companies.banned_at, company_memberships.banned_at, registered_devices.blocked_at and registered_devices.last_seen_at. A ban also sets the existing account status to inactive. Existing usage queries continue to count blocked registrations until revocation. No account or payment backfill is required.

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

Migration 0007 adds offline_license_reports with one device foreign key and two UTC timestamps. Issuance updates the latest report transactionally. No registration or subscription backfill is needed. Platform preferences store offlineDays with a seven-day default.

## Phase 2.5.1

SQLite migration 0002_local_foundation adds the singleton local_authority binding and local_outbox with scoped keys, immutable identifiers and deletion guards. Use canonical decimal strings for exact amounts in versioned payloads. No textile tables or Neon migration. See [startup and recovery](LOCAL_SERVER.md).

## Phase 2.5.2

Migration 0008_server_enrollment adds server_enrollments keyed by device with single-use enrollment, service credential hashes and unique completion and database identifiers. Disposable tests only. Do not apply to staging without approval. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.2A

The SQLCipher adapter reuses the existing SQLite migration journal, schema, exclusivity, outbox and identity binding. It checkpoints WAL and verifies a ciphertext snapshot. No new migration or automatic conversion. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Phase 2.5.2B and 2.5.2C

Migration 0008 creates a device foreign key, unique bootstrap and service digests and unique database and completion IDs. An expiring reservation is consumed under the existing registration locks. The controlled workflow uses in-memory PGlite with the actual Drizzle migration chain. No schema change or live migration is required for this qualification. Replacing a lost database requires a separately authorized reconstruction from synchronized records. See the [controlled setup guide](MAIN_SERVER_SETUP.md#controlled-development).

## Phase 2.5.4

PostgreSQL 0009_sync adds company policies, reports and the scoped journal. 0010_projections adds the ordered cloud feed. SQLite 0003_sync adds the service checkpoint and encrypted file queue. 0004_projections adds the transactional inbox. Disposable migrations only. Older bound stores still require upgrade review. Do not delete or reinitialize them. See [sync policy and verification](SYNC_STRATEGY.md).

## Phase 2.5.5

Disposable PostgreSQL migration 0011_recovery adds recovery_points, recovery_files and recoveries. SQLite 0005_recovery adds restoration state, recovered event IDs, encrypted file storage and queue identity. Older bound databases remain subject to upgrade review. See [cloud restoration](CLOUD_RESTORATION.md).

## Business records and posting requirements

Phase 2.6.0B defines future storage contracts. No accounting tables, posting endpoints, new company settings or migrations are enabled. Apply [the write protocol](ENGINEERING.md#write-and-recovery-protocol) and [branch ownership rules](MULTI_BRANCH_ACCESS.md) first.

### Atomic boundary

A logical posting has one authority. Require a scoped command ID, authenticated actor and device, expected document revision, business date, current authorization, effective configuration and payload fingerprint. Uniquely constrain the operation under the owning company, branch and command kind. Under transaction locks verify the stored outcome on retry. Reject reuse with a different semantic payload. Recheck permission before returning an earlier result.

In one Drizzle transaction persist all related document lines, allocations, approvals consumed, movements, journals, balance projections, number claim, operation receipt, audit and required outbox events. Check affected row counts and all invariants before commit. Use the existing single SQLite writer or PostgreSQL transactions with consistent lock ordering. No network call or irreversible effect belongs inside this transaction. Roll back the entire unit on any failure. After an ambiguous commit read the receipt before retry. Publish change hints after commit only.

For a future material issue that also incurs a charge, failure of the journal, audit or outbox must also undo the issue and balance delta. Test injected failures at every write, two simultaneous attempts, permission loss, a dropped reply and replay after restart. Reconciliation reports a discrepancy if durable evidence is missing. Never reconstruct a posting from a client success message.

### Money, units and reproducibility

- Transport canonical decimal strings using the existing sync-core exactDecimal grammar. Validate unit, sign, magnitude, precision, scale and allowed input length in the owning schema before calculation. Use exact numeric storage with explicit bounds in PostgreSQL and canonical text or checked scaled integers in SQLite. Reject storage coercion and overflow. Avoid SQLite REAL, implicit numeric affinity and JSON numbers for exact values.
- Use domain decimal for Decimal.js arithmetic. Derive sufficient precision from bounded operands in a private context. Use exactTotal for validated same-unit additive terms. It returns an unformatted decimal string and cannot choose a scale or infer completeness. An empty sum of zero cannot prove a missing branch has no activity. Keep existing exact integer plan comparison and storage conversion.
- Only plan prices and manual payments have the approved two-place input limit. Reject extra digits there. Before implementing other currency, weight, yarn count, length in metres, material quantity, percentage, wage, tax or TDS operations, approve each unit and basis, intermediate precision, conversion direction, rounding mode, rounding point, remainder allocation, display scale and database limits. Block ambiguous conversions and inexact division without an approved rule. Never sum unlike units, currencies or bases.
- Persist the source master version, rate, currency, unit, conversion factor and direction, effective interval, resolved rule version, input values, intermediate bases, applied rounding and final result with the completed lines. Preserve the evaluator version or a reproducible specification with golden tests. Editing a master creates a new applicable version. Replaying a prior period must return identical results without consulting today's rate. Test date boundaries, ties, tiny quantities, cancellations, maximum totals and reversals.

### Financial years and periods

Identify company calendar, year, period and authorized scope separately from document identity. Use a business date under an approved timezone and calendar and a separate immutable authority UTC timestamp for each actual action. Resolve exactly one applicable period. Prevent overlaps and reject gaps. Never infer fiscal start, posting cutoff, backdating window or exchange-rate policy from the workstation clock.

Lock period state against concurrent posting and closing. Backdated entries require current authorization, an allowed date and an open period. Reopening requires separately authorized scope, reason, approval evidence and an audit event. Invalidate dependent closes and reports for reviewed recalculation while preserving prior versions. Disconnected authorities need a verified close barrier covering pending branch work. Block final close if a writer remains unfenced or evidence is incomplete.

Opening entries reference an independently reconciled migration or the previous approved close. Require unique carry-forward references. Verify opening plus signed activity equals closing per dimension. Double-entry postings require valid accounts, linked source and balanced debits and credits in the applicable accounting basis. Define foreign currency treatment before use. Deny unbalanced postings. A reversal links an authorized compensating entry to the original in an allowed period. Preserve both and prevent double reversal. Reports record period, cutoff, ledger revision, included branches and completeness.

### Inventory and branch custody

An immutable movement references its source document and line, operation, material, owner, source and destination, business date, UTC instant, signed quantity, unit and conversion snapshot. Carry lot, batch, location and custody where applicable. Enforce scoped foreign keys. Maintain on-hand and reservation projections transactionally per stock key. Rebuild expected balances from the opening and posted movements for comparison. Reservations have identifiable holds, consumption and release. Do not count a hold twice as a movement.

Lock affected keys in stable order and evaluate approved negative-stock and availability rules against the resulting balances. Missing policy cannot imply permission. Returns link original lines and remaining returnable quantities. Adjustments require counted evidence, approved variance and a reason. Keep valuation layers, costing policy and effective versions traceable once approved. No default costing method is selected.

An inter-branch transfer uses separately committed source dispatch and destination acceptance linked by transfer and line IDs. Only the source can release its stock. Track in-transit quantities until verified receipt, return or reviewed discrepancy. Deduplicate receipts and check cumulative quantities. No disconnected branch may edit another's projection or consume unconfirmed incoming stock. Reconcile both ledgers and in-transit totals after replay. Test concurrent reservations, duplicate receipt, partial delivery and offline reversal conflicts.

### Masters and numbering

Keep stable UUIDs across renames, imports, replicas and archival. Visible codes have explicit scope, normalization and uniqueness rules enforced in storage. Offer duplicate candidates without merging automatically. Preserve dependencies with scoped keys and restrict deletion. Check active dependencies and uniqueness before archive or restore. Sensitive changes require permission, version check, reason, approval as applicable and immutable history. Controlled merges preserve aliases, source IDs, mapping, references and historical snapshots. Audit any approved relinking. Version custom field definitions and validate type, constraints, visibility and requiredness at the authority. Opening balances enter through approved postings.

Document numbering uses a separate internal UUID. Define an effective scheme version, company, branch authority, document kind, optional fiscal year, prefix, formatting and approved allocation point. Claim the next counter under a locked row or local single-writer transaction with a unique rendered number in the approved collision scope. Retain the operation-to-number mapping for retry. Manual assignment requires explicit permission, collision checks against automatic and reserved ranges, reason and history. Never use row count or max plus one.

Independent offline writers need disjoint approved series or durable non-overlapping allocations. Fence replaced writers and reconcile issued ranges before reuse of authority. If an exclusive series cannot be proven, defer final numbering. Preserve issued numbers on cancellation. Record voids, gaps and exhausted ranges. Sync carries the original identity, series and claim. Quarantine collisions without silent renumbering. Never promise global ordering or gaplessness offline. Require jurisdiction-specific review for tax invoices, credit and debit notes, delivery challans and other regulated documents before enabling their numbering. Test simultaneous claims, manual collisions, year rollover, restart and split authority.

## Company settings

Migration 0013 adds the [company settings extension](COMPANY_SETTINGS.md#authority-and-release-gates) and widens the tenant permission allowlist. Seed new permission keys on existing seeded stores without assigning them to users. Fresh databases use normal seeding. No offline configuration grants are added to the SQLite registry. No hosted rollout authorized.
