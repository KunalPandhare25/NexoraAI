# Phase 7.2 backend performance

## Reproduce the comparison

Use the locked server dependencies and Node v26.13.1. Run from the repository root on an idle machine. The standalone script patches Mongoose execution only in disposable children. Never import it from the application.

```powershell
Set-Location server
$env:BENCH_OUTPUT = "../docs/performance/local-sample.json"
node scripts/performance.js
Remove-Item Env:BENCH_OUTPUT
```

Choose an unused output name. Both benchmark writers use exclusive file creation (`wx`) and fail if the target exists; they never overwrite `server/backend-sample.json` or another existing file. The historical Phase 7.2 baseline was reconstructed in disposable child processes from the current workspace using source hooks for the three changed read paths. This is an approximation of that snapshot, not a checkout of a preserved source revision. The older `backend-before.json` captures a different state. The [original Phase 7.2 samples](phase72-before.json) and [phase72-after.json](phase72-after.json) are single-run results and should not be used alone to attribute a 6.6% regression.

Each level starts a new Node process on the same i5-12450HX. One synthetic administrator, eight projects, 16 chats, 320 messages, 16 bookmarks, 48 usage events and 32 security events back loopback HTTP requests. Each of 12 routes warms once and runs seven times. Paths cover token authentication, chats, history, project list, search, bookmarks, admin overview, analytics, usage, health, security directory and security summary. Health has no running sampler. Login hashing, uploads and real provider latency are outside this workload. Separate memory, passage and mocked Gemini tasks run five warmups and 30 timed iterations each.

## Phase 7.2.1 regression investigation

### Verification rerun

From server, run `node scripts/comparePerformance.js matched` and then `node scripts/comparePerformance.js profile` with BENCH_OUTPUT unset. The default is now matched. Explicit `compare` retains the legacy simulation for historical diagnosis only. The old profile recorded 90 search hits belonging to other conversations per warm-up. The matched fixture performs the equality join before the per-chat pipeline and checks associations. This fixes a simulation discrepancy. The original samples lack association checks, so attributing their throughput difference to this defect would be unwarranted.

The harness now excludes warm-up from per-model costs, uses matched lookups for profiling, checks aggregate counts, workload size, lookup mode and concurrency, and drops the duplicate current variant that ran identical code to phase72. The replay restores hydrated authentication, separate user reports and direct report scheduling only inside fixture children. No runtime change or rollback was justified.

Four alternating AB/BA rounds used the same Node version, --expose-gc, fixture recipe, route sequence, monitoring middleware and warm-up described above. Dates are relative and signing secrets are fresh. The measurement window is fixed work, from dispatch through JSON consumption of 84 requests, with no timed warm-up or microtasks from the separate AI benchmark included. Wall times vary with speed. Historical runtime conditions cannot be reconstructed exactly.

Medians across runs follow. Latencies, batch duration and loop P95 are milliseconds. Throughput includes the full min–max range. Heap/RSS are end-of-batch MiB. Every baseline batch had 343 operations including 119 aggregations and 84 hydrations. Every Phase 7.2 batch had 336 operations including 112 aggregations and zero hydrations. All batches had 0% HTTP errors and all search warm-ups had zero mismatches.

| Clients | Variant | Mean | Median | P95 | Req/s (range) | Batch | Heap/RSS | Loop P95 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Replay | 8.82 | 4.59 | 28.42 | 114.14 (96.05–129.66) | 742 | 53.3/160.5 | 19.35 |
| 1 | Phase 7.2 | 8.59 | 4.54 | 25.32 | 116.21 (112–307.43) | 723 | 53.3/160.8 | 19.80 |
| 5 | Replay | 43.59 | 38.28 | 89.81 | 112.63 (82.66–133.71) | 747 | 66.4/167.4 | 55.92 |
| 5 | Phase 7.2 | 44.78 | 35.66 | 91.95 | 110.68 (91.21–143.07) | 763 | 66.6/167.9 | 58.69 |
| 10 | Replay | 89.77 | 84.44 | 135.21 | 108.49 (81.19–121.93) | 780 | 59.5/170.1 | 89.53 |
| 10 | Phase 7.2 | 81.84 | 77.36 | 136.74 | 117.69 (106.43–132.49) | 715 | 60.0/170.1 | 83.03 |
| 25 | Replay | 208.95 | 207.78 | 270.05 | 110.40 (106.66–124.70) | 761 | 65.4/170.7 | 177.01 |
| 25 | Phase 7.2 | 223.50 | 208.41 | 329.56 | 104.32 (80.19–308.23) | 808 | 65.7/170.9 | 184.36 |

At 25 clients Phase 7.2 was slower in three of four pairs, down 5.5% by median throughput. Median simulated aggregate time rose from 383 to 397 ms. The two unusually fast runs at 1 and 25 clients remain in the sample. Their cause is unknown. The wide dispersion and short batches limit attribution. The 25-client tail latency increase remains a concern.

The separate 25-client diagnostic rotated six variants six times each. It overlapped with regression tests, so its timings are descriptive only. Median cumulative simulated user aggregation took 3.15 ms in replay and 3.33 ms after the change, versus 361.81 and 413.11 ms across all aggregations. User lookup took 25.20 and 23.97 ms. Observed GC took 11.26 and 11.96 ms. The account facet alone does not explain the measured gap. Splitting the facet, bypassing the report wrapper, hydrating users or dropping projection in isolated children produced widely varying results. The mock executes synchronously on the same event loop as fetch and Express, so it cannot test real parallel database I/O. End heap does not measure temporary allocations. JSON parsing and serialization, promise scheduling and monitoring middleware are included but not individually timed. No specific production bottleneck was confirmed.

The rerun used `server/scripts/comparePerformance.js` and `server/scripts/performance.js`. The matched and profile samples are local-only artifacts excluded from Git. Both used exclusive creation. The existing sample retained its SHA-256 listed below.

Rerun validation passed 149/149 backend tests and 89/89 frontend tests with Edge and zero skips. Frontend lint, the production build in a fresh temporary directory, and Git whitespace checks passed.

### Earlier investigation

The 250.92 to 234.47 requests/second comparison was not repeatable as a stable 6.6% effect. Six interleaved repetitions per implementation and concurrency were run on this machine using `comparePerformance.js matched`. Each child used the same generated rows, exact endpoint mix and request count, auth token/configuration, monitoring setup, mock behavior, per-route warmup, and runtime flags. Both variants had zero HTTP errors. The baseline source replay is imperfect because no clean Phase 7.2 source snapshot is available; in particular, it cannot prove byte-for-byte equivalence with the original run.

The table reports medians across six runs. Variability is the observed min–max throughput in requests/second. Latencies are per-request samples. Operations, aggregations and hydrated documents are fixed counts per 84-request batch. Memory is process heap/RSS at workload end. Event-loop delay is P95. MB values use MiB.

| Clients | Variant | Avg ms | Median ms | P95 ms | Req/s (median; range) | HTTP errors | DB ops | Aggregates | Hydrated | Heap/RSS MiB | Loop P95 ms |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Baseline replay | 11.55 | 6.14 | 33.56 | 86.51 (78.75–98.97) | 0 | 343 | 119 | 84 | 53.3/166.4 | 24.96 |
| 1 | Phase 7.2 | 10.52 | 5.80 | 32.03 | 94.96 (75.54–105.07) | 0 | 336 | 112 | 0 | 53.3/167.2 | 24.42 |
| 5 | Baseline replay | 52.58 | 46.36 | 115.16 | 94.01 (79.15–100.06) | 0 | 343 | 119 | 84 | 66.4/173.9 | 71.63 |
| 5 | Phase 7.2 | 48.59 | 44.05 | 101.42 | 101.89 (99.26–106.86) | 0 | 336 | 112 | 0 | 66.6/173.8 | 63.67 |
| 10 | Baseline replay | 102.93 | 97.38 | 146.94 | 94.28 (85.23–106.35) | 0 | 343 | 119 | 84 | 59.6/176.3 | 102.60 |
| 10 | Phase 7.2 | 101.86 | 98.27 | 151.69 | 95.04 (86.56–103.28) | 0 | 336 | 112 | 0 | 60.0/176.4 | 95.39 |
| 25 | Baseline replay | 259.69 | 271.84 | 345.70 | 89.95 (87.04–94.21) | 0 | 343 | 119 | 84 | 65.4/177.3 | 226.69 |
| 25 | Phase 7.2 | 262.62 | 257.90 | 355.58 | 87.51 (81.56–93.73) | 0 | 336 | 112 | 0 | 65.7/177.1 | 214.50 |

At 25 clients the replay's median throughput is 2.7% lower after Phase 7.2, with overlapping run ranges. At 10 clients the medians are nearly equal; at 1 and 5 clients Phase 7.2 is faster. The earlier 6.6% single-run difference is within the observed variation and is not confirmed by these repetitions. Phase 7.2 removes seven simulated operations, seven aggregations and 84 hydrated documents in every batch. End-of-batch memory is effectively unchanged; GC-normalized heap is about 39–40 MiB in both variants.

The available profiler wraps Mongoose query and aggregate execution and observes GC, but that instrumentation adds significant overhead to this CPU-bound mock. In one profiled 25-client sample, aggregate execution summed to 599 ms for the baseline replay and 717 ms for Phase 7.2; this single instrumented result is not stable evidence of a production aggregation regression. Unprofiled aggregate time medians were 475 ms and 509 ms at 25 clients, but 459 ms and 458 ms at 10 clients and lower after Phase 7.2 at 1 and 5 clients. These totals include Mingo's JavaScript execution and do not represent MongoDB server time. The measurements do not confirm added JavaScript, allocation, GC, scheduling, serialization or monitoring as the cause of the original throughput change.

No backend code path was reverted: the observed 25-client difference is small relative to run variability, while the reduction in simulated operations is consistent and preserves the Phase 7.2 optimization. The root cause of the original one-run regression remains unconfirmed. The matched six-run artifact is `server/comparison-ae395192-5b8f-4412-9835-f78f4a00ce3c.json`; the instrumented diagnostic is `server/comparison-54f81516-d80e-4745-9d40-2f11b48b1527.json`.

These tests simulate database behavior with Mingo over in-memory fixtures. They do not measure MongoDB query planning, network round trips, indexes, disk, connection pools or server contention. No live Atlas or Gemini service was contacted. A disposable MongoDB benchmark with execution plans is still needed before making claims about actual database performance.

Mingo simulates filters and pipelines in JavaScript. Query counts include aggregates, exclude warmup and count calls rather than network round trips. Per-route query counts come from isolated warmups. Aggregate time sums simulated execution. No local mongod was available on PATH. No Atlas, live Gemini, real accounts, execution plans or disk/network timings were used. Hints, casting, pool contention, transactions and index efficiency require separate MongoDB measurements.

## Measurements

Every 84-request batch returned zero HTTP errors. Simulated operations fell from 343 to 336, aggregates from 119 to 112 and hydrated records from 84 to zero. Each of seven platform reports saved one operation. The [repeat](phase72-repeat.json) is a second post-change run. All times are milliseconds. CPU is process CPU time divided by elapsed time and can exceed one core. Loop is event-loop delay P95. Memory columns show heap and RSS in MiB at workload end and after forced GC.

| Run | Clients | Mean | Median | P95 | Req/s | Aggregate | CPU % | Loop | End heap/RSS | GC heap/RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Before | 1 | 4.57 | 2.13 | 15.16 | 218.71 | 208.48 | 154.92 | 12.55 | 60.5/180.4 | 38.5/180.5 |
| After | 1 | 4.57 | 1.98 | 15.51 | 218.74 | 223.97 | 146.61 | 13.68 | 42.7/177.1 | 38.3/177.4 |
| Repeat | 1 | 4.31 | 1.97 | 13.88 | 232.02 | 209.43 | 138.11 | 11.47 | 57.5/178.7 | 38.3/177.6 |
| Before | 5 | 19.26 | 18.66 | 32.37 | 257.38 | 190.14 | 153.20 | 26.95 | 70.8/176.5 | 38.7/176.0 |
| After | 5 | 20.45 | 20.71 | 36.69 | 241.80 | 205.90 | 130.40 | 28.11 | 48.1/178.8 | 38.5/177.5 |
| Repeat | 5 | 21.03 | 19.72 | 36.27 | 235.33 | 216.35 | 140.08 | 30.03 | 48.0/178.8 | 38.5/177.8 |
| Before | 10 | 38.24 | 35.66 | 65.11 | 255.38 | 191.74 | 132.86 | 39.94 | 68.3/177.3 | 38.7/176.3 |
| After | 10 | 42.26 | 42.03 | 65.28 | 230.88 | 210.51 | 159.14 | 40.80 | 47.0/176.6 | 38.7/175.9 |
| Repeat | 10 | 40.44 | 40.09 | 60.11 | 241.04 | 205.56 | 165.86 | 39.68 | 69.7/178.3 | 38.6/176.9 |
| Before | 25 | 92.53 | 92.20 | 128.05 | 250.92 | 190.10 | 154.13 | 76.74 | 66.5/178.5 | 39.0/177.6 |
| After | 25 | 99.05 | 103.07 | 133.38 | 234.47 | 212.13 | 148.50 | 87.49 | 67.0/179.3 | 38.9/178.3 |
| Repeat | 25 | 99.65 | 102.94 | 130.80 | 233.25 | 212.55 | 147.72 | 86.70 | 67.7/179.4 | 38.9/178.3 |

Both post-change runs lost throughput at 5, 10 and 25 clients. Aggregate time rose at every level. At one client the largest first-run costs were search (17.78 ms), usage (10.65 ms) and platform analytics (9.43 ms, previously 8.42). Synchronous simulation shares the event loop with the HTTP client and server. These samples cannot isolate the cost of the account facet or establish production gains. Compare the original and combined account pipelines on a disposable MongoDB instance before rollout. Passage ranking median improved from 0.79–0.80 to 0.76–0.78 ms in the first comparison. Memory ranking P95 at 25 rose from 0.54 to 0.82 ms. Mocked AI median stayed at 0.01 ms.

Post-GC heaps stayed near 38–39 MiB. Fresh children, short batches and variable GC timing prevent conclusions about long-running leaks. A longer single-process soak with cancellations, uploads and database stalls remains useful.

## Validation and file inventory

Backend npm test passed 149 tests. Client lint and production build passed. The initial client run skipped ten browser tests. Running node --test --test-concurrency=1 with the Edge harness described in [frontend.md](frontend.md) passed all 89 with zero skips. Git diff whitespace validation passed.

Created under docs/performance — backend.md, phase72-before.json, phase72-after.json and phase72-repeat.json.

Modified under server —

- scripts/performance.js
- src/routes/admin.routes.js
- src/services/adminAnalytics.js
- src/services/aiUsage.js
- src/services/auth.service.js
- src/services/conversation.service.js
- src/services/gemini.service.js
- src/services/knowledge/processor.js
- src/services/knowledge/retrieval.js
- src/services/projectMemory.js
- tests/admin.test.js
- tests/adminAnalytics.test.js
- tests/aiUsage.test.js
- tests/knowledge.test.js

The first benchmark wrote server/backend-sample.json before the output override was installed. It was restored from the existing docs/performance/backend-before.json with matching original per-level mean, query and hydration figures. Original byte identity was not independently verified.

Phase 7.2.1 rechecked the existing `server/backend-sample.json` without writing to it. Its SHA-256 was `7bc5681ca1c247f94967568f9efca5a28c64af2441a496d89a9da9f4a893f1f9` before and after the investigation. No application or test source file was changed in this phase; the documentation and two new exclusive-create benchmark outputs are the complete Phase 7.2.1 file inventory:

- `docs/performance/backend.md` — investigation, repeated results and limitations.
- `server/comparison-ae395192-5b8f-4412-9835-f78f4a00ce3c.json` — six interleaved unprofiled repetitions for baseline replay and Phase 7.2 at each concurrency.
- `server/comparison-54f81516-d80e-4745-9d40-2f11b48b1527.json` — one instrumented diagnostic per variant at 25 clients.

Phase 7.2.1 verification: backend tests passed 149/149; the complete frontend suite passed 61 tests with zero skips under the Edge harness; frontend lint and production build passed; `git diff --check` passed. These commands do not contact Atlas or Gemini.

## Query and request review

- Authentication retains a fresh account read for each protected request. Projected lean reads apply schema defaults before checking active status and session version. Login and rotation keep their document behavior. Guest import replay uses the same projected public fields as history. Transactional writes and ownership predicates stay intact.
- Conversation pages already avoid counts on provably short pages. Full pages and empty deep pages still require exact totals. Bookmarks use joined results and counts. Project lists batch chat counts. Branch reconstruction and version selection can still read long histories. A naive recent-history limit could exclude ancestors.
- Gemini validates the full input and reuses serialized selected references on normalized message copies only. Context, output, instructions, attachment order, streaming, cancellation, usage measurement and Insights limits remain in place. Knowledge ranking skips unavailable files before tokenization and rechecks clipped overlaps. Memory and passages share normalized lexical scoring and retain only matching terms. The 96-chunk bound and memory defaults of 32 chats, 160 candidates, five results and 6,000 characters remain. Full-history ambiguity checks and final ownership and opt-in checks remain necessary.
- Platform analytics shares one projected account scan between lifetime status and daily counts. Only daily counts use the two UTC windows. The lifetime scan still scales with account count. Test the facet against a large disposable dataset before drawing latency conclusions. Message activity retains distinct owner grouping. Usage and security reports retain cutoff and earliest-record queries. Directory filters, exact counts, export caps and private no-store responses remain.
- Express keeps Helmet, CORS, private response headers, monitoring and API throttling before protected routes. The instruction parser has a route-specific limit and parsed bodies skip subsequent JSON parsing. Origin, CSRF, account and role checks remain. No stream buffering or cross-request cache was added. There is no measured reason to trade fresh authorization or reporting data for cache invalidation complexity.

## Index and deployment review

No migration, new environment setting, pool increase, index creation script or production rebuild is required. Roll out the server with the existing transaction-capable MongoDB setup. Confirm existing hinted indexes are present. In an isolated copy compare executionStats for representative filters and sorts, including keys and documents examined per returned row, blocking sorts and write cost.

| Collections | Existing coverage and follow-up |
| --- | --- |
| Users, refresh sessions | Unique email and token lookups, family revocation, expiry and directory sorts. Verify the createdAt/isActive hint covers the account facet. |
| Conversations, messages | Owner, project, pinned and archive sorts, chronological history, import, generation, branch and version uniqueness. Inspect deep skips and unanchored title searches. A title index may have little selectivity for substring matching. |
| Projects, files, chunks | Retain owner/nameKey case-insensitive uniqueness, owner/date pagination, checksum uniqueness, source keys, chunk order and scoped multikey terms. Check candidate fan-out for common words. |
| Bookmarks, shares, insights | Retain owner/message and owner/chat uniqueness, list order, conversation cleanup and share expiry lookups. |
| AI usage, samples, incidents | Retain time retention indexes, usage dimensions and per-run uniqueness. Check broad date scans before adding compound indexes. |
| Security events, administrative actions | Retain event TTL and filter/date indexes. Evaluate a createdAt and _id descending pair for stable directory sorts if execution plans show blocking sorts. Keep TTL separate. |

## Capacity and shutdown

Startup awaits a single shared Mongoose connection with 10-second server selection. Pool size, socket timeout and reconnection remain driver-managed. Query deadlines still matter because server selection does not bound ongoing I/O. Shutdown stops monitoring, closes HTTP, waits for the current sample, drains best-effort writes for up to ten seconds and disconnects. Slow requests can delay shutdown.

Each admin router admits four concurrent overview, analytics or usage reports combined. A platform report can issue 13 operations, so four can initiate 52 operations. Excess requests receive 503. This is a local guard, not a measured pool optimum. Health and administrative mutations remain independent. Failed parallel queries may leave siblings finishing under their own deadlines.

AI requests retain the shared 100-per-15-minute allowance plus route limits and stream deadlines. Bursts remain possible. Usage persistence admits eight writes and queues 128 scrubbed events per process. Saturation records an analytics failure and loses that best-effort event. Security recording has its own 64-write bound. Required administrative audit records remain transactional. Monitoring shares one in-flight collection, caps pending incidents at 128 and uses bounded writes. Watch report 503s, analytics failures and shutdown warnings during rollout. Limits are per instance.

Uploads retain two processors by default, memory-backed input, checksum checks, archive and extraction limits, a disposable worker with a 20-second watchdog and ordered transactional chunk insertion with validation concurrency 20. IPC failures now release the timer and stop a live child. Workers clear input bytes and exit after replying. No new temporary files or persistent content caches are involved.
