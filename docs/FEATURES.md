# Feature guide and knowledge index

Start here for practical steps. Follow each linked guide for authoritative rules, dependencies and verification. Examples describe actions in an isolated test workspace. Never use customer records for experiments.

## Super Admin

All portal actions require online access and authorized platform membership. Critical changes require the existing confirmation, reason and fresh verification checks. A missing action can mean insufficient permission or an ineligible record. Check current status before retrying.

| Task                          | Example and checks                                                                                                                                                                                                                                                                  | Rules and tests                                                          |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Sign in and manage access     | Enter the registered email and password, then complete MFA. Review sessions under Settings. If verification fails check the authenticator clock or use an unused recovery code. Never share a setup key.                                                                            | [Security](SECURITY.md), [password service](PASSWORD_SERVICE.md)         |
| Dashboard and health          | Compare the company count with company records. Open System Health for the last measured API round trip. For a failed request record the incident reference and time.                                                                                                               | [Verification](PHASE_2_3.md), [diagnostics](ENGINEERING.md)              |
| Companies, branches and users | Open a company, edit its city and review the change. Open Branches or Users to check capacity. Non-archived branches and active memberships plus pending reservations consume their respective slots. Check archived status, last active branch and owner protections on rejection. | [Rules](DECISIONS.md), [administration](PHASE_2_4_2.md)                  |
| Plans and subscriptions       | Review a plan version before assignment. Compare annual price with twelve monthly payments. Use a revision for a used plan. Ordinary renewal retains agreed terms. Verify payment history before retrying a lost response.                                                          | [Plan and payment tests](PHASE_2_3.md), [terms and limits](DECISIONS.md) |
| Settings and audit            | Check trial, warning and grace settings before changing them. Defaults are 14, 7 and 7 days respectively. Trials have no grace. Review audit history after a change. For an edit conflict open the latest values and reapply reviewed changes.                                      | [Settings and roles](PHASE_2_3.md), [security](SECURITY.md)              |
| Licenses and devices          | Select company, branch and device type. Issue a single-use code and redeem within one hour. Blocking retains capacity. Revocation is permanent for that registration. Check last reported activity and grant expiry before assuming a disconnected device has stopped.              | [Activation](ACTIVATION.md), [controls](PHASE_2_4_2.md)                  |

## Desktop and controlled local services

| Task                   | Example and recovery                                                                                                                                                                                                                                            | Rules and tests                                                                      |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Activate a desktop     | Enter a new code online once per company installation. Retry an interrupted attempt with the same installation. A blocked registration needs authorized review. Never clear credentials to bypass a denial.                                                     | [Desktop activation](DESKTOP_ACTIVATION.md), [branch access](MULTI_BRANCH_ACCESS.md) |
| Verify offline access  | Refresh online before disconnecting. Eligible local desktops and servers require a valid signed grant. Reconnect after expiry. The platform default is seven days.                                                                                              | [Offline licensing](OFFLINE_LICENSING.md)                                            |
| Set up a Main Server   | In the disposable installer verify service health and database integrity. Resume interrupted setup. Stop on missing keys or unexpected existing files.                                                                                                          | [Setup](MAIN_SERVER_SETUP.md), [encrypted storage](SQLCIPHER.md)                     |
| Connect a workstation  | Search for the authorized server, then try its private IP if discovery fails. Verify pairing and grants. Workstations cannot write independently while disconnected.                                                                                            | [LAN verification](LAN.md)                                                           |
| Review synchronization | In Features & Sync check last reported progress and backlog. Automatic transaction sync defaults on for eligible controlled setups. Files require configured storage. Platform restrictions override delegated settings. Preserve the queue after interruption. | [Synchronization](SYNC_STRATEGY.md)                                                  |
| Review recovery        | Check replacement approval, old grant expiry and a completed sync with no known backlog. Preserve the source when a file cannot be verified. Never substitute an empty workspace.                                                                               | [Restoration](CLOUD_RESTORATION.md)                                                  |

## Required feature entry

Extend the existing owning guide and link it here. Use plain English first. Include purpose and supported actions, a worked example and expected result, approved rules and calculation boundaries, defaults and setting precedence, permissions and restrictions, connected and offline behavior, error codes with causes and recovery, dependencies, limitations and repeatable tests. Mark inapplicable items explicitly in new guides. Link technical contracts instead of copying them.

The version 1 catalogue in packages/api-contracts/src/knowledge.ts covers primary admin destinations and selected actions. Register new applicable features and their supported actions with tests in the same change. Check route resolution, help paths, English and Tamil searches, permission denial and controlled availability. A help reference never enables a restricted capability.

## Company directory export

In Super Admin open Companies, filter the directory and choose Export CSV. For example, filter by active status before exporting. The online export uses the existing platform read authorization, current filters and selected directory fields including contact details. Keep the downloaded file private. It contains text values, with no financial calculation or configurable rounding. If the count changes, a row repeats or a page is incomplete, refresh and retry. A connection failure requires a fresh authorized read. Separate pages can still include edits made during download. Never treat this as an accounting snapshot. Verify with the API client CSV tests and the isolated portal workflow.

For future business features use the [approval and file contracts](ARCHITECTURE.md#business-foundations-for-module-authors), [storage rules](DATABASE.md#business-records-and-posting-requirements) and [master selection guide](DESIGN_SYSTEM.md#future-master-selection).

## Desktop company owner setup

After activation choose Continue Setup. For example, a new cloud company owner uses the private invitation to confirm their identity and choose a password. Existing owners reach the login entry directly. Online verification is required. See [steps, restrictions and recovery](DESKTOP_ACTIVATION.md#company-owner-setup).

## Registration recovery

For example, an unused local server registration can switch to a cloud desktop after Super Admin revocation, online safety checks and a new activation code. For a fresh code matching the original company, branch and device type, use the existing reactivation flow. See [choices, limitations and isolated verification](DESKTOP_ACTIVATION.md#change-registration-on-windows).

## Desktop employee settings

Settings → People & access includes User Management, Access & Permissions, Role Templates, Sessions & Devices and Activity Logs. See [employee access and restrictions](USER_MANAGEMENT.md). Registration, session and company scope precede every read or change. Owners manage administrators. Authorized administrators manage eligible staff. Staff never see management routes. Keep per-user drafts in memory, recheck online before changes and reload after confirmation. On conflict review the unsaved changes and explicitly reload before applying again.
