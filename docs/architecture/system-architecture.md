# System architecture

[Project home](../../README.md) · [Stack](stack.md) · [Database](database.md) · [AI pipeline](ai-architecture.md) · [HTTP contracts](../api/README.md)

## Runtime boundaries

```mermaid
flowchart LR
  B[React browser] -->|JSON and multipart| A[Express API]
  A -->|JSON or SSE| B
  B --> W[Local export worker]
  A --> S[Application services]
  S --> D[Mongoose]
  D --> M[(MongoDB replica set)]
  S -->|Selected context| G[Gemini API]
  S --> E[Document extraction child]
  E -->|Text and provenance| S
  T[Monitoring sampler] --> D
```

The client and server are independently installed ES module packages. [Shared modules](../../shared) hold pure rules for branch history, validation, search, snapshot text and file types. Browser code cannot directly query MongoDB or call the provider with the server key.

## Browser organization

[App.jsx](../../client/src/App.jsx) places theme and browser routing above two trees. The public share viewer loads outside the authentication and conversation providers. The main tree uses AuthContext, ConversationContext and ToastContext. Page-local state handles drafts, current versions, request cancellation and dialogs. Appearance preferences may persist locally. Access tokens stay in memory.

| Browser paths | Screen and boundary |
| --- | --- |
| /, /chat | Root redirects to chat. DashboardPage supports guests and signed-in users. |
| /login, /register | Guest authentication forms |
| /saved/temporary | Temporary saved messages |
| /saved, /settings, /projects/:projectId | Protected bookmarks, preferences and project workspace |
| /share/:token | Read-only snapshot. The optional token route also handles a missing token. |
| /admin and five subpages | ProtectedRoute and AdminRoute precede AdminLayout. See [administration](../admin/README.md). |

AppShell coordinates sidebar navigation, project moves, sharing and export. Route components and expensive formatting load on demand. Axios coordinates JSON requests and refresh. The chat API consumes POST streams with fetch and AbortController. Public share reads omit cookies.

## Request lifecycle

Conversation titles derive from the first substantive user message. A greeting can initially use “General Conversation”. Manual names are preserved. Guest history lives in memory. Saved history supports up to five answers per prompt and twenty edited branches per conversation. The server reconstructs nested edits before applying selected response IDs and context limits. Regeneration uses the original prompt's path and excludes subsequent turns. Reloading resets temporary selection to the main branch and latest versions. Saved alternatives remain available.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Express
  participant R as Route
  participant S as Service
  participant D as MongoDB
  B->>A: API request
  A->>A: Helmet, CORS, logging and API limits
  A->>R: Dispatch with applicable parser
  opt Protected route
    R->>D: Read active account after verifying JWT
    D-->>R: Role and session version
  end
  R->>R: Validate fields and applicable origin or CSRF
  R->>S: Scoped parameters and verified identity
  S->>D: Owner query or transaction
  D-->>S: Result
  S-->>R: Public fields
  R-->>B: JSON or status only
```

[server.js](../../server/src/server.js) connects before listening and starts monitoring with the listener. [app.js](../../server/src/app.js) disables X-Powered-By and installs Helmet, credentialed CORS and method/status/timing logging. API requests get cache protection, counters, security recording and throttling. Share routes run before the general parser. A separate instructions parser precedes the 10 KiB JSON and form defaults. Cookies are parsed before auth and administrative routes. Unmatched routes and errors finish the pipeline. The diagram shows responsibilities. Validation order varies by route.

Auth, AI and conversation controllers translate HTTP input and service results. Project, sharing, bookmark, Insights and admin routers also contain inline handlers. Mongoose models specify field selection, validation and indexes. Services use projections, lean reads, aggregations and sessions. The signed-in user ID forms part of the resource query or a parent ownership check.

## Sign-in and restoration

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Auth API
  participant D as MongoDB
  B->>A: Login with email and password
  A->>D: Load account and compare password hash in API
  A->>D: Store hashed session secrets and expiry
  A-->>B: Access JWT, CSRF value and HttpOnly cookies
  B->>A: Bearer request
  A->>D: Check active user, role and session version
  A-->>B: Authorized response
  opt Reload with session cookies
    B->>A: GET /api/auth/csrf
    A->>D: Validate session and CSRF cookie
    A-->>B: CSRF value
  end
  B->>A: POST /api/auth/refresh with cookies and CSRF header
  alt Active session wins rotation
    A->>D: Create successor and conditionally revoke old session
    A-->>B: Replacement credentials
  else Replay detected
    A->>D: Revoke token family
    A-->>B: Reject refresh
  end
```

## Streaming a saved turn

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as AI controller
  participant S as Conversation service
  participant G as Gemini
  B->>A: POST /api/ai/chat/stream
  A->>S: Start owned turn with request ID
  S-->>A: Context and message identifiers
  A-->>B: generation-started
  A->>G: Request stream through Gemini service
  loop Text arrives
    G-->>A: Provider chunk
    A-->>B: text-delta
  end
  A->>S: Finalize status, content and available metadata
  alt Complete
    A-->>B: generation-completed
  else Stopped or failed while connected
    A-->>B: generation-stopped or generation-error
  end
```

This is the new-turn path. A completed request can replay without another generation. Guest streams omit database turn persistence. Disconnects abort work and can prevent terminal delivery.

## Administration and monitoring

```mermaid
flowchart TD
  HTTP[Request middleware] --> R[Runtime and request counters]
  HTTP --> SE[Security events]
  AI[Generation recorder] --> U[Usage events]
  R --> S[Periodic sampler]
  P[Database ping] --> S
  U -->|Recent observations| S
  S --> H[System samples and incidents]
  C[Account transaction] --> L[Administrative actions]
  H --> Q[Admin APIs]
  L --> Q
  SE --> Q
  U --> Q
  D[Account and workspace counts] --> Q
  Q -->|Current admin only| V[Six dashboard pages and CSV]
```

Gemini health is inferred from eligible recent events. The sampler does not generate prompts. Missing samples can produce unknown states. Telemetry writes are bounded and best effort. Administrative actions commit with the affected changes. Shutdown stops sampling, closes HTTP, drains outstanding writes and disconnects MongoDB.
