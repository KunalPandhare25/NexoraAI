# User management

Open `/admin/users` from a verified administrator session. The directory shows global account counts and a filtered result count. Registration filters use inclusive UTC dates. Browser timestamps use local time. Sign-in dates are shown as Never when absent.

## HTTP contract

All paths below are relative to `/api/admin/users`. The admin router validates the origin and current active administrator account on every request and sets private, no-store caching. JSON responses use the existing status and data envelope.

- `GET /` accepts `page` (1–99999), `limit` (1–50, default 20), `search` (up to 100 characters, literal case-insensitive substring of name or email), `role` (user or admin), `status` (enabled or suspended), `from` and `to` (YYYY-MM-DD), `sort` (createdAt, fullName or lastLogin) and `order` (asc or desc). The default is newest first. Results include users, page, limit, matched, total, enabled and suspended.
- `GET /export.csv` uses the same filters and sorting without pagination. Over 1,000 matches returns 422. Quoted, formula-escaped CSV includes name, email, role, status and UTC timestamps. Downloads contain personal information. Store them securely.
- `GET /:id` returns user and counts. The counts cover retained conversations, messages, projects, project files, bookmarks and share records. Only the directory fields and account ID are returned for the user. The database groups message counts through a conversation lookup.
- `PATCH /:id/status` accepts `{"confirmed":true,"isActive":false,"reason":"Policy violation"}` or `{"confirmed":true,"isActive":true}`. Suspension requires 1–240 trimmed characters. Keep reasons free of personal data and secrets.
- `POST /:id/revoke-sessions` accepts only `{"confirmed":true}`. Both mutations require the current administrator's bearer token and an X-CSRF-Token matching an unexpired, unrevoked session. The refresh cookie remains scoped to /api/auth.

IDs are lowercase 24-character ObjectId strings. Invalid inputs return 400, missing authentication 401, denied actions 403, absent accounts 404, stale state 409 and unavailable storage 503. No endpoint permits changing roles or acting on an administrator.

## Deployment and lifecycle

Use a transaction-capable MongoDB replica set or sharded cluster supporting combined lookup keys and pipelines (MongoDB 5.0+). Provision the AdminAction collection and User sort indexes from the schemas when automatic creation is disabled. Date, name and last-login indexes use an ID tie-breaker. Substring search and deep pagination can require broad scans. Directory reads have six-second execution limits.

Suspension disables sign-in. Suspension and explicit revocation increment the account sessionVersion and revoke refresh sessions. The account change, refresh revocation and AdminAction record commit together. The record stores actor, target, action, reason and creation time. Reactivation only enables sign-in. Account content is preserved.

Access JWTs carry sv and refresh sessions carry sessionVersion. Missing versions are treated as zero for existing sessions. All API instances must run the updated code. After commit the next protected request or token rotation rejects prior versions without waiting for JWT expiration. Requests already authorized, including streams, can finish. Clients may still display loaded content until their next request. No proactive remote screen clearing is performed.
