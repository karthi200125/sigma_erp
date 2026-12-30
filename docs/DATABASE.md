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
