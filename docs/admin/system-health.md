# System Health

Open `/admin/system` from the protected admin sidebar. The page is read-only. It never initiates inference, changes settings, restarts processes or issues user-selected database commands.

The [Porcelain](system-synthetic-light.png) and [Midnight Purple](system-synthetic-dark.png) screenshots use synthetic data. Their missing chart interval demonstrates a gap in observations.

## Collection

The server starts one sampler after connecting and listening. It takes an initial reading and then samples on a fixed schedule. Its unreferenced timer skips overlapping runs and stops on graceful shutdown. App imports and tests do not start that timer. A dashboard refresh reads the latest completed sample. It never creates extra samples or probes.

The API middleware increments fixed counters for received requests. It records each finished response or premature close once, including requests spanning sample boundaries. Completion and cancellation counts belong to the interval when they occurred. A request may have started in an earlier interval. Categories cover authentication, conversations, AI generation including Insights, projects, administration and other API routes. OPTIONS, public health, admin verification and system endpoints are excluded. The global HTTP rate limiter remains in force.

HTTP 1xx–5xx counters use the final response status. Client and server error percentages divide 4xx and 5xx respectively by completed responses. An empty denominator produces a missing value. Premature closes are separate. Streaming routes measure elapsed time through response completion. HTTP success cannot prove a streamed generation succeeded. Use AI Usage for generation outcomes. The two transport groups and route categories overlap. Do not add them together.

Latency means use elapsed monotonic milliseconds. Median and P95 use nearest ranks in fixed-size logarithmic histograms with bin edges at powers of 1.02 minus one millisecond. They are approximate upper bounds. Individual observations are not retained. History stores ordinary and streaming latency separately. The live table also breaks down the latest interval by category.

## Runtime and service criteria

- CPU is the change in process user plus system CPU time divided by elapsed wall time. One busy core corresponds to 100%, and multiple cores can exceed 100%. The first interval has no CPU baseline. Memory is Node process RSS, V8 heap used and allocated in bytes, displayed in MiB. Heap percentage divides used by allocated. Measurements exclude host totals and other processes.
- Event-loop P95 uses Node's delay histogram at 10 ms resolution. The raw reading includes the sampling baseline and is reset each interval. Uptime is process uptime. Start time is inferred from the wall clock and process uptime. Version labels come from Node and the server package. Environment is restricted to the application's validated deployment mode.
- Nexora API and authentication reflect completed HTTP responses. Non-5xx responses indicate a responding service, including rejected credentials. They do not prove every login succeeds.
- Document processing reflects whether an isolated parser worker replied. Rejection of an invalid file is a valid reply. Crashes, timeouts and IPC failures are failed operations. Analytics persistence reflects attempted AIUsageEvent writes. These signals are passive. No synthetic login, test document or provider request is submitted.
- For these four passive services, no completed observations in the interval means unknown. At least three failures and no successes means unavailable. A failure share of at least 5% means degraded. Other nonempty intervals are operational.
- MongoDB uses the existing connection and a bounded ping. A response above 500 ms or one failed check is degraded. Two or more consecutive failures are unavailable. Unknown driver state is unknown. A successful ping resets the streak. The latest successful timestamp and most recent sanitized failure category are kept for the current process lifetime.
- Gemini uses the shared AIUsageEvent collection, grouped by recent start time. Only provider attempts count. Local limits, preflight failures, internal errors and user cancellations are excluded. Failure counts include provider rate limits and timeouts. Frequency is the observed count within the displayed window. Mean latency uses measured durations. Success and failure timestamps are the latest completions in that window. Insufficient samples or unavailable telemetry yield unknown. At the critical failure percentage the condition is unavailable. At the warning threshold or slow mean duration it is degraded. Otherwise a sufficiently sampled window is operational. Overlapping windows can contain the same events.

## Configuration and deployment

All settings are optional server-side integers. Restart the application to read changed settings.

| Setting | Default | Allowed |
|---|---:|---|
| SYSTEM_SAMPLE_SECONDS | 60 | 30–300 |
| SYSTEM_RETENTION_DAYS | 7 | 1–30 |
| SYSTEM_PING_TIMEOUT_MS | 2000 | 100–5000 |
| SYSTEM_GEMINI_WINDOW_MINUTES | 15 | 1–60 |
| SYSTEM_GEMINI_MIN_SAMPLES | 5 | 2–1000 |
| SYSTEM_GEMINI_DEGRADED_PERCENT | 20 | 1–99 |
| SYSTEM_GEMINI_UNAVAILABLE_PERCENT | 80 | 2–100 |
| SYSTEM_GEMINI_SLOW_MS | 15000 | 100–120000 |

The warning percentage must be below the critical percentage. Use the existing application Node and MongoDB deployment, with JSON module imports, worker support and the Phase 6.4 indexes in place. No new packages or external monitoring accounts are required. The monitoring process needs read access to AIUsageEvent and read/write access to its own telemetry collections. The Gemini aggregation uses the indexed start time, a 2.5-second execution limit and a three-second application deadline. Sample and incident writes have separate three-second deadlines. History queries have five-second database and six-second application limits.

## Storage and incidents

- SystemSample stores allowlisted interval counters, error rates, latency statistics, process CPU and memory, loop delay and database ping. The unique compound index is run ascending and time descending. A TTL index on time expires old readings.
- SystemIncident stores service, first observed failure time, highest confirmed severity, sanitized category and recovery time. The unique compound index is run ascending, startedAt descending and service ascending. A TTL index on startedAt bounds history, even for unresolved incidents.
- Provision both collections and indexes if Mongoose automatic index creation is disabled. TTL expiry uses SYSTEM_RETENTION_DAYS multiplied by 86,400 seconds. If changing an existing retention policy, update both database TTL indexes through an operator-managed migration. MongoDB removes expired documents asynchronously. History reads enforce the configured cutoff immediately. Shortening retention can delete history permanently.

Two consecutive matching adverse checks confirm an incident. A repeated state does not create another incident. Two consecutive unavailable checks escalate an existing degraded incident while preserving its start. Two operational checks resolve it. Unknown observations interrupt confirmation and never imply recovery. During database outages the sampler keeps the latest state of up to 128 pending incidents in memory for retry. This queue is lost on restart. Missed measurement samples are not backfilled. The charts break lines across gaps larger than 1.5 sampling intervals.

## Scope and limitations

A random internal run key separates process lifetimes without recording host or machine identifiers. Repeated writes for one run and timestamp are idempotent. Each dashboard shows only its serving process since restart. Prior runs expire by TTL. No global totals are inferred from multiple processes. Gemini observations are shared, so different processes may independently observe the same provider disruption. Their incident histories must not be summed. Use session affinity behind a load balancer. A refresh rejects mismatched process start timestamps across its three responses. A CSV is scoped to the process handling that download.

A stopped process cannot monitor itself. A complete database outage also prevents database-authoritative authentication. There is no authentication bypass. Previously displayed data becomes stale and retry is available after recovery. The service table represents observed traffic, not an independent uptime SLA.

## API and UI

All paths below are GET requests under `/api/admin/system`. The admin router checks the origin, authenticated account, session version, active status and current administrator role. Private no-store headers and existing rate limits apply. No route accepts commands, database queries or configuration changes.

| Path | Accepted parameters | Result |
|---|---|---|
| /health | None | Latest runtime, HTTP aggregates and service observations, sampling interval, served time and staleness |
| /metrics | hours, page | Up to 240 newest interval samples per page |
| /incidents | hours, page | Up to 10 incidents started in the period per page |
| /export.csv | hours | Aggregate interval rows for the period, newest first, capped at 20,160 |

Hours accepts 1, 6, 24 or 168 and defaults to 1. Pages are positive integers up to 9999 starting at 1. History responses include rows, page, hasMore, hours, interval and process start. JSON uses the standard success/data envelope. Invalid parameters return 400, authentication failures 401, unauthorized accounts 403, throttles 429 and storage errors 503. CSV is generated on demand with quoted, formula-protected fields, UTC timestamps, bytes and milliseconds. Missing values are empty. No export is stored.

The history selector affects charts, incidents and export. Current readings always show the latest interval. Auto-refresh is opt-in. It waits 30 seconds after each refresh completes, pauses when hidden and cleans up on navigation. Each refresh makes three authenticated requests. A failed refresh or a reading older than two sampling intervals triggers a stale warning. A 401 or 403 follows the existing access controls.

The collector never stores raw paths, identifiers from URLs, request bodies, headers, cookies, prompts, file contents, account information, share tokens, secrets or raw exceptions. The public health endpoint is unchanged.
