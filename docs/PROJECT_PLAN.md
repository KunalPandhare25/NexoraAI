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

Database, AI, and deployment integrations are planned and are not enabled in the initial scaffold.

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
