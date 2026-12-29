# Nexora AI security review · Phase 8.1

27 December 2026 · Local Phase 7.2.1 workspace including pending changes

## Scope and evidence

This review used the [OWASP Application Security Verification Standard](https://asvs.owasp.org/) as a framework for authentication, sessions, authorization, validation, browser controls, file handling, configuration and logging. Evidence comes from source review, local Node and Edge suites, synthetic account and document fixtures, mock provider calls, package audits and a limited credential scan. It is neither ASVS certification nor an assessment of deployed infrastructure. No production probing, live provider generation, Atlas benchmark or credential rotation was performed.

The React client calls Express using an in-memory access token. The server authenticates against MongoDB account state, scopes services to the authenticated identity, and mediates document processing and Gemini requests. Public snapshot reads use a separate bearer link. Administrative reports and mutations share server-side administrator middleware. Client routing is only a presentation control.

## Findings and disposition

Severity reflects potential impact under the stated conditions. No critical or high issue was confirmed in this review. No compromise or actual data disclosure was observed.

| Severity | Component and evidence | Potential impact | Remediation and status |
| --- | --- | --- | --- |
| Medium | Production configuration accepted HTTP CLIENT_URL in env.js | The trusted client could be delivered over an unprotected connection if deployed that way | **Confirmed and fixed**. Production startup requires HTTPS for the browser origin. Enforce TLS at the actual edge too. |
| Low | auth.service.js checked JWT expiration when present without requiring the claim | An incorrectly issued, otherwise valid signed credential could lack a time bound. Normal issuance already adds expiration | **Confirmed and fixed**. Require integer exp before database access. Keep HS256, audience, issuer and account checks. |
| Low | app.js specified cache policy by router, leaving gaps such as the profile endpoint | Sensitive responses could be retained by a browser cache | **Confirmed and fixed**. Apply private, no-store by default across the API. Preserve stream no-transform and existing no-store overrides. |
| Low | error.middleware.js forwarded parser messages on 400 responses | Malformed input fragments could be reflected in diagnostics | **Confirmed and fixed**. Return a constant error for entity.parse.failed. Keep other status codes intact. |
| Low | Duplicate registration returns an explicit 409 in auth.service.js | A caller can distinguish an existing email address | **Accepted limitation for this release**. Preserve registration UX and throttling. Product owners should decide whether to adopt an indistinguishable registration response and private verification flow. Login failures remain generic. |
| Informational | Ordinary Markdown links lacked the explicit referrer protection used in previews | External destinations could receive referrer information subject to browser policy | **Confirmed and fixed**. Apply noreferrer and noopener to ordinary links too. Preserve preview restrictions and normal navigation. |
| Informational | Earlier server template contained duplicate GEMINI_API_KEY placeholders | Duplicate settings could confuse operators | **Resolved in Phase 10.2.** The template now has one placeholder. |

## Verified existing protections

### Identity and session lifecycle

- Registration accepts fullName, email and password, creates the user role explicitly and rejects protected fields. Passwords require at least eight characters and at most 72 UTF-8 bytes. bcrypt uses cost 12, comparison and a dummy hash for missing accounts. Access lifetime is capped at 15 minutes and refresh lifetime at 90 days.
- Both host-only HttpOnly cookies use /api/auth, expiry tied to the session, Secure and SameSite=None in production, Lax in development. The client keeps credentials in memory and coalesces refresh requests within one runtime. Cookie operations check the trusted origin when supplied and refresh/logout use CSRF checks. Missing Origin is permitted. CORS allows the configured origin with credentials.
- Refresh uses a random 48-byte token, hashed storage, expiry and revocation checks, conditional rotation and family revocation on replay. A losing concurrent rotation can invalidate the family. Logout revokes the refresh session and clears cookies. An already issued bearer token can remain valid until expiry unless account status or session version changes. Verify multi-tab rotation and failure recovery in staging.

### Route and data boundaries

| Surface | Server control and verification evidence |
| --- | --- |
| Health, registration, login, CSRF bootstrap, refresh, logout, profile | Public health and credential routes are separate from authenticated profile reads. auth.routes and auth.service tests cover origin, cookie handling, CSRF, replay, expired sessions, suspension and protected fields. |
| Conversation lists, history, search, edits, branches, message removal and saved AI turns | Conversation service resolves owned chats with userId and ID. Child history depends on that authorization. Conversation route and service tests cover validation and ownership. |
| Bookmarks and Insights | Bookmark writes verify chat and message membership and lists scope joins. Insights checks ownership before generation and again after provider work. bookmarks and insights fixtures cover foreign records and snapshot selection. |
| Project CRUD, instructions, search, sources, memory and files | Project context uses the owner and project ID. File authorization precedes multipart parsing. Retrieval scopes chunks to owner and project with a 96-candidate cap. Memory requires opt-in, filters excluded and archived chats and rechecks eligibility. See projects, knowledge, projectSearch and projectMemory tests. |
| Guest and authenticated generation, streaming, Insights and Context Lens | Guest input does not authorize persisted resources. Server-selected context uses boolean switches. Metadata records operational details separately from prompt content. AI route, generationMetadata and Gemini suites exercise validation, cancellation and mocked generation. |
| Sharing | Management requires authentication and origin checks. Public reads validate the token hash, expiration and revocation. shares tests cover review, ownership, revocation, limits and expiry. |
| Administration | Overview, analytics, AI usage, directory, status and session actions, monitoring, security events, audit and CSV routes inherit database-backed role enforcement. Admin suites check forged role claims, changed roles, suspension, protected administrators, self-action rejection, field selection and audit rollback. |

Account changes condition updates on the target role and state. Session revocation, version changes and audit writes share a transaction where required. ADMIN_EMAIL is read by the explicit promotion script. Registration and startup do not grant that role. Provision only a verified existing account through the restricted operator command and review its audit record.

Validation combines field allowlists, string and object checks, ID formats, bounded pagination, date windows and escaped literal searches. JSON defaults to 10 KiB with separate 26 KiB instruction and 144 KiB sharing parsers. The new registration test rejects a structured email before registration. These are representative checks. Exhaustive operator, prototype-key and complexity coverage for every endpoint remains **unverified**.

### AI, documents and attachments

Project preferences, evidence and memory are untrusted. The new mocked provider test checks that an instruction-like passage stays in a user evidence part outside the system instruction. This checks message structure only. Models can still follow misleading text or repeat sensitive passages. Keep authorization, tools and data selection outside model control.

Attachment checks include name, MIME, byte limits and format-specific signatures. Project uploads check safe names, extensions, MIME, executable prefixes, size and owner-scoped duplicates. In-memory files avoid user-selected disk paths. A 30-second upload timer and processor cap bound ingestion. The disposable extractor uses an empty environment, restricted reads, 128 MiB V8 old-space and a 20-second watchdog. PDF processing permits native addons. DOCX checks include archive entry counts, inflated size, CRC, required XML, macro markers, DTD/entity rejection and parser depth. Tests cover invalid and oversized files, processing deletion, rollback and unauthorized access. Signature checks do not establish file safety. Confirm OS memory and CPU limits independently.

### Browser, sharing and exports

React text nodes and ReactMarkdown render user and model content. No dangerouslySetInnerHTML usage was found in client/src. Highlighting consumes code strings. Preview images become text and preview links require HTTP(S). Static rendering tests cover inert raw HTML, unsafe protocols and Unicode link text. Normal Markdown can load remote images, which may disclose network metadata. Review the production image policy with product owners.

Shares use 32 random bytes and SHA-256 token storage. Creation rechecks the confirmed preview digest and stores selected snapshot fields. Expiry can be 1, 7 or 30 days or absent. Revoke superseded links and verify replacements before distribution. Public responses use no-store, no-referrer and noindex. Account records, project settings, memory objects, file bytes, source records, bookmark notes and internal metadata are outside the snapshot schema. Visible conversation text may itself contain secrets or copied document excerpts. Review the preview manually. Pattern redaction cannot detect every secret.

PDF, Markdown, plain text and JSON use selected chat history. Saved chats are refetched with identity checks, bounded at 5,000 messages and four million content characters. Filenames are normalized, shortened and checked for reserved names. Export cancellation aborts pending work and the worker has a 60-second timeout. Directory, usage, system, security and audit CSV handlers select report fields, quote cells and guard formula prefixes including leading whitespace. Report limits differ by route. Universal database cancellation after client disconnect remains **unverified**.

### Resource limits and telemetry

The shared API allowance is 100 per 15 minutes. Auth uses 60 and credential requests 10 in that window. Guest and authenticated AI limits are 5 and 20, with Insights using AI limits. Attachment and project upload limits are 12 and 30. Public share reads allow 20 per minute and preview/create 15. Four expensive administrator reports can run concurrently per router. This guard does not cover every CSV handler. Process-local counters reset on restart and multiply across replicas.

Morgan logs method, status and duration. Security, usage and monitoring paths use categorized events, bounded records and report projections. Usage and security reads apply retention cutoffs independently of TTL deletion. Audit writes are transactional. Production suppresses 5xx details. Check external log sinks separately for cookies, authorization headers, connection strings, provider credentials, prompts, responses, document text, instructions, memory and share paths.

## Dependencies and credentials

Registry-backed npm audit --json completed in both server and client. Each returned zero reported advisories across all severity levels on the review date. There were no affected paths to patch. No manifest or lockfile changed. Registry coverage is time-dependent and does not verify package provenance.

Git ignore checks covered server/.env and client/.env.local. The client template and source use VITE_API_URL for a public endpoint. No server key was found in the reviewed client configuration. A local pattern scan covered 282 current source, template and documentation files and added lines in both reachable Git commits. It checked common API key prefixes, private key markers, credential-bearing MongoDB URLs and selected secret assignments. Only server/.env.example matched and those entries were placeholders. The scan excluded ignored secrets, binaries, unreachable history and external artifacts. It cannot rule out arbitrary or encoded secrets.

## Verification and inventory

| Local check | Result |
| --- | --- |
| Server npm test | 153 passed, zero skipped |
| Client node --test --test-concurrency=1 with Playwright and msedge | 90 passed, zero skipped, including browser regressions |
| Frontend npm run lint and production build | Passed, fresh temporary build directory |
| git diff --check | Passed |

The five modified files are server/src/app.js, server/src/config/env.js, server/src/middleware/error.middleware.js, server/src/services/auth.service.js and client/src/components/chat/MessageMarkdown.jsx. The three new files are server/tests/securityBaseline.test.js, client/tests/markdownSecurity.test.js and docs/security/security-audit.md. Existing Phase 7.2.1 samples were left in place. No benchmark was run.

## Production checklist · requires staging verification

1. Set NODE_ENV=production, an exact HTTPS client origin, HTTPS API URL and unique high-entropy signing material. Use a secret manager. Confirm actual TLS, redirects, HSTS, cookie delivery and cross-site browser restrictions.
2. Express leaves proxy trust disabled. Restrict direct access and configure only verified proxy hops if forwarding client IPs. Strip spoofed forwarding headers at ingress. Test rate-limit identity and use shared enforcement for replicas.
3. Verify Helmet CSP, frame restrictions, referrer policy and nosniff on API responses. Configure the separately served HTML at its host. Test CSP in report-only mode with hashes or nonces for inline bootstrap scripts, approved API connections, local fonts, workers, PDF downloads, previews and share pages. Check framing restrictions and avoid broad script exceptions.
4. Disable intermediary caching of sensitive responses, redact share paths and credentials in proxy, CDN, analytics and tracing systems, and verify unbuffered streams and cancellation. Never record request bodies by default.
5. Exercise session races, ownership changes, revocation, administrative rollback and TTL lag on a disposable transaction-capable MongoDB deployment. Check indexes, least privilege and audit retention. Review account-disclosure policy before release.
6. Verify upload and worker isolation, temporary storage, report ceilings, export compatibility and cancellation under staging limits. Repeat dependency and secret checks in CI.

## Responsible reporting

Use a private maintainer security channel or private repository advisory. Include the affected version, component, expected behavior, observed impact and minimal synthetic evidence. Omit credentials, personal data, live share URLs and private content. Coordinate disclosure after remediation. If a real credential is exposed, notify the owner privately for revocation and rotation.
