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

## Plans and Features walkthrough

Use a disposable database with migrations through 0005 and an isolated Super Admin session. Never exercise these mutations on customer accounts.

1. Open Plans & Features. Verify that Features describes device registration, mobile and offline entitlement limitations and disabled future capabilities.
2. Create a draft. Check the INR default. Enter 10 monthly and 110 annually for a saving of 10, then 121 annually for a warning. Use 1.5 GB for 1500 MB and try 0.0001 GB to check rejection. Toggle Unlimited for devices. Check that only mobile and offline flags are selectable.
3. Publish the draft. Open the plan by name, check pricing, storage, version and counts, then unpublish, edit and republish it. This stays at version 1.
4. Assign to an isolated company. Reopen the plan and create a revision. Check that the old terms remain live until publication. Publish the revision. Compare version history and customer counts. Assign to another company and renew the first. Only the second should have the new price and limits.
5. Archive and check the new assignment picker, then restore. Duplicate under another name and check for a version 1 draft without customers. In two tabs try to save stale edits. Refresh after the rejected change.
6. Review the audit log for the successful commands. Confirm that a historical assignment still prevents unpublishing after a plan change.

The editor uses 1 GB = 1,000 MB. Values must convert exactly to whole MB. Earlier module text remains visible and read-only.

### Refinement verification

All 44 workspace lint, typecheck, test and build tasks passed. The default run passed 14 tests and skipped two PostgreSQL cases. A separate run of identity, authentication and plan suites with disposable PostgreSQL databases passed all six tests, including both skipped cases and the assignment versus unpublish race. The isolated Edge portal walkthrough passed with the new plan controls, disabled planned features, mobile flag persistence, revision history, archive, restore and duplicate actions. No customer database was migrated.

## Routed management pages

| Screen                                      | Path                                                                                                                            |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Company                                     | `/companies/:id/overview`, with sibling tabs `branches`, `users`, `subscription`, `devices`, `usage`, `activity` and `settings` |
| Company forms                               | `/companies/new` and `/companies/:id/edit`                                                                                      |
| Branch and member forms                     | `/companies/:id/branches/new` and `/companies/:id/branches/:child/edit`, or use `users` in place of `branches`                  |
| Plan catalogue                              | `/plans`, `/plans/features` and `/plans/:id`                                                                                    |
| Plan forms                                  | `/plans/new`, `/plans/:id/edit` and `/plans/:id/revision`                                                                       |
| Platform user, preferences and subscription | `/platform/:id`, `/settings/edit` and `/subscriptions/:id`                                                                      |

Use the company Settings tab for account status actions. The list API accepts an optional UUID `recordId` for companies, plans, platform users, subscriptions, branches and members. Branch and member requests still require the parent company ID. All calls go through the existing authenticated admin endpoint.

The isolated Edge walkthrough covers direct reloads, history navigation, breadcrumbs, cancelling a confirmation, and all eight company sections at 385 by 810. It checks the last active branch, fills the test agreement, and checks that editing remains available. Phase 2.4.2 adds [device controls](PHASE_2_4_2.md) to the company section. Reloading an editor restores saved data only.
