# Changelog

## Unreleased

The first production release is planned. No release date, deployment or version tag is implied.

- Phase 9.1 prepares the repository overview, technical references, contributor guidance, screenshot navigation and a preliminary deployment plan. Application behavior is unchanged.

## Development milestones

These are development checkpoints. Earlier working notes used a separate phase numbering scheme for chat recovery and attachments.

| Milestone | Outcome |
| --- | --- |
| Foundation and identity | Separate React/Vite and Express packages, MongoDB persistence, registration, sign-in and rotating sessions |
| Conversation workspace | Guest and saved chat, streaming, stopping, branch edits, response versions, search, bookmarks, attachment analysis, export and read-only snapshots |
| Projects and context | Project organization, file processing, lexical retrieval, optional memory, Insights and Context Lens |
| Interface and administration | Responsive themes and typography, project navigation, six [administration modules](docs/admin/README.md) and audited account actions |
| Phase 7.1 | [Frontend work](docs/performance/frontend.md) reduced route JavaScript and long-history interaction costs. Cold guest loading regressed. |
| Phases 7.2 and 7.2.1 | [Backend work](docs/performance/backend.md) reduced simulated operations and corrected benchmark inconsistencies. The 25-client throughput question remains open. |
| Phase 8.1 | [Security review](docs/security/security-audit.md) tightened client-origin configuration, token expiry validation, cache defaults, parser diagnostics and link handling. |
| Phase 8.2 | [Local verification](docs/testing/integration-report.md) exercised MongoDB, Gemini and browser workflows. Corrected failed chat retry selection and added four failure scenarios. |

See [the original plan](docs/PROJECT_PLAN.md) for historical scope and [AWS planning](docs/deployment/aws-plan.md) for remaining infrastructure work.
