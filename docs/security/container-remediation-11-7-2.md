# Phase 11.7.2 container candidate

30 December 2026 | linux/amd64 | **Public production HOLD**

Baseline GitHub verification 52527888599-1 had 2 Critical and 124 High occurrences. No risk has been accepted. The candidate has passed static checks only.

## Candidate corrections awaiting hosted verification

In server/Dockerfile.alpine, use signed packages from the configured Alpine 3.25 repositories with apk add --no-cache. Require busybox, busybox-binsh and ssl_client each at least 1.38.0-r13 before npm ci and separately before populating the library root. Production inherits dependencies. The scratch stage still receives only the selected runtime files. No BusyBox package is requested inside /runtime.

The baseline has r9. [Alpine 3.25 main](https://secdb.alpinelinux.org/v3.25/main.json) records the following fixes. The x86_64 repository lists r13 for [busybox](https://pkgs.alpinelinux.org/package/v3.25/main/x86_64/busybox), [busybox-binsh](https://pkgs.alpinelinux.org/package/v3.25/main/x86_64/busybox-binsh) and [ssl_client](https://pkgs.alpinelinux.org/package/v3.25/main/x86_64/ssl_client). The minimum permits newer signed revisions. Capture actual resolved versions in CI.

| Advisory | Baseline severity | First fixed revision |
|---|---|---|
| CVE-2026-38753 | Medium | r10 |
| CVE-2025-60876 | Low | r11 |
| CVE-2026-124747 | High | r12 |
| CVE-2026-38755 | Medium | r13 |

Holding all other inputs constant, expect alpine-dependencies and alpine-production to fall from 26 High each to 23 and alpine-libraries from 3 to 0. This removes nine repeated High occurrences of one CVE. Projected total is 2 Critical and 115 High across five failing targets. Recount with the hosted database.

## Base and rollback integrity

Docker Hub returned the existing index digests for [Alpine 3.25](https://hub.docker.com/v2/repositories/library/alpine/tags/3.25) and [3.25.1](https://hub.docker.com/v2/repositories/library/alpine/tags/3.25.1) (deacde40308b), [Node 24 Alpine](https://hub.docker.com/v2/repositories/library/node/tags/24-alpine) and [24-alpine3.25](https://hub.docker.com/v2/repositories/library/node/tags/24-alpine3.25) (deb5d6677935), and [24-bookworm-slim](https://hub.docker.com/v2/repositories/library/node/tags/24-bookworm-slim) (57701ab7c5e9). No digest rotation. Preserve both [rollback options](container-release-review.md#fresh-evidence-and-rollback) and all approved release identities. Candidate tags are verification-only.

## Open blockers

- [Node 24.24.0](https://github.com/nodejs/node/tree/v24.24.0/deps/npm) and [26.15.1](https://github.com/nodejs/node/tree/v26.15.1/deps/npm) both carry npm 11.21.3, tar 7.5.22 and promzard 3.0.1 per their bundled package manifests. [npm 12.2.3](https://registry.npmjs.org/npm/12.2.3) still declares tar ^7.5.22. The [previous archive review](container-release-review.md#build-stage-assessment) found promzard 4.0.0 there, still affected per [CERT/CC](https://www.kb.cert.org/vuls/id/685399). Standalone tar 8.2.3 does not repair npm. Await a supported corrected bundle. No npm internals or lockfiles changed.
- Registry latest for [canvas](https://registry.npmjs.org/@napi-rs%2fcanvas/latest), [GNU](https://registry.npmjs.org/@napi-rs%2fcanvas-linux-x64-gnu/latest) and [musl](https://registry.npmjs.org/@napi-rs%2fcanvas-linux-x64-musl/latest) remains 1.2.1. Inventoried serde_json 1.0.154 remains below [0659](https://rustsec.org/advisories/RUSTSEC-2026-0659.html) at 1.0.156 and [0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html) and [0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) at 1.0.157. Require corrected native builds or verifiable upstream feature and reachability evidence. Keep all three Scout items open.
- Debian builder findings and copied runtime libc6 remain. Retain the [previous glibc and Scout assessment](container-release-review.md), including findings Trivy rates lower.
- Both affected Debian builder inventories contain zlib1g 1:1.2.13.dfsg-1+deb12u1 and no MiniZip package. The [matching amd64 archive](https://security.debian.org/debian-security/pool/updates/main/z/zlib/zlib1g_1.2.13.dfsg-1+deb12u1_amd64.deb) SHA256 ad9f1ea0537a32c9eaecc619563a9db596a5dee33afce8393b1083f22d301e1d contains only libz.so.1.2.13 and documentation as regular files. No zipOpenNewFileInZip symbol string was present. [Debian](https://security-tracker.debian.org/tracker/CVE-2023-45853) confirms contrib/minizip is not built. This supports a source-to-binary mismatch for CVE-2023-45853. The reports do not allow byte comparison with hosted files or exclude unrelated embedded copies. Keep both Critical matches visible and blocking.

## Verification handoff

Static checks parsed three Dockerfiles, five Compose YAML files and the workflow YAML, checked shell syntax and reproduced all eight baseline counts using the unchanged gate reader. Full Compose resolution, BuildKit execution and new scans require hosted verification.

Use the existing Docker verification workflow on the candidate revision when authorized. Inspect all eight image IDs, provenance, CycloneDX inventories and Trivy reports. Confirm all three APKs meet the floor in all three intermediate targets and remain absent from scratch. Check that the scratch APK inventory remains complete. Require both smoke suites, including native canvas and PDF checks, and compare unfiltered Scout against the same artifacts. Retain the any-High-or-Critical failure rule and the separate [release gates](../testing/docker-ci.md). No promotion or rollback identity replacement.
