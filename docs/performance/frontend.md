# Frontend performance · Phase 7.1

Login and empty chat download less code. The largest interaction gain came from keeping completed messages mounted. With 500 messages the median time to observe a stream delta fell from 378 to 15 ms. Cold empty chat and some histories took longer to settle. The build also emits more files and slightly more total code.

## Production assets

[Baseline observations](before.json) and [final observations](after.json) include the full asset inventory, requested filenames, API counts, module estimates and resource samples. Each size triple gives raw / gzip / Brotli bytes. Percentages use (after − before) / before. A negative result means fewer bytes or less elapsed time. Route totals count each distinct JS file observed through the settled marker once. The application total includes every lazy feature and both worker assets.

| Scope | Before | After | Raw change |
| --- | ---: | ---: | ---: |
| All JS | 3,709,748 / 1,499,256 / 1,122,999 | 3,728,312 / 1,521,118 / 1,151,350 | 0.5% |
| Login | 738,780 / 233,482 / 197,287 | 376,483 / 124,307 / 108,932 | -49.0% |
| Guest chat | 738,780 / 233,482 / 197,287 | 503,717 / 166,009 / 146,172 | -31.8% |
| Admin overview with charts | 1,226,957 / 368,475 / 309,310 | 868,234 / 264,013 / 227,015 | -29.2% |
| Signed-in chat with code | 828,134 / 261,204 / 221,929 | 785,587 / 254,067 / 222,853 | -5.1% |
| Largest login/chat chunk · index | 738,780 / 233,482 / 197,287 | 287,906 / 91,163 / 79,298 | -61.0% |
| Largest admin-specific chunk · layout → CartesianChart | 488,177 / 134,993 / 112,023 | 420,715 / 117,725 / 98,336 | -13.8% |
| Export worker | 158,850 / 49,323 / 42,244 | 158,850 / 49,323 / 42,244 | 0.0% |
| Largest lazy asset · PDF | 2,181,736 / 1,033,082 / 728,734 | 2,181,736 / 1,033,082 / 728,734 | 0.0% |
| All CSS | 116,748 / 23,862 / 20,457 | 116,755 / 27,944 / 23,844 | 0.0% |
| Entry CSS | 102,291 / 19,116 / 16,585 | 68,969 / 13,449 / 11,787 | -32.6% |

Login gzip changed by -46.8%, guest chat gzip by -28.9% and total gzip JS by 1.5%. Signed-in chat with code pays for the parser and highlighter. Its Brotli estimate grew by 924 bytes. Separate compression loses some cross-file reuse. JS file counts rose from 1 to 7 for login, 1 to 11 for guest chat, 2 to 13 for chat with code and 2 to 10 for admin. Extra requests and sequential imports can slow first use, particularly with high latency.

Vite 8.4.4 reported 3,830 modules in 1.64 s before and 3,831 in 1.60 s after (−2.4%, single runs). The original build warned about chunks over 500 kB. The final build had no such warning. The threshold is unchanged. The worker still has a 2.18 MB lazy PDF chunk containing pdfmake and virtual fonts. It runs only for PDF generation. The original 158,850-byte module worker also handles other export formats. Neither asset changed.

## Local browser observations

Windows, Core i5-12450HX, Node 26.13.1, headless Edge 152.0.4191.66 via Playwright, 1440 × 900. One complete reference run per build, fresh browser contexts, fixed order, local Vite preview, routed requests with browser HTTP caching disabled and no network or CPU throttling. Browser startup, scheduling, font timing, compilation and machine load can materially affect these numbers. The tests use synthetic data and do not measure production API latency, actual Gemini throughput, Lighthouse scores, field performance or Web Vitals.

| Workflow (ms) | Before | After | Change |
| --- | ---: | ---: | ---: |
| Login settled | 851 | 489 | -42.5% |
| Guest chat settled | 330 | 480 | 45.5% |
| Signed-in chat, first formatted reply | 379 | 381 | 0.5% |
| Signed-in chat, code visible | 707 | 700 | -1.0% |
| Admin cards | 1034 | 910 | -12.0% |
| Overview with six chart SVGs | 1048 | 922 | -12.0% |
| Open export via actions menu | 91 | 81 | -11.0% |
| Save to verified PDF download | 982 | 767 | -21.9% |
| Switch guest theme | 123 | 76 | -38.2% |

Ready means a visible password field, composer, Markdown container or admin cards plus two animation frames from navigation start. Settled additionally waits for the last message and first highlighted block where present, or the sixth chart SVG, then font readiness and two frames. It does not wait for every chart animation. Action timings include Playwright interaction overhead. PDF checks the file signature. Theme timing ends after two frames.

### Synthetic histories

Alternating user and assistant turns include repeated formatted prose, inline code, GFM tables, fenced JavaScript and CSV attachment metadata. One response delivers the whole fixture to stress rendering beyond normal pagination. Each cell gives before → after, in ms except heap (bytes). Scroll measures the median frame interval across 15 programmed positions. Input measures five controlled textarea updates through two frames. Delta measures six sequential SSE text updates through DOM visibility plus a frame. The median uses the upper middle sample for even counts. Heap is CDP JS usage after forced GC before interaction.

| Rows | First formatted | Settled | Scroll | Input | Delta | Heap |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 541 → 436 | 561 → 783 | 7 → 7 | 55 → 14 | 45 → 14 | 7,515,740 → 7,196,224 |
| 100 | 830 → 422 | 851 → 776 | 7 → 7 | 97 → 28 | 73 → 14 | 9,045,048 → 8,419,244 |
| 250 | 772 → 761 | 812 → 1,011 | 7 → 7 | 172 → 28 | 254 → 14 | 13,378,008 → 11,789,448 |
| 500 | 1,789 → 1,069 | 1,841 → 1,268 | 9 → 8 | 337 → 90 | 378 → 15 | 20,520,336 → 17,202,228 |

At 500 rows, settled time changed by -31.1%, input by -73.3%, delta by -96.0% and heap by -16.2%. Input at 90 ms still warrants attention. Scroll differences are small. At 50 and 250 rows initial Markdown appeared earlier but highlighting settled later. The existing highlighter remains asynchronous. These local samples cannot establish a repeatable speedup for every route.

## Decisions and limits

- The original entry combined React DOM, routing, Axios, drag-and-drop, most pages and Markdown. Vite's in-memory build reported approximate rendered lengths of 536,501 for React DOM, 339,972 for local code, 123,204 for Axios, 96,980 for React Router, 90,913 for dnd-kit and 60,201 for micromark-core-commonmark alone. These are intermediate module lengths, unsuitable for summing into minified transfer bytes. Recharts was already outside regular chat, contributing 768,071 intermediate units to AdminLayout.
- ProjectPage, AdminLayout, Directory, AIUsage, SystemHealth, Security, code highlighting and export already had lazy boundaries. Login, registration, chat, settings, saved and temporary saved messages, public sharing and platform analytics now also load on their routes. The public transcript stays outside the authenticated providers. Existing guest, protected and admin guards remain in place. Deferred provides a delayed status and a reload option on failure. Admin subsections keep their own loading states. Only chart-consuming views request the shared chart code.
- The shell retains dnd-kit for immediate interaction. File search, advanced search, sharing and Insights load on demand. Project memory stays with the project workflow. Context Lens keeps its keyboard trigger, with closed response menu contents unmounted. Project and directory menus keep their existing DOM. A trial splitting the export form increased open time from 91 to 397 ms. The small form stays with the shell while expensive export work remains deferred.
- Markdown processing loads once needed in a workspace, including when sending starts. Plain text remains readable during loading or if the import fails. Search waits for renderer resolution before positioning a target. Highlighting still uses the light build and explicit grammars. No message virtualization was introduced. Existing pagination, exact-message references, bookmarks and branch navigation continue to use real rows.
- Typing replaced a completed highlighted block at every baseline history size. Separating local draft and token state from AppShell keeps it out of the sidebar. Memoized rows and Markdown, stable actions reading current committed handlers, branch selection reuse and indexed version groups keep completed content stable. Changed rows and sending controls still update. No artificial stream delay, token batching or changes to request IDs, cancellation, stop handling or timing metadata. Neither theme changes nor occasional chart navigation warranted broader memoization.
- Identical pending sidebar history reads can be reused by search, archive, page and append mode. Mutation refreshes may supersede them. Axios receives abort signals. Read controllers are cleared on session cleanup and unmount, message reads are cancelled when replaced by search results or deleted, and Lens cancels superseded navigation. No new polling, persistent cache or changes to admin access checks. Fixture counts cannot establish the frequency of races in production.
- No direct runtime dependency was confirmed unused. The lockfile contains multiple transitive versions of @types/unist (2.0.11, 3.0.3) and pako (0.2.9, 1.0.11). No forced overrides. Named Lucide imports retain tree shaking. A single shared-icon group limits small per-route requests. Vite handles remaining chunk boundaries, CSS splitting, asset hashing and default disabled production source maps. Worker dependency discovery, module format and named-character alias remain unchanged. The harness checks the main build's static chunk imports for cycles.
- Inter (48,368 bytes, weights 100–900) and JetBrains Mono (40,404 bytes, 100–800) remain single local variable WOFF2 files using swap. Only Inter is preloaded with anonymous CORS. The mono face loads when needed. The favicon is 315 bytes and the small brand mark stays inline. Font readiness and computed sizes were checked. Layout shift was not quantified.
- The selection listener uses one captured scroll path. Search highlight timers and frames, loading timers and navigation requests have cleanup. Existing stream abort, composer resize observer, menu listeners, drag sensors, worker termination and URL release paths remain in use. After PDF export and 0/3/6 dialog cycles the final samples held at 375 nodes, 345 listeners and zero active workers. Forced-GC heap rose from 5,860,620 to 6,417,148 bytes. Four alternating analytics/overview transitions held at 1,260 nodes and 4,513 listeners. Short runs cannot rule out retained objects or long-session leaks.

## Reproduction

Run from the repository root on Windows with locked client dependencies installed. Use an existing Playwright installation and Microsoft Edge. The example points to the external browser harness used here. Adjust NODE_PATH to the directory containing Playwright if necessary. Verify the suite reports zero skips. Run the benchmark separately from tests and other intensive jobs.

```powershell
Set-Location client
$env:NODE_PATH = "$env:TEMP/nexora-browser/node_modules"
$env:BROWSER_CHANNEL = "msedge"
npm.cmd run lint
npm.cmd run build
$env:CHECK_SPLITS = "1"
node scripts/performance.mjs
node --test --test-concurrency=1
Set-Location ..
git diff --check
```

The script reads dist/assets, applies Node zlib defaults independently per file, then builds in memory for module attribution and starts a loopback preview. It emits one JSON object per line. Archive those objects as an array to compare with the snapshots. Compression estimates omit HTTP headers and server configuration. Browser routing intercepts API calls and rejects external asset requests. The stream uses a controlled ReadableStream. No real accounts or model calls are needed. For a pre-change checkout, copy the harness and unset CHECK_SPLITS to omit post-change assertions. The baseline came from the existing uncommitted workspace, so a clean HEAD checkout alone may differ.

## Verification

The complete serial frontend run passed 89 of 89 tests in 331.96 s with zero skipped, cancelled or failed. This includes Edge coverage of both themes, five scales, desktop, tablet and mobile layouts, authentication motion, sidebar collapse and dragging, keyboard and touch, composer caret and focus, formatting, attachments, sharing, exports, projects, Insights, Context Lens and all admin modules. Coverage varies by workflow. The checks do not constitute pixel comparisons of every combination.

An initial run caught missing project status indicators when closed menu contents were deferred. Restricting that change to response menus restored the indicators in both themes. A subsequent parallel run passed 88 of 89 with one settings timeout waiting for the fixture email. It passed serially without changing its timeout or assertions. The reason for the parallel timeout is unconfirmed.

Oxlint, production build, production fixture assertions, asset totals and Git whitespace validation passed. The browser regression now checks editing in the middle of a draft and retention of the completed Markdown node. Production checks also verify code block identity during typing and streaming, single history reads, chart isolation by chunk name and PDF generation. No server or shared contract changes were made, so backend tests were omitted.

## File inventory for this phase

| Files | Responsibility |
| --- | --- |
| `client/index.html`, `client/vite.config.js` | Inter preload and icon chunk |
| `client/src/App.jsx`, `client/src/routes/AppRoutes.jsx`, `client/src/pages/admin/AdminLayout.jsx`, `client/src/components/common/Deferred.jsx` | Route boundaries, loading and recovery |
| `client/src/components/layout/AppShell.jsx`, `client/src/components/chat/ActionMenu.jsx`, `client/src/components/chat/ContextLens.jsx` | Optional overlays, response menus and navigation |
| `client/src/pages/DashboardPage.jsx`, `client/src/components/chat/MessageMarkdown.jsx` | Render isolation, message selection, formatting and lifecycle |
| `client/src/context/ConversationContext.jsx`, `client/src/services/conversationApi.js` | Request lifecycle |
| `client/tests/refinements.browser.test.js`, `client/scripts/performance.mjs` | Caret and DOM regression, production fixtures and analysis |
| `docs/performance/frontend.md`, `docs/performance/before.json`, `docs/performance/after.json` | Report and raw samples |
