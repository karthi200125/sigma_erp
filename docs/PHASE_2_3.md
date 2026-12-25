# Phase 2.3 verification

Status is open. No deployment or change to Neon, existing accounts or customer data was performed. Migration 0003_subscription_policy was subsequently applied to the configured development database to resolve the login schema mismatch. The read-only login lookup then passed. See [approved rules](DECISIONS.md#approved-subscription-and-capacity-rules) and [local test commands](DEVELOPMENT.md).

## Isolated checks

The route suites migrate fresh in-memory PostgreSQL databases using PGlite. The dashboard queries the same stored rows created through administrative commands. The tests use disposable accounts, invitations and sessions. Customer read, mutation and export probes exist only in tests.

- Administrator checks cover origin and login rejection, MFA enrollment, replay rejection, recovery replacement, refresh rotation, session revocation, password changes, logout and administrative access restrictions.
- Management checks cover onboarding, company edits and status transitions, branch and member capacity, last owner and active branch protection, role and assignment changes, invitation consumption, plan validation and publication, billing history, manual payments, settings, audit records and tenant boundaries.
- Lifecycle checks cover explicit trial authorization and extension, paid renewal timing, grace and read-only access, suspension, cancellation, reassignment, stale revisions, confirmed payments, overrides and both scheduled downgrade outcomes. Server time determines the effective state. No automatic billing job is needed.
- The browser exercise uses an ephemeral loopback server, built admin assets and a virtual authenticator. It does not contact a real authenticator or send email.

## Results

All 44 workspace tasks succeeded across lint, type checking, tests and builds. All 24 tasks in the targeted rerun also succeeded. The workspace run passed 11 tests and skipped two requiring a PostgreSQL URL. Both skipped checks passed separately. The identity suite passed 2 of 2 and the targeted cloud suites passed 4 of 4 using temporary PostgreSQL 17.12 on loopback and isolated PGlite databases. These counts overlap. The PostgreSQL lifecycle test launched competing branch additions, employee invitations and renewals. Each pair produced one success and one conflict. No real credentials were used.

The Edge walkthrough passed on an isolated origin with a virtual WebAuthn authenticator. It exercised TOTP setup, passkey registration and sign-in, reload, loading and retry after a simulated outage, empty search, CSV download, company and staff setup, branch editing, role changes, plan publication, trial extension, paid assignment, renewal, suspension, cancellation scheduling, payments, audit, preferences, health, mobile navigation and logout. It checked page overflow at desktop width and 385 pixels. Individual controls and other browsers still need exhaustive coverage.

## Remaining release checks

Exercise the intended identity proxy, real passkey devices and recovery runbook in an isolated staging environment before release. No disconnected enforcement, device activation, customer business export implementation or other Phase 2.4 work was attempted. See [project status](PROJECT_PLAN.md) for remaining portal limitations.
