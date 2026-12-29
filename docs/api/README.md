# Nexora AI HTTP reference

[Architecture](../architecture/system-architecture.md) · [OpenAPI 3.1 JSON](openapi.json) · [Routes](../../server/src/routes)

The 77 operations below use full paths relative to your API origin. The machine-readable inventory models methods, parameters, access, media types and top-level body fields. Nested validation, exact response fields and streaming semantics are described here and in the linked source. The specification uses generic JSON response objects and is unsuitable for generating strongly typed response models.

## Reading the tables

| Code | Required credentials |
| --- | --- |
| P | No bearer token. A public share URL itself grants access. |
| U | Authorization header with Bearer followed by the access JWT. Resources must belong to the current user. |
| C | Both nexora_refresh and nexora_csrf cookies. Use credentialed browser requests. |
| R | C plus X-CSRF-Token matching the session. Logout permits an absent refresh cookie. |
| A | U plus a current active database administrator role. |
| X | A plus X-CSRF-Token verified against an active administrator session. |

A leading `?` means query parameters. Otherwise input names identify JSON fields unless multipart is specified. A trailing `?` marks an optional body field. IDs in paths are 24 hexadecimal characters except the public token. Pages start at 1 and dates use YYYY-MM-DD in UTC. Send browser requests from CLIENT_URL. Credentialed CORS uses an exact origin. Protected mutations use route-specific origin and CSRF checks.

Success fields refer to `data` in a JSON envelope, often with `status: "success"`. Raw objects, CSV, event streams and 204 responses are exceptions. Errors usually include `message` and may include field errors. Expect 400 for validation, 401 for credentials, 403 for origin, role or CSRF rejection, 404 for inaccessible resources, 409 for conflicts, 413 for size, 422 for oversized reports, 429 for throttling and 5xx for internal or upstream errors. Do not retry writes blindly.

Default JSON and form size is 10 KiB. Instructions use 26 KiB, share preview and creation 144 KiB. The shared API allowance is 100 requests per 15 minutes. Auth adds 60 and registration/login share 10. Guest AI allows five and signed-in AI 20 within that window, with a shared AI cap of 100. Limits are process-local. See [security review](../security/security-audit.md).


## Health

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /health` | P | Check listener and database | – | 200/503 raw application, status, environment, timestamp, uptime, database |
| `GET /api/health` | P | Check API readiness | – | 200/503 same raw health object |

## Authentication

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `POST /api/auth/register` | P | Create a regular user | fullName email password | 201 user, 409 duplicate |
| `POST /api/auth/login` | P | Start a session | email password | 200 accessToken, csrfToken, user and two cookies, 401 invalid |
| `GET /api/auth/csrf` | C | Recover CSRF value | – | 200 csrfToken, 401 absent or expired |
| `POST /api/auth/refresh` | R | Rotate session | – | 200 accessToken, csrfToken, user and replacement cookies |
| `POST /api/auth/logout` | R | Revoke session and clear cookies | – | 204 empty, missing refresh cookie allowed |
| `GET /api/auth/me` | U | Read current profile | – | 200 user |

## Conversations and messages

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /api/conversations` | U | List chats | ?page limit search isArchived sidebar | 200 conversations, pagination |
| `POST /api/conversations` | U | Create chat | title? projectId? | 201 conversation |
| `GET /api/conversations/:id` | U | Read chat | – | 200 conversation |
| `PATCH /api/conversations/:id` | U | Update chat | title? isPinned? isArchived? | 200 conversation |
| `DELETE /api/conversations/:id` | U | Delete chat and related records | – | 204 empty |
| `PATCH /api/conversations/:id/project` | U | Move or detach chat | projectId | 200 conversation, 409 stale move |
| `PATCH /api/conversations/:id/archive` | U | Archive or restore | isArchived | 200 conversation |
| `PATCH /api/conversations/:id/pin` | U | Pin or unpin | isPinned | 200 conversation |
| `GET /api/conversations/:id/context-options` | U | Inspect usable project context | – | 200 projectId, files and available context settings |
| `POST /api/conversations/import` | U | Import guest user messages once | guestImportId title messages | 201/200 conversation, messages, alreadyImported |
| `POST /api/conversations/search` | U | Find chats and message matches | q filter? sort? from? to? page? limit? | 200 results, pagination, truncated |
| `GET /api/conversations/:id/messages` | U | Read chronological history | ?page limit | 200 messages, pagination |
| `POST /api/conversations/:id/messages` | U | Store a user message without generation | content | 201 message, conversation |
| `GET /api/conversations/:id/messages/:messageId` | U | Open a search hit | – | 200 message |
| `PATCH /api/conversations/:id/messages/:messageId/feedback` | U | Rate an answer or clear rating | feedback | 200 message |

## AI generation

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `POST /api/ai/guest/chat` | P | Generate temporary answer | messages | 200 reply, model and available generationMetadata |
| `POST /api/ai/guest/chat/stream` | P | Stream guest answer | messages requestId? action? | 200 SSE |
| `POST /api/ai/chat` | U | Generate and persist answer | conversationId requestId content selectedReference? | 200 reply, model, message, conversation, alreadyCompleted |
| `POST /api/ai/chat/stream` | U | Stream a saved turn or revision | conversationId requestId content? selectedReference? action? parentMessageId? branchId? selectedResponseIds? contextOptions? | 200 SSE |

## Projects

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /api/projects` | U | List projects | ?page limit | 200 projects, pagination |
| `POST /api/projects` | U | Create a project | name description? icon? color? | 201 project, 409 duplicate name |
| `GET /api/projects/:id` | U | Inspect owned project | – | 200 project with instructions and memory flag |
| `PATCH /api/projects/:id` | U | Edit project | name? description? icon? color? | 200 project, 409 duplicate name |
| `DELETE /api/projects/:id` | U | Remove project and detach chats | – | 204 empty |
| `GET /api/projects/:id/conversations` | U | List member chats | ?page limit search isArchived | 200 conversations, pagination |
| `POST /api/projects/:id/search` | U | Search workspace content | q type? filter? sort? from? to? page? limit? | 200 results, pagination, truncated |
| `PATCH /api/projects/:id/instructions` | U | Save project preferences | customInstructions? instructionsEnabled? | 200 customInstructions, instructionsEnabled |

## Project files

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `POST /api/projects/:id/files` | U | Extract and index document | file | 201 file, 409 duplicate or capacity, 413 too large |
| `GET /api/projects/:id/files` | U | List five files per page | ?page | 200 files, total, page, hasNextPage, limits |
| `GET /api/projects/:id/files/:fileId` | U | Inspect file or chunk | ?chunkIndex | 200 file with preview when available |
| `DELETE /api/projects/:id/files/:fileId` | U | Delete file and chunks | – | 200 sourceKey |
| `POST /api/projects/sources/status` | U | Check referenced files | keys | 200 available |

## Project memory

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `PATCH /api/projects/:id/memory` | U | Opt in or change exclusions | memoryEnabled? changes? | 200 memoryEnabled when provided, changes |
| `POST /api/projects/:id/memory/status` | U | Check saved references | references | 200 available message IDs |

## Bookmarks

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `POST /api/bookmarks` | U | Save a message | conversationId messageId note? | 200 bookmark summary |
| `GET /api/bookmarks` | U | List saved items | ?page limit sort role q | 200 items, total, page, limit |
| `GET /api/bookmarks/:id` | U | Read one saved item | – | 200 item |
| `PATCH /api/bookmarks/:id` | U | Change private note | note | 200 bookmark summary |
| `DELETE /api/bookmarks/:id` | U | Remove bookmark | – | 200 true |

## Conversation sharing

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /api/shares` | U | List five links per page | ?page | 200 raw links, hasNextPage |
| `POST /api/shares/preview` | U | Review selected snapshot | conversationId branchId? selectedVersions? | 200 raw title, messages, digest |
| `POST /api/shares` | U | Publish confirmed snapshot | conversationId branchId? selectedVersions? confirmed digest days | 201 raw token, 409 changed snapshot |
| `DELETE /api/shares/:id` | U | Revoke owned link | – | 204 empty |
| `GET /api/shares/public/:token` | P | Read unexpired snapshot | – | 200 raw title, createdAt, messages, 404 unavailable |

## Insights

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `POST /api/ai/guest/insights` | P | Analyze temporary history | messages | 200 insight |
| `GET /api/conversations/:id/insights` | U | Read analysis and freshness | ?selection | 200 insight or null |
| `POST /api/conversations/:id/insights` | U | Generate or refresh analysis | branchId? selectedVersions? | 200 insight, 409 conflicting work |
| `PATCH /api/conversations/:id/insights/items/:itemId` | U | Update action progress | status | 200 item |
| `DELETE /api/conversations/:id/insights` | U | Remove saved analysis | – | 204 empty |

## Administrator operations

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /api/admin/me` | A | Confirm admin role | – | 200 role |
| `GET /api/admin/overview` | A | Count retained records | – | 200 collection totals |
| `GET /api/admin/users` | A | Search directory | ?search role status from to sort order page limit | 200 users, page, limit, matched, total, enabled, suspended |
| `GET /api/admin/users/export.csv` | A | Download filtered directory | ?search role status from to sort order | 200 CSV, 422 over limit |
| `GET /api/admin/users/:id` | A | Inspect account and counts | – | 200 user, counts |
| `PATCH /api/admin/users/:id/status` | X | Suspend or reactivate regular user | confirmed isActive reason? | 200 action outcome |
| `POST /api/admin/users/:id/revoke-sessions` | X | Invalidate credentials | confirmed | 200 action outcome |

## Platform analytics

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /api/admin/analytics` | A | Compare UTC periods | ?range start end | 200 period, lifetime, current, previous, changes, daily |

## AI usage

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /api/admin/ai-analytics` | A | Analyze recorded attempts | ?range start end model purpose status audience | 200 period, current, previous, daily and coverage |
| `GET /api/admin/ai-analytics/export.csv` | A | Export usage summary | ?range start end model purpose status audience | 200 CSV |

## System health

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /api/admin/system/health` | A | Read latest service observations | – | 200 time, runtime, http, checks, interval |
| `GET /api/admin/system/metrics` | A | Read time-series samples | ?hours page | 200 rows and paging metadata |
| `GET /api/admin/system/incidents` | A | Read incident history | ?hours page | 200 rows and paging metadata |
| `GET /api/admin/system/export.csv` | A | Export system samples | ?hours | 200 CSV, 422 over limit |

## Security and audit

| Method and path | Access | Purpose | Input | Success and exceptions |
| --- | --- | --- | --- | --- |
| `GET /api/admin/security/overview` | A | Summarize events | ?days from to | 200 security summary |
| `GET /api/admin/security/events` | A | Filter security records | ?days from to search order account category severity type page | 200 rows, page, more, filters |
| `GET /api/admin/security/events/:id` | A | Read retained event | – | 200 event |
| `GET /api/admin/security/export.csv` | A | Export events | ?days from to search order account category severity type | 200 CSV, 422 over limit |
| `GET /api/admin/audit-logs` | A | Inspect administrative actions | ?days from to search order account action page | 200 rows, page, more, filters |
| `GET /api/admin/audit-logs/export.csv` | A | Export actions | ?days from to search order account action | 200 CSV, 422 over limit |

## Request shapes and limits

### Sign-in, history and search

- Registration accepts only fullName (2–100 characters), email (up to 254) and password (at least eight characters, at most 72 UTF-8 bytes). Login returns a short-lived JWT and CSRF value. Keep tokens in memory. Recover the CSRF value on reload and serialize refresh calls. Replace credentials after rotation.
- Chat lists default to 20 per page, history to 50. Both allow 100 per page and pages up to 1,000,000. Search text is at most 100 characters. Titles are 1–120. For a move supply an owned project ID or null and optionally X-Previous-Project with the expected ID or `general`. Feedback accepts `up`, `down` or null.
- Plain user messages allow 8,000 characters. Guest imports require a UUIDv4 guestImportId and 1–50 user-only role/content objects totaling at most 8,000 content bytes. The same owner and import ID allow replay.
- Search requires nonblank q up to 100 characters. Filter values are all, active, pinned and archived. Sort by relevance or recent. Optional from/to define the date interval. Numeric page is 1–200 and limit 1–20, default 10 for chats and 20 for project search. Project type accepts all, conversations, messages, files, knowledge or bookmarks. Inspect truncated before treating a result as exhaustive.

### Generation and streaming

The guest messages array contains 1–10 user/assistant objects ending with a user turn, up to 4,000 characters per message and 8,000 UTF-8 bytes including quotes. Guest Insights reserves the final user turn for the analysis request. Signed-in generation requires an owned conversationId and a fresh UUIDv4 requestId per intended operation. Reuse that ID only for the same retry. Content is limited to 4,000 characters. A selectedReference contains messageId and text up to 2,000 characters.

Example saved chat request to POST /api/ai/chat with synthetic identifiers

```json
{
  "conversationId": "000000000000000000000021",
  "requestId": "783952b8-a6db-4f84-99e1-eac2ed0172d8",
  "content": "Which checklist items are still open?"
}
```

For streaming edits, set action to edit and send parentMessageId, a new UUIDv4 branchId and revised content. For regenerate, send the original parentMessageId without a branchId or selectedReference. Only regeneration accepts contextOptions with boolean useProjectInstructions, useProjectKnowledge and useProjectMemory. selectedResponseIds can include up to 100 saved IDs.

Both stream routes accept JSON or multipart/form-data with serialized JSON in `payload` and repeated `files` fields. Defaults are three files, 5 MiB each and 10 MiB combined. A file-only turn may use empty content. The multipart limiter allows 12 per 15 minutes. See [supported types](../../shared/attachments.mjs).

Read the POST response with a streaming fetch client. Each UTF-8 SSE frame has an event name and JSON data separated from the next frame by a blank line. All events include requestId. The total and idle timers default to 60 and 20 seconds.

| Event | Additional data |
| --- | --- |
| generation-started | May include userMessage, assistantMessageId, parentMessageId, versionGroupId, version and branchId |
| text-delta | text to append in arrival order |
| generation-completed | Final text, optional message or generationMetadata |
| generation-stopped | Partial text and optional saved message |
| generation-error | Status, code and safe message. A timeout can carry 504 even after HTTP 200. |

A disconnect can prevent any terminal frame. Treat an unterminated stream as interrupted. Keep the request identity during recovery.

### Project and review formats

- Projects default to page 1 and limit 20, maximum 50. Use a normalized name up to 80 characters and description up to 500. Allowed [icons and colors](../../shared/projects.mjs) are shared with the client. Send at least one patch field. Instructions allow 4,000 characters.
- Project uploads require a known Content-Length and one multipart `file`. Defaults are 30 uploads per 15 minutes, 20 files per project and 10 MiB per file. [Supported types](../../shared/projectFiles.mjs) differ from chat attachments. File list pages range from 1 to 20. chunkIndex starts at zero. Source status accepts 1–6 source keys.
- Memory changes are up to 100 unique `{id, excluded}` entries. Send memoryEnabled or a nonempty changes array. Status accepts 1–5 `{conversationId, messageId}` references.
- Bookmark notes allow 500 characters. Lists default to 12, maximum 50. Use newest or oldest, user or assistant and q up to 100 characters.
- Sharing and Insights selections use an optional branchId and a selectedVersions map from version group ID to response ID. GET Insights accepts that selection as URL-encoded JSON. Task status accepts pending, completed or dismissed. Analysis defaults to at most 500 messages and 48,000 input characters.
- Share creation repeats the selection from preview with confirmed true, matching digest and days set to 1, 7, 30 or null for no expiration. Snapshot bounds are 5,000 messages and approximately 1 MiB. Public tokens are 43 URL-safe characters. Public reads are limited to 20 per minute and creation/preview to 15. Omit credentials and avoid logging URLs.

### Administration filters

- Platform and AI ranges accept 7, 30 (default), 90 or custom with start and end spanning at most 90 UTC dates through today. Usage audience is guest or authenticated. See [usage enums](../../server/src/models/AIUsageEvent.js) for purpose and status.
- Directory search is literal. Filter by role user/admin, status enabled/suspended and from/to. Sort by createdAt, lastLogin or fullName in asc/desc order. Default 20, maximum 50 accounts per page and 1,000 per CSV. Mutations require confirmed true. A suspension also requires a reason of 1–240 characters. Self-action and administrator targets are forbidden.
- System history accepts 1, 6, 24 or 168 hours. Pages hold 240 metrics or ten incidents. CSV is bounded at 20,160 samples.
- Security and audit accept days 1, 7 or 30, or from/to up to 90 days. Search accepts up to 80 characters. Use asc/desc order and an account ID. Audit actions are promote, suspend, reactivate or revoke. [Event rules](../../server/src/models/SecurityEvent.js) define categories, severities and types. Pages contain 20 rows. Default CSV cap is 5,000.
