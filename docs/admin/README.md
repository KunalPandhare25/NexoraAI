# Nexora AI administration

[Phase 6.7 verification and synthetic gallery](final/README.md) · [Platform analytics](analytics.md) · [Directory](users.md) · [AI usage](ai-analytics.md) · [System health](system-health.md) · [Security and audit](security-audit.md)

## Access and provisioning

Use the normal sign-in screen after promotion. The operator command is the only promotion path. Setting ADMIN_EMAIL alone has no effect on startup or registration. For PowerShell commands see [local provisioning](../../README.md#4-optional-administrator-access). The [Phase 8.2 report](../testing/integration-report.md) records local checks of the six pages, five CSV exports, suspension, reactivation and session revocation. Hosted checks below remain pending.

1. Use a trusted interactive terminal. Confirm the target database and independently verify ownership of an existing, active regular account. Register normally if needed.
2. In the server environment set ADMIN_EMAIL to its registered email. Never supply a password or commit the environment file. Check that transactions are supported before promotion.
3. From the repository root run `cd server` then `npm run admin:promote`. Verify the address displayed and type `PROMOTE operator@example.com` with the actual address. Other input cancels. Remove ADMIN_EMAIL after use.
4. Reload the workspace and select Admin Dashboard or open /admin. Check the CLI operator entry in Administrative Actions. Existing sessions can gain access on their next request. If ownership is uncertain, do not promote.

The interactive command rechecks ID, address, role and active status in its conditional update. Role change and audit insertion commit together. There is no public promotion, impersonation, deletion or role editor. Review existing sessions when granting or removing authority.

## Architecture and routes

ProtectedRoute restores authentication. AdminRoute rechecks /admin/me when the account or navigation entry changes. The lazy AdminLayout keeps the appearance controls and session-scoped collapse preference. Overview and analytics share a report component. Directory, AI Usage, System Health and Security load on demand. Workspace profile navigation also verifies access. The browser never decides API authorization.

| Browser route | What it shows |
| --- | --- |
| /admin | Period cards, retained totals and activity charts |
| /admin/analytics | The same measurements with the daily table expanded |
| /admin/users | Filtered accounts, counts, confirmations and account details |
| /admin/ai-analytics | Recorded attempts, usage coverage, latency and outcomes |
| /admin/system | Current process, service checks, samples and incident history |
| /admin/audit-logs | Security overview, event details and committed administrative changes |

### API inventory

All paths are under `/api/admin`. Dates use UTC unless indicated. GET requests never change an account.

| Method | Path | Contract |
| --- | --- | --- |
| GET | /me | Verified role |
| GET | /overview | Retained collection counts, including bookmarks and share records |
| GET | /analytics | Daily, lifetime, selected and previous aggregates |
| GET | /users | Name/email search, status, role, registered dates, order and pages of 1–50 |
| GET | /users/:id | Public account fields and related record counts |
| GET | /users/export.csv | Same filters without pagination, 1,000 rows maximum |
| PATCH | /users/:id/status | Confirmed isActive change, suspension requires a reason |
| POST | /users/:id/revoke-sessions | Confirmed session revocation |
| GET | /ai-analytics | Platform date parameters plus model, purpose, status and audience |
| GET | /ai-analytics/export.csv | Same aggregates with daily and model rows, at most 1,000 models |
| GET | /system/health | Current snapshot and freshness |
| GET | /system/metrics | Current run, 240 samples per page |
| GET | /system/incidents | Current run, 10 incident starts per page |
| GET | /system/export.csv | Selected hours, maximum 20,160 samples |
| GET | /security/overview | Recorded totals, comparisons, buckets, coverage and write diagnostics |
| GET | /security/events | Type, category, severity, account, search and timestamp order, 20 per page |
| GET | /security/events/:id | One retained event with sanitized operational context |
| GET | /security/export.csv | Filtered events without source fingerprints |
| GET | /audit-logs | Action, account, search, date range and order, 20 per page |
| GET | /audit-logs/export.csv | Filtered committed actions |

Malformed filters return 400. Authentication and authorization failures use 401 and 403. Missing records use 404, conflicting changes 409, oversized reports 422 and unavailable administration services 503. Shared rate limiting can return 429. Exports use explicit columns, Unicode CSV, escaped quotes and formula protection. Downloads contain restricted operational or account information. Store and dispose of them according to policy.

## Reading the measurements

- Platform and usage accept range 7, 30 or 90, or custom start and end covering up to 90 UTC dates. Both final days stop at the same time of day when today is included. Changes require a nonzero baseline. Queries run independently, so concurrent writes can affect totals between requests.
- Registrations count retained users by creation date. Enabled and suspended counts reflect access now. Directory totals are global while matches respect filters. Directory display times use the browser locale. Registration filters use UTC.
- Active users are distinct attributable senders during each period. Daily distinct counts cannot be added to get a period count. Ambiguous guest imports can make a count unavailable. Lifetime counts include archived chats and retained revoked or expired links. All message records include more than completed assistant replies. Prompts can include imports.
- AI usage counts recorded logical attempts by start time, including guest activity, regeneration, edits and Insights. Failed includes timeouts and limits. Cancellations are separate. Success rate uses all recorded attempts. The status filter for failed alone excludes timeouts and rate limits. Provider token fields have independent coverage, and a missing measurement stays unavailable. Total tokens need not equal input plus output. Generation latency includes measured outcomes. First text uses measured streams. Mongo percentiles are approximate. Retained history bounds comparisons.
- System history uses rolling 1, 6, 24 or 168 hours, capped by retention and process lifetime. Request starts and completions can fall into different intervals. Status rates use completed responses. Health, admin verification and system polling are excluded. Normal latency excludes streaming. CPU uses one core as 100%. Gemini health uses recorded provider attempts, excluding cancellations and internal or pre-provider failures. Insufficient evidence is unknown. Two consecutive matching observations confirm an incident or recovery.
- Security uses rolling 24 hours, 7 or 30 days or up to 90 custom UTC dates. Prior windows have equal duration. Successful authentication counts logins. Suspended rejections count as failed logins. High includes Critical. Alerts are additional observations. Committed actions come from AdminAction independently. Pre-instrumentation periods and incomplete telemetry cannot establish absence of activity.

## Authorization and privacy

The Express admin router checks origin, verifies bearer signature, issuer, audience and expiry, reloads the user and checks active status, session version and current admin role. Responses are private and no-store. Account writes require a matching active CSRF session and explicit confirmation. Self-management and other administrators are protected. Suspension and revocation increment sessionVersion and revoke refresh sessions in the audit transaction. Reactivation does not restore them. Ordinary sign-out clears browser credentials and revokes the refresh session. An already issued bearer can remain valid until expiry unless its version or account access changes. Keep access lifetimes short.

The next rejected protected request removes the dashboard. There is no push invalidation of an idle tab. Monitoring refresh is optional. A disconnected browser may retain the last displayed information. Lock unattended devices. Network failure during sign-out can prevent server confirmation.

Account details expose counts, not workspace records. Conversation, project and file ownership checks still apply. Event context is allowlisted. Security fingerprints use a per-process random key and are never exported. Reasons use plain text up to 240 characters, with best-effort redaction. Never enter credentials, personal data or private content. Audit history is read-only in the product. Database operators can change records. Use separate database privileges and independent immutable archives when required.

## Deployment and operations

Use the server environment example and a private secret manager. Supply PORT, NODE_ENV, CLIENT_URL, MONGODB_URI, JWT_ACCESS_SECRET, JWT_ACCESS_EXPIRES_IN and REFRESH_TOKEN_EXPIRES_IN. Match CLIENT_URL to the exact frontend origin and set VITE_API_URL to the API base including /api. Use HTTPS, verify cookie and credentialed CORS behavior, and configure GEMINI_API_KEY, GEMINI_MODEL and GEMINI_REQUEST_TIMEOUT_MS for provider calls. Monitoring does not generate synthetic provider traffic.

| Setting | Default | Accepted values |
| --- | --- | --- |
| AI_USAGE_RETENTION_DAYS | 180 | 1–3650 |
| SYSTEM_SAMPLE_SECONDS | 60 | 30–300 |
| SYSTEM_RETENTION_DAYS | 7 | 1–30 |
| SYSTEM_PING_TIMEOUT_MS | 2000 | 100–5000 |
| SYSTEM_GEMINI_WINDOW_MINUTES | 15 | 1–60 |
| SYSTEM_GEMINI_MIN_SAMPLES | 5 | 2–1000 |
| SYSTEM_GEMINI_DEGRADED_PERCENT | 20 | 1–99, below unavailable |
| SYSTEM_GEMINI_UNAVAILABLE_PERCENT | 80 | 2–100 |
| SYSTEM_GEMINI_SLOW_MS | 15000 | 100–120000 |
| SECURITY_RETENTION_DAYS | 90 | 1–365 |
| SECURITY_EXPORT_LIMIT | 5000 | 1–10000 |
| SECURITY_WINDOW_MINUTES | 10 | 1–60 |
| SECURITY_ALERT_THRESHOLD | 5 | 1–100 |

Use MongoDB 7.0 or newer with aggregate $percentile support and a transaction-capable replica set or sharded cluster. Verify feature compatibility, database permissions, connection timeouts and backup recovery in staging. Compare deployed indexes against all server models before enabling traffic. In particular:

- Platform reports explicitly hint User (createdAt, isActive) and Message (createdAt, role, status), both ascending. Missing hints can cause 503. Check creation-date indexes on every counted resource, conversation ownership and message conversationId indexes, and directory sort indexes with _id tie breakers.
- AIUsageEvent needs unique requestKey for insert-only upserts, startedAt TTL and filter/time indexes. System samples and incidents need unique run/time and run/startedAt/service keys and separate TTL indexes. RefreshSession expires by expiresAt.
- SecurityEvent needs createdAt TTL plus type, category, severity and account date indexes. AdminAction uses createdAt and actor, target and action date indexes with no automatic expiry. Plan an audit archival policy separately. TTL removal is asynchronous. Environment changes alone do not update an existing TTL index. Review retention impact and apply controlled index changes separately.
- Check actual query plans and latency under expected volumes. Unanchored literal searches, deep offset pages, lifetime counts and grouped model reports may scan many rows. Limits and timeouts do not guarantee a particular plan.

The scheduler starts after connection and stops on shutdown. One collection runs at a time. History and incident state belong to the current process. Route related requests to the same worker. Restart starts a new run. Database-backed user, usage, security and audit reports can span workers. In-memory rate limits, security pattern windows, write diagnostics and pending incidents do not. Shared addresses can group unrelated clients. Review proxy trust, clock synchronization and rate budgets. Three requests per 30-second monitoring refresh can consume most of the shared 100-request per 15-minute allowance.

Usage and security writes are best effort. Missing samples and dropped events cannot be reconstructed. Failed system writes can leave gaps. Pending incident changes are bounded to 128 and lost on restart. Security logging allows 64 concurrent writes per app. The rule cache holds 10,000 source/type pairs. A quiet observation window resets deduplication. Alerts never suspend accounts automatically. Forward sanitized diagnostics outside the process.

## Manual acceptance in isolated staging

- [ ] Verify index definitions, feature compatibility, transaction rollback, TTL settings and least-privilege access against a disposable database.
- [ ] Provision a test operator interactively. Verify CLI attribution. Check direct navigation as guest, user, admin, suspended and demoted accounts.
- [ ] Register a fixture, check analytics, suspend and reactivate it, revoke sessions and verify old tokens fail. Compare audit and security entries.
- [ ] Confirm ownership boundaries using two synthetic accounts. Inspect responses, downloaded CSVs and logs for private content.
- [ ] Use a mocked provider for success, timeout, cancellation and recovery. Compare coverage and service checks. Disconnect storage and inspect stale indicators and gaps.
- [ ] Check all five downloads with a spreadsheet reader, including Unicode, quoted fields, formula prefixes, narrow filters and oversized reports.
- [ ] Check keyboard focus, mobile navigation, native zoom, appearance persistence, history traversal, sign-out and back navigation. Test other supported browsers and assistive technology.
- [ ] Verify scheduler shutdown, worker affinity, alert forwarding, backups and retention operations under production-like load.
