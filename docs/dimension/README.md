# Nexora Dimension | Phase 5.3

The workspace examples use synthetic data in Edge. The original [Porcelain](light.png) and [Midnight](dark.png) captures document Phase 5.1.

| Workspace | Desktop (1366 × 900) | Mobile (390 × 900) |
| --- | --- | --- |
| Porcelain | [Desktop](../workspace/light.png) | [Mobile](../workspace/light-mobile.png) |
| Midnight Purple | [Desktop](../workspace/dark.png) | [Mobile](../workspace/dark-mobile.png) |

## Conversation workspace

Settings → Appearance applies Light, Dark or System immediately. System follows the OS while the page is open. Interface scale adjusts the root font size to 90%, 100%, 110%, 125% or 150%. Conversation text sets a base of 14, 15 or 17 px before scaling. The composer and code retain their own base sizes. Reset restores Light, 100% and 15 px. Preferences use local browser storage and last for the current session if storage is blocked.

The header is 58 px high. Messages and the composer share an 860 px maximum width. Conversation actions opens Insights. More response actions opens Context Lens and bookmarks. Use Tab or arrow keys to move through the open controls and Escape to return to the trigger. Attachment names and sizes can outlast the temporary files. Reattach a file for another analysis.

Run `node --test --test-concurrency=1` from `client` with Playwright available and `BROWSER_CHANNEL=msedge` for the full Edge checks. Set `WORKSPACE_SHOTS=1` to refresh the four screenshots.

## Usage

The theme provider sets data-theme on the root element. The light palette is the default. Use the shared names in client/src/styles/tokens.css across both themes. Use --brand-ink for text on --brand-soft and --on-brand for labels on solid primary or danger buttons. The secondary accent is decorative. The muted and faint shades were adjusted for text contrast.

| Layer | Surface | Treatment |
| --- | --- | --- |
| 0 | Canvas | Flat background |
| 1 | Sidebar and navigation | Fine divider with a soft shadow or inner edge |
| 2 | Composer, menus and toasts | Raised surface with a short shadow. Compact controls use --shadow-control |
| 3 | Dialogs | Broad shadow over --scrim |

Inter is the interface face. JetBrains Mono is for code. Both are locally hosted Latin variable fonts with system fallbacks. At the default root size, messages use 15 px with 1.7 line height. The composer uses 15 px, conversation and project titles use 14 px, code uses 13 px, and sidebar section labels, metadata and tooltips use 12 px.

The spacing scale advances in 4 px steps. Keyboard focus uses a 2 px outline. Coarse pointers get larger controls and reduced motion suppresses transitions and animations. Existing layout breakpoints remain in the component stylesheets.

## Token inventory

Values in the last column inherit the shared declaration unless overridden. Aliases resolve against the active theme.

| Token | Porcelain or shared | Midnight override |
| --- | --- | --- |
| --canvas | #f8f7fc | #090811 |
| --sidebar | #f1eff7 | #12101d |
| --surface | #fff | #1c172b |
| --floating | #fff | #272039 |
| --surface-soft | #f5f3fa | #181424 |
| --text | #211a30 | #f5f2ff |
| --text-muted | #60596e | #b7aec9 |
| --text-faint | #686273 | #aaa1ba |
| --line | #e4dfee | #342a47 |
| --line-strong | #c7bfd8 | #57496f |
| --brand | #7047d9 | #9d7aff |
| --accent-secondary | #9474e8 | #c4a8ff |
| --brand-dark | #5e36bf | #b398ff |
| --brand-soft | #ebe5fb | #30244c |
| --brand-ink | #52319e | var(--accent-secondary) |
| --on-brand | #fff | #160c29 |
| --danger | #ac2648 | #ff91aa |
| --danger-soft | #ffeaf0 | #432031 |
| --success | #146b50 | #7addba |
| --warning | #895100 | #ffc47c |
| --project-blue | #3266b8 | #8bbaff |
| --project-teal | #147769 | #6ddbc8 |
| --scrim | rgb(24 15 42 / 38%) | rgb(4 2 11 / 68%) |
| --shadow-control | 0 2px 4px rgb(44 27 87 / 10%) | var(--edge), 0 2px 4px rgb(0 0 0 / 18%) |
| --elevation-1 | 2px 0 8px rgb(43 29 79 / 3%) | inset -1px 0 rgb(240 229 255 / 3%) |
| --elevation-2 | 0 2px 5px rgb(43 29 79 / 4%), 0 10px 26px rgb(43 29 79 / 8%) | var(--edge), 0 8px 22px rgb(0 0 0 / 24%) |
| --elevation-3 | 0 18px 64px rgb(32 19 61 / 19%) | var(--edge), 0 18px 56px rgb(0 0 0 / 46%) |
| --surface-raised | var(--floating) |  |
| --text-strong | var(--text) |  |
| --navy | #1b1530 |  |
| --mint | #9ce8d2 |  |
| --inverse-text | #f5f2ff |  |
| --inverse-muted | #c9c0dd |  |
| --inverse-accent | #c4a8ff |  |
| --inverse-line | rgb(238 228 255 / 16%) |  |
| --inverse-tint | rgb(189 165 255 / 12%) |  |
| --success-soft | color-mix(in srgb, var(--success) 10%, var(--surface)) |  |
| --warning-soft | color-mix(in srgb, var(--warning) 10%, var(--surface)) |  |
| --elevation-0 | none |  |
| --shadow-sm | var(--shadow-control) |  |
| --shadow-lg | var(--elevation-3) |  |
| --focus-ring | 2px solid var(--brand) |  |
| --focus-offset | 2px |  |
| --radius-xs | 6px |  |
| --radius-sm | 9px |  |
| --radius-md | 12px |  |
| --radius-lg | 18px |  |
| --font-sans | Inter, system-ui, "Segoe UI", sans-serif |  |
| --font-mono | "JetBrains Mono", Consolas, monospace |  |
| --type-page | 1.75rem |  |
| --type-section | 1.125rem |  |
| --type-chat | 0.9375rem |  |
| --type-composer | 0.9375rem |  |
| --type-title | 0.875rem |  |
| --leading-chat | 1.7 |  |
| --type-body | 0.875rem |  |
| --type-control | 0.875rem |  |
| --type-nav | 0.8125rem |  |
| --type-code | 0.8125rem |  |
| --type-meta | 0.75rem |  |
| --type-tooltip | 0.75rem |  |
| --type-caption | 0.6875rem |  |
| --space-1 | 4px |  |
| --space-2 | 8px |  |
| --space-3 | 12px |  |
| --space-4 | 16px |  |
| --space-5 | 20px |  |
| --space-6 | 24px |  |
| --icon-sm | 16px |  |
| --icon-md | 20px |  |
| --icon-lg | 24px |  |
| --motion-fast | 140ms |  |
| --motion-standard | 180ms |  |
| --motion-spin | 700ms |  |

## Phase files

- client/index.html
- client/tests/dimension.test.js
- client/tests/modalFocus.browser.test.js
- client/tests/sidebarDrag.browser.test.js
- client/src/assets/fonts/inter-LICENSE.txt
- client/src/assets/fonts/inter-latin-wght-normal.woff2
- client/src/assets/fonts/jetbrains-mono-LICENSE.txt
- client/src/assets/fonts/jetbrains-mono-latin-wght-normal.woff2
- client/src/components/auth/AuthLayout.jsx
- client/src/components/chat/CodeBlock.jsx
- client/src/components/chat/ActionMenu.jsx
- client/src/components/chat/AttachmentTray.jsx
- client/src/components/chat/BookmarkButton.jsx
- client/src/components/chat/chatSearch.css
- client/src/components/chat/contextLens.css
- client/src/components/chat/exportDialog.css
- client/src/components/chat/insights.css
- client/src/components/layout/AppShell.jsx
- client/src/components/projects/ProjectSidebar.jsx
- client/src/components/projects/conversationDrag.css
- client/src/components/projects/projectFiles.css
- client/src/components/projects/projects.css
- client/src/context/ThemeContext.jsx
- client/src/pages/DashboardPage.jsx
- client/src/services/appearance.js
- client/src/styles/workspace.css
- client/src/pages/SettingsPage.jsx
- client/src/pages/saved.css
- client/src/styles/auth.css
- client/src/styles/dashboard.css
- client/src/styles/global.css
- client/src/styles/sharing.css
- client/src/styles/tokens.css
- docs/dimension/README.md
- docs/dimension/light.png
- docs/dimension/dark.png
