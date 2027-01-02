# Decision record

| Decision                                    | Reason                                                              | Alternative considered                                                            |
| ------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Separate Node service, including standalone | One SQLite owner and one Node ABI for better-sqlite3 and Sharp      | Electron-native storage requires additional rebuilds and separate access controls |
| Hono and shared OpenAPI                     | One contract across two runtime adapters                            | Independently maintained routes risk drift                                        |
| Separate Drizzle dialects                   | Native migrations and explicit type mapping                         | Shared schema hides dialect differences                                           |
| Shared tokens only across platforms         | Native controls and desktop keyboard behavior can evolve separately | Universal widget layer increases coupling                                         |
| Source workspace exports                    | Type checking and bundling consume the same TS                      | Prebuilt libraries add a watch process                                            |

Open questions include identity provider, tenant provisioning, branch transfer, offline session limits, conflict policy, currency precision, Tamil translation review, signing and update hosting. Record rationale and migration impact before revising a decision.

## Phase 2.1

Keep platform and company grants in distinct tables so FK paths cannot mix scopes. Instantiate role templates per company to support custom roles. Use UUIDs and UTC milliseconds for replication. Omit all login secrets from SQLite. The Node-only PostgreSQL operator and integration tests use pg and its types as development dependencies for direct connections, transactions and bootstrap locking. Worker runtime remains Neon HTTP. Initial grants are development fixtures pending policy review.

## Phase 2.2

Keep email identity separate from membership-scoped credentials so an employee password cannot reset global access. Use opaque database-backed tokens for immediate revocation. Use Web Crypto PBKDF2 locally. Workers Free staging delegates only the derivation to a [trusted Node service](PASSWORD_SERVICE.md) because the hosted native call rejects the required iteration count and the Free CPU budget cannot accommodate a software fallback. Only the operator CLI verifies legacy scrypt records. Keep branch grants separate from company roles. Development workspace settings are server-controlled and local-only pending device activation. Session lifetimes, throttle thresholds and role scope defaults are development choices pending production approval. Use the same Cloudflare type peer for the PostgreSQL package and Worker so Drizzle column types agree.

## Phase 2.3

Keep the @saree workspace namespace, service identifiers and database names stable through the Sigma ERP branding change. Reuse the supplied artwork and token package. Isolate the portal from customer installations. Neon WebSockets enable interactive transactions and row locking for multi-record operations. Keep the HTTP adapter for existing customer routes. Prefer maintained SimpleWebAuthn and OTPAuth over custom protocol implementations. PGlite allows repeatable PostgreSQL migration and route tests without live credentials.

Approved monetary input precision is up to two decimal places with rejection of additional digits. Billing history uses immutable snapshots. No permanent customer deletion is exposed.

### Approved subscription and capacity rules

- Count every non-archived branch, including head office and inactive locations. Check creation and restoration. Keep at least one active branch in an operational company.
- Count active memberships once per company, including owners, administrators and pending invitations reserving seats. Branch grants do not multiply seats. Platform administrators are separate. Deactivation releases a seat. Check creation, invitation and reactivation. Protect the last active owner. Never remove staff or branches automatically.
- One standard trial per company, default 14 days configurable. First successful authorized Desktop or Main Server activation starts a pending trial. A Super Admin can extend with an audited reason. No trial grace or automatic paid conversion.
- Use server UTC time. The configurable renewal warning and paid grace period each default to seven days. Early and grace renewals extend from the old end. After grace require a newly authorized effective date. Preserve history and company suspension.
- Block cloud access without a subscription and before start. Permit authorized operations with warnings in paid grace. After expiry outside grace or after cancellation allow only authorized viewing and exports. Company suspension overrides subscription access. Keep account and agreement states independent.
- Manual subscription suspension immediately blocks normal cloud access, including trial and grace. Check company status and dates on resume. Audit actor, timestamp and reason. Ordinary cancellation takes effect at period end. A cancelled agreement requires a new assignment. Preserve customer data.
- One effective subscription per company. Snapshot terms independently of plan edits and represent unlimited entitlements explicitly. Immediate upgrades require confirmed payment or audited authorization. Schedule downgrades at period end, reject excess usage and retain current limits until cutover. Recheck then and block the change if the target cannot accommodate usage. No automatic proration.
- Serialize capacity and lifecycle writes on the backend. Device limits, signed offline licensing and disconnected enforcement remain outside Phase 2.3.

## Phase 2.4.1 approved device policies

- Count active DESKTOP and MOBILE registrations across the company against maxDevices. Exclude branch servers, revoked devices and outstanding codes. Preserve explicit UNLIMITED. Reject a downgrade above the target limit at scheduling and block it at cutover if usage grew.
- Permit activation during active paid periods, paid grace and trials. Pending trials can start on authorized DESKTOP or SERVER activation. Reserve MOBILE for mobile-enabled agreements. One authoritative SERVER can be active per LOCAL branch. CLOUD branches cannot register a server.
- A code expires after one hour and can create only one registration. Replacements are restricted to the same branch and device type. Retire the old device only on successful replacement, in the same transaction.
- A credential remains valid until revocation or replacement. Recheck the effective agreement on each request. Renewal and plan upgrades do not require device enrollment. Company and subscription suspension block cloud access. Expiry outside grace and effective cancellation restrict existing devices to read-only access.
- Separate device identity from user authentication. Persist only digests of activation codes and credentials. Keep a stable license reference to the existing subscription so the same terms and effective-status query govern devices and users.

## Plan publication and agreements

A draft is editable. A never-assigned publication may return to draft for correction. After any assignment or scheduling, keep its identity and publish a new revision. Draft revisions do not affect sales until published. New assignments use the latest publication. Ordinary renewal keeps the customer's version and terms. Existing customers change terms only through explicit subscription workflows.

Archive removes a plan from new assignments. Restore returns it to its prior state. A legacy archive with no state and no known assignments returns to draft for review. Duplication starts a separate draft from the displayed base terms, without customers or history.

The catalogue uses the existing mobile and offline flags. No additional commercial module has been authorized. Legacy module text is preserved as read-only data. Planned capabilities cannot be added through free text. The editor labels decimal storage units explicitly and stores whole MB. Annual comparisons use integer minor units and reject inputs beyond two decimal places.

## Staging hosting

Ship the React admin and Hono API together using Cloudflare Workers Static Assets and a separate empty Neon project. Keep one stable origin for CSRF validation, passkeys and host-only cookies. Scope automatic deployment to the staging Worker and main branch, use one trigger at a time and keep database operations outside the build. See [staging setup](STAGING.md).

## Super Admin page navigation

Use the existing React Router browser history for large management screens. Reload records by validated UUID through the authenticated list API, including company scope for branch and member lookups. Keep the current section in the URL and use breadcrumbs to reach its parents. A missing record must never fall back to the first list item. The hosting server must return the admin entry point for frontend routes while preserving API and static asset paths.

Use dedicated pages for company, plan, platform user and subscription details, company and plan creation and editing, plan revisions, branch and member forms and platform preferences. Use dialogs for quick actions, small forms, short record inspections, typed confirmation and MFA. Use the same backend commands and audit pipeline for both. Keep unsaved fields, secrets and MFA responses out of navigation state and URLs.

## Phase 2.4.2 approved access controls

Company and membership bans invalidate sessions and prevent normal reactivation. Banning a membership releases its seat. Unban leaves access suspended until a separate activation passes the existing checks. Protect the last active owner. Transfer only to another enrolled, active owner of the same company. Deactivate the outgoing membership and record both parties. No owner approval is required.

A blocked device retains its counted slot or server registration. Deny workspace requests, activation retries and replacement redemption while blocked. An audited unblock or permanent revocation is allowed. Last seen reflects successful online workspace resolution. Disconnected clients cannot observe an immediate restriction.

## Company-wide activation and multi-branch access requirements

One desktop registration serves one company. The connection branch selects a local route. Only a Main Server owns a local branch database. Branch switching does not consume another code or slot. Keep the existing same-branch replacement rule tied to registration. Owners have all eligible branches subject to platform and device restrictions. Owners may assign employees all, selected or single branches and optionally restrict a device. Require the intersection of user and device scope, platform rules and module-specific operation permissions on the backend. Preserve branch write authority and show synchronization state for cached data.

This is a target decision. The [architecture review](MULTI_BRANCH_ACCESS.md) records implementation conflicts and unresolved policy questions. Existing enforcement stays in place pending implementation and tests.

## [Desktop activation](DESKTOP_ACTIVATION.md)

A COMPUTER redemption hint delegates type selection to the locked desktop or server code. The desktop workspace profile is opt-in. Company scope, capacity, branch authority and existing device kinds are unchanged. No schema migration is required.

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

Approved platform policy is 1–7 whole days, default 7. Only LOCAL Desktop and Main Server registrations with offline-enabled subscription snapshots qualify. Warn 48 hours before expiration. Require online verification after expiry. Existing online viewing, export, subscription grace and cancellation rules remain unchanged.

## Phase 2.5.1

Approved a disabled-by-default REQUIRE_MAIN_SERVER_READY gate until Phase 2.5.2 supplies trusted setup completion. Registration does not imply readiness. Approved isolated plaintext development stores only. Fail closed for customers pending approved encrypted Windows storage and service-account provisioning. See [storage analysis](LOCAL_SERVER.md).

## Phase 2.5.2

Approved SQLCipher Community as the target with protected service keys and the recovery approach revised below. Approved the .NET Framework service host with bundled Node under Program Files, virtual account and isolated CI verification. Approved service-specific enrollment with disposable migration testing. Customer storage and both staging gates remain disabled. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.2A

Use the approved SQLCipher Community provider through the existing better-sqlite3 interface, with the Windows service handling keys. Preserve the customer lock until cloud reconstruction is proven. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Phase 2.5.2B and 2.5.2C

The approved initial recovery path reconstructs synchronized Neon records into a new SQLCipher store with a new locally generated key after authorized replacement. This supersedes the earlier independent key requirement. Old key recovery, encrypted backup-file restoration, historical snapshots and external SSD backups are deferred. The existing DPAPI-protected store must never be overwritten or silently replaced. Controlled development is authorized only through the isolated Windows CI installer, disposable PostgreSQL, a separate service bootstrap and an offline-entitled local Main Server with a valid signed grant. Production awaits verified synchronization, cloud reconstruction and trusted installation. See the [controlled setup guide](MAIN_SERVER_SETUP.md#controlled-development).

## Phase 2.5.3

Approved one online key-bound grant before offline reconnection. Bind each device to the assigned server and verified branch. Use multicast-dns for DNS-SD packet handling and ws for Node WebSockets. Node crypto generates keys and performs signing and verification. node-forge constructs the self-signed service certificate. These packages avoid custom DNS encoders, WebSocket framing and X.509 construction. The controlled installation uses IPv4 private subnets and existing signed grant validity. See [LAN security and verification](LAN.md).

## Phase 2.5.4

Use the permanent restrictive feature hierarchy for optional ERP capabilities. Approved sync eligibility requires an offline-entitled trial, active or paid grace period and an authorized local Main Server. Automatic transactions default on. Files default on with R2. Super Admin may restrict both and explicitly delegate preferences to owners. No higher restriction may be overridden. See [sync policy and verification](SYNC_STRATEGY.md).

## Phase 2.5.5

Approved recovery requires audited Super Admin server replacement, a completed sync with no known backlog, and expiry of previous signed server grants. Only disposable development may use a separate Worker AES-GCM key for new recoverable attachments. Legacy ciphertext without a recoverable copy blocks recovery. See [cloud restoration](CLOUD_RESTORATION.md).

## Phase 2.6.0 engineering decisions

Use short-lived PostgreSQL edit tokens for unversioned portal records and retain durable domain revisions where present. Use existing TanStack Query, local authority and durable synchronization. Search is deterministic and permission filtered. Cloud socket hibernation remains a proposal. See [engineering](ENGINEERING.md) for limits and recovery rules. No billing or entitlement rules change.

## Phase 2.6.0B - Business foundations

Keep one transaction per authority and use durable, reconciled handoffs between authorities. Reuse existing Decimal.js with an operand-sized context for exact additive totals. This avoids silent precision loss without changing approved plan or payment validation. Higher precision costs memory, so bound inputs at each module. A small directory export can reject obvious page drift without retaining a long database transaction. Financial and large exports require a stable snapshot.

[Business contracts](ARCHITECTURE.md#business-foundations-for-module-authors) and [storage invariants](DATABASE.md#business-records-and-posting-requirements) define constraints for future work. No shared workflow engine, statutory series, accounting convention or new settings are enabled. Obtain explicit decisions before implementing formulas, scales, rounding, unit conversions, fiscal calendars, cutoffs, approval matrices, exceptions, negative stock, valuation, statutory numbering, support consent, data retention, release compatibility windows or recovery objectives. Record the scope, effective version, migration implications and acceptance cases here. The [delivery register](PROJECT_PLAN.md#delivery-register) tracks triggers.

## Phase 2.6.1 - Owner setup

Use the existing company invitation, user, membership, password derivation and setup audit. Online device verification selects the company and branch. Only a current private invitation for an eligible owner can establish a password. Owner invitations are company-scoped. The registration branch does not grant the owner operational permissions. No new account, offline ownership claim, session or database migration is introduced.

Approved multiple-owner behavior defaults to login when any active enrolled owner exists. A different invited owner may still verify their own link. Hide the owner directory and reveal the selected name and masked email only after verification. Preserve restrictions on multi-company credential changes. See [desktop verification](DESKTOP_ACTIVATION.md#company-owner-setup).

## Phase 2.6.1A - Changing an unused registration

Approved prerequisite is audited Super Admin revocation with fresh MFA and a reason. Keep the installation anchor and registration history. Confirm online, retain an idempotent release reference in the protected activation state and require a new code. Same-scope reactivation remains separate. Uncertain storage or authority blocks a change. No customer installation or data removal is authorized.

## LOCAL development provisioning

Phase 2.6.1B authorizes an explicit [developer-only launcher](LOCAL_LAB.md) for disposable companies. Use the existing PGlite adapter persisted per profile, real Hono admin and device routes, Ed25519 grants, desktop state machine and SQLCipher provider. Windows user DPAPI protects development keys. A managed Node host uses an independent machine credential and a one-use enrollment reservation. No customer configuration selects this path. All customer installer and recovery gates remain in force. This extends the previous CI-only development boundary solely to isolated laptop testing.

## Phase 2.6.2 - Desktop user policy

Approved [desktop authentication policy](DESKTOP_AUTH.md) requires online initial and temporary credentials, separate offline user proof bounded by seven days and signed licenses, minute and reconnect checks, 15-minute access and idle windows, OS locking, seven-day maximum sessions and one user per installation across multiple authorized devices.

## Phase 3.1A - Permanent desktop frame

Implement the approved screenshot before Phase 2.6.3. Use its twelve modules, compact geometry, neutral panels and solid green strip across the desktop. Retain the shared logo, tokens, Inter and Lucide. The HTML supplies component patterns only. Permit no fabricated transactions or status values. See [the standard](DESIGN_SYSTEM.md).

## Phase 2.6.3 - Company administration

Use the [approved company access model](USER_MANAGEMENT.md). New staff and administrators start in the current branch with no additional grants. Reserve administrator appointments, inventory and activity history for owners. Limit delegates to staff within their branch and grant scope. Require a reason and a session-bound online password check within five minutes. Use one live job template with individual overrides and deny precedence. Retain existing bounded offline expiry.

## Phase 2.7 - Company settings

Owners approved optional setup for existing companies, guided setup for new companies, shared checkpoints and resumable deferral. Reserve name, company code, branch identity and existing deployment modes for platform management. Owners control masked registration identifiers and branch lifecycle with head office and current branch protection. Only explicitly delegated administrators may view or edit assigned branches or non-sensitive company fields. Preserve existing staff grants without granting company administration. Use the approved separate protected key for small normalized logos and PAN. See [scope and limits](COMPANY_SETTINGS.md).
