# Phase 11.8.1 | Frontend installer experiment (archived)

**Discontinued in [Phase 11.8](container-finalization-11-8.md).** The workflow, experimental Dockerfile and helpers were removed. The implementation remains in Git history at 972e5e7. No installer migration was approved.

## Evidence collected on Windows

The existing installation on Node 26.13.1 passed 91 tests with zero skips using the locked Playwright libraries and installed Edge. Oxlint and the production Vite build passed. These are baseline results only. The npm v3 frontend lock has 288 registry entries with SHA-512 integrity fields. The only marked dependency install script is Darwin-only fsevents. The verifier accepted matching synthetic archives and rejected a one-byte modification. Bash syntax, Dockerfile parsing, YAML parsing and actionlint 1.7.12 passed.

Both upstream signed manifests were verified locally using gpgv. The historical verification script pinned the keys, manifests and archives. These checks did not verify the downloaded Linux executables.

| Artifact | Signature fingerprint | Archive SHA-256 |
|---|---|---|
| [Node 24.24.0 x64 musl](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt.asc) | 5BE8A3F6C8A5C01D106C0AD820B1A390B168D356 | 7b35d1d9da56face34504facaebbcdc8118cfcd691d20ae7cf23eeffac6fa595 |
| [Bun 1.5.0 x64 musl](https://github.com/oven-sh/bun/releases/tag/bun-v1.5.0) | F3DCC08A8572C0749B3E18888EAB4D40A7B22B59 | f8fbc2b0bdb495733e70306a627e4ea86d82ae6d4193b7f0a1c941a7c33f7d71 |

## Decision

The proposed trials would have compared npm and Bun installations on musl, checked archive contents, run browser tests and compared two clean builds. No successful paired qualification reports were available in the reviewed artifacts. The [documented in-memory migration](https://bun.com/docs/pm/cli/install) and valid signatures alone cannot establish equivalent dependency resolution or coverage of embedded libraries.

Maintaining a second installer, its signing keys and separate verification workflow adds work without resolving Debian runtime or native canvas findings. Keep npm ci and the existing lockfiles. No replacement installer experiment is planned.
