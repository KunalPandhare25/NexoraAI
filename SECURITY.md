# Security policy

## Report privately

Use GitHub's private vulnerability reporting option if it is enabled on the repository. Otherwise request a private contact channel from the maintainer without posting technical details publicly. No dedicated security address or response deadline is advertised.

Include the revision, affected component, expected and observed behavior, potential impact and minimal synthetic evidence. Redact tokens, connection strings, account identifiers, prompts, uploaded content and share links. Do not access another person's records, probe live infrastructure or consume provider quota to demonstrate a problem. Coordinate disclosure after remediation. If a credential was exposed, contact its owner privately for revocation and rotation.

## Support scope

Nexora AI is unreleased. The current development tree is the review target. There is no supported production release series or commitment to backport fixes to earlier snapshots.

## Controls and boundaries

- Registration permits regular accounts only. Passwords use bcrypt. The server verifies short-lived HS256 access JWTs with expiry, issuer and audience. Current database status, role and session version govern access even after a role change.
- Access tokens live in memory. The API rotates hashed refresh credentials and revokes families on replay. Refresh and logout use CSRF checks. Administrative account changes require an active session's CSRF value. Logout clears session cookies. A previously issued bearer token may survive until expiry unless account state or session version invalidates it.
- Exact-origin credentialed CORS, trusted-origin checks, Helmet, no-store responses, request limits and route-specific throttles complement service-level ownership checks. Public registration and server startup never promote ADMIN_EMAIL. Administrator changes commit with audit records.
- Uploads use size, path, MIME and format checks. Project extraction runs in a bounded child. Files and memory are untrusted evidence. Selected data may reach Gemini. Never put secrets in prompts or sample files.
- Read-only shares use hashed random tokens, preview confirmation, expiration options and revocation. Anyone with a valid link can read the snapshot. Chat text can repeat private facts. Review it manually. Avoid logging paths containing tokens.

## Evidence and limits

[Phase 8.1 audit](docs/security/security-audit.md) · [Phase 8.2 integration](docs/testing/integration-report.md) · [Deployment planning](docs/deployment/aws-plan.md)

Duplicate registration can reveal that an email exists. Multiple tabs can race refresh rotation. Rate counters are process-local. Neither redaction patterns nor prompt instructions guarantee confidentiality. File signatures alone cannot establish safety.

Local verification covered account isolation, revocation, secure cookie attributes under production configuration and origin rejection. Deployed HTTPS, proxy identity handling, log retention, CDN caching, hosted headers and Atlas access controls require separate review.
