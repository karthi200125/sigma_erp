# Phase 2.4.1 activation backend

Review migration 0004_device_activation and apply it to the intended database through the existing migration runner before starting this API version. The previous schema lacks columns and tables required by subscription checks. Keep the updated API and migration together. No new environment variable, service, bootstrap or MFA enrollment is required.

The current branch fields describe provisioning and workspace resolution. For the future distinction between company activation, desktop connection and Main Server authority, see the [multi-branch review](MULTI_BRANCH_ACCESS.md). Switching the selected branch must never require another activation.

## HTTP contracts

Use POST with application/json, HTTPS outside local development and no intermediary caching. The shared client-safe Zod contracts are exported by @saree/api-contracts/devices. The device routes, like the admin routes, are documented separately from the customer authentication OpenAPI document.

| Path                      | Authentication                                                          | Purpose                                                 |
| ------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------- |
| /api/v1/admin/devices     | Admin session, allowed Origin, X-Sigma-Admin header set to 1, fresh MFA | Manage company and branch registrations                 |
| /api/v1/devices/manage    | Bearer customer session                                                 | Issue codes for authorized branches only                |
| /api/v1/devices/activate  | One-time code in the body                                               | Enroll an installation or recover an interrupted result |
| /api/v1/devices/workspace | Authorization header with Device scheme and the device credential       | Resolve current workspace and entitlements              |

Management accepts a command object with action, companyId and branchId. Writes additionally require a top-level requestId UUID and confirm equal to the action. Generate a fresh identifier for each distinct command. A repeated successful write ID cannot retrieve a code. Revoke an undelivered code and issue another if necessary.

| Action          | Additional command fields               | Result                                                             |
| --------------- | --------------------------------------- | ------------------------------------------------------------------ |
| issue           | kind and a reason for platform issuance | code, codeId and expiresAt                                         |
| replace         | deviceId, reason                        | New code for the same branch and kind                              |
| revokeCode      | codeId, reason                          | Invalidate unused code                                             |
| block / unblock | deviceId, reason                        | Restrict or restore cloud eligibility while retaining registration |
| revoke          | deviceId, reason                        | Retire device and invalidate replacement codes                     |
| list            | Optional offset and size                | Branch registrations including retired devices                     |
| servers         | Optional offset and size                | Active branch server registration                                  |
| codes           | Optional offset and size                | Code metadata, consumption and replacement references              |
| history         | Optional offset and size                | Branch device audit history                                        |
| usage           | None                                    | Company-wide used, maximum and available slots                     |
| entitlements    | None                                    | Effective status, ends and terms                                   |

For Phase 2.4.2 apply migration 0006 before deploying. The four admin lists also support a company-wide view with branchId omitted. Optional search, status and device kind filters are applied before pagination. Lists return rows and a more flag. See the [operator guide](PHASE_2_4_2.md). Offset defaults to zero, size to 25, maximum 100. Only issue is available through customer management. Neither a device token nor a selected role in a payload grants management access. Every customer issuance requires an active branch assignment. A pending trial cannot authenticate a customer before activation. Use Super Admin issuance during this phase.

## Enrollment and interrupted responses

1. Assign a published plan with status TRIAL and pendingTrial true using the existing company.create or subscription.assign admin command. Omit dates and manualTrial. The existing assisted manual start remains in the API. Use [desktop activation](DESKTOP_ACTIVATION.md) to start a pending trial. Existing paid agreements and started trials continue without re-enrollment.
2. Issue a code for SERVER, DESKTOP or MOBILE. Deliver it privately. Never put it in a URL or diagnostic report. The device type must match, and the company and branch are resolved from the stored code.
3. Electron supplies kind COMPUTER for DESKTOP and SERVER codes only. The backend locks the matching code and uses its authorized kind for registration and retries. The client generates and securely retains an installationId UUID and a separate random 32-byte retrySecret encoded as 64 lowercase hexadecimal characters. Submit these with code and kind to activate. No employee credentials or workspace identifiers are required.
4. Store the returned credential in protected OS storage, then discard the temporary inputs. If interrupted, repeat the exact request before the original one-hour expiry. A matching live registration returns the same credential and refreshed workspace. A different secret or installation cannot recover it. After expiration, use authorized replacement if the original credential was lost.
5. Send the device credential using the Device authorization scheme with an empty JSON object to workspace for the original response. Electron sends `{"client":"desktop"}` to include companyCode and plan. Use the returned companyId, branchId, deploymentMode, licenseId, deviceId, kind, serverId, subscription, readOnly, ends and entitlements. The server ID can be null. A workspace is never an employee session. Enforce user permissions separately.

Invalid requests return 400. Activation failures use a generic 401. Permission failures use 403, management conflicts 409 and throttling 429. Service errors return 503. An unavailable cloud connection does not establish offline authorization.

## Verification

Run the cloud suite with no test URL for PGlite. To exercise concurrent transactions on PostgreSQL, use SAREE_TEST_DATABASE_URL pointing to a fresh disposable saree_test_ database. Never point this variable at an existing customer or development database. Run pnpm --filter @saree/cloud-api test tests/devices.test.ts. The fixture provisions its own users, subscriptions and credentials.

## Verification record

Phase 2.4.1 passed isolated backend verification. All 44 workspace tasks succeeded, including lint, type checks, tests, application builds and the Worker dry run. The standard run passed 12 tests and skipped two requiring PostgreSQL. Both skipped checks passed separately. On temporary PostgreSQL 17.12, the targeted activation, authentication and subscription run passed 4 of 4 including an embedded control, and the identity run passed 2 of 2. Counts overlap.

The device workflow ran on PGlite and PostgreSQL. It checked invalid, expired, revoked and replayed codes, identical interrupted retries, concurrent server and final-slot claims, tenant and branch isolation, customer role checks, trial timing, grace, subscription and company suspension, replacement rollback, credential retirement, upgrade and renewal continuity, downgrade limits, audit redaction and throttling. No migration was applied to Neon during this phase.

Ready for the next backend integration step after review. Existing Phase 2.3 release checks remain open. Physical device protection, production proxy configuration, disconnected behavior and the future client workflow were outside these tests.

## Phase 2.4.3 recovery

The desktop workspace check can include installationId, companyId and deviceId with client desktop. A denied check may return 401 RECOVERY_AVAILABLE for a matching retired installation eligible for enrollment. This signal grants no access. Historical revocation deletes the credential hash, so the service uses registration history solely to decide whether to offer the prompt.

For COMPUTER redemption include recovery with the prior deviceId and companyId and reuse the original installationId. Inside the company transaction the server checks current registration history, branch, company, kind, fresh non-replacement code and normal activation eligibility. The prior row remains revoked. Successful recovery records device.recovered against the retired registration and device.activated for the new registration. A matching interrupted recovery temporarily denied after commit returns 409 ACTIVATION_PENDING so the app keeps the retry inputs. The original expiry still applies. No migration or new secret is required.

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

An optional desktop version request enables signed authorization on the existing workspace check. Activation and recovery still require online validation. A missing signing key leaves online registration available.

## Phase 2.5.1

The standard Super Admin action selects Main Server for an unregistered local branch and Desktop after registration or for cloud-only branches. Mobile issuance stays unavailable. Pending codes grant no authority. Successful registration invalidates competing server codes. Blocked, revoked and replaced registrations retain history. Use authorized replacement for a live server. Resume setup using the same registration, never by creating another writer.

The optional Worker string REQUIRE_MAIN_SERVER_READY defaults to false for compatibility. Keep it disabled until Phase 2.5.2. True gates new local Desktop issuance and redemption on a live, unblocked server with matching successful device.setup.ready audit evidence. device.setup.started indicates incomplete setup. Neither event is emitted by activation. Existing registrations and cloud desktops remain usable. No setup wizard or public completion endpoint exists.

## Phase 2.5.2

Only a reserved service enrollment can transition setup through the disabled-by-default service endpoint. Keep both staging flags disabled until cloud reconstruction and trusted installation pass. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Incomplete registration release

POST /api/v1/devices/release checks the protected company, device and installation binding after administrator revocation. It cannot revoke, activate, read customer records or authenticate a user. The device API uses strict input validation, no-store and IP throttling. A release receipt is the stable audit event ID scoped to the retired registration. It can be retrieved again after interruption. No schema migration is needed.

The activation contract accepts a separate optional releaseId on COMPUTER requests without recovery. Recheck the latest registration, revocation and evidence under locks before accepting a fresh non-replacement code. Normal activation validates availability and consumes the code atomically. A successful change emits device.registration.changed. A retry of that same redemption still requires the original installation, code and retry secret. No receipt ever overrides the standard recovery scope checks. See [Windows steps](DESKTOP_ACTIVATION.md#change-registration-on-windows).
