# Architecture

## Implemented

Electron owns native window lifecycle. Its sandboxed React renderer reads the application version through preload. Expo Router owns a separate mobile view. Neither UI needs a reachable API to launch.

Both Hono apps expose GET /api/v1/health and /api/v1/openapi.json. Health reports process liveness only. Node opens SQLite only in explicit local Main Server development mode. Wrangler uses local R2 emulation. The optional Neon factory is deferred until data access is needed.

## Deployment targets

The [staging deployment](STAGING.md) uses the repository root Wrangler configuration for a single Cloudflare Worker. Workers Static Assets serves Vite's `apps/admin/dist` output. Browser navigation falls back to the React entry point. The Worker runs Hono first for `/api` and `/api/*`, including requests with navigation headers. API errors therefore remain API responses. Only the Worker talks to the dedicated Neon staging project. The application does not need a second frontend host, CORS proxy or public database credentials.

Local development still uses the application-level Wrangler configuration and Vite proxy. No staging storage binding points at the emulated development bucket.

| Mode       | Planned path                                           | Authoritative write location |
| ---------- | ------------------------------------------------------ | ---------------------------- |
| LAN        | Multiple desktop clients to one branch Windows service | Branch SQLite                |
| Standalone | Desktop to same-machine service over loopback          | Branch SQLite                |
| Cloud only | Desktop to Worker                                      | Neon                         |
| Mobile     | Expo to Worker                                         | Subject to branch authority  |

No service installation, discovery, endpoint enrollment, remote writes or replication is active. Future LAN events originate at the service. Cloudflare Durable Objects could coordinate WebSocket connections by authenticated company and branch. Reconnects must recover missed changes via REST cursors.

## Package boundaries

- types describes scope. validation validates runtime shapes. domain holds pure calculations. permissions reserves pure policy evaluation. utils is reserved for general helpers.
- api-contracts owns HTTP paths and OpenAPI routes. api-client consumes path-only exports and validates responses. Keep server imports out of that entry point.
- db-sqlite and db-postgres own dialect-specific tables and migrations. Apps supply drivers. sync-core reserves transport-independent sync types and replay logic.
- design-tokens shares values. ui-desktop holds shadcn-style components. Mobile uses React Native primitives. Keep text separate from identifiers and allow Tamil fallback fonts, multiline labels and locale-aware formatting when translations are introduced.
- config supplies strict TypeScript settings. Root tooling owns lint and formatting.

## Identity foundation

The company is the tenant. Shared types and Zod contracts describe client-safe profiles, membership and scope. The permissions package owns stable keys and development templates. Database models stay server-side. Local Node applies branch migrations before listening. PostgreSQL management runs in a separate Node CLI. Customer requests use Neon HTTP. Interactive admin transactions use a per-request Neon WebSocket pool. See [database](DATABASE.md) for ownership. The Worker now exposes cloud authentication.

## Planned product workflow

Company registration -> Owner invitation -> Trial or subscription -> Device activation -> Owner onboarding -> Employee creation -> Daily employee login.

Registration will issue a one-use, expiring invitation tied to the intended company and owner email. Redeeming it must establish the initial owner securely. The portal now creates companies and issues setup invitations. Each computer will redeem a separate single-use activation code under subscription device limits. The device identifies its company and designated local connection. Main Server authority stays branch-specific. A desktop connection does not define the signed-in user's branch permissions. The current branch-bound session adapter still needs the changes in the [multi-branch review](MULTI_BRANCH_ACCESS.md). A computer never receives user roles.

In server mode an independent Windows Service will own local storage and authentication. LAN clients will use the enrolled service over authenticated TLS. Cloud clients will connect directly to the Worker. Logout must leave device registration and the service running. Onboarding and the Windows installer remain planned. [Electron activation](DESKTOP_ACTIVATION.md) uses main-process device authorization and a typed preload bridge. The renderer receives display fields only.

## Online administration

apps/admin is an independent SPA. It shares branding, design tokens, the browser client and Zod contracts. It never imports Worker or database drivers. The client uses same-origin requests under /api/v1/admin. Each request runs in the existing Worker against PostgreSQL. Hono validates origin, challenge or session and platform role. Mutations and their success events commit together. Local customer services have no admin endpoints. The portal exposes platform metadata and membership management only.

## Activation and customer distribution

The Worker owns one activation service for all entry points. The Super Admin route verifies the platform role, origin, session and fresh MFA. Customer issuance accepts an active owner session for the future website, or a company owner or administrator acting on an authorized workspace from ERP settings. The server resolves role and branch assignments from PostgreSQL. No request can choose its privilege level. Customer paths currently expose issuance only. The desktop branch-bound session adapter still relies on the existing development workspace configuration.

The future public website will support self-service company registration, verified email/mobile onboarding, automatic pending trials, published plans, account management, software downloads and private activation-code delivery. Super Admin-assisted registration and manual assignment remain available. Neither a delivery channel nor the website is implemented in this phase.

An activation transaction acquires the same company lock as subscription changes, verifies the branch, resolves cutover and validates capacity. It atomically records the registration, retires any predecessor, consumes the code, starts an eligible trial and audits the result. Online workspace retrieval checks the independent device credential. A local server registration identifies authority only. It conveys no LAN address, user role or offline license. See [API and retry protocol](ACTIVATION.md).

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

The existing Worker signs short-lived device grants using Ed25519. Electron main owns trust pins, encrypted storage and revalidation. The local branch authority verifies its own grant before checking independent local user permissions. A signed grant never selects another authoritative branch.

## Phase 2.5.1

The [local server](LOCAL_SERVER.md) owns one database per local branch across single-PC and multi-PC deployments. Workstations use APIs only. Cloud-only branches have no local authority. [Independent backups, server fencing and recovery](DATA_PROTECTION.md) are mandatory before customer rollout.

## Phase 2.5.2

Windows SCM hosts a fixed Node payload in isolated verification. The Electron vault records setup progress. Only the service identity can report readiness. Release packaging and secure enrollment delivery remain blocked. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.2A

The Node service owns a dedicated SQLCipher native addon. Electron shares neither the module nor key material. Qualification keeps the recovery prerequisite closed. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Phase 2.5.2B and 2.5.2C

The authorized development path connects desktop activation and checkpoints to the isolated SCM installer. The service owns SQLCipher, a separate machine identity, the verified grant cache and readiness reporting. The desktop never receives the machine credential. Future cloud reconstruction uses a fresh local key and synchronized Neon records. Old-key recovery is deferred. See the [controlled setup guide](MAIN_SERVER_SETUP.md#controlled-development).

## Phase 2.5.3

The Node-only @saree/lan workspace shares discovery, TLS channel binding and WebSocket pairing between Electron main and the authoritative Windows service. Hono serves a scoped revision endpoint. The management API remains loopback-only. See [LAN security and verification](LAN.md).

## Phase 2.5.4

The enrolled Main Server owns one background flight against the transactional Hono API. Branch-owned events append to PostgreSQL. Only scoped cloud-owned projections flow back. Apply the centralized restrictive policy for every future optional feature. See [sync policy and verification](SYNC_STRATEGY.md).

## Phase 2.5.5

Main Server readiness fences the old writer, stages a separate encrypted database and resumes from the verified immutable cloud prefix. One-time replacement and service authorization remain separate. See [cloud restoration](CLOUD_RESTORATION.md).

## Shared reliability boundaries

[Engineering](ENGINEERING.md) defines the api-contracts reliability, knowledge and monitoring exports. Clients own presentation and cache lifetime. Domain services own authoritative validation and commits. Notifications only trigger reads. The [feature guide](FEATURES.md) links operational procedures.

## Business foundations for module authors

Phase 2.6.0B specifies contracts for future modules. Implement a narrow, typed contract with the first approved consumer. No generic workflow interpreter, accounting engine or new service is required. [Storage invariants](DATABASE.md#business-records-and-posting-requirements) and [engineering](ENGINEERING.md) apply at every boundary.

### Lifecycle and approval contract

| Contract             | Minimum information                                                                                                                                                                                                             |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Definition           | Module and version, applicable states, explicit allowed edges, operation permission per edge, authority, invariants and applicable policy references                                                                            |
| Transition request   | Target, expected version and source state, requested action, operation ID, business date and required reason or evidence                                                                                                        |
| Approval requirement | Effective policy version, scoped operation, threshold basis, exact unit and amount, comparator including equality, ordered stages where needed, eligible checker grants, required distinct decisions and separation constraints |
| Decision             | Immutable target revision and input digest, policy version, server-resolved maker and checker, stage, decision, reason, authority and time                                                                                      |
| Outcome              | New state and version, posting or correction references, audit and outbox IDs, replay receipt                                                                                                                                   |

Vocabulary includes draft (editable), submitted (awaiting review), approved (decision recorded), posted (ledger effects committed), completed (obligations fulfilled), rejected (review failed) and cancelled (stopped with evidence). Each module selects its own subset and explicitly approves edges. An example for review is draft to submitted, submitted to approved or rejected, approved to posted, then completed. This grants no transitions by default. Define resubmission and cancellation sources separately. A posted document cannot be edited, erased or unposted by changing its status. Use linked corrections and reversals preserving the original.

Derive principals from verified sessions. Check permissions for the specific operation and branch on every transition. Evaluate thresholds on authoritative inputs inside the write transaction. Reject missing policies, stale revisions, duplicate decisions and self-approval where maker-checker applies. Sensitive approvals require separation of duties even for administrators. Bind approval evidence to exact content. A material edit invalidates prior decisions. Re-evaluate policy applicability, grants and prerequisites at posting. No offline action can skip a required remote approval. Verify threshold boundaries, simultaneous checkers, denied actors, stale approvals and audited corrections.

### Typed configuration

Use existing entitlements, feature switches and permission services. Introduce typed domain settings only with approved consumers. A definition identifies key, schema version, validated value type, permitted scopes, default source, delegation, effective business-date interval, author, approval and revision. Resolve one applicable version per scope and record the resulting values and sources on the transaction. Reject conflicting intervals. Preserve historical revisions after corrections.

Platform safety, license and subscription constraints bound all lower scopes. Company rules may delegate branch overrides explicitly. Role grants restrict operations. Personal preferences cover presentation only. A user preference cannot relax required fields, validation, approvals, stock rules or numbering. Never disable tenant boundaries, audit, authorization, period locks or ledger integrity. Enforce the restrictive intersection. Fail closed on unknown mandatory settings or stale policy without approved offline validity. Reuse synchronized scoped projections. Configuration is data validated against allowlisted schemas, never executable expressions.

Approval thresholds, wage and material rules, required fields, units, rounding, stock restrictions, numbering and allowed workflow edges each require their own review, effective-date tests and offline distribution policy. Distinguish an unset value from explicit zero, unlimited or disabled. Existing subscription snapshots remain independent.

### Durable work and notifications

A job record needs scoped ID, kind and version, authority, requesting principal, deduplication key, input snapshot reference, state, attempt, lease owner and fencing revision, expiry, checkpoint, completed and optional total units, cancellation request, next attempt, safe failure code, incident and result reference. Commit enqueue with the initiating transaction. Claim by conditional lease. Only the current holder can checkpoint or complete. Recheck permissions before execution, delivery and download.

Reuse the [sync worker](SYNC_STRATEGY.md) single-flight and checkpoint pattern. Keep replication ordering separate from unrelated queues. Local jobs run on the owning service for offline storage and local devices. Cloud jobs handle authorized cloud data and integrations. Keep bounded worker pools and per-tenant limits for memory, CPU, disk, network and time. Yield between chunks. Show progress without blocking the renderer. Resume interrupted jobs from verified boundaries. Cancellation stops at safe checkpoints and cannot undo a committed transaction.

For external effects persist a dispatch intent and stable provider reference first. Retry transient failures with bounded jitter and approved attempt budgets. On unknown delivery query provider status or reconcile evidence before resending. Hold unresolved or terminal failures for authorized review. Audit retries, cancellation and compensation. For example, a timed-out payment stays unconfirmed until matched. A printer accepting bytes cannot prove physical delivery.

An in-app notification references scoped recipient, event ID, category, template version, authorized destination, creation and read times. Deduplicate per recipient, event and channel. Track delivery receipts separately from read state. Recheck authorization on open. Hide sensitive details in previews. Add email, SMS or push only after channel, consent and retry rules are approved. Test worker death, lease expiry, repeat delivery, denied recipients, cancellation and recovery.

### Shared file and print operations

Phase 3.1B must provide common Excel and PDF exporters, print preview and one centralized printing service for applicable modules. Render approved templates in a dedicated document context at fixed scale using physical dimensions. Preview and final print must share the same authorized revision, pagination and font resources. Screen zoom, Windows scaling and density must never affect values, print geometry, PDF dimensions or spreadsheet content. Test identical outputs across display settings. The desktop shell has no print or export implementation in Phase 3.1A.

Use an authorized job with locale, immutable input revision, format and template version. Return progress, validation issues, counts, scoped artifact reference and expiry. Audit generation and access. Never pass arbitrary paths or executable templates.

- Import Excel, CSV or a future legacy adapter into isolated staging. Bind source fingerprint, mapping version, row identity and destination scope. Bound file, sheet, row and decompression sizes. Avoid macros, formula execution and external links. Validate encoding, required fields, types, units, references, dates, duplicates and totals. Preview inserts, skips and conflicts. Require authorized confirmation of the same preview. Stop on source or target drift. Use idempotent atomic units and checkpoints. Hide incomplete batches from posted views. Reconcile source counts, historical identifiers, balances, stock and open items before cutover. Prevent counting history again as opening balances.
- Export Excel, CSV and PDF from an authorized snapshot of filters, columns, branch set, cutoff, units and revisions. Apply field-level masking before generation. Stream large datasets in bounded pages and restrict temporary storage. Encode untrusted spreadsheet text as text, including formula-like prefixes. Recheck grant scope on download and expire artifacts. The current paged directory CSV detects repeated rows and count changes but cannot prove a single snapshot across requests.
- For printing capture document revision, approved template, language, paper dimensions, margins, printer profile and copy intent. Preview the same snapshot that is queued. Preserve issued originals and log authorized reprints with reason, actor, copies and outcome. Verify Epson LX-310 and other dot-matrix alignment, A4 pagination, challans, payment slips and labels on physical media. Check Tamil shaping and English text, font coverage and supported raster output before relying on device fonts. Make unsupported output visible and retain a safe preview.

## Desktop owner handoff

The existing prepared workspace invokes a narrow owner:setup preload method. The Electron main process checks sender, checkpoint, origin, connectivity and local pairing as applicable. It adds the protected registration and binding fields to POST /api/v1/devices/owner. The Worker reuses the workspace resolver, active company and subscription checks, trusted local readiness, rate limiting and shared invitation redemption. The strict request combines desktop identity, branch, license and one action. Status returns a routing state. Inspect accepts the private token and returns masked identity only on success. Complete accepts the token and password. It repeats authorization and consumes the invitation with the credential update and audit in one transaction.

The login entry point grants no session. Restart and interrupted delivery return to authoritative status rather than a cached account flag. See [owner setup](DESKTOP_ACTIVATION.md#company-owner-setup).

## Desktop shell

Phase 3.1A mounts the [desktop shell](DESIGN_SYSTEM.md) only inside a verified session, keyed by membership. Standalone setup and authentication remain available independently. Module selection, search and the current page exist only in renderer memory. Losing authorization, switching user or locking unmounts personal content. The common knowledge registry restricts page discovery and route resolution together. Preview pages are inert. A menu grants no backend access. Every future operation must reauthorize against the relevant authority.

The authenticated LOCAL response can carry a small sync summary from the existing synchronizer. Do not infer successful sync from connectivity. CLOUD workspaces have no local synchronization indicator. Use the current operating branch from the signed-in scope and preserve branch ownership restrictions until authorized switching is implemented.

## Company configuration

[Company Settings](COMPANY_SETTINGS.md) is an online-only extension of desktop management. Both CLOUD and LOCAL use the authenticated device transaction. Company locks serialize platform and company writes. Branch mutations share the platform service. No business database is created or changed on a workstation.
