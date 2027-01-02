# Company setup and settings

## First sign-in

Sign in online as a company owner. A new company starts at Welcome. Existing companies have an optional Review setup prompt. Skip for Now pauses the guide for the company. Open Settings → Company Profile → Resume company setup to return. Other users can continue their work. Each confirmed step is saved online. Closing before confirmation discards typing. After interruption reload the page to check the last committed step. Completion applies to every owner and installation.

1. Confirm the welcome step.
2. Review the details entered by Super Admin. Leave optional details blank to keep saved values. Save a logo separately before editing text. Choose PNG or JPEG up to 2 MB. Review the normalized square preview before saving.
3. Check the head office, registered branches, phone numbers and deployment modes. Complete any branch edits before continuing.
4. Choose date order, regional grouping, currency presentation and a time zone. Verify the format example.
5. Review and finish to return to the workspace.

## Settings

Press Ctrl+K to find an authorized page. Personal includes My Profile, Password & Security, Appearance and Personal Preferences. The installation keeps zoom and density. The sidebar preference belongs to the current membership on that computer. Employee access tools remain under People & access.

Owners can update shared details, add branches within the current subscription, edit contacts, disable, archive, restore and activate. Restore returns a branch to inactive status. The current branch and head office cannot be disabled or archived here. Existing codes, head office identity and deployment modes are protected. A branch change never reassigns a server.

Administrators need explicit View and Edit permission for Company Profile or Business Preferences. Branch access additionally requires assigned branches and branch grants. Branch creation and lifecycle remain owner-only. Staff have personal settings only. Company-wide role templates and individual denials apply. GSTIN and PAN replacements are owner-only and existing numbers are masked. No GST or PAN registration verification is performed. Do not enter identifiers in audit reasons.

An online password check is required within five minutes of a save. Confirm with a reason. If another edit wins, record your intended changes privately, reload and review the new values. Check the saved state before retrying an interrupted request. Blank fields never erase saved details. Use Remove for an existing logo.

## Authority and release gates

PostgreSQL companies and branches remain authoritative for platform and desktop contact fields. Migration 0013 adds one company_settings extension per participating company for display name, second address, website, alternate contact, business type, protected PAN, format choices and a shared setup checkpoint. Absence of an extension marks an older company. New company provisioning initializes the checkpoint in the same transaction when available. The owner guide uses the same online management transport, transaction, forms, checks and audit path as Settings. No SQLCipher replication, document posting, LAN cache or offline writes. Reopening reads current values. Version checks reject stale saves. There is no live push of open forms.

The lab keeps a separate DPAPI-protected company-key.dpapi. Preserve this file with the profile. The service encrypts fixed 40 by 40 RGBA logo pixels and PAN with authenticated company and field context. Original file bytes and metadata never enter the database. The platform GSTIN remains in its existing column. Hosted migration, COMPANY_FILE_KEY provisioning, independent recovery and production qualification require separate approval. Missing storage disables protected writes. Never substitute an MFA or licensing key.

The initial display example uses Indian grouping, day first, INR symbol and Asia/Kolkata. Choices are display metadata only. Language translation, measurement units, business dates, fiscal calendar, close, reopening and backdating need their own implementations and decisions. See [financial periods](DATABASE.md#financial-years-and-periods). No changes to amounts, precision or historical entries.

## Controlled verification

Use a unique disposable name and the [local lab instructions](LOCAL_LAB.md). Run the desktop company Playwright test with SIGMA_CAPTURE set to 1 for renderer screenshots. The renderer test simulates authenticated IPC. The API test uses disposable PostgreSQL-compatible storage. Physical multi-computer, hosted recovery, production release and hardware accessibility checks remain separate.
