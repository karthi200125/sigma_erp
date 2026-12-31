# Desktop activation · Phase 2.4.3

## Windows development

Use the repository Node and pnpm versions and an interactive Windows desktop. From the repository root in PowerShell run

```powershell
pnpm install --frozen-lockfile
$env:DESKTOP_API_ORIGIN = 'https://sigma-erp-staging.skarthikeyan25052001.workers.dev'
pnpm --filter @saree/desktop dev
```

The unpackaged developer app defaults to that staging Worker. Set the public origin in the process environment before launch or build. Use an HTTPS origin without paths, trailing slash or embedded credentials. Only unpackaged local testing permits loopback HTTP. Packaged builds require an explicit HTTPS origin at build time and ignore runtime overrides. Changing origin on a registered profile fails closed. Use a separate Windows test profile per environment. Cloud database, MFA and password-service secrets never go into Electron.

## Manual verification

1. Confirm the Worker includes the desktop contract changes. Use a disposable company, branch and permitted subscription. Check available slots. A first activation can start the pending trial. A replacement can retire the original computer.
2. In Super Admin open Licenses & Devices, select the test company, then issue a one-hour code for a Desktop or an eligible local Main Server. Use fresh MFA when prompted. Keep the code private.
3. Launch the app. Confirm the empty form disables Activate Software. Enter a short value and press Enter to check local validation. Paste the issued code and activate once.
4. Compare company name and code, designated branch, plan, status, period end, type and deployment with Super Admin. The OS supplies the computer name. Dates display in the computer's time zone. Check that exactly one registration exists.
5. Select Continue Setup. Confirm setup is pending for the appropriate deployment. Close and reopen under the same Windows account. Expect a fresh workspace check and the same pending screen without a code. Disconnect and retry to confirm online verification is required. Reconnect and retry.
6. Use only isolated test registrations for block/unblock or replacement checks. A blocked device stays registered. A revoked device can request a fresh registration as described below. Never delete the encrypted state to bypass a restriction. Use the automated interruption test for dropped responses.

## Runtime boundaries

- Electron main owns the API client, random installation UUID, 32-byte retry secret, device credential and state file. The preload exposes version, startup, activation, continue and progress only. Main validates the requesting frame and URL. Renderer routes derive from the verified response. No secret is placed in a route or browser storage.
- Before redemption, main atomically saves encrypted retry inputs to `activation-v1.bin` under Electron userData. [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) uses Windows DPAPI for the current profile. It cannot isolate malicious processes running as that user. This phase does not provide machine-wide sharing across Windows accounts. Use the original profile. Unavailable encryption and corrupt files stop setup.
- `POST /api/v1/devices/activate` accepts the additional `COMPUTER` hint. The locked code determines DESKTOP or SERVER. MOBILE is excluded. Existing explicit kinds and activation responses remain compatible. The backend derives the retry credential using the authorized kind. Repeat attempts require the same code, installation and retry secret within the original validity window.
- A successful result replaces the encrypted retry inputs with registration identifiers, credential and onboarding state. Main calls `POST /api/v1/devices/workspace` with Device authorization and `{"client":"desktop"}` on registration, startup, retry and continue. This opt-in profile adds company code and current plan name. Existing clients retain the original workspace shape. Plan labels are descriptive. Subscription snapshots still govern access and capacity. Main checks company and device identity before returning display fields.
- Network, service and rate-limit failures retain the last durable state. A definitive activation denial returns to code entry. If recovery expires after an uncertain commit, ask an administrator to inspect registration history and arrange replacement if needed before issuing another code. Denials intentionally group invalid, expired, revoked and consumed codes with eligibility and capacity failures. Only eligible revocations with matching installation history can receive the recovery prompt. Other workspace denials group invalid credentials and access restrictions. Neither response confirms a specific cause. There is no automatic deregistration or local reset. Eligible installations can now use a verified signed grant during temporary outages.
- One company registration identifies the designated connection. Main Server authority stays branch-specific. See [multi-branch access](MULTI_BRANCH_ACCESS.md) for future user/device scope intersection, branch switching, consolidated views, backend enforcement and synchronization. This step grants no employee permissions. Setup pending installs no service and opens no ERP session.

## Isolated checks

Run `pnpm --filter @saree/api-client test`, `pnpm --filter @saree/cloud-api test`, `pnpm --filter @saree/desktop test` and `pnpm --filter @saree/desktop e2e`. Leave external database test URLs unset. Cloud integration tests exercise disposable database transactions. Windows Playwright uses a temporary profile and isolated HTTP responses including an interrupted redemption. No live code is required.

## Recover a revoked registration

1. Keep the original Windows profile, application files and workspace. Restart the updated application or select **Try again**. A temporary block requires Super Admin unblock. For a connection error, reconnect and retry.
2. After permanent revocation, ask the administrator to issue a new, unused code for the same company, branch and device type. Use ordinary issuance for a retired registration. Replacement codes target live registrations.
3. Choose **Enter New Activation Code** when available. Paste the new code and select **Reactivate Software**. Cancel returns to verification without changing registration. A denied code leaves the prior binding intact.
4. Verify the expected company and setup stage. The prior registration stays retired. The portal should show a new device record and retain earlier history.
5. If interrupted, reopen under the same profile and retry within the original one-hour code window. If the window has elapsed or secure storage is missing, contact the administrator to review registration history. Do not delete local data or repeatedly issue codes.

The app adds an encrypted installation binding on first load of a legacy registration. Missing credentials with a retained binding stop local enrollment. During reactivation the encrypted pending state retains the prior registration and setup flag until success. An interrupted attempt resumes with the exact same inputs. Success replaces the obsolete credential and retry material while preserving setup. This workflow never resets business data.

## [Phase 2.4.4 · Signed offline licensing](OFFLINE_LICENSING.md)

The launch commands above run online. Set DESKTOP_OFFLINE_PUBLIC_KEYS before launch to enable signed offline authorization with the configured Worker. Offline use requires a prior successful online issuance.

## Phase 2.5.2

Continue Setup saves progress in encrypted registration state. Cloud setup checks online owner status before the login placeholder. Workstations await pairing. Main Server setup stops safely before customer provisioning. See the [Main Server setup guide](MAIN_SERVER_SETUP.md).

## Phase 2.5.3

Continue Setup searches for the registered Main Server. A valid signed LAN grant requires an online refresh before first use. The same protected profile can reconnect offline while authorized. Use the private address field if multicast discovery fails. See [LAN security and verification](LAN.md).

## Company owner setup

Phase 2.6.1 connects a prepared desktop to the existing online owner invitation service. The activation code registers the computer. The separate private owner invitation establishes access to the named account. Keep the two secrets separate. Never share passwords or paste links into support tickets.

### Manual verification

1. Use a disposable company, an eligible subscription and a CLOUD branch on an isolated test backend. In Super Admin create the company and owner, retain the private setup link from the result and deliver it only to the verified intended recipient. Generate a Desktop activation code for that branch separately. Automatic email and SMS delivery are deferred.
2. In a separate Windows test profile run the desktop using the Windows development commands above with DESKTOP_API_ORIGIN set to that test backend. Verify the environment before launch. Activate the desktop, check company and branch, then choose **Continue Setup**. A prepared workspace checks account status automatically.
3. For a first owner paste the complete private link in **Private invitation link** and choose **Verify invitation**. The desktop extracts the fragment locally without navigating. Confirm the company, owner name and masked email. Stop and contact the issuing administrator if they do not match.
4. Create a unique password of 16 to 1,024 characters and enter it twice. Test a mismatch before saving the correct value. Verify **Owner login** and the saved message. Check the setup.owner success event in the isolated audit history. This screen is the entry point for a future sign-in phase. Nobody is signed in.
5. Restart or prepare a separately activated computer for the same company. Expect login without repeating account creation. A connected local workstation shows **User login** for an enrolled company. Another invited owner may choose **Use another owner invitation**. A company login entry does not confirm any particular person's identity.
6. Try an expired, superseded, staff, foreign-company or used link. Verify no account change. Invitations expire after 24 hours. For a still-pending user the authorized Super Admin can verify identity, open Companies, Users and use the existing **Reset password** action to issue a replacement link. Confirm the target first. This action can revoke sessions and clear an existing password. Never use it to check enrollment or retry a lost response.
7. Interrupt connectivity after submission. Choose **Retry account check** or reopen the application to check authoritative status. Never automatically repeat a password write. Unsaved fields are memory-only and must be entered again after restart. Leave registration and encrypted storage intact.

Local Main Server setup remains restricted to the trusted controlled environment. The workstation requires its authenticated LAN connection and the branch needs trusted server readiness. Existing restoration, signed grant, storage and enrollment checks still apply. A disconnected device cannot establish ownership. Activation and licensed offline behavior are unchanged.

The Windows Electron test uses a temporary profile and a simulated service with a lost response. The Hono device integration suite uses disposable database records to verify actual invitation and authorization behavior. Run pnpm --filter @saree/desktop e2e and pnpm --filter @saree/cloud-api test from the repository root with test database overrides unset.
