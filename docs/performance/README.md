# Performance in context

[Frontend measurements](frontend.md) · [Backend investigation](backend.md) · [Local integration plans](../testing/integration-report.md)

## Browser work

Phase 7.1 counted distinct raw JavaScript bytes requested through the settled marker on each route. Lazy routes, deferred formatting and worker assets change when a browser pays for a feature. The full build includes code a given page never requests.

| Measurement | Before | After | Change |
| --- | ---: | ---: | ---: |
| Login JS | 738,780 B | 376,483 B | −49.0% |
| Guest workspace JS | 738,780 B | 503,717 B | −31.8% |
| Admin overview with charts JS | 1,226,957 B | 868,234 B | −29.2% |
| Total JS | 3,709,748 B | 3,728,312 B | +0.5% |
| Cold guest chat settled | 330 ms | 480 ms | +45.5% |
| 500 rows, first formatted content | 1,789 ms | 1,069 ms | −40.2% |
| 500 rows, settled | 1,841 ms | 1,268 ms | −31.1% |
| 500 rows, composer input | 337 ms | 90 ms | −73.3% |
| 500 rows, streamed update | 378 ms | 15 ms | −96.0% |

Keeping completed messages mounted reduced repeated rendering. The synthetic long-history test delivered all rows at once. Input includes two frames and streamed updates include DOM visibility plus a frame. Real network and provider latency are outside these timings. Some shorter histories also settled more slowly.

## Database work

A fixed 84-request in-memory batch went from 343 to 336 operations including 119 to 112 aggregations. Projected lean authentication eliminated 84 hydrated documents. The account facet combined two reads. Both variants had zero HTTP errors.

The original 25-client sample fell from 250.92 to 234.47 requests/s (−6.6%). The historical baseline was reconstructed from source hooks. Correcting the search simulation changed the workload cost. In four alternating matched repetitions, the median fell from 110.40 to 104.32 requests/s (−5.5%). The new variant ranged from 80.19 to 308.23 requests/s. Retain the uncertainty and avoid comparing absolute rates across those experiments.

Mingo executes JavaScript in the same process as the client and server. It cannot reproduce MongoDB scheduling, disk, index selection or network round trips. Small Phase 8.2 execution plans confirmed local index use. **The 25-client regression remains unresolved.**
