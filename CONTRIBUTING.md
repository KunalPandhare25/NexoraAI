# Contributing to Nexora AI

Follow [local setup](README.md#run-locally) with the verified Node version and a dedicated development database. Read [the architecture](docs/architecture/system-architecture.md) before changing a boundary.

## Where changes belong

| Directory | Responsibility |
| --- | --- |
| client/src | Pages, routed layouts, React contexts, components, styles and HTTP services |
| client/tests and client/src/services | Browser regression tests and unit tests |
| server/src | Express entry points, configuration, routes, middleware, controllers, services and Mongoose models |
| server/tests and server/scripts | Node tests, operator command and isolated performance tooling |
| shared | Cross-package ES modules for validation, history and text handling |
| docs | Contracts, architecture, screenshots, measurements and verification history |

## A focused pull request

1. Describe one reproducible problem or goal. Start from a clean branch and preserve unrelated local work.
2. Follow neighboring JavaScript ES module conventions. Keep UI state in the appropriate component or provider, shared pure rules in shared modules and permissions on the server. Prefer explicit request and response fields.
3. Add a regression test for a bug or an example for a contract change. Keep transactions, ownership checks, CSRF validation and cancellation behavior intact. Use synthetic fixtures and mocked provider errors.
4. Run [the relevant suites](docs/testing/README.md), client lint and build for UI changes, and git diff --check. Report failures and browser skips. Review both themes, keyboard navigation and narrow layouts when changing the UI.
5. Update the [HTTP reference](docs/api/README.md) and OpenAPI inventory together when routes change. Explain schema, index, retention and configuration impacts. Record measurements with methodology and limitations. Use synthetic screenshots only.
6. Summarize scope, test commands, results, known risks and rollback considerations in the pull request. Include lockfile changes only for intentional dependency changes.

Never commit local environment files, secret values, production data or raw share URLs. Keep VITE_ variables public-safe. Obtain explicit approval before using paid APIs or mutating an integration environment. Follow [private reporting guidance](SECURITY.md) for security issues.
