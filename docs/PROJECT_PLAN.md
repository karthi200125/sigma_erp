# Project plan

1. Foundation. Four app entry points, package boundaries, basic tests, build scripts and documentation. Require clean CI and platform smoke checks before release.
2. Phase 2.1 adds identity and tenant schemas, migrations, development fixtures and an operator bootstrap. Phase 2.2 adds cloud sign-in, session lifecycle and authorization guards. Approve grants and validate deployment controls before releasing protected business resources.
3. Plan storage migrations, provisioning, backups, service lifecycle and LAN enrollment. Prove restore and isolation.
4. Prototype outbox replay and offline recovery with synthetic fixtures. Validate failure modes and remote access policy.
5. Select the first business workflow with stakeholders. No workflow rules are defined here.

## Foundation verification on Windows

Node 24.14.0 on Windows x64. Frozen install, type checks, lint, Vitest and all four builds passed. Playwright checked a built Electron window and the development renderer showed the version through IPC. Both local HTTP processes answered health requests. Metro started and Android assets exported. Expo dependency validation passed. Device testing, signed installers, live Neon/R2 access and hosted CI are unverified. No deployment was performed.

## Phase 2.3 status

Implemented for local evaluation are the branded online shell, password and MFA flows, customer provisioning and invitations, basic profile and membership operations, company and branch status controls, platform invitations, draft and published plans, initial terms, manual payments, dashboards, audit browsing and preferences. System Health shows only API liveness. Licenses, updates, support and backup monitoring are placeholders.

Partial areas include onboarding by private link, authenticated session recovery, multi-company profile editing, member removal by deactivation and grant removal, manual plan assignment and dashboard queries. Plan and branch selectors currently load the first 250 choices. No automatic email delivery, company logo upload, owner transfer, TOTP replacement or deployment-mode change is provided. Cloud subscription transitions and capacity rules are implemented for isolated evaluation. See [verification](PHASE_2_3.md). No customer business records are exposed.

Before release test a real Neon development branch, production-like Access controls, real authenticators and recovery procedures, concurrent writes, rollback, capacity limits and permission policies. Local service enrollment, synchronization, offline licensing, payment gateways and GST invoicing remain later work.

## Phase 2.4.1 and future distribution

The backend supports one-time codes, device credentials, company-wide device limits, local server authority, trial start, replacement, revocation and history. See [activation](ACTIVATION.md). The admin portal, public website customer portal and company desktop settings will all call the same activation service. Super Admins can assist with registration and manual subscription assignment. Verified company owners will issue codes through the website. Authorized owners and company administrators will issue them from desktop settings.

Plan self-service company registration with verified email and mobile onboarding, automatic pending trial assignment, a published plan catalogue, customer account management, software downloads and private code delivery. Desktop and management screens, the Windows installer, LAN discovery, delivery channels, payment gateway and synchronization are separate future work.

## Future business modules

- Legacy software migration, Excel and CSV imports, opening balances and historical data migration.
- Banking integration, direct bulk NEFT payments, approval workflows and automatic payment reconciliation.

These modules require their own requirements and approval. No banking or import code is included here.

## Phase 2.3 catalogue refinement

Plans & Features supports unused-plan correction, separate revision drafts, publication history, duplication and archival with restoration. See [manual verification](PHASE_2_3.md#plans-and-features-walkthrough). No new commercial modules or Phase 2.4.2 work are included.

## Phase 2.4.2 ? Super Admin licenses and devices

The [operator portal](PHASE_2_4_2.md) now manages device registrations and code history from both the license directory and company details. It includes reversible account bans, enrolled-owner transfer and device blocking. Staging sign-in with hosted Render and MFA still requires operator confirmation.

## Phase 2.4.3 ? Desktop activation

[Windows activation](DESKTOP_ACTIVATION.md) includes protected registration, retry, online verification and setup-pending routes. Live redemption needs an authorized test company. Signed offline licensing follows in Phase 2.4.4.

Future self-service will connect public registration and subscription purchases to verified payment, automatic company provisioning and first-device activation. Owners will issue additional codes, manage devices and authorize replacements under existing Super Admin controls.

## Before branch selection

Review [company activation and multi-branch access](MULTI_BRANCH_ACCESS.md) before adding user access. Separate the connection branch from authorization in cloud and local APIs, add owner-managed scopes and module operations, then expose the authorized branch selector and All Branches in the future ERP shell. Validate cross-branch ownership and offline visibility before enabling those operations.

### Phase 2.4.3 follow-up

[Registration recovery](DESKTOP_ACTIVATION.md) supports fresh codes after eligible permanent revocation, preserves setup and retains block enforcement. Signed offline licensing remains outside this phase.

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

Cloud issuance, local validation, periodic verification, restricted fallback and Super Admin reporting are implemented. Enable signing only after deployment configuration and client key pinning. Business modules, sync, employee authentication and service installation remain out of scope.

## Phase 2.5.1

Implemented the development [loopback storage and authorization foundation](LOCAL_SERVER.md), transactional outbox and staged Main Server readiness. Phase 2.5.2 must supply trusted resumable enrollment before readiness enforcement. Customer storage, service installation, LAN pairing, sync, [mandatory backup, security monitoring and disaster recovery](DATA_PROTECTION.md) remain future work.

## Phase 2.5.2

Partial delivery. Deployment-aware setup and service verification are in development. Close only after SQLCipher, cloud reconstruction, machine enrollment, signed installation and end-to-end readiness pass. Controlled LAN pairing is tracked below. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.2A

SQLCipher integration is isolated to qualification. The original recovery requirement has been revised below. Do not enable staging enrollment or readiness enforcement. See [SQLCipher implementation and verification](SQLCIPHER.md).

## Phase 2.5.2B and 2.5.2C

Controlled development uses encrypted automatic setup on a disposable Windows runner. Customer release remains blocked by signed installation, trusted production bootstrap, real reboot qualification, synchronization and tested reconstruction with a new key. Old-key and backup-file recovery are deferred. LAN, synchronization, restoration and owner authentication remain outside this implementation. See the [controlled setup guide](MAIN_SERVER_SETUP.md#controlled-development).

## Phase 2.5.3

Controlled workstation connectivity includes discovery, pairing, private-subnet firewall configuration and post-commit revision refresh. Actual multi-PC LAN performance, active Private-profile firewall behavior, reboot qualification and customer installation remain open. No synchronization, restoration or user authentication work is included. See [LAN security and verification](LAN.md).

## Phase 2.5.4

Controlled automatic and manual synchronization includes durable branch delivery, versioned cloud projections, encrypted background files and company controls. No business adapters, owner UI, live migrations or restoration. Release remains gated. See [sync policy and verification](SYNC_STRATEGY.md).

## Phase 2.5.5

Controlled checkpoint reconstruction, interrupted resume, scoped attachment recovery, authority transfer and progress reporting are implemented. Real deployment, module validation and customer release remain blocked. See [cloud restoration](CLOUD_RESTORATION.md).

## Phase 2.6.0 - Engineering foundation

Shared error, cache, refresh, knowledge and telemetry contracts, admin draft protection and conditional edits, LAN hint batching and the [definition of done](../AGENTS.md) are in place. See [engineering](ENGINEERING.md) and the [feature index](FEATURES.md).

Future feature phases must supply domain-specific checks, help, search handlers, targeted updates and offline tests. The future Command Center, mobile persistence and cloud push require their own implementation phases. Operations and production qualification must cover provider collection, expense and alert management, measured workload budgets and all earlier release blockers. No restricted staging capability is enabled by this work.
