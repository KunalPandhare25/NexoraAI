# Verification guide

[Acceptance evidence](integration-report.md) · [Security audit](../security/security-audit.md) · [Performance](../performance/README.md) · [Setup](../../README.md#run-locally)

## Results through Phase 8.2

| Evidence | Result | Scope |
| --- | --- | --- |
| Node backend suite | 153 passed, zero skipped | Services, middleware, route contracts, isolated persistence and mocked providers |
| Client suite including Edge | 91 passed, zero skipped | Unit tests and automated browser scenarios |
| Combined | **244 passing tests** | The browser tests are already counted in 91. |
| Real local database | 64 secondary indexes verified | MongoDB 8.0.17, single-member replica set, two synthetic accounts |
| Real Gemini integration | Seven successful requests, 2,144 reported tokens | Guest 132 plus authenticated 2,012. Only the six authenticated attempts reached the test database. |

The earlier 90-test client run preceded the chat retry regression test. The historical performance and security reports reflect their original snapshots. See the [current verification summary](../../README.md#verified-testing-results) for the latest local counts.

<details>
<summary>Earlier chat recovery and attachment checkpoints</summary>

The earlier conversation recovery pass recorded 50 server tests and 20 client tests. Edge simulated guest SSE, stop, regeneration, switching versions and resetting on reload. The build warned about a 562.62 kB main chunk. The attachment milestone recorded 55 server and 22 client tests with mocked generation, a 566.68 kB main chunk and two lint warnings. Preview and selection adjustments were made afterward. Neither checkpoint verified live MongoDB or Gemini. The later Phase 8.2 report supersedes those acceptance counts.

</details>

## Repeat automated checks

Start at the repository root with both packages installed and test configuration available. Use synthetic secrets and a disposable database target. The server suite uses test doubles and loopback routes. Never point test processes at production. The auth route fixtures expect http://localhost:5173.

```powershell
Push-Location server
$env:NODE_ENV = "test"
$env:CLIENT_URL = "http://localhost:5173"
$env:MONGODB_URI = "mongodb://127.0.0.1:1/fixture"
$env:JWT_ACCESS_SECRET = node -p "require('node:crypto').randomBytes(48).toString('hex')"
$env:JWT_ACCESS_EXPIRES_IN = "15m"
$env:REFRESH_TOKEN_EXPIRES_IN = "7d"
$env:PORT = "5000"
$env:GEMINI_API_KEY = ""
npm.cmd test
Pop-Location
```

Use a fresh terminal for development afterward. The loopback port above is deliberately unreachable. Live integration needs a separate running replica set.

The client has no npm test script. Its browser tests use createRequire to locate Playwright and may skip if missing. Install Playwright separately so the project lockfile stays unchanged. Use an existing Microsoft Edge installation for the same browser channel as the recorded run.

```powershell
$harness = Join-Path $env:TEMP "nexora-browser"
npm.cmd install --prefix $harness playwright
$env:NODE_PATH = Join-Path $harness "node_modules"
$env:BROWSER_CHANNEL = "msedge"
Push-Location client
node --test --test-concurrency=1
npm.cmd run lint
npm.cmd run build
Pop-Location
git diff --check
```

Check the runner's skip count. Serial execution avoids local server port collisions. The [retry test](../../client/tests/chatRetry.browser.test.js) simulates 429, 503, 504 and an interrupted connection, then checks recovery without duplicating a question. Other browser tests cover themes, five interface scales, mouse and emulated touch, keyboard focus, attachments, projects, exports, Insights, Context Lens and administration. Emulated widths 390 and 768 do not establish physical-device compatibility.

## Live checks are separate

1. Confirm a new empty database on a transaction-capable replica set. Verify the target privately before starting the server. Track IDs and baseline counts. Use only dedicated synthetic user and operator identities.
2. Check /api/health and session restoration. Exercise authorization, suspension, administrator audit writes, project movement, source eligibility and deletion. Compare schema definitions with actual indexes. Keep explain queries small.
3. Obtain approval for a fixed Gemini request budget and synthetic content. Stop on quota or connectivity errors. Record returned token counts and elapsed timings separately. Use mocks for failure injection.
4. Cross-check saved history from Edge, read public shares signed out, download and reopen exports, and compare reports against fixture counts. Delete only owned test records and confirm cleanup. Do not drop shared databases.

The live acceptance run was operator-driven using local harnesses. No single checked-in command recreates the whole run. Hosted TLS, Atlas configuration, reverse proxies, distributed limits and manual device sign-off remain unverified.
