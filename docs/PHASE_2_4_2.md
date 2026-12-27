# Phase 2.4.2 — Super Admin licenses and devices

## Deployment

Apply `0006_admin_controls` before deploying the API. Use the existing migration runner with the intended database selected. It adds nullable company and membership ban timestamps plus block and last-seen timestamps on registrations. Existing devices show no last-seen value until they next contact the workspace API. Do not bootstrap, reset credentials or change Worker, Neon or Render secrets.

## Operator walkthrough

Use a disposable test tenant for changes. An authorized Super Admin can perform all supported controls without customer approval. The existing admin session, strict same-origin checks and five-minute MFA freshness window protect device access. Device changes require a reason, a matching typed action and a unique request ID. A stale session prompts for an authenticator or recovery code.

1. Open **Licenses & Devices**. Search for a company and review the plan, subscription, end date and counted registrations. Open the company name, reload the page, switch between registrations, activation codes and device activity, and check Back and Forward. The company's Devices tab opens the same controls. Review blocked slots and active subscriptions separately.
2. Choose **Generate code**, an active branch and a device type. Check that a cloud branch cannot register a local server and a full agreement cannot add a counted device. Unused codes reserve no slots. The full activation code appears once. Deliver it privately. Never put it in support tickets or audit reasons. A lost or uncertain response requires checking code history before issuing another code.
3. Filter activation codes by branch and status. Revoke an unused code with a reason. Check the audit event. Expired, redeemed and revoked codes cannot be reused. The short references help reconcile events without showing credentials. They never authorize a request.
4. With isolated registrations, verify that **Block** immediately denies cloud workspace access and replacement redemption. It retains the slot and server authority. **Unblock** does not override subscription or branch restrictions. **Replace** retains the old device until the same type and branch redeem the code. **Revoke** retires the credential and pending replacements permanently. A disconnected device cannot receive immediate revocations.
5. Use **Manage subscription** to control the license through the existing agreement. Pending trials start on first authorized desktop or server activation. Checking the manual-start box explicitly starts a trial now. Renewals preserve agreed terms. License creation is automatic on first issuance. No separate billing lifecycle is introduced.
6. From Companies → Settings, ban, unban and separately activate a test company. Check that direct activation while banned is rejected. From Users, repeat for a member, verify seat counts, force logout and initiate a one-use password reset. Test transfer with another enrolled active company owner. The previous membership becomes inactive. Never use a staff credential as the receiving owner.
7. Check Security & Audit for actor, timestamp, action and reason. Historical financial, subscription and registration records remain intact.

## Checks

The targeted build, type checks, lint and tests passed across 24 tasks. The standard run passed 12 API tests and one database test. Two external-database checks skipped in that run passed separately on disposable PostgreSQL 17.12, where the device, identity, subscription, plan and authentication suites all passed. These runs overlap.

The isolated Edge walkthrough passed plan publication and revision, nested routes and history, responsive company tabs, one-time issuance and revocation, device registration through the backend, block, unblock, replacement, permanent revocation, MFA, passkey and logout. The Worker build, routing, SPA, assets and CSRF smoke checks passed. Local workerd and the isolated Node service verified hash compatibility. Hosted Render and end-to-end staging MFA sign-in still require confirmation.

Run the targeted admin and cloud checks, then build admin and run the browser walkthrough described in [development](DEVELOPMENT.md). The [activation suite](ACTIVATION.md) tests code lifecycle and device limits in isolation. Run the PostgreSQL suites on separate empty disposable databases. Use [staging verification](PASSWORD_SERVICE.md) to distinguish the hosted Node compatibility test from an actual Cloudflare login and MFA exchange.

Desktop activation screens, disconnected enforcement and synchronization remain outside this phase.
