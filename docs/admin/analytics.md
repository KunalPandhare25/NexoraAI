# Platform analytics

The protected overview at `/admin` and daily report at `/admin/analytics` share a read-only endpoint. AI consumption reporting remains reserved for Phase 6.4.

## API

- `GET /api/admin/analytics?range=30` accepts 7, 30 (default) or 90.
- `GET /api/admin/analytics?range=custom&start=2026-02-01&end=2026-02-28` accepts 1–90 inclusive calendar days from 1970 through today. Use strict YYYY-MM-DD dates.
- No other parameters are accepted. Errors use 400 for invalid filters, 401 for missing or inactive accounts, 403 for denied access and 503 for failed queries. The normal API rate limit applies.
- Success returns `{ status: "success", data: { generatedAt, period, lifetime, current, previous, changes, daily } }`. The response is private and non-cacheable.

All dates are UTC. The period has current and previous windows with inclusive date labels and an exclusive timestamp cutoff, a day count and a partial flag. Presets include today. For a partial day, the comparison ends at the same time of day on the preceding period’s final date. Daily contains one ordered row per selected date, including zero days. Changes are percentages rounded to one decimal place or null for zero baselines or uncertain values.

## Definitions

- Lifetime counts refer to retained records at refresh. Enabled and disabled use the current account flag.
- Registrations, conversations, projects, project files, bookmarks and share links use record creation dates. File counts include failed processing records. Shares include expired and revoked links. Multiple links for one conversation count separately.
- User messages count stored user prompts including imports. AI responses count only complete assistant records, including retained alternative versions. Lifetime messages include all roles and statuses.
- Active users count distinct conversation owners with a user message. A generated user turn in an imported conversation establishes activity. Imported prompts without generation IDs cannot reliably establish it. A day or period returns null if an ambiguous sender lacks other confirmed activity in that window. Daily counts cannot be summed to obtain the period count.
- Permanent deletion removes records from historical results. Independent queries are not a transactional snapshot.

## Query strategy and deployment

Create the schema indexes before enabling analytics if automatic index creation is disabled. Users require `{createdAt:1,isActive:1}` and messages require `{createdAt:1,role:1,status:1}`. These date-leading indexes also support the hinted lifetime status and role breakdowns. Conversations, projects, project files, bookmarks and shared conversations use `{createdAt:1}`. Owner-leading indexes cannot efficiently select dates across all accounts.

Each collection reads both date windows in one range pipeline. Messages group by chat and day before joining conversations by indexed ID. A facet groups the resulting owner counts independently by day and by period. Only counts and date labels leave the database. Independent pipelines run concurrently with eight-second execution limits. Remaining lifetime counts use the ID index with five-second limits. Lifetime operations still scale with the number of stored records. Review execution plans and facet memory usage at production volume.

Tests use synthetic records through Mingo and browser API fixtures. Screenshots show fixture values.
