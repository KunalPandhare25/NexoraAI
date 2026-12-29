# Nexora AI

Nexora AI is an independent, full-stack AI workspace and software engineering portfolio project. It brings conversations, reference documents and decisions into one project. A user can upload research notes, ask Gemini a question, inspect the passages used and regenerate an answer with different sources.

[Run locally](#run-locally) · [Architecture](#system-architecture) · [Testing](#verified-testing-results) · [Deployment status](#current-deployment-status)

> **Private staging only.** Public production is on hold. The screenshots below use example data.

![Nexora AI in Midnight Purple with a synthetic research conversation](docs/workspace/dark.png)

## Overview and objectives

Nexora AI tackles three practical problems in a chat application. Users need to revisit earlier decisions without losing the original conversation. They need to control which private material reaches the model. Operators need to see failures and resource usage without reading private chats.

## Implemented features

| Workflow | What you can do |
| --- | --- |
| Conversations | Start as a guest or sign in for saved history. Stream and stop replies, quote selections, branch an edit, regenerate an answer and switch versions. |
| Projects | Group chats, move them with undo, set instructions, upload reference documents and opt into memory across eligible chats. Search files, passages, messages and bookmarks. |
| Review | Inspect response metadata in Context Lens. Use Nexora Insights for summaries, decisions and action items linked to source messages. |
| Save and share | Add private bookmark notes, export selected history as PDF, Markdown, text or JSON, or publish a revocable read-only snapshot after preview. |
| Appearance | Switch between Midnight Purple, Porcelain and the system preference. Adjust interface scale and conversation typography. |

| Porcelain workspace | Project Insights |
| --- | --- |
| ![Light chat with version controls](docs/workspace/light.png) | ![Insights checklist and export options](docs/project-workspace/insights-light.png) |


## Technology stack

| Layer | Tools and responsibilities |
| --- | --- |
| Browser | React 19, React Router, Vite, Axios, Fetch, React Markdown, Recharts and pdfmake |
| API | Node.js, Express 5, Mongoose 9, Multer and the Google Gen AI SDK |
| Storage | MongoDB with multi-document transactions |
| Packaging | Docker, Compose and Nginx |
| Verification | Node test runner, Playwright with Edge for browser scenarios, Oxlint |

## System architecture

```mermaid
flowchart LR
    UI[React workspace] -->|JSON and uploads| API[Express API]
    API -->|Server-sent events| UI
    UI -->|Export selected history| Export[Browser worker]
    API -->|Owner-scoped queries| DB[(MongoDB)]
    API -->|Parse project file| Worker[Disposable Node process]
    Worker -->|Extracted text| API
    API -->|Bounded prompt| AI[Gemini]
    AI -->|Response stream| API
    Admin[Admin views] -->|Role-checked requests| API
```

During development Vite serves the client separately. In Compose, Nginx serves the built client and proxies same-origin `/api` requests. Express handles authorization, persistence and provider calls. See the [system design](docs/architecture/system-architecture.md).

## Authentication and security architecture

1. Express validates credentials against a bcrypt password hash. A successful sign-in issues a short-lived JWT and sets an HttpOnly refresh cookie.
2. The client sends the access token as a bearer token. Middleware checks the current account, role and session version. Services scope private resources to the owner.
3. Refresh uses trusted-origin and CSRF checks. The server rotates refresh credentials and stores hashes of refresh and CSRF tokens in `RefreshSession`.
4. Rate limits constrain requests. Administrative routes require an administrator role. A shared link exposes a revocable snapshot of selected content.

Review the [security policy](SECURITY.md) before reporting a problem.

## Database architecture

The diagram shows the main ownership and reference paths. Each box represents a Mongoose model.

```mermaid
erDiagram
    User ||--o{ RefreshSession : opens
    User ||--o{ Project : owns
    User ||--o{ Conversation : owns
    Project o|--o{ Conversation : groups
    Conversation ||--o{ Message : contains
    Project ||--o{ ProjectFile : stores
    ProjectFile ||--o{ ProjectChunk : yields
```

Message parent, branch and version fields preserve alternatives. Chunks carry owner, project and file references plus source locations. Related writes use transactions, so local development needs a replica set. The [database guide](docs/architecture/database.md) also covers bookmarks, snapshots, insights and operational records.

## AI integration and document processing

- **Ingest.** Project files support PDF, DOCX, plain text, Markdown, CSV, JSON and SQL. A disposable child process runs with an empty environment, restricted file access and a heap limit. The service splits extracted text into overlapping chunks.
- **Retrieve.** The [retrieval service](server/src/services/knowledge/retrieval.js) normalizes query terms and ranks lexical matches. Project memory can draw on eligible conversations when enabled. Result and character limits bound the context.
- **Generate.** The server combines relevant context with conversation history and enabled instructions. Gemini responses stream to the browser. Context Lens shows available source, timing and token metadata.

Selected text and attachments can reach Gemini. Use synthetic material for evaluation. Source references help review an answer but do not verify its accuracy.

## Administration and system monitoring

The [admin console](docs/admin/README.md) includes an overview, platform analytics, user management, AI usage, system health and security audit logs. Administrators can suspend or restore regular accounts and revoke sessions. Monitoring groups requests by route category and status, samples process and event-loop metrics, checks database responsiveness and tracks recent provider outcomes.

## Repository structure

See the [third-party asset notices](docs/third-party-assets.md) for fonts and icons.

| Path | Contents |
| --- | --- |
| `client/src/` | Pages, components, context providers, API clients and styles |
| `client/tests/` | Browser scenarios. Additional unit tests live alongside client code. |
| `server/src/` | Express routes, controllers, middleware, services, configuration and models |
| `server/tests/`, `server/scripts/` | Automated checks and operator utilities |
| `shared/` | Shared rules for attachments, projects, search and snapshots |
| `docs/` | Architecture notes, test evidence, screenshots and deployment runbooks |
| `compose*.yaml`, `client/Dockerfile`, `server/Dockerfile` | Container builds and environment-specific Compose configurations |

## Run locally

Use Node.js **26.13.1** for the verified setup, npm, Git and a transaction-capable MongoDB deployment. Local integration used MongoDB **8.0.17** with a single-member replica set. A standalone mongod cannot run the transaction workflows. See [dependency versions and requirements](docs/architecture/stack.md).

### 1. Install both packages

Copy the repository's HTTPS clone URL from GitHub. Skip the first three lines if you already have the repository open at its root. Commands below use PowerShell.

```powershell
$repo = Read-Host "Repository HTTPS clone URL"
git clone $repo NexoraAI
Set-Location NexoraAI
npm.cmd ci --prefix server
npm.cmd ci --prefix client
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (!(Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
```

### 2. Environment variable configuration

Use a disposable replica set or a dedicated development database on Atlas. For Atlas, create a database user scoped to that database, allow your development IP and copy the driver connection URI into the **server** environment. Include the intended database name and encode special characters in credentials. The server starts monitoring after connecting, so verify the target before starting it.

Edit the local copies of the [server template](server/.env.example) and [client template](client/.env.example). Keep these files out of Git.

| File | Variables | Local setup |
| --- | --- | --- |
| server/.env | NODE_ENV, PORT, CLIENT_URL | `development`, `5000`, `http://localhost:5173` |
| server/.env | MONGODB_URI | `<development-replica-set-uri>` |
| server/.env | JWT_ACCESS_SECRET | `<random-signing-secret>` — unique random secret of at least 32 bytes. Replace the template placeholder. |
| server/.env | JWT_ACCESS_EXPIRES_IN, REFRESH_TOKEN_EXPIRES_IN | `15m` and `7d` are valid examples |
| server/.env | GEMINI_API_KEY, GEMINI_MODEL, GEMINI_REQUEST_TIMEOUT_MS | `<private-api-key>`, `<available-model>` and `60000` ms. Leave the key blank for non-generation work. |
| client/.env | VITE_API_URL | `http://localhost:5000/api`. This value is public. |

Generate a local signing secret with the following command. Save its output only in your private server environment.

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

For generation, obtain a Gemini API key from [Google AI Studio](https://aistudio.google.com/). Replace the placeholder in your local server file or leave the value empty to disable generation. Keep secrets out of all `VITE_` variables. Selected text and files can leave the local machine.

### 3. Start the API and client

In one terminal at the repository root run `npm.cmd run dev --prefix server`. In another run `npm.cmd run dev --prefix client`. Open [the local workspace](http://localhost:5173/chat) and check [API health](http://localhost:5000/api/health) for a connected database. If Vite picks another port, match CLIENT_URL to its exact origin and restart the API.

Choose **Sign up**, register an ordinary account and sign in. Try creating a project and uploading a small synthetic text file. Ask about a distinctive phrase from the file and inspect the response sources.

### 4. Optional administrator access

Verify ownership of an existing active account and the target database first. From the root run the interactive operator command. Confirm the displayed address by typing `PROMOTE` followed by a space and that exact address.

```powershell
$env:ADMIN_EMAIL = Read-Host "Verified account email"
try { npm.cmd run admin:promote --prefix server }
finally { Remove-Item Env:ADMIN_EMAIL -ErrorAction SilentlyContinue }
```

Sign in normally and visit `/admin`. Setting ADMIN_EMAIL alone never grants access. See [operator precautions](docs/admin/README.md).


## Docker and Docker Compose

For an isolated local demo, use Docker with Linux containers and Compose 2.24.4 or newer. The test overlay supplies a disposable MongoDB replica set and mock Gemini responses. It overrides the base backend environment file. Run from the repository root in a fresh PowerShell terminal.

```powershell
$env:FIXTURE_SECRET = node -p "require('crypto').randomBytes(48).toString('hex')"
$dc = @('-p','nx92verify','-f','compose.yaml','-f','compose.test.yaml')
docker compose @dc config -q
docker compose @dc up --build -d --wait
docker compose @dc ps
```


Open [the local demo](http://127.0.0.1:8080). Only the loopback frontend port is published. Follow the [Docker smoke guide](docs/deployment/docker.md) for browser prerequisites. Run `docker compose @dc down` in the same terminal to remove the stack and discard the fixture data.

The base `compose.yaml` uses external services. For that configuration, copy the root `.env.example` to a private `.env.docker` if absent and supply separate development values. The test overlay is for local verification only.

## AWS private staging architecture

The [release review](docs/deployment/final-release-plan.md) distinguishes existing isolated staging from a proposed restricted AWS rehearsal. This diagram depicts the private access pattern. It does not certify the running host configuration.

```mermaid
flowchart LR
    Tester[Authorized tester] -->|Restricted tunnel| Web
    subgraph Host[Private EC2 staging design]
        Web[Loopback Nginx] -->|Private bridge| API[Express]
        API --> DB[(Synthetic MongoDB fixture)]
        API --> Mock[Mock Gemini]
    end
```

The proposed HTTPS rehearsal would use restricted ingress and an isolated fixture on a separately approved target. Its purpose is to verify TLS, proxy behavior, stream delivery and rollback before considering real services.

## Continuous integration

The [GitHub Actions workflow](.github/workflows/ci.yml) runs on pushes to `main`, pull requests targeting `main` and manual dispatch. It uses Node.js 26.13.1, locked npm installs, synthetic server fixtures and Playwright Chromium. No application secrets or live services are required.

Tests, client lint and build, Gitleaks and dependency audits run independently. Empty or skipped test runs fail CI. High and critical npm advisories block the checks. Lower severities remain visible in the audit logs. JUnit reports are retained for seven days. See the [CI guide](docs/testing/ci.md) for job details, local reproduction and setup.

## Verified testing results

Local checks on 29 December 2026 used Node.js 26.13.1. Counts apply to the working tree.

| Check | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Server · `npm.cmd test` in `server/` with fixture settings | 158 | 0 | 0 |
| Client · `node --test --test-concurrency=1` in `client/` | 91 | 0 | 0 |

**249 tests passed with zero skips.** The client count includes Playwright scenarios in Microsoft Edge. Client lint and the Vite production build also passed. Follow the [verification guide](docs/testing/README.md) for isolated server variables and the Playwright/Edge harness.

**Historical evidence.** The [Phase 8.2 integration report](docs/testing/integration-report.md) records 153 server and 91 client passes, 64 verified secondary indexes and seven live Gemini requests. Those results come from a separate run. This documentation pass did not repeat live integration or container verification.

## Engineering challenges and implemented solutions

| Challenge | Implementation |
| --- | --- |
| Edit a question without losing the original answer | Store branch relationships and response versions so users can revisit earlier paths. |
| Keep large documents within a prompt budget | Rank passages by query terms and cap the selected text while retaining source locations. |
| Limit the impact of malformed uploads | Validate formats and sizes, bound archive expansion and isolate parsing in a disposable process. |
| Keep operational reports manageable | Aggregate request categories and limit concurrent administrative reports independently of user management. |

## Current deployment status

| Environment | Status |
| --- | --- |
| Local development | npm workflow and disposable Compose demo available |
| Private staging | Existing isolated checks only, according to the Phase 9.4.5 review |
| Restricted AWS HTTPS rehearsal | Planned, pending separate approval |
| Real-service staging and public production | **On hold.** No public production endpoint is advertised. |

## Future roadmap

- Resolve outstanding container findings and verify artifact provenance.
- Rehearse restricted HTTPS ingress, client isolation, stream cancellation and rollback.
- Define sustained load and recovery targets, then measure them on the intended host.
- Review results and obtain separate authorization before real-service staging or public release.
