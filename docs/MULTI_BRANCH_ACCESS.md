# Company activation and multi-branch access

**Status** — Requirements and architecture review against Phase 2.4.2. This is the target for future work. The current implementation still enforces a branch-bound workspace. No authorization, schema, licensing or desktop behavior changes in this review.

## One activation, separate access decisions

A normal desktop activates once for one company. A branch switch, a different employee signing in or a change to a user's branch permissions must not consume another code, registration or seat. Switching branches does not allow switching companies.

| Decision                                          | Source of truth                                                                                               | What it does not grant                                         |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Which company trusts this installation?           | Registered device and independent device credential                                                           | A user session, role or business permission                    |
| Which server handles local operations by default? | Desktop's designated connection branch, deployment mode and current authoritative server                      | Permission to view that branch or a restriction to that branch |
| Who owns a branch's writable database?            | One Main Server registration for a LOCAL branch, or the cloud for a CLOUD branch                              | Authority over any other branch                                |
| Which records may this person use here?           | Current company membership, branch scope, module and operation grants, device restrictions and platform rules | A transfer of data ownership                                   |
| Which allowed records are being shown?            | The validated branch selection for the current user                                                           | An increase in privileges                                      |

Keep the existing company license, subscription snapshots, single-use codes, one-hour expiry, device credentials, company lock, atomic consumption, safe retry, pending-trial start and audited replacement. DESKTOP and MOBILE count once per registration company-wide. SERVER and unused codes consume no slots. Blocking retains the slot or server reservation. Preserve the same-branch and same-type replacement rule against the **registration** branch, independent of the branch currently selected for work. Changing the selector never replaces a device. No new per-branch licenses, credentials or duplicate desktop registrations are needed.

## Conflicts found in the current implementation

| Area and code inspected                                                                                                                                                      | Current behavior                                                                                                                                                                                                 | Required change before release                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Registry](../packages/db-postgres/src/devices.ts), [contracts](../packages/api-contracts/src/devices.ts), [resolution](../apps/cloud-api/src/devices/activation.ts)         | Codes and registrations carry one branch. The workspace returns a single branch and server. Resolution rejects an inactive registration branch.                                                                  | Retain that branch for provisioning, audit and routing. Make the connection and authorized user scope distinct in the contract. Do not infer branch access from the returned workspace. Resolve each target's authority separately.                                                                                                         |
| [Credential lookup](../apps/cloud-api/src/auth/store.ts), [middleware](../apps/cloud-api/src/auth/middleware.ts), [sessions](../apps/cloud-api/src/auth/sessions.ts)         | Employee usernames are already unique within a company. Lookup still joins the configured branch, sessions bind to it and middleware rejects a different target. The current development scope is loopback-only. | Authenticate the employee against the device's verified company and membership even if the connection branch is outside the employee's grants. Bind the user session to trusted company/device context and validate the target independently on each request. Preserve existing scoped checks until the replacement is enforced end to end. |
| [Assignments](../apps/cloud-api/src/admin/members.ts), [device management scope](../apps/cloud-api/src/devices/scope.ts)                                                     | Members have explicit branch rows. Even owners need an assignment for branch checks and customer issuance. Customer device management currently permits issuance only.                                           | Resolve owner branch scope from active ownership. Let owners administer employee scopes and optional device restrictions through separately authorized company operations. Do not silently widen issuance, replacement, revocation or platform privileges.                                                                                  |
| [Permission catalog](../packages/permissions/src/index.ts), [PostgreSQL grants](../packages/db-postgres/src/access.ts), [SQLite grants](../packages/db-sqlite/src/access.ts) | Current predicates require a matching assignment and positive role grant. Existing keys cover a limited set of branch, employee and role actions. Some keys are constrained in database schemas.                 | Apply equivalent effective-scope checks in both stores. Extend stable module/operation keys, validation, database constraints, seeds and synchronized grants together. Keep existing keys compatible. A role match alone cannot override a restriction.                                                                                     |
| [Local authorization](../apps/local-server/src/offline-auth.ts), [sync proposal](SYNC_STRATEGY.md)                                                                           | Local authorization checks one workspace using a future verifier interface. No full offline authentication, signed grant distribution or sync engine is available.                                               | Enforce the same restrictions at the local service, partition caches and expose sync state. Cross-branch offline writes need an approved protocol.                                                                                                                                                                                          |

## Minimal transition

1. Keep existing device IDs, branch foreign keys, installation uniqueness, license links and stored credential digests. For existing desktops, interpret the registered branch as the initial connection. For Main Servers it remains the authority boundary. Separate the connection description from the authenticated user's eligible branches in future API responses. Do not populate an unrestricted branch list from a device token alone.
2. Reuse company memberships, branch assignments and role grants. The [current member contract](../packages/api-contracts/src/admin.ts) accepts 1–250 explicit branch IDs. Represent all-branch intent explicitly instead of expanding the first page of branches. A single selected assignment already represents one branch. Add owner-managed device scope separately from connection metadata. Validate every referenced branch against the same company.
3. Roll out the same policy to session creation, refresh, cloud and local handlers, database predicates and synchronization before enabling the selector. Revalidate or expire incompatible sessions without requiring another device activation. Keep branch-bound clients restricted until they can enforce the new contract.

## Effective authorization

The future ERP backend must validate both the signed-in person and the registered installation. The device workspace alone is insufficient. Keep the public customer portal and Super Admin authentication paths separate from desktop device authentication.

1. Resolve the company from trusted device state. Verify the device credential and status, active user, active membership in that same company, session validity and applicable company and subscription controls. A mismatch or invalid credential denies the request. Super Admin access remains limited to authorized platform operations and does not imply customer business-data access.
2. Resolve the user's branch set. Active owners have all eligible company branches without manual grants for every new branch. Owners can assign employees **all**, **selected** or **single** branch access. Preserve existing explicit assignments as explicit scope. Never infer all access from no assignments or from a list that happens to contain every current branch.
3. Apply the owner-managed device restriction. An explicitly unrestricted desktop adds no branch restriction. An allow-list can only narrow access. An empty allow-list allows nothing. An unavailable or invalid policy must not be interpreted as unrestricted.
4. Intersect those sets with eligible branches of the same tenant and applicable platform restrictions. Check the requested module and exact operation separately in each branch. View, create, edit and approve are distinct. Viewing does not imply export, editing or approval. Module entitlement alone grants no user permission. Denials and read-only rules take precedence over any broader grant, including ownership.
5. Validate the selected target against that result. Scope queries **before** lookup, joins, counts, sorting, pagination, reports, exports, attachments, streams and cache delivery. Check persisted record ownership on updates. Recheck at the authoritative writer before commit and on delayed command execution. Do not trust branch lists, roles or company IDs supplied by a client.
6. Re-evaluate when user, device, company, branch, subscription or grant state changes. Audit policy changes with the actor, tenant, affected principal or device, scope and time. Prevent self-expansion from a restricted device. Keep platform controls, fresh MFA and existing audit requirements intact.

### Desktop selector and examples

After sign-in, show only eligible branches and **All Branches** when authorized. All Branches means the permitted subset for this operation. It is never a wildcard or a writable branch ID. A user with no eligible branches sees an access-denied state. Never default them to the connection branch. Clear the prior user's selections and cached views on logout, account changes and scope loss.

For a desktop connected to branch A in a company with branches A, B and C, assume all three branches are operational and the module is entitled.

| User grant                             | Device restriction               | Expected result                                     |
| -------------------------------------- | -------------------------------- | --------------------------------------------------- |
| Owner                                  | Unrestricted                     | A, B and C without another activation               |
| Owner                                  | A and B                          | A and B only, including in consolidated totals      |
| Employee, B only                       | Unrestricted                     | B only, despite the connection to A                 |
| Employee, A and B                      | B and C                          | B only                                              |
| Employee, C only                       | A and B                          | No access                                           |
| Employee, view A and B, approve B only | Unrestricted                     | Both branches for viewing, only B for approval      |
| Any user                               | Device blocked or revoked online | No online workspace, regardless of branch selection |

## Ownership and offline behavior

- A record retains its company and owning branch. A desktop connected to A cannot write directly to A's database for a B-owned record. Route the operation to B's authoritative service or cloud writer. Changing a connection or filter never moves a database or appoints a server.
- For a transaction involving multiple branches, validate every affected branch and operation. Each authority owns its own changes. Use correlated, idempotent commands and visible progress. Never report the whole transaction as complete while another authority has not confirmed its part.
- When permitted by a valid offline license and locally verifiable grants, a reachable local authority can continue its own work without internet. Cloud-only branches require connectivity for writes. A cache is never an alternate writer. Do not silently queue remote mutations or claim success while an authority is unreachable.
- Only expose authorized cached data. Show its source branch, last successful synchronization or unknown freshness, and current state such as synced, pending, stale, failed or in conflict. Mark consolidated views incomplete when a branch is missing or stale. Do not represent missing data as zero. Revalidate grants, reconcile outstanding work and restrict cached access on reconnect. Immediate disconnected revocation cannot be guaranteed.

## Decisions needed before implementation

- If the designated connection branch is disabled, archived or unreachable, which approved fallback or reassignment process allows continued work at other eligible branches? The current resolver rejects a disabled branch. Never automatically promote another Main Server.
- Does employee all-branch access include future branches automatically? Who may use consolidated views and exports, and is All Branches limited to viewing and reporting? A write still needs explicit owning branch targets.
- How should owners manage restrictions on a device that is itself restricted? Define the trusted management surface, confirmation requirements, replacement inheritance and safe recovery without bypassing a restriction. Confirm whether mobile clients will follow the same connection rules.
- Define offline grant lifetime, trusted time, allowed cached operations and revocation handling. Decide which cross-branch workflows may queue requests, and how partial acceptance, retries, conflicts and compensation work. No new offline or financial policy is approved by this review.

## Verification gates for future work

Test the example matrix against cloud APIs and local services with direct requests, not only through the selector. Include forged company and branch IDs, mismatched user/device sessions, disabled memberships, branch changes during a session, stale grants, cross-tenant cache and export leakage, and unauthorized approval. Verify one registration and one counted slot through branch switches, different logins, retries and renewals. Repeat existing concurrent server, replacement and last-slot tests. Simulate network loss, interrupted multi-branch commits, duplicate sync delivery and reconnect after revocation. Verify existing installations keep their credentials and subscriptions throughout any rollout.

## [Desktop activation](DESKTOP_ACTIVATION.md)

The current Electron client consumes one branch-designated code and displays the connection branch. This step does not grant user access. Main Server ownership remains scoped to one branch. The branch selector and effective-access checks remain future work.

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

A local device license is specific to its registration. It grants no employee roles, cross-branch authority or remote mutation rights. A branch service must verify its own license and local permissions.
