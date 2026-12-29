# Phase 9.4.3 — Production readiness with isolated services

29 December 2026 IST · Local Linux amd64 containers · **Public production and real-service staging remain NO-GO.**

The existing private environment remains eligible only for the isolated verification authorized in the [Phase 9.4.2 release review](../security/container-release-review.md). No AWS configuration was inspected or changed. No owner risk acceptance is recorded. The security register and scan results from that review remain authoritative.

**New blocker:** the existing application proxy loses the external HTTPS scheme and client identity. Once one client filled the shared API limit, a second container received HTTP 429 on its first request. TLS and authentication checks passed, but an individual client can consume the shared allowance. Neither backend should be exposed publicly through this configuration.

## Release gates

PASS applies only to the stated local test. FAIL denotes an observed mismatch. OPEN means evidence is missing. Both FAIL and OPEN block the corresponding release gate.

| Gate and measurable criterion | Result | Evidence |
|---|---|---|
| Production configuration must require HTTPS and return production health | PASS | Both unmodified images refused an HTTP client URL with exit 1. Each round returned production health over HTTPS. |
| Trust the test CA only in test clients, reject untrusted and mismatched identities | PASS | OpenSSL verified the leaf and hostname. Node rejected the missing CA and wrong hostname. No verification bypass. |
| Session cookies must be Secure, HttpOnly, SameSite=None, host-only and scoped to /api/auth | PASS | Both login and successful refresh returned both named cookies in each round. Cookie pair and first cookie changed on rotation. These are HTTP header checks, not a browser policy test. |
| Reject wrong origins and empty or invalid CSRF values with 403, allow valid refresh | PASS | Wrong-origin registration and refresh denied. No foreign CORS grant. Exact origin received credentials permission. Empty and invalid token headers denied. |
| Reject spoofed forwarding information and preserve trusted external scheme | FAIL | Spoofed host and forwarding chain did not reach the API, but the observed scheme was http in all four rounds. |
| Separate independent client quotas | FAIL | A new client on a separate container IP immediately received 429 after the first client's controlled quota test. |
| Complete every scheduled operation and receive SSE deltas before completion | PASS | 192/192 measured operations, including 64 streams and 64 ready PDFs. No unexpected errors. |
| No OOM kills, restarts or failed drains, exit 0 within the 150-second grace period | PASS | Zero kills or restarts. Three active streams finished across SIGTERM. All five backend stops exited 0. |
| Restore to a different namespace, match every collection count and index-name set, authenticate through the previous image | PASS | 15 collections matched. Baseline login and restored project retrieval succeeded. |
| Match reviewed images and verify local provenance linkage | PASS | Exact OCI index IDs matched. BuildKit attestations named the corresponding platform manifests. |
| Authenticate publisher, approved source and registry artifact, prove deployment secret isolation | OPEN | No trusted signer or registry verification. Local isolation checks are described below. |
| Demonstrate approved sustained service levels, recovery targets and target-host compatibility | OPEN | No owner-approved throughput, latency, RPO or RTO targets supplied. No EC2 measurements. Short synthetic rounds do not establish sustained capacity. |
| Close or formally disposition all applicable Phase 9.4.2 risks | OPEN | Existing register preserved without exceptions or rescanning. |

## Test boundary and reproduction

Run `node docs/deployment/readiness/run.mjs` from the repository root on Windows with local Docker Desktop, Node 24 or later, OpenSSL and the five cached images below. The observed host used Node 26.13.1. The [runner](readiness/run.mjs) checks the local named pipe, refuses unexpected image prefixes and uses pull-never. It creates a randomly named internal network without published ports. It never loads application dotenv files or production Compose configuration. Normal cleanup removes test containers, anonymous volumes, network and temporary certificate directory. After an interruption, identify the exact test project before cleaning up any resources.

- Both application images ran unchanged with NODE_ENV=production, their original entrypoints, non-root users, a read-only root, dropped capabilities, no-new-privileges, init and a noexec tmpfs. The same direct HEAD /health readiness probe was used because the baseline normally receives its probe from Compose. An initial attempt queried a missing image health field, stopped before load and cleaned up. The corrected run completed.
- One MongoDB 8.0.17 single-member replica set used tmpfs. Each round used a fresh database. The [test preload](readiness/provider.mjs) was mounted read-only outside the application tree. It accepts only the exact test origin, fixture-only key, production mode, isolation marker and allowlisted replica-set namespaces. It intercepts the SDK import and generates two synthetic chunks. Both images refused a non-fixture MongoDB URI before startup in separate network-disabled checks. No real keys were supplied. The internal network provided egress isolation independently of the marker. An in-container route check found no IPv4 default route.
- A second Nginx container using the existing frontend image and [test edge configuration](readiness/edge.conf) terminated TLS on edge.test port 8443. It forwarded to the unchanged frontend on 8080 and then to the backend on 5000. Only the edge received the leaf key. A one-day CA signed a DNS SAN leaf. The CA private key stayed on the host. Test clients received its public certificate through NODE_EXTRA_CA_CERTS. Negative controls returned UNABLE_TO_VERIFY_LEAF_SIGNATURE and ERR_TLS_CERT_ALTNAME_INVALID. The host trust store was unchanged.
- The [client](readiness/probe.mjs) supplied an exact HTTPS Origin and manually replayed the authentication cookies. Health responses included HSTS and no-store. The frontend returned 404 for /.env. Missing Origin remains allowed by the existing origin middleware. Neither automatic browser cookie handling, public certificate renewal, TLS on internal hops nor live provider behavior was established.
- The [release Nginx configuration](../../client/nginx.conf) sets X-Forwarded-Proto from its own HTTP connection and clears X-Forwarded-For and Forwarded. A read-only diagnostics subscription observed the expected host, http scheme and both identity headers absent. Express retains default proxy trust. The [global limiter](../../server/src/middleware/rateLimit.middleware.js) allows 100 requests per 15 minutes. After round 1, 41 additional requests succeeded before 429, even with varying supplied forwarding values. A separate client then reproduced 429. These expected negatives are excluded from measured errors.

Before real ingress, define the trusted hop chain and restrict direct access. Preserve authenticated scheme and client identity only from approved proxies, or enforce independent quotas at a trusted edge with a reviewed backend capacity policy. Repeat the two-client test and spoofing checks, including direct bypass attempts in isolation. Do not enable unrestricted Express proxy trust.

## Bounded load results

Each fresh backend had **2 CPUs and 768 MiB RAM** with memory-plus-swap also limited to 768 MiB. The same frontend, edge, synthetic provider, database service and test client were used in alternating order. No application limits were increased. Each round scheduled eight waves four seconds apart. Each wave issued two concurrent one-page PDF uploads with distinct contents, two authenticated conversation streams and two authenticated project reads. Uploads had to reach ready status. Streams had to deliver a text delta before completion with the fixture marker. The provider waited 650 ms between chunks. The client used a 25-second request timeout.

| Round | Backend | Seconds | Successes | Errors | Ops/s | P95 all ms | PDF ms | SSE ms | Read ms |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | Debian | 28.73 | 48 | 0 | 1.671 | 728 | 314 | 740 | 56 |
| 2 | Alpine | 28.71 | 48 | 0 | 1.672 | 735 | 394 | 750 | 58 |
| 3 | Debian | 28.73 | 48 | 0 | 1.671 | 738 | 324 | 754 | 46 |
| 4 | Alpine | 28.72 | 48 | 0 | 1.671 | 777 | 472 | 809 | 60 |

Latency is client wall time through the TLS edge to completion. P95 uses nearest rank over successful operations per round. Each class has only 16 observations, so its P95 is its maximum. The schedule limits throughput. These results cannot estimate saturation or a production latency guarantee.

| Round | Samples | Mean CPU | Peak sampled CPU | Mean memory MiB | Cgroup peak MiB | OOM kills | Stop ms | Stop condition |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 59 | 18.42% | 116.99% | 96.52 | 199.12 | 0 | 771 | After quota test |
| 2 | 71 | 20.67% | 161.16% | 87.18 | 189.84 | 0 | 6,508 | Active SSE |
| 3 | 71 | 16.28% | 110.29% | 80.57 | 184.05 | 0 | 6,567 | Active SSE |
| 4 | 71 | 21.47% | 164.01% | 73.47 | 177.81 | 0 | 6,434 | Active SSE |

Backend cgroup v2 samples every 500 ms include an in-container Node sampler, authentication, measured traffic and the post-load check. CPU is usage time divided by elapsed time, with 100% equal to one core. Memory uses memory.current and lifetime memory.peak. memory.events oom_kill was zero and Docker OOMKilled was false throughout the completed rounds. This was not a count of all host memory-pressure events. Setup and shutdown differ in round 1. Alpine showed slightly lower peaks and higher sampled CPU and PDF latency. No capacity winner is established.

For the active-drain check, the mock delayed its second chunk six seconds. After the first delta the host sent SIGTERM, waited for shutdown and required successful stream completion. Startup and shutdown logs confirmed graceful handling. The separate restored baseline stopped in 507 ms. A representative soak still needs larger files, concurrent account traffic, administrative queries, agreed limits, host memory headroom and CPU-credit observations per the [AWS plan](aws-plan.md).

## Artifact and secret checks

The three application index digests exactly matched [Phase 9.4.2](../security/container-release-review.md#fresh-evidence-and-rollback). Local OCI export inspection recomputed SHA-256 for each index, platform manifest, attestation manifest and statement. Each SLSA v1 statement subject matched its amd64 manifest. Resolved dependency prefixes matched the Dockerfile base and download pins. No builder identity was populated. This verifies internal linkage only. Publisher signatures, source revision and registry-to-host identity remain unverified.

| Image | Index prefix | amd64 manifest SHA-256 |
|---|---|---|
| nx921verify-backend:latest | 4e56e0054b33 | f639574230c917010bd007c1f4709d8f5f4d29d69990d8a50564e815d60c3428 |
| nx941eval-325:musl | b1b091de0e6f | 773bc7c03521ba38d9117199a1d0100e75e1372e7d77bec7df87fe366eaa543d |
| nx921verify-frontend:latest | 2954bbafbebd | f526696d22516a439c6fb8aa296234e54e2fd2981d05f35c74bdd41f75176382 |

The client used nx941eval-builder:musl (3c0d4feae02c). The disposable database used mongo:8.0.17 (9814652e33f0). No new application image was built, tagged or pushed.

Image environment checks found no configured JWT secret, database URI, Gemini key or preload. Application image histories had no matching assignments, private-key header or mock filenames. Targeted final filesystem checks found no matching dotenv, key or provider files in the application trees. Temporary credentials were randomized per invocation and supplied by name to the relevant containers. Backend stdout checks found no exact generated JWT secret, fixture password or Bearer prefix. Docker operators can inspect runtime environment variables. These targeted checks do not certify every historical layer, log sink or deployed secret path. No real secrets were needed.

## Recovery and rollback rehearsal

1. After round 4 the Alpine backend drained and stopped. With application writes quiesced, MongoDB tools 100.14.0 dumped the synthetic database to a compressed archive on fixture tmpfs.
2. The restore used a separate empty namespace on the same disposable replica set. All 15 collection names, document counts and index-name sets matched. Dump, restore and comparison took 2,234 ms. This excludes application startup and does not measure service RTO or RPO.
3. The previous hardened backend started against the restored namespace with the same test origin and isolated provider. A fresh login succeeded and the recovered project appeared through the HTTPS API. The process stopped cleanly. No production database was modified.
4. The harness removed the temporary containers, networks and certificate files. No matching containers or networks remained. Both rollback images and frontend were retained.

For a real rollback, pause writes, protect the current recovery point, confirm schema compatibility and select the previously verified immutable digest. Restore to a separate target only if data recovery is necessary. Verify collection contents, indexes, login, projects and streams before traffic resumes. A failed validation must leave traffic paused. This local drill did not establish independent-host recovery, off-site retention, encryption, full data checksums, point-in-time recovery or compatibility with future migrations.

## Owner decisions and next gate

- Fix the proxy and quota failure before wider use. Decide which trusted ingress owns client attribution, per-client limits and TLS policy. Require independent client budgets and resistance to spoofed identity on retest.
- Set service-level targets, bounded concurrency, recovery objectives, retention and rollback triggers. Verify actual host architecture and kernel against the version-specific support matrix from Phase 9.4.2. Require a longer representative test before capacity approval.
- Require trusted signed provenance and deployment secret controls. Close the outstanding Debian, Rust and build-stage issues in the [risk register](../security/container-release-review.md#final-risk-register), or obtain explicit scoped owner disposition for any remaining exposure. Neither backend is automatically approved by these tests.
- Any exception needs the artifact digest, environment, named approver, exposure, rationale, controls, monitoring, expiration and rollback trigger. No exception is implied by a successful local check.
