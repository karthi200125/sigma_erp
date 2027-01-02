# Company access in Settings

Phase 2.6.3 uses the existing desktop session and operating branch. Open Settings and choose a page under People & access. These tools require an online response. Subscription read-only mode prevents changes.

## User Management

Search names and company usernames and filter by role or status. Create a user with a full name and unique username. The account starts in the operating branch with no added permissions. The account and the temporary password are created together. Share that password privately. Closing the receipt discards it. If the response was lost, reload and reset the password for the existing account. The employee must change it online before opening the workspace.

Only an owner can appoint or remove administrators. Owner accounts, platform accounts, shared identities and banned accounts are protected here. The owner can delegate staff administration to an administrator using View users and sessions plus Create staff, Edit staff or Manage permissions and templates. Administrators cannot manage themselves or other administrators. Staff cannot open these pages even with an old administrative grant. Limit checks include existing reservations. Deactivate preserves history and releases the seat.

## Access & Permissions

Select an account and optionally one live template. Page & Action Access controls View. Actions require the matching View. Individual Deny wins over Allow and inheritance. Removing an override restores inheritance. Existing branch roles apply only at their assigned branch. Only company-level grants can be delegated through these pages. Select active branches and optionally restrict sign-in to specific authorized devices. An empty device list still requires valid registration. Only owners see device inventory. Delegated administrators cannot edit device-restricted users. A new permission must enter the shared registry, validation and database constraints, include an enforcement point and dependency tests, and default to denied. Future field, financial, mobile, printing and export capabilities remain unavailable.

## Role Templates

Create, edit, duplicate or delete job templates independently of protected account roles. Assign from Access & Permissions. Updates change all assigned users and revoke their sessions. Remove assignments before deletion. Only owners can change templates assigned to administrators. Templates that include user management rights cannot be assigned to staff.

## Sessions & Devices

Review desktop sessions and Main Server grant references. Last reported use is historical. A local grant may remain after its interactive session ends. Terminate one eligible session or use Force logout on the user to revoke all of their membership sessions. A disconnected Main Server learns about remote changes at its next successful check or authorization expiry. Neither operation revokes the device registration.

## Activity Logs

Owners can inspect the latest 100 company account and desktop security events. Use a non-sensitive reason for each change. Never enter credentials in a reason. Passwords and bearer tokens are excluded from audit payloads.

## Verification and rollout

Run `./scripts/local-lab.ps1 -Action verify` in Windows PowerShell from the repository root. The isolated lab uses a separate disposable profile. To reopen an existing lab after closing it normally use `./scripts/local-lab.ps1 -Name mill -Action resume`. The lab applies pending migrations to its own PGlite database at startup. No hosted migration is authorized.

Migration 0012 adds member_access with membership and template foreign keys scoped to the company. Job templates reuse roles and role_permissions. Existing accounts without overrides keep their existing role assignments. Hosted databases without this table retain prior sign-in support and reject directory operations. Approve and test migration separately before hosted rollout.

The existing device user API accepts a manage action through the authenticated device or Main Server channel. The company lock serializes changes with membership commands. A directory version binds the saved draft to the read state. If the version changes, the server refuses to overwrite. Review the draft before using Reload, which discards local edits. Confirm with a reason. The most recent online password verification for the same session must be less than five minutes old. Refreshing a token does not renew this window.

## Phase 2.6.3A walkthrough

- **User Management** — Search by employee or username. Choose an account type. The default branch is the current operating branch. Change assigned branches after creating the employee. The one-time receipt links to access setup.
- **Access & Permissions** — Choose a person on the left. Choose a template, then review Page & Action Access, Allowed Branches, Allowed Devices and Other Restrictions. Green square checks show enabled permissions. Whole page toggles the permitted actions in one row. Select all and Clear all work on matching pages. Tick all, Untick all and Reset to template affect only the visible pages of one module. Turn View off to clear dependent actions. Choosing a value that matches the template restores inheritance for that permission. Reset to template clears individual page choices for that group. Masters, Warping and Weaving are preview labels only. Tablets, mobile phones, working hours and office network controls are unavailable. The Windows list still uses registered computer assignments. A lock indicates a role or delegation restriction.
- **Role Templates** — Use the same matrix to build a job. All and None apply to the row or the visible pages in a module. Confirm before including administration in a bulk selection. Review the number of affected employees before saving. Templates have no stored description field. The list summarizes their actual permissions.
- **Sessions & Devices** — This computer identifies the registered device of the requesting session. Active indicates an unexpired session or local grant, never live presence. Ended covers revoked sessions including sign-out. The record alone cannot distinguish all reasons. The list includes recent ended and expired sessions from the past seven days, up to 30, in addition to current sessions. Employee last sign-in comes from reported desktop sessions. Sign out affects one selected session. Only authorized platform controls can block or revoke a device.
- **Activity Logs** — Filter the latest 100 events by employee, action, local date range, branch or result. View shows the actor, employee, branch when recorded, time, result and recorded change reason. Events without an attributable branch remain unassigned.

Changes remain in memory until you confirm. Review before saving. Use a non-sensitive reason and verify your password when prompted. If another person saves first, review your draft and reload the current values before reapplying changes. Reconnect to save during a connection interruption. No new database migration is needed beyond 0012.

## Company permissions

See [Company Settings](COMPANY_SETTINGS.md). Profile and preferences use separate read and update grants. Changes require the corresponding view permission. Company configuration grants are administrator-only. Existing branch grants alone cannot enable company administration for staff.
