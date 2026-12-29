# Nexora AI • Phase 9.2.1 local Docker guide

Read the [image security review](../security/container-security.md) for current results and release blockers. The original Phase 9.2 measurements below are historical.

The base Compose project runs two application containers. The optional verification overlay adds a temporary database and replaces the model provider for isolated tests.

~~~text
Browser on Windows
  http://127.0.0.1:8080
       |
       v
  frontend (Nginx) ---- /api/* ---> backend:5000 (Express)
       |                                 |
  Vite dist and SPA                  MongoDB Atlas + Gemini
                                     OR isolated fixture + mock
~~~

Only Nginx publishes a host port, bound to IPv4 loopback. The project bridge allows outbound connections for the two-service deployment. The optional test overlay makes the backend network internal and adds a separate frontend network for loopback access. Its database stores synthetic data in memory. The mock replaces the Gemini SDK through a test-only Node import hook. Never combine this overlay with production.

## Windows prerequisites

Use Docker Desktop with Linux containers and WSL 2, PowerShell, and Node for the smoke harness. Compose must support the !override tag (2.24.4 or newer). The npm workflow in the [README](../../README.md) remains independent. Run commands from the repository root.

~~~powershell
wsl --status                  # Check the default subsystem version.
docker version                # Check that both CLI and Linux server respond.
docker compose version        # Check the Compose plugin.
docker context show           # Confirm the local desktop-linux context.
~~~

If the server is unavailable, start Docker Desktop and wait for its engine. Stop for approval before installing software, changing Windows features or restarting. Avoid remote Docker contexts.

## Safe first run

Use a fresh PowerShell window. The array selects a dedicated project and both files. Keep this session open so the temporary signing secret stays the same. Never put real credentials in the example.

~~~powershell
$env:FIXTURE_SECRET = node -p "require('crypto').randomBytes(48).toString('hex')" # Generate a random signing key in memory.
$dc = @('-p','nx92verify','-f','compose.yaml','-f','compose.test.yaml') # Select test stack.
docker compose @dc config -q                # Validate without printing secrets.
docker compose @dc build                    # Build both application images.
docker compose @dc up -d --wait             # Start in background and wait for health.
docker compose @dc ps                       # Inspect status and published ports.
docker compose @dc images                   # List running image sizes.
docker compose @dc exec frontend nginx -t   # Check the proxy syntax.
docker compose @dc logs --tail 40 backend   # Inspect recent API events locally.
docker compose @dc stats --no-stream        # Sample CPU and memory once.
curl.exe -fsS http://127.0.0.1:8080/api/health -o NUL # Fail on HTTP errors, discard body.
docker compose @dc up -d --build --wait     # Rebuild after source changes.
~~~

Open http://127.0.0.1:8080/login and refresh. Use this exact origin because localhost is a different host. Try guest chat and stop a response. Expect a deterministic fixture answer. Use invented data only. Avoid sharing logs or full Compose output.

For automated checks use the separate [Playwright harness and Edge setup](../testing/README.md). The script verifies the local port and fixture configuration, creates a synthetic account and grants only that fixture account admin access inside the disposable database. Run once per fresh fixture to avoid throttling. It checks browser navigation, guest stream interruption, authentication, project TXT parsing, saved chat regeneration, sharing, a PDF download, role checks, analytics and system health. A client abort alone cannot establish upstream billing behavior.

~~~powershell
$env:NODE_PATH = Join-Path $env:TEMP 'nexora-browser\node_modules' # Locate existing Playwright.
node docs/deployment/smoke.mjs            # Run only against nx92verify.
docker compose @dc down                  # Remove this test stack. Its tmpfs data disappears.
Remove-Item Env:FIXTURE_SECRET           # Forget the temporary key in this shell.
~~~

The test overlay mounts the mock and one existing parser test read-only. The harness checks the fixture URI, mock settings and non-root user before running the Linux worker against generated PDF, DOCX, CSV, JSON, Markdown, TXT and SQL files. It also checks HTML and hashed asset cache headers. To rerun just the worker check, use the following command while the stack is up.

~~~powershell
docker compose @dc exec -T backend node --test '--test-name-pattern=all supported formats' tests/knowledge.test.js
~~~

## External services and environments

- Everyday development continues to use client/.env and server/.env with npm. Docker ignores both.
- For two containers with an isolated external test replica set, copy the root template once using the guarded command below. Edit .env.docker privately. Replace the fixture URI with a dedicated test database URI, generate a fresh JWT_ACCESS_SECRET of at least 32 random bytes, keep NODE_ENV=development and CLIENT_URL=http://127.0.0.1:8080. With a blank Gemini key AI is unavailable. Use the test overlay for mocked AI. Obtain separate approval before live Gemini use.
- For future HTTPS, supply NEXORA_ENV_FILE pointing to a protected runtime file outside source control. Set NODE_ENV=production, CLIENT_URL to the exact HTTPS origin without a path, MONGODB_URI to a restricted transaction-capable Atlas database, a unique JWT_ACCESS_SECRET, JWT_ACCESS_EXPIRES_IN, REFRESH_TOKEN_EXPIRES_IN, GEMINI_API_KEY and an approved GEMINI_MODEL. Compose sets PORT=5000. Review all optional upload, processor, timeout, retention and monitoring settings in [server/.env.example](../../server/.env.example). Keep admin promotion separate. Production refuses HTTP origins and sets secure cookies. Local development cannot validate those cookies.

~~~powershell
if (!(Test-Path .env.docker)) { Copy-Item .env.example .env.docker } # Create once, then edit privately.
docker compose config -q       # Check base configuration.
docker compose up -d --build --wait # Run with your isolated external test database.
docker compose ps              # Check only frontend publishes a port.
docker compose logs --tail 30  # Read recent logs.
docker compose stop            # Stop the two application services.
~~~

## How the images work

Both builds start at the repository root to preserve relative shared imports. The root .dockerignore allowlist excludes development environments, docs, test suites, Git, benchmarks, logs, host dependencies and build output. Keep private files outside source trees. Node 24 Debian slim satisfies the locked Vite, Mongoose and PDF.js engine requirements and uses glibc for native canvas. Both lockfiles are v3. Review and refresh base digests with security updates.

The frontend installs locked build tools with npm ci and builds Vite with the public VITE_API_URL set to /api. Only dist and the server configuration go into the Alpine Nginx runtime. Fonts, lazy routes and export workers ship with the build. Nginx serves real assets, rejects missing asset paths and dotfiles, and falls back to index.html for browser routes. Hashed assets get one year of immutable caching. HTML and API responses use no-store. Frame, MIME, referrer and object restrictions apply. The stricter script policy is report-only while inline theme and sharing bootstrap scripts need verified hashes. Test fonts, downloads, Markdown and previews before enforcing it.

Nginx preserves the request path, cookies, authorization, CSRF and Origin. It replaces forwarding headers and uses Docker DNS to follow backend recreation. Proxy request and response buffering are disabled, disconnects propagate, and idle timeouts allow 120 seconds. The 12 MiB envelope leaves multipart overhead around the app's 10 MiB limits. Express still validates individual files and totals. Access logging is off and errors restricted to critical events. Treat even critical errors as sensitive. Express logs method, status and duration. Proxy trust remains off, so clients can share a rate-limit bucket. Never trust arbitrary forwarded headers.

The backend installs production packages with npm ci --omit=dev in the Node build stage. The final Debian 12 distroless image runs node src/server.js as UID 65532 with the corresponding libraries and package records. It has no shell or npm. Use docker compose exec backend node for bounded diagnostic checks. Docker init forwards SIGTERM. Express stops accepting requests, stops monitoring, drains telemetry and disconnects MongoDB. Compose allows 150 seconds for backend shutdown and 130 seconds for Nginx. Failed processes retry up to three times. An unhealthy running process needs investigation.

A three-second internal /health probe checks HTTP status only, bypassing the public API limiter. Listening begins after database connection. Disconnection produces 503. The frontend waits for readiness and checks index.html separately. Neither probe calls Gemini or authenticates users. Keep detailed diagnostics private. The existing /api/health response includes operational metadata, so restrict it at future public ingress.

The internal probe uses HEAD so no response body enters the health log. It rejects redirects and requires HTTP 200. The proxy clears X-Forwarded-For while Express proxy trust is disabled. Before serving multiple clients, configure verified proxy addresses and test per-client rate limits, including forged forwarding headers.

The frontend uses slim Alpine Nginx. BuildKit selects checksum-pinned Alpine 3.24 packages for amd64 or arm64 and apk checks signatures offline. Only amd64 has been tested. If a mirror removes a package, verify the replacement against the stable repository, update both architecture hashes and rerun verification. Keep signature verification enabled. Both application temporary filesystems now use noexec.

## Capacity, security and troubleshooting

Both apps drop capabilities, prevent privilege escalation and use read-only root filesystems with writable ephemeral /tmp. No Docker socket or backend port is published. Local Docker administrators can inspect environment variables. Log rotation uses the local driver. Scan both built images with Docker Scout or an approved local scanner before release.

Document processing defaults to two processors with 128 MiB old-space per child and a 20-second worker deadline. This excludes native allocations, upload buffers, temporary storage, the parent heap, monitoring and Nginx. No fixed memory limit or EC2 size is justified by these numbers. Record idle and peak stats during simultaneous uploads, streaming and analytics, include host overhead and headroom, and load-test the chosen instance. Exclude the disposable database when estimating Atlas-backed capacity.

- For a failed pull check Docker Desktop networking, registry reachability and available disk, then repeat build to reuse completed layers.
- For 502 or unhealthy services inspect ps and backend logs, Atlas DNS, network access, credentials and replica-set readiness. Never paste a connection URI into a support ticket.
- For 403 check exact origin, CSRF and cookies. For 413 check both proxy and app limits. For throttling wait for the window to reset.
- For missing native modules check Linux architecture, npm optional dependencies and worker permission flags. Rebuild from the lockfiles.

For the named verification project, scan the local image tags after building. A failed scanner or an empty result does not establish safety.

~~~powershell
docker scout cves local://nx92verify-backend:latest
docker scout cves local://nx92verify-frontend:latest
~~~

## Local verification record

### Phase 9.2 baseline

On 27 December 2026, Docker Desktop on Windows with WSL 2, Linux amd64 Engine 29.10.2 and Compose 5.8.1 validated both configurations and built both images. The base configuration was checked with the sanitized template. Only the isolated overlay ran. Both application services and the temporary replica set became healthy. Nginx passed its syntax check. Only 127.0.0.1 port 8080 was published.

The Edge smoke harness passed the workflows above, including all seven worker formats and a PDF signature check using the download fallback. Pausing the fixture for 48 seconds produced HTTP 503 at /api/health. After resuming it, the same route returned 200. The test stack was stopped and removed. Host checks passed with 153 server tests and 91 client tests, zero skips, lint and the Vite production build.

| Runtime | Image size from Compose | UID | Memory sample during verification | Scout critical / high |
| --- | ---: | ---: | ---: | ---: |
| Nginx | 107 MB | 101 | 12.63 MiB | 1 / 13 |
| Express | 554 MB | 1000 | 57.34 MiB | 2 / 5 |

These are single samples from Docker's 7.614 GiB environment. A separate Node process reported a 2,240 MiB V8 heap ceiling. Neither the ceiling nor the samples measure peak demand. The fixture used 325.3 MiB and is excluded from application sizing. No EC2 size has been validated.

Docker Scout 1.28.0 checked critical and high severities only. Removing npm and npx after installation eliminated 23 high findings in bundled tar and promzard from the running filesystem. Base layers still contribute to image size. Remaining backend findings involve Debian Perl (critical CVE-2026-151128 and CVE-2026-151129), glibc and zlib. Frontend findings involve Alpine zlib (critical CVE-2026-4738), curl, BusyBox, libxslt and musl. These scanner matches have not been assessed for application reachability. npm also warned about deprecated node-domexception, crypto-js and jpeg-exif during installation.

Before public release, refresh the pinned image digests with reviewed fixes, rescan all severities, triage remaining findings and repeat the isolated tests. Production TLS, secure cookies over HTTPS, Atlas connectivity, live Gemini and sustained workloads were outside this run.

## Before AWS

Complete Linux image tests, vulnerability triage and load measurements. Plan restricted ingress, verified proxy hops and IP limits, HTTPS termination and renewal, production cookie and origin testing, CSP, logging redaction, Atlas access and backups, secret rotation, monitoring, budgets and rollback. See the [AWS plan](aws-plan.md). No public deployment is configured.
