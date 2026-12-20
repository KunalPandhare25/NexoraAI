# Nexora AI — Project Plan

## Objectives

- Build a professional, distinctive web experience with a React-based interface.
- Keep the client and API modular so future capabilities can be developed independently.
- Prepare for secure use of MongoDB Atlas and the Google Gemini API without exposing credentials to the browser.
- Prefer free-tier services during development and use AWS and Vercel deployment options in later phases.

## Technology stack

| Area | Technology |
| --- | --- |
| Frontend | React, JavaScript, Vite |
| Backend | Node.js, Express.js, ES modules |
| Database | MongoDB Atlas, accessed through Mongoose |
| AI integration | Google Gemini Developer API via `@google/genai`; stable `gemini-3.6-flash` model |
| Deployment | AWS and Vercel |

MongoDB and Gemini integrations are implemented. Deployment remains unconfigured.

## Development roadmap

1. **Foundation** — Establish the repository, React/Vite client, Node.js server package, documentation, and environment-file conventions.
2. **Product UI** — Define the visual system and implement the responsive, professional user experience.
3. **API foundation** — Add Express application structure, configuration validation, health checks, and baseline security controls.
4. **Persistence** — Configure MongoDB Atlas and Mongoose models, connection lifecycle, and data access modules.
5. **Gemini integration** — Implemented `gemini-3.6-flash` generation, bounded guest context, authenticated MongoDB conversation context, idempotent assistant turns, request/usage controls, SSE streaming, cancellation, persisted response versions, and alternate conversation branches. The React workspace consumes guest and authenticated streams.
6. **Quality and security** — Add focused tests, linting, observability, and deployment-readiness checks.
7. **Deployment** — Deploy the client and API using appropriate Vercel and AWS services, prioritizing free-tier options where feasible.

## Initial scope boundaries

The initial scaffold did not implement authentication, connect to MongoDB, call Gemini, or deploy services. Secrets must be supplied through local environment configuration and must never be committed.

## Phase 9 recovery ? 2026-12-20

The chat workspace supports streamed replies, cancellation, retry, persisted
partial responses, regeneration and nested edits. Guest limits match the
server limits of five versions per prompt and twenty branches per chat.
The client and streaming API share branch traversal and turn ordering.
The API validates selected answers against the owned branch history, excludes
sibling branches and sends one completed answer per version group.
A failed stream with partial text now leaves its prompt eligible for retry.

All 50 backend and 20 frontend tests passed, including simulated history
reload, invalid selections, unauthorized access, interruption and cleanup.
Frontend lint and production build passed. Vite warned about a main chunk
over 500 kB. Edge guest checks with simulated SSE confirmed stop, partial
text retention, regeneration, version navigation and clearing on refresh.

Branch and version selections reset on reload. The recovery did not migrate
historical records. Authenticated browser use, real database reload and live
Gemini generation remain unverified.
