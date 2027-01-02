# Engineering rules

- Read README and relevant docs before implementing features. Follow the established architecture and stack. Justify new frameworks and major dependencies and record proposed changes to decisions explicitly.
- Keep modules small, maintainable and strongly typed. Reuse shared types, schemas, utilities and domain logic. Keep business logic outside UI components and platform drivers outside domain code.
- Never hardcode secrets, company IDs, branch IDs or server IP addresses. Validate external input and maintain tenant and branch isolation on every access path.
- Never use floating-point arithmetic directly for money. Pass decimal strings to domain helpers and obtain approval for precision and rounding rules.
- Avoid unnecessary abstractions and premature optimization. Never infer missing business rules.
- Update relevant documentation after significant changes. Run appropriate type checks, lint, tests and runtime checks before completion. Report unresolved errors, skipped checks and incomplete functionality honestly.

## GitHub workflow

- After each completed task that changes this project, commit the task's changes and push the working branch to origin (https://github.com/karthi200125/sigma_erp.git). Verify the remote commit and report any push failure. Keep secrets and unrelated local changes out of commits. Never force-push.

## Permanent definition of done

Follow [engineering standards](docs/ENGINEERING.md) and the [feature guide](docs/FEATURES.md).

### Implement now

- Reuse the existing contracts, service boundaries, design system and documentation. Keep restricted gates closed. Distinguish verified evidence, estimates and untested goals.

### Implement alongside each applicable feature

- Document approved rules, examples, defaults, calculations and restrictions. Validate inputs and enforce permission, tenant, branch and device scope at the authority. Protect transactions, idempotency, retries and offline recovery.
- Define cache scope, invalidation, post-commit updates, missed-event reconciliation and cleanup. Protect drafts and enforce atomic version checks. Never override financial or stock invariants.
- Register search metadata, supported actions, permissions, help and error recovery. Provide safe diagnostics, audit events and scoped monitoring. Show save success only after commit.
- Ship applicable company settings, platform controls, plan entitlements and role template permissions with each feature. Use permission-aware navigation and Universal Smart Search with English and Tamil metadata. Review Quick Create, Quick View, Quick Edit, shortcuts, usage instructions, printing, Excel, PDF, synchronization, backup and restoration. Record missing prerequisites and triggers in the delivery register. Inspect rendered screens.
- Add automated positive, failure, isolation, concurrency and interruption tests. Review performance budgets, update linked guides and report verification gaps.

### Complete before production

- Qualify installation, recovery, security, accessibility, monitoring, provider limits, hardware and realistic multi-user workloads. Preserve unresolved release blockers until verified. Never treat disposable or simulated results as live qualification.

## Requirements review for every development task

- Before implementation read the [delivery register](docs/PROJECT_PLAN.md#delivery-register), [decisions](docs/DECISIONS.md) and relevant owning guides. Identify applicable deferred items, triggers, prerequisites, unresolved approvals and release gates. Inspect existing code, contracts, tests and configuration before adding anything.
- Implement due requirements in their authorized phase using existing functionality. If a prerequisite or approval is missing, document the exact blocker and retain the requirement. Do not silently defer due work, enable restricted features or start another phase.
- For business changes apply the [storage invariants](docs/DATABASE.md#business-records-and-posting-requirements), [workflow contracts](docs/ARCHITECTURE.md#business-foundations-for-module-authors), reconciliation, privacy and upgrade checks. Require explicit approval for unknown calculations, rounding, numbering, thresholds and significant architecture changes.
- Before closing update the register and owning guides with changes, decision references, verification evidence, remaining gaps and next trigger. Preserve older obligations until acceptance is demonstrated or an explicit superseding decision is recorded. Distinguish documented contracts, controlled implementations and production qualification.
