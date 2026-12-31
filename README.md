# Nexora AI

[![CI](https://github.com/KunalPandhare25/NexoraAI/actions/workflows/ci.yml/badge.svg)](https://github.com/KunalPandhare25/NexoraAI/actions/workflows/ci.yml)
![React 19](https://img.shields.io/badge/React-19-334155?logo=react)
![Node.js 26](https://img.shields.io/badge/Node.js-26-334155?logo=nodedotjs&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-334155?logo=mongodb&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-334155?logo=docker&logoColor=white)

A full-stack AI workspace for conversations, project files and decisions. Ask Gemini a question about your documents, inspect the passages selected for the answer and branch the conversation to compare alternatives.

[Gallery](#workspace-gallery) · [Quick start](#run-locally) · [Architecture](#system-architecture) · [CI pipeline](#ci-pipeline) · [Infrastructure](#docker-and-private-staging) · [Documentation](#documentation)

## Project Demo

<table>
  <tr>
    <td width="40%">
      <a href="https://youtu.be/hfbWij6sdVc">
        <img src="https://img.youtube.com/vi/hfbWij6sdVc/maxresdefault.jpg"
             width="320"
             alt="Nexora AI Project Demo">
      </a>
    </td>
    <td>
      <strong>Nexora AI — Application Walkthrough</strong>
      <p>
        Explore AI-powered conversations, project workspaces,
        document intelligence, secure authentication, 
        and the dedicated admin dashboard.
      </p>
      <p><strong>Stack:</strong> MERN, Gemini AI, Docker & AWS</p>
      <a href="https://youtu.be/hfbWij6sdVc">
        <img src="https://img.shields.io/badge/Watch_Demo-YouTube-FF0000?logo=youtube&logoColor=white"
             alt="Watch Demo on YouTube">
      </a>
    </td>
  </tr>
</table>

## Verified testing results

| Verification | Result | Evidence |
| --- | --- | --- |
| GitHub Actions · run #3 | **7/7 jobs passed** in 4 min 19 sec | [`62fb30f`](https://github.com/KunalPandhare25/NexoraAI/commit/62fb30fee87c4182fe350f401294a406cff78550) · 2 JUnit report artifacts |
| Local regression · 29 Dec 2026 | **249 tests passed** · 0 failed · 0 skipped | 158 server and 91 client tests, including Playwright scenarios in Edge |
| Local client checks | **Lint and production build passed** | [Verification guide](docs/testing/README.md) |

**Release status** · An earlier build passed [private AWS staging checks](#aws-private-staging-architecture). CI checks the latest GitHub revision without deploying it. Real-service staging and public production remain on security hold.

## Workspace gallery

![Midnight Purple workspace with a synthetic research conversation](docs/workspace/dark.png)

| Porcelain workspace | Project files |
| :---: | :---: |
| ![Conversation version controls in the light theme](docs/workspace/light.png) | ![Project file library in the light theme](docs/project-workspace/files-light.png) |
| **Context Lens · Mobile** | **Nexora Insights · Mobile** |
| <img src="docs/project-workspace/lens-dark.png" width="195" alt="Response context and source details"> | <img src="docs/project-workspace/insights-dark.png" width="195" alt="Project insights and action items"> |

Screenshots use example data. Explore the [full gallery](docs/gallery.md), [mobile workspace](docs/workspace/dark-mobile.png) and [admin console](docs/admin/final/README.md).

## Implemented features

| Area | Capabilities |
| --- | --- |
| Conversations | Chat as a guest or sign in for saved history. Stream or stop replies, quote text, branch edits and switch between regenerated answers. |
| Project knowledge | Move chats with undo, set instructions, upload files and opt into project memory. Search messages, passages, files and bookmarks. |
| Review | Inspect sources and response metadata in Context Lens. Follow summaries, decisions and action items back to messages in Nexora Insights. |
| Sharing and export | Keep private bookmark notes, export selected history as PDF, Markdown, text or JSON, and preview or revoke read-only snapshots. |
| Appearance | Choose Midnight Purple, Porcelain or the system theme. Adjust interface scale and conversation typography. |
| Administration | Review platform activity, AI usage, system health and audit logs. Suspend or restore regular accounts and revoke sessions. |

## Run locally

### 1. Clone and install

Use Git, npm, Node.js **26.13.1** and a transaction-capable MongoDB deployment. Local verification used MongoDB 8.0.17 with a single-member replica set. A standalone MongoDB instance cannot run the transaction workflows.

From PowerShell, skip the first two commands if already at the repository root.

```powershell
git clone https://github.com/KunalPandhare25/NexoraAI.git
Set-Location NexoraAI
npm.cmd ci --prefix server
npm.cmd ci --prefix client
if (!(Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
if (!(Test-Path client/.env)) { Copy-Item client/.env.example client/.env }
```

### 2. Configure the environment

Edit the private copy of the [server template](server/.env.example). Keep both local environment files out of Git.

| Server variable | Value |
| --- | --- |
| `MONGODB_URI` | Connection string for a dedicated development database on a replica set or Atlas. Verify the database name before startup. |
| `JWT_ACCESS_SECRET` | Replace the placeholder with a unique random secret of at least 32 bytes. Generate one with the command below. |
| `GEMINI_API_KEY` | Supply a private key for generation or clear the placeholder and leave blank. Select an available model in `GEMINI_MODEL`. |

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

The [client template](client/.env.example) points to `http://localhost:5000/api`. All `VITE_` values are public. Keep credentials on the server.

### 3. Start the workspace

Run each command in a separate terminal at the repository root.

```powershell
npm.cmd run dev --prefix server
```

```powershell
npm.cmd run dev --prefix client
```

Check [API health](http://localhost:5000/api/health) for a connected database, then open the [workspace](http://localhost:5173/chat). If Vite changes ports, update `CLIENT_URL` to match its origin and restart the API.

With generation enabled, register an account, create a project and upload a synthetic note. Ask about a distinctive phrase, then open Context Lens to inspect the selected passages.

### 4. Optional administrator access

Verify ownership of an existing active account and the target database first. From the root run the interactive operator command. Confirm the displayed address by typing `PROMOTE` followed by a space and that exact address.

```powershell
$env:ADMIN_EMAIL = Read-Host "Verified account email"
try { npm.cmd run admin:promote --prefix server }
finally { Remove-Item Env:ADMIN_EMAIL -ErrorAction SilentlyContinue }
```

Sign in normally and visit `/admin`. Setting ADMIN_EMAIL alone never grants access. See [operator precautions](docs/admin/README.md).

## Technology stack

| Layer | Implementation | Responsibility |
| --- | --- | --- |
| Client | React 19, React Router, Vite, React Markdown | Navigation, streaming chat and response rendering |
| API | Node.js, Express 5, Multer, Google Gen AI SDK | Authorization, file intake and Gemini requests |
| Persistence | MongoDB, Mongoose 9 | Owner-scoped records and multi-document transactions |
| Reporting | Recharts, pdfmake | Admin charts and browser-side PDF exports |
| Runtime | Docker Compose, Nginx | Service isolation, static assets and API proxying |
| Verification | Node test runner, Playwright, Oxlint, GitHub Actions | Unit and browser tests, lint and CI checks |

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

## CI pipeline

The [GitHub Actions workflow](.github/workflows/ci.yml) runs on pushes to `main`, pull requests targeting `main` and manual dispatch. Four independent groups expand into seven jobs on Ubuntu 24.04. Tests use local fixtures without live services or application secrets.

| Group | Jobs | Checks and outputs |
| --- | ---: | --- |
| Test matrix | 2 | Server fixtures and serial client tests with Playwright Chromium. Reject empty or skipped suites and retain one JUnit report per package for seven days. |
| Client quality | 1 | Run Oxlint, build with Vite and verify a nonempty `dist/index.html`. |
| Dependency matrix | 3 | Audit server, client and browser harness dependencies including development packages. High and critical advisories fail the job. |
| Secret detection | 1 | Verify the Gitleaks binary checksum, then scan Git history and tracked files with redacted output. |

See the [CI guide](docs/testing/ci.md) for local reproduction and report handling.

The separate [Docker verification workflow](docs/testing/docker-ci.md) builds Linux amd64 images, tests both backend variants with synthetic services and scans runtime and build stages. It produces reports without publishing images or granting release approval.

For a portfolio walkthrough, use synthetic data and mock services in an isolated local environment. Public hosting remains on hold. The [container security assessment](docs/security/container-finalization-11-8.md) explains the remaining findings and what must pass before public access.

## Engineering challenges

### Synchronizing sidebar drag and drop

An optimistic chat row could appear before the test fixture received the move request. The drag library could also intercept clicks after the overlay disappeared, making Undo unreliable. The [browser test](client/tests/sidebarDrag.browser.test.js) now waits for the drop state and click propagation, observes the matching `PATCH` response and verifies both project IDs and the resulting fixture state. Undo targets the notification for that specific move.

### Preserving HTTPS and per-client quotas

An extra TLS proxy caused the API to lose the original HTTPS scheme, and independent clients shared a rate limit. The revised design terminates TLS at frontend Nginx, replaces incoming forwarding headers with values from the connection and limits Express proxy trust to the frontend peer. Both checks passed in [isolated local verification](docs/deployment/proxy-security.md). The AWS rehearsal remains pending.

### Bounding document context

Large files compete with conversation history for prompt space. The default [server configuration](server/.env.example) limits retrieval to four results and 6,400 characters. Source locations stay attached to the selected chunks so readers can check the original passages.

## Docker and private staging

| Configuration | Service boundary |
| --- | --- |
| [Base Compose](compose.yaml) | Nginx serves the client and forwards `/api` over the private network. The backend uses external services. |
| [Local test overlay](compose.test.yaml) | A disposable MongoDB replica set and mock Gemini service support an isolated demo. Only the loopback frontend is published. |
| [Restricted ingress overlay](compose.ingress.yaml) | Candidate HTTPS configuration with TLS at Nginx and a private backend. Verified locally for proxy behavior. |

Follow the [Docker runbook](docs/deployment/docker.md) for setup, smoke tests and teardown.

### AWS private staging architecture

An earlier build ran on an EC2 `t3.small` in Mumbai (`ap-south-1`) with Ubuntu 24.04 LTS. Docker containers ran the Nginx frontend, Express API and MongoDB fixture. The health endpoint returned **HTTP 200** and reported a connected database.

Manual browser checks over an SSH tunnel covered registration, login, chat with mock AI responses, conversation persistence, project creation, document upload, search, bookmarks, PDF export, theme switching and logout. Mock responses exercised the chat workflow without calling live Gemini.

The [AWS verification notes](docs/deployment/aws-plan.md#private-staging-verification) explain how hostname resolution and IPv6-to-IPv4 translation restored SSH access. These results apply only to the previously deployed build.

```mermaid
flowchart LR
    Tester[Browser] -->|SSH tunnel| Web
    subgraph Host[Private EC2 staging]
        Web[Nginx] --> API[Express]
        API --> DB[(Synthetic MongoDB fixture)]
        API --> Mock[Mock Gemini]
    end
```

### Planned work

- Resolve outstanding container findings and verify artifact provenance.
- Rehearse restricted HTTPS access with synthetic data on an approved AWS target. Check client isolation, streaming, cancellation and rollback.
- Define and measure sustained load and recovery targets before reviewing readiness for real services or public release.

## Documentation

| Topic | Guides |
| --- | --- |
| Design | [System](docs/architecture/system-architecture.md) · [Database](docs/architecture/database.md) · [AI architecture](docs/architecture/ai-architecture.md) · [Dependencies](docs/architecture/stack.md) |
| API | [Endpoint guide](docs/api/README.md) · [OpenAPI specification](docs/api/openapi.json) |
| Project tools | [Memory](docs/PROJECT_MEMORY.md) · [Search](docs/PROJECT_SEARCH.md) · [Context Lens](docs/CONTEXT_LENS.md) · [Insights](docs/NEXORA_INSIGHTS.md) |
| Operations | [Administration](docs/admin/README.md) · [System health](docs/admin/system-health.md) · [Audit logs](docs/admin/security-audit.md) |
| Verification | [Local testing](docs/testing/README.md) · [CI](docs/testing/ci.md) · [Historical integration report](docs/testing/integration-report.md) · [Performance](docs/performance/README.md) |
| Security | [Reporting policy](SECURITY.md) · [Security audit](docs/security/security-audit.md) · [Container findings](docs/security/container-findings.md) |
| Infrastructure | [Docker](docs/deployment/docker.md) · [AWS plan](docs/deployment/aws-plan.md) · [Proxy verification](docs/deployment/proxy-security.md) · [Release review](docs/deployment/final-release-plan.md) |
| Project | [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Third-party assets](docs/third-party-assets.md) |
