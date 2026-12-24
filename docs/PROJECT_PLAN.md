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

Partial areas include onboarding by private link, authenticated session recovery, multi-company profile editing, member removal by deactivation and grant removal, manual plan assignment and dashboard queries. Plan and branch selectors currently load the first 250 choices. No automatic email delivery, company logo upload, owner transfer, TOTP replacement or deployment-mode change is provided. Subscription renewal, upgrades, downgrades, cancellation, suspension, default lookahead and automatic expiry enforcement await business approval. No customer business records are exposed.

Before release test a real Neon development branch, production-like Access controls, real authenticators and recovery procedures, concurrent writes, rollback, capacity limits and permission policies. Review billing rules before adding transitions. Local service enrollment, synchronization, offline licensing, payment gateways and GST invoicing remain later work.
