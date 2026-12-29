# Phase 11.8.1 | Frontend installer experiment

**Unqualified candidate. Public production remains on hold.** No image or release identity has changed. Never publish an experimental image. No gate exceptions.

## Evidence collected on Windows

The existing installation on Node 26.13.1 passed 91 tests with zero skips using the locked Playwright libraries and installed Edge. Oxlint and the production Vite build passed. These are baseline results only. The npm v3 frontend lock has 288 registry entries with SHA-512 integrity fields. The only marked dependency install script is Darwin-only fsevents. The verifier accepted matching synthetic archives and rejected a one-byte modification. Bash syntax, Dockerfile parsing, YAML parsing and actionlint 1.7.12 passed.

Both upstream signed manifests were verified locally using gpgv. Each key file, signed manifest and archive digest is pinned in [tools.sh](../../.github/bun-poc/tools.sh). Archive downloads and payload checks run on hosted Linux only.

| Artifact | Signature fingerprint | Archive SHA-256 |
|---|---|---|
| [Node 24.24.0 x64 musl](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt.asc) | 5BE8A3F6C8A5C01D106C0AD820B1A390B168D356 | 7b35d1d9da56face34504facaebbcdc8118cfcd691d20ae7cf23eeffac6fa595 |
| [Bun 1.5.0 x64 musl](https://github.com/oven-sh/bun/releases/tag/bun-v1.5.0) | F3DCC08A8572C0749B3E18888EAB4D40A7B22B59 | f8fbc2b0bdb495733e70306a627e4ea86d82ae6d4193b7f0a1c941a7c33f7d71 |

Initial trust comes from [Node release keys](https://github.com/nodejs/release-keys/tree/aa9c60e03ede6da1e133786ee621a6083b3a5e71) and the [Robobun release account](https://github.com/robobun.gpg). Verify rotations separately. No automatic key refresh. The [Bun installer documentation](https://bun.com/docs/pm/cli/install) describes in-memory migration. Its behavior on this lock still needs to pass the controls.

## Hosted procedure

1. Review the experimental Dockerfile, four helper files, workflow and this note. When authorized, publish those seven files on ci/docker-build. Open a pull request with main as the base and ci/docker-build as the head, or push the reviewed commit to the head of the existing open PR. Opening, reopening or updating a PR targeting main triggers **Experimental frontend installer**. Check both trials and the comparison in the PR checks. For manual dispatch, the workflow must also exist on the default branch. Then select the reviewed ref in Actions and dispatch once. No registry credentials, cloud access, provider keys or image publishing are needed.
2. Two independent ubuntu-24.04 jobs on the same SHA start with empty job-local directories and fresh BuildKit builders. No cache is shared across jobs. Within a job the three targets reuse verified layers. Run all jobs again together if the run needs repeating.
3. Require CPU, ELF, checksum, signature and version checks. The Alpine 3.25.1 index is pinned. Signed APK updates float above the BusyBox security floor. Tool versions, resolved packages and output hashes must agree across runs. Matching runs establish repeatability for the observed inputs only. They do not establish byte-identical OCI attestations or future APK availability.
4. Require the intentionally inconsistent manifest to fail frozen installation. The real lock and manifest must stay byte-identical. Only Bun installs candidate dependencies, with lifecycle scripts disabled. Node executes lint, Vite and tests. A disposable npm control uses the pinned Node Alpine image on the same architecture with scripts disabled. Host npm supplies only the separately locked Playwright harness. Chromium is installed in a disposable test container before disconnecting external networking. This harness does not enter any candidate image.
5. Check reference.json, candidate.json and delta.json. Compare installed paths, versions, registry URLs, archive SHA-512 and unpacked file hashes. Only reference-only x64 GNU bindings for Oxlint, Rolldown or Lightning CSS are permitted on musl. Require all three musl variants, no extra packages, no npm, promzard or npm tar, and identical file and link manifests before and after the production build. Registry checks attest the locked origins and payloads, not every outbound connection.
6. Require all browser files, no skips or failures, lint success, nonempty production output and identical reproducible.sha256 manifests. Download both evidence artifacts within seven days. Inspect build provenance, Trivy JSON, CycloneDX, supplemental tool inventories, JUnit and dependency evidence. Missing or partial evidence is a failure. The first failed check stops subsequent stages. Previously completed reports remain diagnostic only.

## Security boundary and fallback

Scan tools, dependencies and builder separately, retaining every severity. Any High or Critical, incomplete inventory, security failure, compatibility failure or inconsistent result blocks the experiment. The installer SBOM uses the npm Bun advisory identity alongside the executable hash. The archive is from GitHub. The additional Node generic identity records the binary. Neither scan proves coverage of every statically linked component. Review [Bun advisories](https://github.com/oven-sh/bun/security/advisories), [Node security releases](https://nodejs.org/en/blog/vulnerability), embedded dependency evidence and installer provenance independently. Missing coverage remains an open review item. Hosted reports have not yet been generated.

The unchanged eight-target workflow remains authoritative. Baseline 52589978658-1 has 117 blocking occurrences. A future approved replacement of only frontend-build with a zero-blocker candidate could remove 23 npm High and 12 Debian occurrences, leaving 82 under identical other inputs. Running this experiment removes zero from that gate.

If Bun fails qualification, stop. Keep the npm baseline and both rollback paths. In a separate reviewed proposal, verify a supported standalone [pnpm](https://pnpm.io/installation) release, [import](https://pnpm.io/cli/import) the frontend lock in an isolated workspace, review every resolution, peer, integrity and layout change, and decide ownership of the new lock before adoption. Require frozen installs, explicit script permissions, identical registry controls, native checks, browser, lint, production build, full scans and two-run comparison. Never fall back to unlocked installation or patch package-manager internals.
