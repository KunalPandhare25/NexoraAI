# Continuous integration

The separate [Docker verification pipeline](docker-ci.md) builds and tests local images on GitHub-hosted runners. It leaves the seven checks below unchanged.

[Workflow](../../.github/workflows/ci.yml) · [Local testing guide](README.md) · [Project](../../README.md)

CI runs on pushes to `main`, pull requests whose base is `main`, and manual dispatch. A newer run cancels an older run for the same event and ref. The jobs run in parallel on separate Ubuntu 24.04 runners. A failed matrix entry leaves the other entries running so reviewers can see independent findings.

| Check | What runs | Timeout |
| --- | --- | --- |
| Tests (server) | Install the server lockfile, then run `npm test` with synthetic configuration. Tests use local doubles, a deliberately unreachable MongoDB URI, an ephemeral signing value and a blank provider key. | 20 min |
| Tests (client) | Install client and separate browser lockfiles. Install Chromium headless shell and Linux dependencies. Run Node discovery serially so browser scenarios and unit tests under both `src` and `tests` are covered without port collisions. | 20 min |
| Client lint and build | Run Oxlint and the production Vite build with a same-origin API path. Require a nonempty `dist/index.html`. | 10 min |
| Dependency audit (three entries) | Run `npm audit --include=dev --audit-level=high` independently for server, client and browser tooling. | 10 min each |
| Gitleaks | Fetch full history, verify the pinned Linux tool archive with SHA-256, then scan all fetched refs and a tracked-file snapshot. Both scans run even if one finds a leak. | 10 min |

## Security and review policy

- The workflow grants only `contents: read`. Checkout does not persist credentials. Pull requests use `pull_request` and need no repository secrets, cloud identity, live database or Gemini account.
- Action references use full upstream commit IDs. Node.js 26.13.1 includes npm. Installation jobs cache npm downloads by lockfile and use `npm ci` for clean installs. Browser binaries and installed dependency trees are not shared across runs.
- Gitleaks uses redaction, ignores inline allow comments and uses an empty fingerprint ignore file. Only rule, path and line metadata are extracted from its reports. Investigate findings privately. Never paste suspected credentials into an issue or rerun log.
- **Blocking** checks include failed commands, missing or skipped tests, missing browser coverage, secret detections, and high or critical dependency advisories. Audit service errors also fail the job. An unavailable scanner is an incomplete check, not proof of a vulnerability.
- **Advisory** findings include lower-severity npm advisories and deprecation warnings. Review them in the job log. An advisory identifies a dependency to investigate and does not establish exploitability in the application. Container findings are tracked separately in the [release review](../deployment/final-release-plan.md).
- CI does not publish builds, push images or deploy. A passing run does not authorize a release.

## Reading a run

Open the failed job and find its first failing step. Node writes the spec reporter to the log and JUnit XML to the package directory. The [report check](../../.github/check-results.py) summarizes cases and skips, rejects empty or failed suites, and checks that every browser test file appears in the client report. Node can represent parent tests as suites, so JUnit case counts can differ from the Node console total.

JUnit artifacts are retained for seven days when a report exists, including on failed test runs. A failure before the test runner starts may leave only the installation logs. Treat pull request artifacts as untrusted data. No environment files, raw scanner reports or build output are uploaded.

## Reproduce locally

Use Node.js 26.13.1 and a clean checkout without private environment files. Follow the [synthetic server setup](README.md#repeat-automated-checks) before running backend tests. For the same browser as CI, use the following commands from the repository root on Ubuntu. The browser installer may require permission to install system libraries.

```bash
npm ci --prefix client
npm ci --prefix .github/browser --ignore-scripts
.github/browser/node_modules/.bin/playwright install --with-deps --only-shell chromium
export NODE_PATH="$PWD/.github/browser/node_modules"
export VITE_API_URL=/api
unset BROWSER_CHANNEL
cd client
node --test --test-concurrency=1 \
  --test-reporter=spec --test-reporter-destination=stdout \
  --test-reporter=junit --test-reporter-destination=results.xml
python3 ../.github/check-results.py results.xml
npm run lint
npm run build
```

The tests start loopback Vite servers and intercept API requests with synthetic responses. If Chromium fails to launch, check the harness lockfile, browser installation and `NODE_PATH` before diagnosing UI assertions. The historical Edge instructions remain available in the testing guide.

## Enable on GitHub

1. Include the workflow, report checker and both browser harness files in the reviewed change. Ensure Actions is enabled and the repository policy permits the three pinned GitHub actions.
2. Once the workflow is on the default branch, select **Actions → CI → Run workflow**, choose `main` and start the run. Check the seven job results and both JUnit artifacts.
3. Open a pull request targeting `main` to verify the event and check names. If merge enforcement is desired, select the seven observed checks in a branch ruleset for `main`. No deployment environment or secrets are required.
