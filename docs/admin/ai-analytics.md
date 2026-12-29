# AI Usage

Open **AI Usage** at `/admin/ai-analytics` with an active administrator session. The existing protected admin router verifies the signed access token, current database account, session version and role. Responses use private, no-store caching. The page refreshes on demand.

## Counting and collection

The Gemini service creates one recorder per logical generation. It uses the same monotonic clock, model version, usage frames and context indicators as Context Lens. No extra inference is performed. The recorder finalizes on success, failure or cancellation. Completed conversation replays and opening Context Lens produce no events. SDK attempts and incremental text callbacks do not count separately.

A successful request produced validated output at the generation boundary. Insights also validates the structured response against the selected source messages. Later persistence or delivery failures are outside this measurement. Malformed requests, authentication failures, conversation preparation failures and general API throttles are excluded. AI-specific local limit rejections are included, even if they precede payload validation. Local limits, missing configuration and other recorded preflight failures have no provider or model. A provider value means the invocation started, not that the remote system accepted or billed it.

The request key is a SHA-256 digest of the account, conversation scope and generation UUID. The guest stream uses a client UUID when supplied. Authenticated Insights uses its server lease UUID. Calls without a stable ID, including older guest clients, guest Insights and some pre-validation limits, receive server UUIDs. Separate submissions without a shared ID cannot be deduplicated. Guest actions are client-reported and validated against an allowlist. The first successfully inserted outcome wins for a key until expiry. Reusing that ID after a failure will not add another success.

## Storage, privacy and retention

The strict AIUsageEvent schema stores the unique request key, optional internal account ID, audience, provider, model, purpose, status, sanitized error category, start and completion dates, duration, first streamed text time, provider token measurements and three context flags. The account ID is used for distinct counts. No request-level data API is provided. No prompts, output text, reasoning, documents, memory passages, instructions, credentials, IPs or raw errors are persisted by this module.

A unique index and insert-only upsert enforce idempotence. Compound indexes pair model, audience, status and purpose individually with startedAt. The startedAt index supports range reads and TTL expiry. Writes run independently with a two-second database execution limit. Disconnection, crashes, shutdown or write failures may lose events. This is operational reporting, not a billing ledger.

Set `AI_USAGE_RETENTION_DAYS` in `server/.env` to an integer from 1 to 3650. The default is 180 days from generation start. Reports exclude expired events immediately. MongoDB removes them asynchronously. A shorter retention period can permanently remove older history. Increasing it cannot restore expired data. Changing an existing TTL requires updating its expireAfterSeconds in MongoDB as part of deployment. Keep all API instances consistent.

## API

- `GET /api/admin/ai-analytics` returns a success envelope with `period`, `current`, `previous`, `changes`, `daily`, `models`, `firstRecordedAt`, `comparable`, `retentionDays` and `generatedAt`.
- `GET /api/admin/ai-analytics/export.csv` uses the same parameters and recalculates the report at download time. It returns aggregate period, daily and model rows with quoted, formula-escaped fields. Blank cells indicate unavailable or inapplicable measurements. No export is stored.
- `range` accepts 7, 30 (default), 90 or custom. Custom requires inclusive YYYY-MM-DD `start` and `end` with up to 90 UTC calendar days through today.
- Optional filters are `model` (exact identifier), `purpose` (chat, edit, regenerate, insights), `status` (successful, failed, cancelled, timed_out, rate_limited) and `audience` (guest, authenticated). Filters combine with AND. The failed status filter selects only ordinary failures.
- Example request: `GET /api/admin/ai-analytics?range=7&purpose=chat&audience=authenticated`.
- Invalid filters return 400. Missing, suspended or revoked sessions return 401. Non-administrators receive 403. Failed aggregations return 503. Origin and rate controls remain in force.

## Interpretation

All grouping uses UTC generation start. Current and prior periods have equal calendar lengths and matching final-day elapsed cutoffs. Relative changes use the prior value as denominator. Zero baselines, missing samples and incomplete retained baselines suppress percentages. The report uses the earliest retained event as a conservative history boundary. It cannot identify outages within that history. An empty result counts recorded events only. No history is reconstructed from chat messages.

- Requests include successes, failures and cancellations. The failed card includes ordinary failures, timeouts and rate limits. Cancellation is separate. Success rate is successes divided by all matching requests, including cancellations.
- Registered senders count distinct non-null account IDs. Guest traffic has no user identifier.
- Token totals are independent sums of Gemini promptTokenCount, candidatesTokenCount and totalTokenCount. Stream frames are cumulative. The most recent valid value per field wins. Missing values stay null. Coverage for each field is the number reporting it divided by all matching requests. Total tokens may include provider categories beyond input and output.
- Duration runs from provider invocation until generation finalization, including streamed output and validation. Means and approximate median and P95 use all numeric duration samples across outcomes. First text is time to the first nonempty streamed text delta, restricted to streams where observed. These measurements exclude client rendering, retrieval and network delivery to the browser.
- Exclusive purposes count once. Project instructions, supplied document passages and supplied memory passages may overlap. Their presence does not prove the model used them in an answer.
- Errors are fixed operational categories. Network and provider classifications are best effort. Model rows omit requests with no model. The configured identifier is used when Gemini does not report a recognized model version. Charts show up to eight models, with the full list in the sortable table and export.

## Deployment and verification

Use MongoDB 7.0 or later for the approximate $percentile accumulator. Provision the schema indexes before enabling traffic when automatic indexing is disabled. The report runs concurrent indexed date-window pipelines and an earliest-event lookup with eight-second execution limits. Grouping and distinct counting happen in MongoDB. Check production query plans and facet memory limits with representative traffic.

Tests use mocked providers, Mingo aggregation fixtures and intercepted browser responses. No real Gemini request is needed. The [dark](ai-usage-synthetic-dark.png) and [light](ai-usage-synthetic-light.png) screenshots contain synthetic values only.
