# Sigma ERP design system

Sigma Software uses the supplied Sigma ERP wordmark and the tagline “Textile Business Management System”. The original PNG lives in packages/ui-desktop/src. Render SigmaLogo with the tagline on sign-in, use the compact full wordmark in expanded navigation and SigmaIcon for icon-only branding. The components use viewports on the original artwork. Keep its proportions, white background and colors. The browser favicon uses the same symbol viewport.

Edit packages/design-tokens/src/index.ts for the palette and numeric scale. The exported theme maps them to CSS custom properties for both web renderers. Mobile uses the numeric values directly. Inter Variable is bundled on the web and desktop. Mobile still uses native typography. Keep native controls accessible and avoid using color alone to explain status.

Use primary and primaryHover for actions, primarySoft for selected surfaces, background behind white cards, text for headings, secondary for supporting copy and border for dividers. Warning and danger roles identify trials, pending setup and suspended accounts. The page scale is 26px semibold headings, 15px sections, 14px body, 13px grids, 12px captions and 30px bold statistics. Navigation is 248px expanded, header 56px, controls at least 36px, rows about 46px, radius 8px, page inset 24px and standard gaps 12–16px.

Admin layout and interaction styles live in apps/admin/src/style.css. Reuse the shared Card, modal, form editor, filters, status and data table. Keep page-specific values out of JSX. Desktop navigation collapses to the mark. At 900px and below navigation opens as a drawer. Large tables scroll inside their card. Expensive operations need progress and failure states. Show empty data explicitly, including metrics that lack a configured renewal window.

## Admin navigation and dialogs

Use routed pages for management views and multi-section forms. Keep the sidebar and header mounted and show breadcrumb links back to the list and parent record. The active company section comes from its URL. On narrow screens the tab strip and data tables scroll horizontally within their own regions. Use the common spacing, typography, border and status tokens.

Center short tasks in the shared native dialog. Keep the heading and close control visible while the content scrolls. For a page form, Review changes validates the fields before opening the typed confirmation and any required fresh MFA. Cancelling confirmation returns to the unsaved form. Setup links and recovery codes stay in transient dialogs.

Show capacity beside the action it controls. When a limit prevents adding a branch or user, keep the button visible and disabled, provide a hover explanation and show the reason in text for keyboard and touch users. Read limits from the effective subscription snapshot. The server rechecks usage under the company lock before committing a change.

## [Desktop activation](DESKTOP_ACTIVATION.md)

Use a compact centered panel with the shared wordmark, Inter, tokenized controls and keyboard focus. Show real network progress, support guidance and a labelled summary before setup.

## Future master selection

Use one keyboard-accessible, permission-filtered selector per master contract. Search by visible code, name and approved aliases with bounded pages and scope-aware cache keys. Store the stable ID separately. Show branch, archive status and freshness where relevant. Revalidate eligibility on submit.

Quick View opens authorized read-only context. Quick Create and Quick Edit reuse the full feature's validators, duplicate checks, version protection, approvals and audit. Preserve the parent draft, selection and focus on cancel, denial or conflict. Use routed pages for complex forms. Return and invalidate affected queries only after commit. Select a new record only if eligible in the original scope. Test keyboard-only use, Tamil and English labels, stale results, duplicate creation, revoked grants and offline authority loss.

## Phase 3.1A permanent desktop standard

The approved sigma-1366.png takes precedence over sigma-erp-prototype.html for Electron. The earlier scale above continues to apply to the web portal. Use desktopTheme in packages/design-tokens for the standalone screens and authenticated desktop. Bundle Inter Variable, Lucide icons and the compact SigmaLogo locally. Never depend on web fonts, CDN scripts or prototype records.

At 1366 by 768 use a 68 px top row, 224 px navigation column, 176 px wordmark at x16, search at x236, green module strip with a rounded lower left corner, white page at x224 y68 and a 28 px status row. Maintain 16 px page insets, 12 px grid gaps, 32 px controls and an independent 36 px contextual navigation row. Use the 16 px medium page title, 14 px panel headings, 13 px navigation, 12 px controls and 11 px system text. The module bar is solid green with a darker selected state.

Use Workbench for authenticated pages. Register each destination in navigation.ts with its module, title, aliases, route, permission and availability. Resolve a route through the allowed registry for the current user. Use Page, Panel, Metric, DataTable, Dialog, Button and Field in patterns.tsx. Keep dialog focus inside native dialogs. Long lists, tables, navigation and page contents scroll independently. Use Tab to reach off-screen modules. Ctrl+K selects operation search, arrows move through matches, Enter opens a page and Escape dismisses the picker or profile menu.

Until business grants are defined, owner-only module previews are navigation samples. Other users see their workspace, account and applicable permission-filtered pages. The owner dashboard is an empty preview. Its shortcuts open placeholders without writes. Account displays the current grants. Profile actions reuse desktop authentication. No fiscal period is displayed without an authoritative calendar. A service sync snapshot is separate from workspace and license availability. Verify via apps/desktop/tests/shell.spec.ts using the isolated Electron renderer at 1366, 1280, 1920 and simulated scaled sizes.
