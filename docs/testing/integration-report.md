# Phase 8.2 integration acceptance

27 December 2026 · Local development workspace through Phase 8.1

**Decision** — Local integration passed for the scenarios below. Deployed staging acceptance remains blocked. One confirmed chat recovery defect was fixed. No release or deployment was performed.

## Environment and isolation

**Passed using live integration** — Node 26.13.1 on Windows loaded the required environment configuration. The existing development configuration identifies Atlas and selects gemini-3.5-flash-lite. The Atlas database had no confirmed isolation, so it was never used. No environment file or real account was changed.

With approval, a new single-member MongoDB 8.0.17 replica set ran on 127.0.0.1:48271 in a new data directory. Its database was nexora82_8c9327a1. The operator harness pinned this URI and checked for an empty user collection before registration. The Windows executable was extracted from the official HTTPS archive with ZIP entry CRC verification. Windows reported no Authenticode signature. The complete archive checksum was not verified. The launcher dependency was installed outside the repository.

Express ran on loopback port 5328 and Vite on 5329. The actual server entry point returned 200 from /api/health before and after a process restart. A saved bearer credential and subsequent refresh survived the restart. Edge also restored the session after a page reload and a separate listener restart. A deliberately unreachable loopback URI made the server exit with code 1. With Mongoose disconnected, both /health and /api/health returned 503.

## Live workflow evidence

All rows in this section are **Passed using live integration**. Browser steps used automated Microsoft Edge contexts with local HTTP and real MongoDB unless explicitly classified elsewhere.

| Area | Evidence |
| --- | --- |
| Authentication | Registered two synthetic accounts. Duplicate registration returned 409, invalid login 401 and regular-user admin access 403. Verified login, refresh cookie rotation, logout and rejected refresh after logout. The interactive npm run admin:promote command promoted only the synthetic operator. |
| Administration | Session revocation rejected old access and refresh credentials. Suspended login returned 401. Reactivation restored login. Persisted audit actions were promote, revoke, suspend and reactivate. The overview reported two accounts, three conversations and ten messages at the checkpoint. |
| Admin pages | /admin, /admin/analytics, /admin/users, /admin/ai-analytics, /admin/system and /admin/audit-logs each loaded the expected page heading without visible alerts. Checked report payloads separately. User-role, seven-day AI, one-hour system and one-day security and audit CSV requests returned 200 with 2, 11, 2, 32 and 5 lines respectively, including headings. |
| Chat | Edge created a saved chat, sent a streaming message and reopened its persisted history. Editing created a four-message history with two branch records. Verified rename, pin, archive, restore and permanent deletion. The original and regenerated assistant records coexisted. Edge switched between versions. Search returned two matching chats. A saved note was edited in Edge and Open chat returned to the original message. |
| Projects | Created and edited Quartz Lab. Case-only duplicate returned 409. Instructions persisted through off/on changes. Moved a conversation out and back through the API. Deleting the project detached both conversations and preserved their histories until explicit deletion. |
| Files and memory | guide.txt produced one ready file and one chunk. Duplicate upload returned 409. An unrelated identity received 404 for the file and chat. Retrieval returned one matching passage and one memory. Excluding the source chat or disabling memory removed memory results. Foreign owners and unrelated project IDs returned no context. Deleting the file removed the chunk and changed source availability from one to zero. |
| Insights | Generated and retrieved one saved analysis, completed and dismissed its task, then changed history and verified outdated=true. Edge downloaded and parsed its JSON with one action item. Explicit deletion removed the record. |
| Sharing | Confirmed preview digests, created replacement links and verified unchanged snapshots after another message. A separate signed-out Edge context rendered the read-only snapshot and showed unavailable after revocation. Checked for private note, account and generation fields. Expired and revoked reads returned 404. A fresh public link returned 404 after original-chat deletion. |

The first simulated expiry update was ignored by the immutable Mongoose field. The corrected setup set a past date on one synthetic record by ID through the local driver and verified the write before checking the public endpoint. No application change was needed. An initial attempt to inspect the browser SSE response body failed in the automation harness. The completed message and usage record were present in MongoDB. Verification continued from the saved conversation without resending the prompt.

## Gemini and Context Lens

**Passed using live integration** — Seven provider requests were made against an approved maximum of nine. All seven completed. The guest service used an in-memory telemetry callback before database startup. The six authenticated requests persisted usage events. The system health check reported MongoDB connected and Gemini operational with six successes, zero failures and a 2,661.5 ms average. No quota exhaustion or forced provider errors were attempted.

| Request | Input tokens | Output tokens | Total tokens | Duration ms | First text ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Guest service | 129 | 3 | 132 | 8733 | — |
| Project chat | 510 | 9 | 519 | 2509 | — |
| Streaming follow-up | 536 | 5 | 541 | 3045 | 3034 |
| Selective regeneration | 271 | 5 | 276 | 1060 | 1058 |
| Insights | 273 | 139 | 412 | 2927 | — |
| Browser chat | 131 | 2 | 133 | 3470 | 3457 |
| Browser edit | 129 | 2 | 131 | 2958 | 2924 |

Tokens are provider measurements. Durations and first-text times are application measurements. Dashes mean unavailable. The authenticated report totaled 2,012 tokens. The project answer followed the configured prefix and returned the distinct document and memory facts. The first two responses each carried one document and one memory reference. Regeneration kept instructions enabled and recorded zero retrieved passages with both sources disabled. Earlier conversation text can still contain previously retrieved facts.

## Database compatibility and plans

**Passed using live integration** — All 64 declared secondary indexes across 15 models matched actual key order, uniqueness and TTL settings. Examples include unique email, refresh and share hashes, owner/project name, owner/message bookmark, file checksum, chunk position, insight owner/chat and usage request key. Refresh expiry uses a zero-second TTL. Security events used 90 days, AI events 180 days and system samples/incidents seven days. Share expiry is enforced at read time. Background TTL removal over real retention periods was not tested.

MongoDB executed platform and usage reports, date bucketing, facets and lookup pipelines. Transactional movement, document removal, project deletion, chat cleanup and administrator changes completed. Failure rollback was tested with fixtures. These observations apply to the local version and topology only.

| Bounded executionStats probe | Index | Keys | Documents | Execution ms |
| --- | --- | ---: | ---: | ---: |
| Active conversation list | userId, isArchived, updatedAt descending, _id descending | 3 | 3 | 2 |
| Chronological history | conversationId, createdAt, _id | 5 | 5 | 0 |
| Exact normalized project | userId, nameKey | 1 | 1 | 0 |
| Chunk term | userId, projectId, terms | 1 | 1 | 0 |
| Projected account facet, cursor stage | createdAt, isActive hint | 2 | 0 | 0 |

Each find explain issued one observed driver command. The authenticated overview, platform analytics and AI report windows recorded 8, 14 and 4 driver commands. These are command counts including authorization and possible background activity, not network packet measurements. Zero milliseconds is timer granularity. This tiny dataset provides no evidence that the Phase 7.2.1 25-client regression is resolved. No load test was run.

## Failure handling and browser acceptance

**Failed initially, then passed using browser emulation** — DashboardPage computed a boolean for the active failed request. Rendering read a missing error message and Retry passed the boolean to the sender. A controlled 429, 503, 504 or network interruption showed a blank explanation and no second request. The selector now returns the matching request or null, retaining the user and conversation checks. The new Edge test verifies the correct explanation, identical retry payload, successful recovery and one visible question in each case.

**Passed using browser emulation** — The Edge suite exercised Midnight Purple and Porcelain, 90%, 100%, 110%, 125% and 150% scales, desktop layouts and emulated touch widths 390 and 768. Coverage included authentication screens, sidebar collapse, keyboard and modal focus, composer sizing, attachment previews, cancellation, project drag and drop, undo, source navigation, Insights, Context Lens and responsive administration. These combinations were sampled across tests. No claim is made for every screen at every size.

**Passed using browser emulation** — With synthetic history, Edge downloaded edited filenames with PDF, Markdown, TXT and JSON extensions. PDF.js extracted the expected marker, the text files decoded and JSON parsed. Attachment metadata was present when selected and absent in the stripped TXT file. A simulated export failure exposed a retry path and the next download succeeded. The suite also exercised the file picker and guest and archived exports.

**Passed using automated fixtures** — Export branch/version selection, timestamps and private-field exclusion, malformed document rejection, extraction rollback, session expiry, revoked administrator access, interrupted streams and cancellation were covered by automated tests. Production-mode loopback checks verified the HTTPS client-origin requirement, both Secure HttpOnly SameSite=None cookies with /api/auth scope, trusted CORS and 403 for another origin, CSP, HSTS, frame and MIME protections and no-store. These checks exercised server responses without a deployed TLS endpoint.

## Regression results and scope limits

| Classification | Result |
| --- | --- |
| Passed using automated fixtures | Backend npm test 153/153, zero skipped. Frontend lint, production build in a fresh temporary directory and git diff --check passed. |
| Passed using browser emulation | Full frontend suite with Playwright and Edge passed 91/91 including unit and browser tests, zero skipped. The initial suite had 90 tests before the new regression case. |
| Blocked | No approved isolated Atlas target or deployed staging URL. Atlas connectivity, hosted indexes, real HTTPS redirects, proxy trust, CDN cache policy, deployed CSP and forwarded IP handling require staging verification. |
| Not tested | Physical devices, independent manual visual sign-off, prolonged TTL expiry, multi-instance operation, production load and real-provider failure injection. Browser observations were automated. Exact production recovery UI for every database and extraction error remains unverified. |

## Test data and file inventory

**Passed using live integration** — The isolated run created nexora82-user@example.org and nexora82-admin@example.org, Quartz Lab, guide.txt, Memory, Quartz and the browser conversation renamed Browser Check. Six share records were created across expiry, replacement and deletion checks. API lifecycle cleanup removed the document, chunk, insight, project, conversations, messages, bookmark and shares. The final transaction removed the two synthetic accounts, 42 refresh records, 43 security events, four audit actions, five samples and six AI usage events by enumerated ID after checking counts and identity references. Every application collection was verified empty. The replica set stopped without any database or collection drop.

Complete repository changes for Phase 8.2:

- Modified client/src/pages/DashboardPage.jsx for failed-request selection.
- Created client/tests/chatRetry.browser.test.js for four recovery scenarios.
- Created docs/testing/integration-report.md for acceptance evidence.

Temporary MongoDB tooling, the stopped replica-set files and temporary builds reside outside the repository. The existing backend sample retained SHA-256 7bc5681ca1c247f94967568f9efca5a28c64af2441a496d89a9da9f4a893f1f9. No workspace dependency, environment, benchmark or previous documentation file was replaced.
