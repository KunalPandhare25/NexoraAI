# Security & Audit Logs · Phase 6.6

Open /admin/audit-logs as an active administrator. The lazy AdminLayout module has a manual refresh and uses the existing session client. The screenshots use intercepted synthetic responses only.

[Porcelain](security-synthetic-light.png) · [Midnight Purple](security-synthetic-dark.png)

## Sources and trust boundaries

The API installs monitorSecurity alongside Phase 6.5 request measurements before the shared limiter. A server-generated UUID correlates events within a request. Auth controllers, session rotation, role and origin guards, protected-field validation, CSRF guards and local limiters emit fixed event types. A response listener covers unhandled 401s and local 429s carrying limiter evidence. Each type is recorded once per request. Normal polling, anonymous cookie-free session restoration and ordinary form errors do not generate events. Separate failed requests can each generate evidence.

SecurityEvent uses a strict schema. Classification and descriptions come from one catalog. Reports reconstruct labels from that catalog. Operational context is limited to a route group, UUID, optional account ObjectId and bounded rule parameters. No submitted login identifier is associated with a failed password. A correct password for a suspended account yields the same public login error as other failures. The pre-existing registration conflict response is unchanged.

| Level | Events |
| --- | --- |
| Info | Registration, successful login, logout, session revocation, reactivation |
| Warning | Failed login, missing or invalid credentials, CSRF or origin rejection, protected account field submission, local rate enforcement, suspension |
| High | Suspended login, administrator denial, repeated-pattern indicators |
| Critical | Revoked refresh token reuse or rotation conflict |

Refresh replay is an immediate signal. A concurrent refresh can also trigger it. Failed logins, admin denials, rate limits, CSRF and origin failures each have an independent sliding window per source. Defaults are five observations in ten minutes, one alert until a full quiet window passes. The alert itself counts as an event. Alerts indicate patterns for review and do not establish intent or trigger new automatic account actions.

Only these five patterns use the first 128 bits of an HMAC-SHA256 of the source address with a random per-process key. No raw address, URL, request payload, headers, cookies, tokens, private content or provider errors are copied into event records. The fingerprint is excluded from reports and details. Up to 10,000 recently used source/type entries retain at most the configured threshold of timestamps each. Restart, eviction or multiple workers can split or repeat detections. Shared proxies and NAT can group unrelated users. Verify Express proxy configuration against the actual ingress topology.

## Administrative history

AdminAction is the authoritative success ledger. Suspension, reactivation and session revocation insert the actor, target, action and optional reason inside the same Mongo transaction as the account and session updates. A failed insert aborts the transaction. Security telemetry runs after commit. Interactive admin promotion now writes a promote action in the role update transaction and shows CLI operator with no signed-in actor. Earlier promotions cannot be inferred. No dashboard mutation endpoints exist for either log.

Reports resolve current display names with stable IDs. Missing accounts retain a historical reference. Names can change. Reasons are bounded to 240 characters and rendered as text. Common credential and address patterns are redacted in new reasons and report output. Free text cannot be reliably classified. Operators should enter only a concise operational reason and never paste credentials, addresses or private user content. CSV quotes fields, doubles quotes, flattens line breaks and prefixes formula-like values with an apostrophe.

## Read API

All paths below are GET under /api/admin with private no-store responses. The existing origin check and access middleware verify the token, reload the account, check activity and session version and require its current admin role. Existing write and refresh CSRF guards remain in place. JSON success responses wrap results in data.

| Path | Result |
| --- | --- |
| /security/overview | totals, prior, timeline, categories, severity, earliest records, coverage flags and process diagnostics |
| /security/events | Event page with safe details, filters, page, more and failure count |
| /security/events/:id | One event by lowercase 24-hex ObjectId, no query |
| /audit-logs | Action page with administrator, target, action, reason, timestamp and outcome |
| /security/export.csv | Filtered event CSV |
| /audit-logs/export.csv | Filtered action CSV |

Use days=1, 7 (default) or 30 for rolling durations, or both from and to as inclusive YYYY-MM-DD UTC dates, up to 90 days through today. Today ends at request time. Lists accept page 1–9999 with 20 rows, order asc or desc by timestamp and ID, account as exact ID, and search up to 80 characters matching event labels, action names, literal reasons or exact record/account IDs. Events accept category, severity and type. Audit accepts action. Exports omit page and return 422 above the cap. Unknown, duplicate or malformed filters return 400. Authentication and authorization failures return 401 or 403, missing details 404, unavailable storage 503. Database operations use six-second limits. Concurrent changes can shift offset pages and exports.

Totals count recorded rows. Successful authentications are logins. Failed logins include suspended rejections. Unauthorized attempts include all access-category denials. Session events include logout, replay and revocation. High includes Critical. Administrative counts come from AdminAction independently. Charts group by hour for up to one day, otherwise by 24 hours anchored to the range start. Comparisons use the immediately preceding equal duration. Coverage before the earliest retained row is unknown, including before instrumentation. Partial intervals count only observed rows. Missing coverage suppresses prior comparisons. The first record is a conservative proxy for availability. A quiet interval and an unobserved outage can look identical.

## Operations

| Environment variable | Default | Integer range |
| --- | --- | --- |
| SECURITY_RETENTION_DAYS | 90 | 1–365 |
| SECURITY_EXPORT_LIMIT | 5000 | 1–10000 |
| SECURITY_WINDOW_MINUTES | 10 | 1–60 |
| SECURITY_ALERT_THRESHOLD | 5 | 1–100 |

Invalid configuration fails startup. Use a transaction-capable MongoDB replica set or sharded cluster. Verify indexes before enabling traffic. SecurityEvent has the default unique _id, a createdAt TTL and compound indexes on type, category, severity and account with descending createdAt. AdminAction has createdAt and actor, target and action with descending createdAt. AdminAction has no automatic expiry. Define an organizational archival policy including backups. TTL cleanup is asynchronous. Apply changed expiry to existing TTL indexes with an operator-managed collMod migration after reviewing the deletion impact. Environment edits alone do not migrate existing indexes.

Telemetry writes are best effort with buffering disabled and at most 64 writes in flight per app instance. Saturation or persistence failure drops the record, increments a process-local counter and timestamp, and emits a generic rate-controlled warning. The overview flags known failures and suppresses affected comparisons. There is no retry queue or durable gap ledger. Crashes, restarts, worker changes and interrupted requests can leave unreported gaps. Forward sanitized warnings to centralized monitoring. Reports and exports describe recorded evidence only.

Database administrators can alter or delete records. Restrict database permissions, separate index management from runtime access, protect backups and use independent immutable storage if stronger tamper resistance is required. Secure downloaded CSVs separately. No live database migration, deployment or real account changes are part of verification.

## Verification

Run node --test in server and client, with Playwright resolvable and BROWSER_CHANNEL set to an installed browser for UI tests. Run npm run lint and npm run build in client. SECURITY_SHOTS=1 enables capture in tests/security.browser.test.js. The isolated fixtures exercise database-authoritative authorization, query pipelines, audit failures, event privacy, exports and responsive interaction. They do not establish live Mongo TTL timing, transaction durability or production throughput.

## Phase file inventory

Includes the partial Phase 6.6 integration present in the workspace at handoff.

- server/.env.example
- server/scripts/promote-admin.js
- server/src/app.js
- server/src/controllers/auth.controller.js
- server/src/middleware/aiRateLimit.middleware.js
- server/src/middleware/auth.middleware.js
- server/src/middleware/auth.validation.js
- server/src/middleware/csrf.middleware.js
- server/src/middleware/trustedOrigin.middleware.js
- server/src/models/AdminAction.js
- server/src/models/SecurityEvent.js
- server/src/routes/admin.routes.js
- server/src/routes/adminUsers.js
- server/src/routes/security.routes.js
- server/src/services/auth.service.js
- server/src/services/security.js
- server/tests/auth.service.test.js
- server/tests/security.test.js
- client/src/pages/admin/AdminLayout.jsx
- client/src/pages/admin/Security.jsx
- client/src/pages/admin/security.css
- client/tests/admin.browser.test.js
- client/tests/security.browser.test.js
- client/tests/systemHealth.browser.test.js
- docs/admin/security-audit.md
- docs/admin/security-synthetic-dark.png
- docs/admin/security-synthetic-light.png
