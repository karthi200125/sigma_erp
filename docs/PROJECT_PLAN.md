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

## Phase 2.6.0B - Additional engineering and business foundations

The Phase 2.6.0A baseline is 05e7f8b. Phase B adds tested same-unit exact totals and guarded directory CSV generation. The [business contracts](ARCHITECTURE.md#business-foundations-for-module-authors), [storage requirements](DATABASE.md#business-records-and-posting-requirements), [integrity checks](ENGINEERING.md#integrity-checks-and-resolution) and [upgrade gates](ENGINEERING.md#upgrade-and-compatibility-gates) are specifications. They introduce no business workflows, new runtime permissions, infrastructure, migrations or deployment gates.

## Delivery register

Desktop order is Phase 2.6.2 authentication, [Phase 3.1A common shell](DESIGN_SYSTEM.md), then Phase 2.6.3 Employee Management. Keep business dashboards and full Universal Smart Search in their own phases.

Use this index for current status. Earlier phase entries describe their original scope. Later controlled verification supersedes older placeholder descriptions only for the tested paths. [Decisions](DECISIONS.md) records approvals. Linked guides own detailed requirements, tests and remaining exceptions. Preserve their open items even when summarized here. On each change update affected rows, prerequisites and evidence. Record superseded decisions explicitly. A trigger identifies when work is due and does not authorize starting it.

| Area and current evidence                                                                                            | Trigger and remaining work                                                                                                                                                                                                                                                                                                                                                             | Acceptance before closure                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Company settings](COMPANY_SETTINGS.md) controlled                                                                   | Phase 2.7 shares online owner setup and settings. Apply the AGENTS feature checklist at each new module. Universal search, quick actions, print and export services, offline projections, cloud recovery and live updates depend on their owning infrastructure.                                                                                                                       | Verify concurrent saves, restore and hardware displays before release. Hosted migration 0013 and protected key provisioning await approval.                                                       |
| Engineering foundation implemented in controlled builds                                                              | Each feature must follow [AGENTS](../AGENTS.md), [engineering](ENGINEERING.md) and [feature help](FEATURES.md). Extend checks and registration with the feature.                                                                                                                                                                                                                       | Review requirements, denied cases, audit, incident recovery, concurrency, docs, CI and performance evidence.                                                                                      |
| [Super Admin](PHASE_2_3.md) and [device controls](PHASE_2_4_2.md) implemented for evaluation                         | Before customer rollout qualify hosted sign-in, Render and MFA, invitations, multi-company profile restrictions, recovery, TOTP replacement, selector pagination, company branding and authorized deployment-mode changes.                                                                                                                                                             | Test real authenticators, protected access, negative grants, large directories, plan snapshots, concurrent limits, audit and recovery. Preserve assisted registration and assignment.             |
| [Identity and branch scope](MULTI_BRANCH_ACCESS.md) partial                                                          | Owner setup is implemented for controlled use. Before ERP access implement owner sign-in, employee authentication, offline session controls, configurable roles, operation grants, optional device restrictions, branch selector and All Branches. Resolve current explicit grants versus owner-wide access.                                                                           | Test tenant and branch denial, applicable device limits, offline expiry, authoritative transfers, cached freshness and restricted exports.                                                        |
| [Public distribution](ACTIVATION.md) deferred                                                                        | At customer portal and desktop settings delivery reuse the activation service. Add verified email and mobile onboarding, self-service registration, pending trial, published plans, account controls, downloads, private delivery, payment gateway and replacement controls.                                                                                                           | Test scoped issuance from all three entry points, revocation, duplicate activation, real delivery and verified payment before provisioning.                                                       |
| [Activation recovery](DESKTOP_ACTIVATION.md) and [offline licenses](OFFLINE_LICENSING.md) implemented under controls | Before distribution verify hardware protection, signing, key pinning and rotation, proxy configuration, real device enrollment, renewal, trial and restriction behavior.                                                                                                                                                                                                               | Exercise interrupted retries, missing credentials, blocked registration, clock rollback and delayed disconnected revocation.                                                                      |
| [Setup](MAIN_SERVER_SETUP.md), [SQLCipher](SQLCIPHER.md) and [LAN](LAN.md) controlled                                | Before installing for customers qualify trusted production provisioning, service enrollment, readiness enforcement, installer, firewall, antivirus monitoring, reboot, uninstall and physical multi-PC discovery. Keep customer storage locked.                                                                                                                                        | Prove signed install, key isolation, service recovery, authorized pairing and reconnect after network change, concurrent clients and no duplicate authority.                                      |
| [Sync](SYNC_STRATEGY.md) and [restoration](CLOUD_RESTORATION.md) controlled                                          | Before live enablement obtain migration and gate approvals. Qualify real Neon and R2, Worker limits, scalable proof indexes, recovery-key protection and rotation. Add authenticated sync panel and per-module adapters as features arrive.                                                                                                                                            | Prove interrupted upload, queue drain, authorization, old-writer fencing, replacement hardware, scoped file recovery, domain reconciliation and late unsynced evidence handling.                  |
| [Independent backups and disaster recovery](DATA_PROTECTION.md) deferred                                             | Before production approve retention, budgets and recovery targets. Deliver rotating external SSD, independent LAN host, encrypted historical cloud snapshots, old-key and portable recovery, ransomware protection and backup monitoring.                                                                                                                                              | Exercise real loss, corruption, restore from independent history and key rotation. Show backup health and preserve prior evidence.                                                                |
| [Company access](USER_MANAGEMENT.md) controlled                                                                      | Phase 2.6.3A refines five Settings pages. Access now uses four color-coded tabs and scoped page and module controls. Future modules remain previews. Verify migration 0012 separately before hosted use.                                                                                                                                                                               |
| [Desktop experience](DESIGN_SYSTEM.md) shell implemented                                                             | Phase 3.1A delivers the frame, keyboard navigation, appearance menu, independent zoom and three densities. Verify physical high-DPI screens and Tamil touch input before release. With first entry screens deliver multiple workspace tabs, favorites, recent items, durable protected draft recovery, Excel-style entry, advanced tables and Quick Create, Quick View and Quick Edit. | Test permission changes, offline conflicts, focus, accessibility, large tables, restart and cross-user draft isolation.                                                                           |
| Knowledge metadata partial                                                                                           | With each screen register Tamil and English aliases, reviewed translations, contextual help and guided training. At Command Center delivery add Universal Smart Search, authorized deterministic queries, forecasts and recommendations without AI APIs.                                                                                                                               | Verify approved formulas and real scoped results, typographical tolerance, language review and no unauthorized results or actions.                                                                |
| Client and realtime foundations partial                                                                              | At mobile and cloud push phases qualify persistent encrypted mobile caching, actual mobile devices, authorized invalidation, Cloudflare Durable Objects and WebSocket Hibernation.                                                                                                                                                                                                     | Test offline expiry, logout cleanup, wake authorization, missed events, cost and fan-out without cloud-dependent LAN.                                                                             |
| Transaction modules deferred                                                                                         | Before first posting approve each lifecycle, maker-checker, configurable rules, units, wages, material flows, fiscal periods, numbering, ledgers, valuation, GST invoicing and tax or TDS handling.                                                                                                                                                                                    | Require reproducible snapshots, duplicate and reversal tests, period closure, stock and financial reconciliations, disconnected numbering and branch handoffs.                                    |
| [Jobs and files](ARCHITECTURE.md#shared-file-and-print-operations) deferred except directory CSV                     | First long operation needs durable execution and notifications. Migration phase covers existing software, Excel and CSV, opening balances and historical records. Phase 3.1B owns shared Excel/PDF export, print preview and centralized printing. Later reports use these contracts for CSV, bilingual output and controlled reprints.                                                | Validate preview, interrupted resume, duplicate import, source totals, restricted artifacts, printer alignment and job cancellation.                                                              |
| Banking deferred                                                                                                     | At payments integration approve provider, UPI, direct bulk NEFT, approvers and automatic reconciliation.                                                                                                                                                                                                                                                                               | Test duplicate settlement, maker-checker separation, unknown provider outcomes, statement matching and audited reversals.                                                                         |
| [Operations](ENGINEERING.md#monitoring) partial                                                                      | Before operational rollout add provider monitoring for Workers, Durable Objects, Neon, R2 and integrations, quotas, expenses, alerts, support access and incident handling.                                                                                                                                                                                                            | Verify source labels, reset periods, remaining capacity, last-reported state, deduplication, acknowledgement and resolution.                                                                      |
| [Security](SECURITY.md) and [staging](STAGING.md) partial                                                            | Before release qualify isolated environments, pooled PostgreSQL RLS, tenant policies, session and audit protections, privacy, temporary support, dependency scans, license clearance and signed staged updates.                                                                                                                                                                        | Test restricted roles, expired grants, secret rotation, rollback compatibility and interrupted upgrades. Require real environment evidence before removing restrictions.                          |
| [LOCAL laptop development](LOCAL_LAB.md) controlled                                                                  | Phase 2.6.1B uses a dedicated lab directory in the Windows user profile and managed Node process for disposable tests. Keep hosted enrollment, sync, restore and production installation locked.                                                                                                                                                                                       | Before physical pairing qualify isolated shared API, LAN host, TLS, discovery, firewall consent, background startup and two computers. Review signed developer installer distribution separately. |
| Operational device retirement deferred                                                                               | Before supporting any active workstation or Main Server change, approve decommissioning, migration, user-session invalidation, data retention and secure destruction procedures.                                                                                                                                                                                                       | Verify independent restore, unsent work reconciliation, writer fencing, signed grant expiry, key custody and audited disposal on physical hardware.                                               |
| [Performance](ENGINEERING.md#performance-qualification-goals) targets only                                           | Before production optimize frontend bundles and measure startup, reports, search, sync and recovery with physical LAN, concurrent users and 800 to 5,000 looms.                                                                                                                                                                                                                        | Record repeatable p95 and p99, failures, integrity, resources and regression evidence. No production capacity claim from CI.                                                                      |

## Phase 2.6.1 - Company owner setup

Implemented [online setup](DESKTOP_ACTIVATION.md#company-owner-setup) from a prepared desktop using existing activation, private invitations and credential services. Controlled checks cover invitation eligibility, duplicate and interrupted requests, login routing, workstation restrictions and identity isolation. A Windows Electron test uses simulated HTTP. Real customer installation, private delivery automation, hosted end-to-end qualification, authenticated owner and employee sessions, onboarding, branch selection and the ERP dashboard remain deferred. Preserve all existing staging and production gates.

## Phase 2.6.1A - Registration change

Controlled [pre-provisioning changes](DESKTOP_ACTIVATION.md#change-registration-on-windows) preserve device history and separate administrator revocation from fresh activation. Verify a disposable LOCAL to CLOUD change, restart, duplicate delivery, isolation, protected storage rejection and same-scope recovery. No staging gate changes.

## Phase 2.6.1B - LOCAL development provisioning

[Windows console recovery](LOCAL_LAB.md#resume-after-a-stalled-windows-console) covers blocked terminal output, API probes, lost activation responses and authorized checkpoint replay. Verify a single device after a dropped response, stable database identity across restart and rejection after revocation on the disposable Windows runner. Keep manual acceptance of existing profiles separate from CI evidence.

See the [laptop guide](LOCAL_LAB.md) and [development boundary](DECISIONS.md#local-development-provisioning). The isolated Windows desktop exercise uses lab Super Admin MFA, real Hono requests, persisted PGlite, device activation, SQLCipher and a signed grant. It forces one interruption after migration, resumes setup, enrolls the machine, verifies local authority and the owner invitation, reopens the same database and tests revocation. CI service installation remains separate. Human acceptance on a second computer, power loss, real hosted provisioning and production installer qualification remain open. Stop at owner login.

## Phase 2.6.2 - Owner and employee authentication

[Desktop authentication](DESKTOP_AUTH.md) covers company login, employee credentials, bounded offline verification and a minimal session screen. Windows disposable owner and employee sign-in, restart, simulated disconnection and isolated CLOUD credential tests passed. Physical LAN and hosted qualification remain pending. Employee management and business modules are outside this phase.

## Phase 3.1A - Common desktop shell

[Permanent visual standard](DESIGN_SYSTEM.md) and [session integration](DESKTOP_AUTH.md). Use the screenshot before the older prototype. Compared the 1366 by 768 capture with the approved screenshot. The offline Electron fixture in tests/shell.spec.ts also verified 1280 and 1920 widths, simulated 125% and 150% scaling, permission changes, search and lock. Verify identity flows in the disposable Windows LOCAL lab. Confirm physical Windows scaling and assistive technologies before production. The next employee management task must reuse this shell.

### Appearance refinement and next delivery triggers

The Windows shell and appearance tests exercise isolated profiles, saved zoom, keyboard reset, density, navigation and simulated scale factors. Keep physical 125% and 150% displays, touchscreen, accessibility and mixed-monitor changes on the release checklist.

Phase 3.1B is documentation only here. Follow [shared file and print operations](ARCHITECTURE.md#shared-file-and-print-operations). Desktop and tablet require complete ERP functionality. Phones receive selected functionality. One future React Native application must adapt to phones and tablets with touch-oriented tablet layouts. Neither mobile implementation nor Phase 2.6.3 is in this refinement.

## Phase 2.6.3 - Company user management

[Company access](USER_MANAGEMENT.md) follows the common desktop shell. Controlled desktop implementation includes the directory, access, job templates, sessions, registered device visibility and owner audit history. Hosted migration and company onboarding remain out of scope.

## Phase 2.6.3A - Employee settings usability

Controlled implementation under the [existing company administration decision](DECISIONS.md#phase-263---company-administration). [People & access](USER_MANAGEMENT.md) reuses the existing management commands and authorization. Read requests can include reported session and activity details. No new migration. Windows disposable lab verification covered the five pages, keyboard changes, discard, authorization and restart. Electron rendering checks used 1280 by 720, 1366 by 768 and 1920 by 1080 plus emulated 125% and 150% scaling. A renderer fixture covered 300 employees, long names, empty results and conflict retention. Physical display qualification, high-volume production testing and hosted approval remain open. Company onboarding is outside this delivery.

## Phase 2.7 - Company onboarding and settings

Controlled [company setup](COMPANY_SETTINGS.md) follows the [approved decisions](DECISIONS.md#phase-27---company-settings). Disposable checks covered shared progress, activation scope, employee denial, administrator read scope, stale versions, masking and encrypted images. Renderer checks used an isolated Electron profile and simulated IPC at 1280 × 720, 1366 × 768 and 1920 × 1080 with additional 125% and 150% emulation. Physical multi-computer testing, live database upgrades, private key recovery, hosted storage and production acceptance remain open. Keep platform management separate and retain the future feature checklist in AGENTS.md.
