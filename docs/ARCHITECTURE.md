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
