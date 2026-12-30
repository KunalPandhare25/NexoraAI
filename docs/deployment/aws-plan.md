# AWS staging verification and deployment plan

## Private staging verification

**Scope** · The checks below passed on a previously deployed build. They do not establish that the latest GitHub revision was deployed or tested on EC2. Real-service staging and public production remain on hold pending [security clearance](../security/container-finalization-11-8.md) and [release approval](final-release-plan.md).

| Check | Observed result |
| --- | --- |
| Runtime | EC2 `t3.small` in Mumbai (`ap-south-1`), Ubuntu 24.04 LTS, with Nginx, Express and a MongoDB fixture running in Docker containers. |
| API health | HTTP 200 with the database connected. |
| Account and preferences | Manually verified registration, login, theme switching and logout through a private SSH tunnel. |
| Chat | Verified mock AI responses and conversation persistence. The mock supplied replies without making live Gemini requests. |
| Workspace | Manually verified project creation, document upload, search, bookmarks and PDF export. |

### Restoring SSH access

The initial SSH connection failed before authentication. Using the EC2 hostname allowed the client network to reach the instance through IPv6-to-IPv4 translation. Once the host was reachable, private-key authentication succeeded and the SSH tunnel provided private browser access.

## Proposed capacity test

The Phase 9.2.2 plan below covers a future workload test. The earlier `t3.small` run verified functionality only. Sustained capacity remains unmeasured.

Start capacity validation with one **[t3.medium](https://aws.amazon.com/ec2/instance-types/t3/)**, 2 vCPUs and 4 GiB RAM, running a patched Ubuntu LTS x86-64 image. Use the Linux amd64 application images tested locally. Start with 30 GiB encrypted gp3 storage for the OS, runtime images, bounded logs and a rollback copy. Build off-host. Confirm disk use and costs before provisioning. Keep the API and test database off public interfaces. Do not run the disposable fixture on the host.

The [measured workload](../security/container-security.md#measured-local-workload) recorded 52.05 MiB API and 11.34 MiB frontend idle means. Adding their separate maxima gives 152.2 MiB, a conservative bound for those samples only. The API reached 134.72% CPU, so a single CPU thread would constrain that burst. The proposed 4 GiB provides room for the OS, Docker, monitoring, tmpfs, parent heap and two document workers with 128 MiB old-space each plus native allocations. It does not establish a safe concurrency limit.

T3 medium has a 20% baseline per vCPU. Check credit mode and cost alerts before testing. Track CPU credit balance, surplus charges, memory, swap, disk, OOM events, latency and worker timeouts. Repeat maximum-size uploads alongside streaming and admin queries with staging data. As an initial engineering gate, require at least 30% available host RAM under sustained representative load and no OOMs or worker timeouts. If memory fails that gate, test 8 GiB. If credits drain under sustained load, benchmark a non-burstable instance. Reassess after real staging telemetry, before production.

## Required release decisions

1. Review the [current classifications](../security/container-findings.md#phase-922-disposition-key). Remediate or get explicit approval for residual runtime and build-stage risks. Document each exception with a named owner, expiry, controls and reassessment trigger. No silent exceptions or scanner exclusions.
2. Use reviewed builds, signed provenance, image digests, restricted registry access, an isolated build environment and current all-severity scans. Validate upgrade and rollback using the exact release artifacts.
3. Require least-privilege host roles, IMDSv2, host patching, encrypted storage and restricted operator access. Prefer managed sessions over public SSH. Keep the existing loopback binding behind a host TLS proxy or design and test an equivalent restricted ingress. Allow only intended TLS traffic. Keep health metadata private.
4. Verify certificate renewal, HSTS after TLS validation, secure cookie rotation, exact origins, proxy headers, per-client limits, no sensitive logs and CSP enforcement readiness. Restrict locale and loader environment overrides. Keep provider credentials out of images and supply them through controlled runtime injection.
5. Complete the staging checks below, including workload limits, backup restoration, alerts, cost controls and rollback. Capture evidence before reconsidering public access.

## Proposed topology

| Component | Intended responsibility | Decision still required |
| --- | --- | --- |
| AWS EC2 with Ubuntu Linux | Run the first host | Region, instance capacity, patch ownership, restricted operator access and budget |
| Docker and Docker Compose | Package the client build and API, coordinate service startup | Image provenance, non-root users, resource ceilings and worker permissions |
| Nginx and HTTPS | Serve static files and SPA routes, proxy /api and terminate TLS | Domain, certificate issuance and renewal, timeout and upload policy |
| MongoDB Atlas | Managed transaction-capable database | Staging and production separation, network access, least privileges, backup and restore checks |
| Gemini API | Server-only text and streaming generation | Model availability, quota, billing controls and acceptable data handling |
| GitHub Actions | Candidate CI and later gated delivery | Least-privilege credentials, protected environments and manual promotion |

A browser would reach one HTTPS origin. Nginx would serve the Vite output, return the SPA entry for client deep links and forward API requests to a private Express listener. Express would reach Atlas and Gemini. A single EC2 host introduces a single point of failure. Hosting and provider costs have not been estimated.

## Before a staging rollout

1. Choose an isolated Atlas database. Verify replica-set transactions, analytics pipelines, index definitions, retention and restore procedures. Never copy personal data into an automated test environment.
2. Keep credentials in server-side secret storage. Build the client with a public API base. Use NODE_ENV=production and an exact HTTPS CLIENT_URL. Keep ADMIN_EMAIL out of continuous startup. Use the [interactive operator workflow](../admin/README.md).
3. Restrict inbound traffic and direct API access. Express currently uses the default proxy trust behavior. Define trusted hops and sanitize forwarded headers before relying on client-IP limits. Do not enable unrestricted proxy trust.
4. Verify unbuffered SSE, cancellation, request body limits, stream deadlines and graceful shutdown. Keep private responses out of caches. Redact share URLs, cookies, authorization headers and request bodies from access logs and tracing.
5. Test CSP and frame restrictions on the hosted HTML, including bootstrap scripts, fonts, PDF workers, downloads, shared pages and previews. Confirm real browser cookies, CORS and CSRF through the proxy.
6. Check document extraction under container permissions, CPU and memory ceilings, native PDF dependencies and the child watchdog. Set alerts for telemetry loss, unavailable samples and provider quota. Decide how to coordinate process-local counters before scaling.
7. Require automated tests, lint, build, dependency review, staging smoke tests and a rollback rehearsal before any public release. Define a previous-image rollback and a compatible database recovery procedure. The [local integration report](../testing/integration-report.md) is a starting point for these checks.
