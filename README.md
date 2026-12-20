# Nexora AI

Nexora AI is a modular web application for building a polished, AI-powered product experience. This repository contains a React client and a Node.js API with MongoDB Atlas connectivity and a Google Gemini API integration.

## Technology

- **Frontend:** React, JavaScript, and Vite
- **Backend:** Node.js and Express.js (ES modules)
- **Data:** MongoDB Atlas with Mongoose
- **AI:** Google Gemini API via the official `@google/genai` SDK
- **Deployment:** AWS and Vercel, planned

## Project structure

```text
client/   React + Vite application
server/   Node.js API application
docs/     Project documentation and roadmap
```

## Getting started

### Frontend

```bash
cd client
npm install
npm run dev
```

The client uses `VITE_API_URL` to locate the backend. Copy `client/.env.example`
to `client/.env` for local development and adjust the URL only when needed.
Run a production build with `npm run build` from `client/`.

### Backend

```bash
cd server
npm install
```

Copy `.env.example` to `.env` before starting the API:

```powershell
Copy-Item .env.example .env
npm run dev
```

Set `MONGODB_URI` in `server/.env` to your MongoDB connection string. The
example value is a placeholder; replace it locally with your own connection
details and never commit real credentials. The API connects to MongoDB before
opening its HTTP listener and reports database availability in its health
response. Configure the MongoDB Atlas network access list to allow the
development machine when using Atlas.

The API exposes `GET /api/health` and the compatibility route `GET /health`.
Use `npm start` to run the API without the development file watcher. The server
validates its required environment configuration at startup.

### Gemini API

The backend uses the stable `gemini-3.6-flash` model by default. Google lists
standard text input and output for this model on the [Gemini API free
tier](https://ai.google.dev/gemini-api/docs/models/gemini-3.6-flash); quotas and
availability are controlled by Google and can change. Free-tier submitted
content may be used by Google to improve its products, so avoid sending
sensitive data. Configure `GEMINI_API_KEY`, `GEMINI_MODEL`, and
`GEMINI_REQUEST_TIMEOUT_MS` in `server/.env`. The request timeout defaults to
60,000 ms and accepts values from 1,000 to 60,000 ms.
The example model value is `gemini-3.6-flash`. Obtain an API key from Google AI
Studio; never put the key in the frontend or commit it.

- `POST /api/ai/guest/chat` — generate a response from bounded, temporary
  user/assistant context. A user message may include an optional selected
  response excerpt; guest conversations and feedback remain in React memory
  and are not saved.
- `POST /api/ai/chat` — authenticate with a bearer access token, then submit
  `conversationId`, a UUID v4 `requestId`, and the new user `content`. The
  backend loads owned conversation history, saves the user turn, and saves the
  assistant response. An optional `selectedReference` contains the ID of a
  completed assistant message in that conversation plus the selected text.
  Reuse the same `requestId` to safely retry a completed request.
- `POST /api/ai/guest/chat/stream` and `POST /api/ai/chat/stream` — stream
  responses as Server-Sent Events. Frames use JSON data and the event names
  `generation-started`, `text-delta`, `generation-completed`,
  `generation-stopped`, and `generation-error`. Since these are POST requests,
  clients consume them with `fetch` streaming rather than `EventSource`.
- Authenticated stream turns accept the same fields as `/api/ai/chat`.
  `action: "regenerate"` plus `parentMessageId` creates another response
  version without duplicating the user prompt. `action: "edit"` plus
  `parentMessageId` and a fresh UUID v4 `branchId` creates an alternate
  conversation branch; subsequent turns include that `branchId`. Responses
  are limited to five versions per prompt and twenty branches per conversation.
  Authenticated partial responses are retained with their incomplete status.
  Guest responses, versions, and branches remain temporary in browser memory.

- `PATCH /api/conversations/:id/messages/:messageId/feedback` — authenticated
  response feedback (`{"feedback":"up"}`, `{"feedback":"down"}`), or
  `{"feedback":null}` to clear it. Only completed assistant messages in an
  owned conversation can be rated.

AI requests use `gemini-3.6-flash`, a 512-token output cap, a configurable
provider timeout capped at 60 seconds, no SDK retries, and bounded streaming
idle and total timeouts. Guest and authenticated stream requests share their
existing route limits and the shared in-process usage ceiling. The guest limit is 5
requests per IP per 15 minutes, the authenticated limit is 20 per IP per 15
minutes, and the shared ceiling is 100 requests per server process per 15
minutes. An absent Gemini key does not prevent the rest of the API from
starting; AI requests return a safe configuration error until it is set.

## Configuration and security

Keep credentials and environment-specific values in local `.env` files; do not commit them. Use `.env.example` files to document required configuration keys without including secret values. The root `.gitignore` keeps environment files, dependencies, build output, logs, and coverage reports out of version control while allowing `.env.example` templates to be tracked.

## Guest workspace

The root route (`/`) opens the public workspace at `/chat`; visitors do not need
an account to use its interface. Guest messages and conversation titles exist
only in React memory for the current tab and are discarded on reload or tab
close. Messages are sent to the guest AI endpoint for generation but are not
stored in MongoDB unless a guest explicitly saves user messages to an account.
Selected response excerpts and guest feedback also remain in memory. Login and
registration remain available at `/login` and `/register`. Account settings at
`/settings` require an authenticated session.

Conversation titles are generated locally from the first substantive user
message; a greeting initially uses “General Conversation” and is replaced when
a topic becomes clear. Registered-user titles are persisted with their
conversations, while guest titles remain in memory. A manually renamed title is
preserved.

## Authentication API

- `POST /api/auth/register` — create a user account.
- `POST /api/auth/login` — return a short-lived access token and CSRF token, and set HTTP-only refresh/CSRF cookies.
- `GET /api/auth/csrf` — restore the CSRF token after a page reload using the refresh cookie.
- `POST /api/auth/refresh` — rotate the refresh token; send the CSRF token in `X-CSRF-Token`.
- `POST /api/auth/logout` — revoke the current refresh session; send `X-CSRF-Token`.
- `GET /api/auth/me` — retrieve the authenticated profile using `Authorization: Bearer <access-token>`.

The React client keeps access and CSRF tokens in memory; refresh tokens are
HTTP-only cookies and are never returned in JSON. Session restoration uses the
CSRF, refresh, and profile endpoints after a page reload. Only the theme
preference is persisted in browser storage. Set a strong, unique
`JWT_ACCESS_SECRET` in `server/.env`. The example secret is only a placeholder.
Credential submissions and other authentication requests have separate rate
limits, and browser POST requests are restricted to `CLIENT_URL`.

Authentication tests run with `npm test` from `server/`.

Deployment is not configured in this phase.

## Phase 9 conversation history

Streaming chat supports stop, retry, regeneration, response navigation and edits
that fork the conversation. Each prompt has up to five answers and each chat
has up to twenty edited branches. Guests keep their history in memory.

Authenticated streaming accepts optional `selectedResponseIds` containing
completed assistant message IDs from the active history, one per prompt.
The server checks the owned conversation and reconstructs the path through
nested edits before selecting answers and limiting context. Regeneration
uses the original prompt's branch and excludes subsequent turns. The client
displays each replacement beside its prompt without rewriting stored history.
Branch and version choices are temporary. Reloading opens the main branch
with the latest versions. Saved branches and earlier versions remain available.

### Recovery verification

Run `node --test` separately in `server/` and `client/`. Phase 9 passed
50 server tests and 20 client tests. In `client/`, `npm run lint` passed
and `npm run build` succeeded with a warning about the 562.62 kB main chunk.
Edge checks used local simulated events for guest streaming, stop, regeneration,
version switching and reset on reload. Persistence and ownership tests used
in-memory models. Live MongoDB, authenticated browser flows and live Gemini
generation were not tested. No migration is required.

## Development roadmap

See [docs/PROJECT_PLAN.md](docs/PROJECT_PLAN.md) for the objectives, architecture direction, and phased roadmap.
