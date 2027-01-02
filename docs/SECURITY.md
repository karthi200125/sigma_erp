# Security posture

On Workers Free, [the staging password service](PASSWORD_SERVICE.md) is a trusted password processor. The Worker sends only the supplied password, salt and timestamp over HTTPS with authenticated encryption. Node holds plaintext in memory during derivation. Use a dedicated random service key. Neither side logs bodies, passwords or results. Disable third-party request capture and protect both dashboards. Use a separate staging database before allowing external testers. Restrict staging to trusted operators while it shares development records.

Phase 2.2 is for local development. Health and OpenAPI are public and contain no tenant data. Cloud authentication is available for development. Never expose this build as a production service.

Electron enables context isolation and sandboxing, disables renderer Node, denies navigation, new windows and permissions, and validates the sender of its sole version request. Keep IPC channel-specific and validate future payloads and responses. Review CSP for release and require signed installers and updates before distribution.

Keep secrets in ignored server environment files or managed secrets. Never put database URLs in EXPO_PUBLIC variables, Vite variables, renderer bundles or logs. Keep local data outside synced folders with restricted ACLs.

Before LAN rollout, require authenticated enrollment, trusted TLS, firewall restrictions, revocation and audit trails. Plan short-lived sessions with secure OS-backed refresh storage, including SecureStore on mobile. Choose identity provider and offline expiry policy before implementation. Authenticate every protected call, authorize action and tenant membership server-side and test branch isolation including files and WebSockets.

## Authentication boundary

Customer email login requires an active COMPANY_OWNER membership. Platform users sign in exclusively through the admin flow. Employee usernames are lowercase ASCII, unique per company and exclude @. The employee password belongs to one membership. Staff login additionally requires an active assignment to the server-configured branch. Never accept workspace authority or role names from a request body.

Store salted PBKDF2-HMAC-SHA256 verifiers with 600,000 iterations and 256 output bits using Web Crypto. See [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Use independent random 128-bit salts. Unknown accounts still incur a password derivation. Bootstrap can upgrade the original scrypt Super Admin verifier only with its correct password. Other legacy accounts need a controlled reset. Require at least 16 characters for new passwords. The local Workers probe accepted this work factor. Budget for two derivations on a password change and measure CPU on the target plan before release. Do not assume the [10 ms Workers Free budget](https://developers.cloudflare.com/workers/platform/limits/) is sufficient.

Access and refresh secrets contain 256 random bits each. Only their SHA-256 digests persist. Access expires after 15 minutes and the session after seven days without sliding extension. Refresh replaces both digests in one conditional update. Only one concurrent refresh wins. Logout revokes just that session. Password changes increment the corresponding credential version, invalidate its sessions and require fresh login. Temporary passwords allow only refresh, logout and password change. Access checks re-read active identity, credential version and assigned workspace.

A PostgreSQL counter limits each normalized login to 10 attempts and each Cloudflare connecting IP to 60 per five minutes. Use a trusted edge that overwrites that header. Missing IP uses a shared local bucket. Password changes allow 10 attempts per user per five minutes. Review limits before production. Audit rows contain event names, time and applicable IDs. Never log request bodies, headers, credentials, digests or database error parameters. Plan retention and cleanup for expired counters, audit data and sessions. Audit inserts are separate from session mutations.

Both database packages expose an authorizedBranch predicate for queries against branches. It binds a trusted user ID, a requested company and branch, and a server-selected tenant permission. Only active accounts, companies, memberships and branches with an explicit matching grant qualify. It does not secure unfiltered queries.

Future handlers must derive identity from authenticated state and check active user, company, company membership, granted action and, for branch operations, active branch and explicit active assignment in that company. Ignore client roles. Validate context against stored relationships on every query including files and streams. Deny by default.

Plan [PostgreSQL RLS](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) with a non-owner application role without BYPASSRLS. Enable and force policies on tenant tables, supply verified user/company/branch settings transaction-locally, and require matching membership in USING and WITH CHECK. Fail closed on missing settings. Avoid recursive membership policies with separately reviewed lookup functions. Keep migrations and platform operations privileged and separate. Test pooled connection reuse, reads, updates, inserts and deletes across tenants before rollout. RLS and comprehensive protected resource policies are pending. Foreign keys alone cannot isolate reads.

## Platform portal

Serve the SPA and Worker behind one HTTPS origin, ideally behind Cloudflare Access with origin access restricted. Configure Access separately. This build does not validate Access JWTs. Only localhost allows HTTP in development. Use a trusted proxy that replaces the connecting IP header. All admin commands and queries require the configured Origin, a custom header and JSON. Cookies are HttpOnly, SameSite Strict and Secure with a __Host- prefix outside localhost. No browser token persistence. Bearer endpoints deny platform identities.

Initial login uses the existing bootstrap verifier plus an operator-held enrollment key. After successful password verification a five-minute HttpOnly challenge binds identity and credential version. Enter the TOTP secret manually. Successful verification stores AES-GCM encrypted TOTP material, the last accepted counter and ten hashed single-use codes. Preserve the encryption key separately from backups. Additional platform invitations require a separate enrollment key handoff. Rotate the enrollment key after use. The current flow requires TOTP enrollment before registering a passkey. Registration replaces the current passkey and requires recent MFA. WebAuthn uses the configured origin and RP hostname with user verification required. Reauthentication accepts a fresh TOTP or unused recovery code. Lost TOTP replacement and full account recovery need an operator procedure before release.

Fresh MFA within five minutes and typed action confirmation protect commands. Deliver invitation links privately. Tokens are stored as digests, valid for 24 hours, consumed once and carried in a URL fragment that the setup page clears. No temporary password is distributed. Never log links or codes. Audit events are append-only through the API. Design retention, challenge cleanup, alerting and database-level audit protections before production. Disconnected devices cannot receive immediate revocations. Disconnected licenses have bounded validity. Replication is not enabled.

## Cloud subscription authorization

Check company status and effective subscription on each tenant request. Read-only access still requires the relevant membership, branch grant and permission. Mark authorized export routes explicitly. Keep mutation routes behind the write guard. No business export endpoint is supplied in this phase. See [subscription decisions](DECISIONS.md#approved-subscription-and-capacity-rules).

## Device credentials

Route all activation requests over trusted TLS. Use the trusted edge IP header for the existing five-minute throttle, currently 60 attempts per IP. Local requests share a fallback bucket. The throttle commits independently of registration. Keep request bodies, Authorization, cookies, issuance responses and setup secrets out of telemetry. Use non-sensitive audit reasons.

Activation codes are 256 random bits. The database stores domain-separated SHA-256 digests. The client needs both the original code and a separate securely generated retry secret, together with the same installation ID and device type, to recover an interrupted response before expiry. The credential also incorporates a random server-generated device ID. No plaintext code or credential is persisted. Treat the complete activation request as sensitive until discarded. The installation UUID identifies an installation and is not proof of hardware identity.

Registration and replacement validate current access under a company lock. Revocation removes the stored credential in the same transaction. Online workspace resolution rechecks revocation and effective access. Device credentials cannot authorize company administration, employee actions or data exports. The future client must keep device secrets in OS-backed storage outside renderer storage. Hardware attestation and immediate disconnected revocation remain unavailable.

## Device and account administration

Only authenticated Super Admins with fresh MFA can browse device administration or perform device changes. Customer sessions retain scoped issuance only. Require matching confirmation, request ID and a reason for platform device writes. Keep the single returned code only in the transient dialog. Lists exclude credentials, digests and installation identifiers. Ban and transfer checks use the company transaction lock. See [approved behavior](DECISIONS.md) and the [operator guide](PHASE_2_4_2.md).

## Future multi-branch authorization

The explicit assignment and branch-bound session rules above describe current enforcement. Before enabling branch switching, replace those assumptions end to end with the [effective authorization requirements](MULTI_BRANCH_ACCESS.md#effective-authorization). Verify both device and person on ERP requests. A designated connection grants no branch access. Never loosen the existing checks in isolation or give a platform session customer business privileges.

## [Desktop activation](DESKTOP_ACTIVATION.md)

The main process binds encrypted enrollment to the service origin and OS profile. Renderer input is untrusted. Deny access on failed online verification. Never log codes, retry material, authorization headers or the contents of the local state file.

### Registration recovery

Only a fresh scoped activation code can authorize [reactivation](ACTIVATION.md). Identifiers used for the prompt carry no authority. A blocked registration occupies its installation and slot. Even a direct IPC request must recheck eligibility, and backend registration checks also apply without a recovery reference. Never treat a missing credential as permission to clear an existing installation binding. This protection covers the retained installation. A completely erased profile or another machine identity cannot be identified as the same physical computer by the current software UUID. Issue codes only to verified installations.

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

Only public verification pins ship with the desktop. Explicit access denial invalidates cached licensing. OS profile encryption and a monotonic checkpoint reduce rollback exposure. Disconnected authorization ends at its signed deadline. Verify all local user permissions independently.

## Phase 2.5.1

The [loopback service](LOCAL_SERVER.md) separates liveness, bearer-protected diagnostics and signed authorization. Customer storage stays disabled pending encryption, service identity and key recovery. Enforce the [mandatory Windows and backup controls](DATA_PROTECTION.md) including security monitoring, independent credentials and verified pre-update backups.

## Phase 2.5.2

Service authentication is independent from desktop authentication. Protect machine DPAPI blobs with service-only ACLs. Do not provision customers with the test driver, test host or CI build. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.2A

The isolated service binds machine DPAPI to its virtual account with restrictive ACLs. Customer access remains disabled pending cloud reconstruction. Never use the ordinary addon for encrypted storage. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Phase 2.5.2B and 2.5.2C

A trusted CI provisioner delivers a one-use bootstrap via an inherited pipe and a machine DPAPI envelope under a restricted ACL. Only an isolated service uses the envelope. The service persists its own encrypted credential before exchange, authenticates the disposable TLS endpoint, independently verifies the signed grant and rechecks local integrity before reporting. A confirmed denial invalidates durable authority. The local readiness route alone cannot authorize operations. No renderer-controlled installer, trust pins or service credentials are accepted. See the [controlled setup guide](MAIN_SERVER_SETUP.md#controlled-development).

## Phase 2.5.3

Pair only after verifying a signed server certificate binding and proving possession of the workstation key on the same TLS connection. Keep secrets in the main process and service. Device transport grants no employee permissions. Enforce known restrictions on reads and notifications and recheck offline expiry. See [LAN security and verification](LAN.md).

## Phase 2.5.4

Sync requires enrolled service credentials and a verified database binding. No desktop token, employee login or admin cookie authenticates a branch. Company changes and requests require Super Admin, fresh MFA, confirmation, reason and audit. Never log payloads, credentials or file contents. See [sync policy and verification](SYNC_STRATEGY.md).

## Phase 2.5.5

The recovery route requires service authentication, signed local authorization, an audited same-branch server replacement and expiry of prior grants. Private files have independent cloud and replacement encryption. Never log file bodies, grants or keys. See [cloud restoration](CLOUD_RESTORATION.md).

## Diagnostic and draft boundaries

Follow [engineering](ENGINEERING.md) for scoped query keys, private session teardown, safe incident references, grant changes and redacted telemetry. Never persist credentials in drafts or search indexes. Treat version tokens, search metadata and notifications as untrusted input.

## Supply chain and release review

Keep the committed lockfile and frozen CI installs. Review direct and transitive changes, package ownership, native sources and install scripts. Keep pnpm build approvals explicit and narrow. Never globally enable lifecycle scripts to fix an install. Scan the locked tree and bundled native runtimes on dependency changes, periodically and before release. Record affected versions, reachability, severity, remediation owner, due date and retest. Escalate unresolved release risk for explicit approval. Avoid blind automatic upgrades.

Inventory shipped components, licenses, notices and redistribution obligations including SQLCipher, Electron, native add-ons, fonts and bundled runtimes. Review incompatible or uncertain terms before distribution. Produce a dependency inventory tied to commit and build, verify source integrity, restrict CI permissions and isolate signing from untrusted builds. Retain artifact provenance and hashes. Validate signatures, signer, channel and allowed version before installation. Exercise rejected tampering and revocation. Current frozen builds alone do not demonstrate scanning, licensing clearance or signed production distribution.

## Information and support boundaries

- Public material requires explicit publication. Internal operational data uses restricted diagnostics. Customer identifiers, contacts, financial data and files are confidential. Credentials, encryption material and recovery codes require purpose-specific secret handling. Classify new fields before logging, searching, exporting or caching them.
- Minimize collection and mask fields by operation and role before returning data. Avoid raw values in metrics, exception text, support captures and export filenames. Authorize each artifact, audit access, restrict temporary copies and expire them. Keep scoped evidence separate from general telemetry.
- Before release approve retention by data class and jurisdiction, including backups, support artifacts, exports, credentials and audit history. Apply holds and dependencies first. Archive separately from deletion. Require authorized, scoped, audited erasure or anonymization where permitted. Reconcile replicas and prevent restoration from silently reintroducing deleted data. Never erase posted history through a cleanup task.
- Platform administration alone conveys no customer business access. Any future support session requires a ticket, verified operator, scoped tenant, branches, allowed operations and fields, purpose, start, expiry, required customer authorization and independent approval evidence. Require fresh MFA and enforce scope and time on every backend operation. Restrict access to the smallest approved read surface. No standing impersonation, shared credentials, hidden entry points or implicit payment, posting or export rights.
- Record grant, access, denial, revocation and expiry with masked references. Permit immediate termination and invalidate support sessions and artifacts. Deny access if authorization cannot be verified. Test cross-tenant denial, expired tickets, revoked consent and attempted privilege expansion. Support access is unimplemented.

## Owner setup boundaries

Treat the invitation as a private bearer proof. Deliver it independently to the intended owner. A desktop credential alone permits a routing decision only. The server resolves company, branch, registration, installation, license, current subscription and local readiness before accessing the invitation. Reject other credential kinds, mismatched registration scopes, revoked devices and ineligible owner accounts. Never overwrite a non-null owner password through setup. A separately authorized administrative reset is an independent action.

The desktop sends the extracted token only to the configured API. It never opens an invitation URL. Keep the entered link and password out of files, caches, telemetry and logs. Only the password field crosses IPC for password creation, never its confirmation. The device credential stays in the main process. Responses are marked no-store. Expiry, revocation, wrong identity and replay share a generic rejection. Verify successful redemption using the existing setup.owner audit event. No email ownership verification beyond possession of the privately delivered invitation is implied.

## Registration change boundary

A device credential is destroyed by revocation. The approved authority to abandon an unused registration is the existing Super Admin revocation with fresh MFA, confirmation, reason and audit. The installation binding and release reference correlate evidence only. Require an independently authorized new code. A block alone, historical replacement, retained credentials, outstanding signed grant, service enrollment, setup authority, sync data or recovery evidence cannot qualify. Inspect available service tables and require the enrollment schema when enrollment is enabled. Keep older restricted deployments locked.

The desktop refuses completed, paired, interrupted provisioning or ambiguous workspaces. It checks Windows service, port, installation paths and profile contents before clearing anything. Repeat checks before redemption. Clear only cached authorization, unused LAN identity, HTTP cache and cookies. The desktop has no operational employee sessions in this phase. Never revoke independent browser sessions or erase business files as part of a device change. Require explicit session fencing before supporting future signed-in workspaces. Local checks cannot attest arbitrary copied files or defend against a privileged OS administrator. Independent disconnected copies cannot learn about revocation immediately. Keep production installation and decommissioning gated.

## Windows developer lab

[Lab provisioning](LOCAL_LAB.md) assumes a private Windows account and trusted source checkout. The normal build excludes the development pipe adapter. A separate unpackaged build requires the matching profile, loopback origin and process capability. Each operation revalidates device credentials, installation, tenant, branch, server and signed offline eligibility against the isolated database. Only the managed host uses the enrollment secret and service keys. Known administrative restrictions invalidate authority. Profiles share the OS user trust boundary. Administrator cookies belong to localhost, so isolate browser profiles too. No customer data, shared Windows accounts, elevated launch, staging keys or public network exposure.

## Company settings

See [company configuration protections](COMPANY_SETTINGS.md#authority-and-release-gates). Verify the current online principal, membership, company grants and authorized branches independently of renderer navigation. Keep the company encryption binding separate. Never log settings bodies, images, password checks or business identifiers.
