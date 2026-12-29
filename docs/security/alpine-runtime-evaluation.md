# Phase 9.4.1 — Alpine backend evaluation

29 December 2026 (IST) · Local Docker Desktop, Linux amd64 · **Production NO-GO**

The experimental image passed functional checks and eliminated the Debian glibc dependency. It has zero Scout findings with an assigned severity. Three unclassified Rust advisories still need a reachability decision, and the Node builder has 23 High findings. Keep the current private staging configuration and keep public deployment blocked. No security exceptions were applied.

## Images and evidence

The only implementation change is [server/Dockerfile.alpine](../../server/Dockerfile.alpine). Existing Dockerfiles, Compose files, images and application sources remain in place. No AWS changes, Atlas access, live Gemini calls, pushes or deployments were made.

Docker Scout CLI 1.28.0, unfiltered `docker scout cves local://<tag>`. Counts are per image. Build stages share dependencies and must not be summed. Package counts include embedded inventories.

| Local image | Image ID prefix | Packages | Critical | High | Medium | Low | Unspecified |
|---|---|---:|---:|---:|---:|---:|---:|
| nx921verify-backend:latest | 4e56e0054b33 | 327 | 0 | 3 | 3 | 13 | 3 |
| **nx941eval-325:musl** | **b1b091de0e6f** | **322** | **0** | **0** | **0** | **0** | **3** |
| nx941eval-builder:musl (dependencies) | 3c0d4feae02c | 481 | 0 | 23 | 6 | 0 | 3 |
| nx941eval-prod:musl (production pruning stage) | 77206f7572a6 | 480 | 0 | 23 | 6 | 0 | 3 |
| nx941eval-libs325:musl (libraries) | ddc5eb63d9dc | 23 | 0 | 0 | 0 | 0 | 0 |
| nx941eval-backend:musl (3.24, both canvas variants) | ff44ff49f0e1 | 323 | 0 | 1 | 0 | 0 | 3 |
| nx941eval-final:musl (superseded 3.24, musl only) | ca7e6230315f | 322 | 0 | 1 | 0 | 0 | 3 |
| nx941eval-libs:musl (superseded 3.24 libraries) | 7e0c505c8091 | 23 | 1 | 12 | 4 | 0 | 3 |

Final image ID `sha256:b1b091de0e6fe012e6852d8f0305d676e77e7cb8a42625649aa0ba12582ab70c`. Baseline ID rechecked as `sha256:4e56e0054b33d7128c35bc6086aff8436094de7bad5668652e1eac2f1f4a0568`. The supplied Debian 13 Slim comparison (4 Critical, 25 High) was not independently rebuilt.

## Runtime design and provenance

Resolved official image indexes with `docker buildx imagetools inspect` and built by digest. The Dockerfile pins both complete index digests. The corresponding amd64 manifests were:

- `node:24-alpine` — `sha256:315dfd2667ee8871f17e3ff68ceb3712a85c42f50356853103d1d341e7b5fb70`
- `alpine:3.25.1` — `sha256:4982316723c1242097cdb63f1362899011d8f95168da8a619a774453b7d9e1c1`

[Node 24 is LTS](https://nodejs.org/en/about/previous-releases) and [Alpine 3.25 is maintained](https://alpinelinux.org/releases/). The [Node Docker maintainers](https://github.com/nodejs/docker-node#supported-architectures) classify amd64 musl as experimental. Only amd64 was evaluated. Both backends ran Node 24.24.0.

The builder runs npm ci with the production lockfile and optional packages. A separate stage removes the unused x64 GNU canvas package. The scratch image receives Node, application files, production modules and an APK-created root with its package database. APK resolution uses the signed branch repository at build time. Base pins alone do not freeze future package versions. Recheck the inventory and scan each rebuild.

SPDX comparison showed the baseline's Debian base-files, certificate package, glibc/libc6, GCC 12 runtime libraries, media-types, netbase, tzdata and GNU canvas variant absent from the candidate. Installed APKs were musl 1.2.6-r7, libgcc and libstdc++ 15.2.0-r9, and ca-certificates-bundle 20261020-r0. Scout also lists source packages. No compiler is required. Only node was in /usr/local/bin. No /bin/sh or top-level npm, yarn, tar, promzard, nodemon or mingo was present. The loader was /lib/ld-musl-x86_64.so.1. Canvas 1.2.1 loaded the musl addon and rendered PNG during the non-root build check.

## Advisory review

- Debian's tracker marks 2.36-9+deb12u15 vulnerable for all 18 reported glibc entries including CVE-2026-146837, CVE-2026-146838 and CVE-2026-84243. It also marks gcc-12 12.2.0-14+deb12u1 vulnerable for CVE-2022-27943. Links appear below. The candidate avoids these packages. The staging image remains affected.
- The first library stage used alpine:3.24 at `sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf`. [Alpine 3.24 secdb](https://secdb.alpinelinux.org/v3.24/main.json) records CVE-2026-107891 fixed in musl 1.2.6-r3, the installed version. Scout required r6. That High remains recorded. Moving to the Node builder's Alpine 3.25.1 branch installed r7, above the [3.25 branch fix](https://secdb.alpinelinux.org/v3.25/main.json) of r6. The new scan also cleared the earlier library stage's zlib, OpenSSL and BusyBox findings.
- Scout with `--locations` identified the musl canvas package's sbom.cdx.json as evidence for serde_json 1.0.154. [RUSTSEC-2026-0659](https://rustsec.org/advisories/RUSTSEC-2026-0659.html) concerns invalid UTF-8 in boolean key errors, fixed in 1.0.156. [0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html) covers stack overflow parsing Value and [0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) covers skipped RawValue validation. Both require 1.0.157. The inventory does not establish whether untrusted documents reach these code paths. Retain the SBOM and all three findings.
- The npm registry bulk advisory endpoint returned 29 advisories for the five public tooling versions. OSV aliases matched the Scout CVEs. Tar accounts for 22 High and one Medium, promzard one High with no Scout fix, glob and minimatch two Medium each, and postcss-selector-parser one Medium. These tools run in a build environment that handles downloaded packages. Their absence from the runtime does not eliminate supply-chain risk.

## Compatibility and resource measurements

| Measurement | Existing | Alpine 3.25.1 |
|---|---:|---:|
| Docker inspect size in bytes | 420,542,494 | 355,574,588 |
| Scout size | 101 MB | 83 MB |
| Start to first successful health probe | 5.82 s | 5.52 s |
| Before smoke, CPU / memory | 0.80% / 51.71 MiB | 1.08% / 45.19 MiB |
| After smoke, CPU / memory | 1.02% / 62.23 MiB | 1.23% / 55.62 MiB |
| Startup restarts | 0 | 0 |
| Seven formats and browser smoke | Pass | Pass |

Docker inspect size fell 15.4%. Single docker stats snapshots on a shared 7.614 GiB Docker VM showed lower memory and slightly higher CPU. They cannot establish sustained throughput or peak usage. Health timing includes the probe interval. The superseded trimmed 3.24 image measured 355,574,507 bytes, 5.45 s, 0.91% / 46.13 MiB before and 1.46% / 56.11 MiB after smoke.

### Verification log

- Full backend suite passed 153/153 on Windows Node 26.13.1 and again on each trimmed image under Node 24 with networking off, read-only tests and the test-only mingo dependency mounted. No skips. Includes authentication, administration, monitoring and document workers.
- Client serial Node tests with Playwright and Edge passed 91/91, no skips. Client npm run lint exited 0. Vite production build succeeded in an isolated copy. Early temporary runs had missing fixture settings, a worker permission failure with linked dependencies, missing shared files and Playwright, and a browser timeout. Clean reruns with local fixture settings, copied server dependencies, restored shared modules and a dedicated Playwright installation passed. Lint was repeated in the real client directory to exclude linked vendor files.
- Used a separate nx941eval Compose project with the existing test overlay, a temporary image override and nx921verify-frontend:latest. Port 8080 was occupied. The temporary smoke copy used loopback 19441 and the matching client origin. MongoDB 8.0.17 ran as a disposable single-member replica set on tmpfs, and the existing mock intercepted Gemini on the internal backend network. Integration used development mode as required by the mock. No production external connections were tested.
- Existing and final images passed TXT, Markdown, JSON, CSV, SQL, DOCX and PDF extraction, including the PDF text and no-OCR assertions. Browser smoke passed routing, health, guest SSE, cancellation, authentication, refresh, project documents, authenticated streaming, regeneration, sharing, PDF export, knowledge, memory, admin authorization, analytics, monitoring and logout.
- Inspected UID/GID 65532, read-only root, init, all capabilities dropped, CapEff zero, NoNewPrivs 1 and /tmp tmpfs with noexec, nosuid and nodev. The image includes the same HEAD /health check as Compose. Disconnecting only the fixture from the Compose network changed health from 200 connected to 503 disconnected. Reconnecting with its fixture alias restored 200 connected with the same start time and zero restarts. SIGTERM produced the graceful shutdown log, exit 0 and no OOM kill. Both trimmed candidates passed. Temporary services and networks were removed.

## Rebuild and release decision

From the repository root on a local amd64 Docker engine, use fresh tags for subsequent builds. The following names identify this run.

```sh
docker build -f server/Dockerfile.alpine -t nx941eval-325:musl .
docker build -f server/Dockerfile.alpine --target dependencies -t nx941eval-builder:musl .
docker build -f server/Dockerfile.alpine --target production -t nx941eval-prod:musl .
docker build -f server/Dockerfile.alpine --target libraries -t nx941eval-libs325:musl .
for tag in nx921verify-backend:latest nx941eval-325:musl nx941eval-builder:musl nx941eval-prod:musl nx941eval-libs325:musl
do
  docker scout cves --locations "local://$tag"
done
```

Before promotion, obtain a canvas build with updated Rust dependencies or document reachability and explicit risk acceptance. Refresh the build toolchain and rescan every stage. Review experimental musl support, license notices and missing OS timezone data, then repeat verification under representative load and production-mode configuration with isolated substitutes. No change to the deployment default is recommended yet.

## Finding register

Repeated sets are listed once. The final 3.25 runtime has exactly the three Rust entries shown for the 3.24 trial. Both Node build stages share the builder rows. The Alpine fix column refers to 3.24 for the superseded images. A dash indicates no applicable branch value.

| Image | Package | Severity | Advisory | Scout fix | Alpine fix |
|---|---|---|---|---|---|
| nx921verify-backend | glibc 2.36-9+deb12u15 | HIGH | [CVE-2026-146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | HIGH | [CVE-2026-84243](https://security-tracker.debian.org/tracker/CVE-2026-84243) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | HIGH | [CVE-2026-146837](https://security-tracker.debian.org/tracker/CVE-2026-146837) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | MEDIUM | [CVE-2026-86805](https://security-tracker.debian.org/tracker/CVE-2026-86805) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | MEDIUM | [CVE-2026-124024](https://security-tracker.debian.org/tracker/CVE-2026-124024) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | MEDIUM | [CVE-2026-121757](https://security-tracker.debian.org/tracker/CVE-2026-121757) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2026-97399](https://security-tracker.debian.org/tracker/CVE-2026-97399) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2026-145112](https://security-tracker.debian.org/tracker/CVE-2026-145112) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2026-100290](https://security-tracker.debian.org/tracker/CVE-2026-100290) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2026-95818](https://security-tracker.debian.org/tracker/CVE-2026-95818) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2026-148716](https://security-tracker.debian.org/tracker/CVE-2026-148716) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2019-9192](https://security-tracker.debian.org/tracker/CVE-2019-9192) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2019-1010025](https://security-tracker.debian.org/tracker/CVE-2019-1010025) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2019-1010024](https://security-tracker.debian.org/tracker/CVE-2019-1010024) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2019-1010023](https://security-tracker.debian.org/tracker/CVE-2019-1010023) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2019-1010022](https://security-tracker.debian.org/tracker/CVE-2019-1010022) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2018-20796](https://security-tracker.debian.org/tracker/CVE-2018-20796) | not fixed | — |
| nx921verify-backend | glibc 2.36-9+deb12u15 | LOW | [CVE-2010-4756](https://security-tracker.debian.org/tracker/CVE-2010-4756) | not fixed | — |
| nx921verify-backend | gcc-12 12.2.0-14+deb12u1 | LOW | [CVE-2022-27943](https://security-tracker.debian.org/tracker/CVE-2022-27943) | not fixed | — |
| nx921verify-backend | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0659](https://rustsec.org/advisories/RUSTSEC-2026-0659.html) | 1.0.156 | — |
| nx921verify-backend | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html) | 1.0.157 | — |
| nx921verify-backend | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) | 1.0.157 | — |
| nx941eval-final | musl 1.2.6-r3 | HIGH | [CVE-2026-107891](https://scout.docker.com/v/CVE-2026-107891) | 1.2.6-r6 | 1.2.6-r3 |
| nx941eval-final | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0659](https://rustsec.org/advisories/RUSTSEC-2026-0659.html) | 1.0.156 | — |
| nx941eval-final | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html) | 1.0.157 | — |
| nx941eval-final | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) | 1.0.157 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140250](https://github.com/advisories/GHSA-3wwj-8j6r-q339) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140249](https://github.com/advisories/GHSA-4pf9-5fpx-xmr6) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140248](https://github.com/advisories/GHSA-6wwr-g865-f46r) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140247](https://github.com/advisories/GHSA-gvrf-jx37-rjv5) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140246](https://github.com/advisories/GHSA-hqgx-p3r3-2cfg) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140245](https://github.com/advisories/GHSA-jmj2-9c5q-vw73) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140244](https://github.com/advisories/GHSA-mhqm-9wj8-w7r4) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140239](https://github.com/advisories/GHSA-ffhw-4r4q-5cwv) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140238](https://github.com/advisories/GHSA-mpg7-vg3p-wc3m) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140236](https://github.com/advisories/GHSA-qv2w-fc3h-pm27) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140235](https://github.com/advisories/GHSA-rgjp-p5j7-w36x) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140252](https://github.com/advisories/GHSA-25mm-r35j-6hgm) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140251](https://github.com/advisories/GHSA-98v3-7xjr-fg83) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140242](https://github.com/advisories/GHSA-ph3c-p786-j4rp) | 7.5.24 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140241](https://github.com/advisories/GHSA-72fp-85cc-g945) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140240](https://github.com/advisories/GHSA-7c32-79xj-j3jp) | 8.0.2 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140234](https://github.com/advisories/GHSA-wpwg-r92p-fjjh) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140231](https://github.com/advisories/GHSA-9hmx-4f52-v64x) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140230](https://github.com/advisories/GHSA-xm6h-2993-3ch9) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140229](https://github.com/advisories/GHSA-9239-v992-p74f) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140119](https://github.com/advisories/GHSA-5qxq-cgm8-6j7r) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | HIGH | [CVE-2026-140118](https://github.com/advisories/GHSA-343g-5v7x-x325) | 8.0.0 | — |
| nx941eval-builder | tar 7.5.22 | MEDIUM | [CVE-2026-140237](https://github.com/advisories/GHSA-p96f-8xj2-g85p) | 8.0.0 | — |
| nx941eval-builder | promzard 3.0.1 | HIGH | [CVE-2026-127109](https://github.com/advisories/GHSA-fc4x-77cm-c82f) | not fixed | — |
| nx941eval-builder | glob 13.0.6 | MEDIUM | [CVE-2026-137196](https://github.com/advisories/GHSA-qxr8-q827-836c) | 14.0.6 | — |
| nx941eval-builder | glob 13.0.6 | MEDIUM | [CVE-2026-118773](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | 14.0.2 | — |
| nx941eval-builder | minimatch 10.2.5 | MEDIUM | [CVE-2026-118764](https://github.com/advisories/GHSA-g3hv-75wg-m249) | 11.0.1 | — |
| nx941eval-builder | minimatch 10.2.5 | MEDIUM | [CVE-2026-140006](https://github.com/advisories/GHSA-c859-jr93-m5j4) | 11.0.8 | — |
| nx941eval-builder | postcss-selector-parser 7.1.6 | MEDIUM | [CVE-2026-144684](https://github.com/advisories/GHSA-67xj-gfww-g738) | 7.1.8 | — |
| nx941eval-builder | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0659](https://rustsec.org/advisories/RUSTSEC-2026-0659.html) | 1.0.156 | — |
| nx941eval-builder | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html) | 1.0.157 | — |
| nx941eval-builder | serde_json 1.0.154 | UNSPECIFIED | [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) | 1.0.157 | — |
| nx941eval-libs | zlib 1.3.2-r1 | CRITICAL | [CVE-2026-4738](https://scout.docker.com/v/CVE-2026-4738) | 1.4-r0 | 1.4-r0 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-95691](https://scout.docker.com/v/CVE-2026-95691) | 3.5.9-r1 | 3.5.9-r1 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-107493](https://scout.docker.com/v/CVE-2026-107493) | 3.5.9-r2 | 3.5.9-r2 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-95692](https://scout.docker.com/v/CVE-2026-95692) | 3.5.9-r1 | 3.5.9-r1 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-88823](https://scout.docker.com/v/CVE-2026-88823) | 3.5.9-r1 | 3.5.9-r1 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-84786](https://scout.docker.com/v/CVE-2026-84786) | 3.5.10-r0 | 3.5.10-r0 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-124709](https://scout.docker.com/v/CVE-2026-124709) | 3.5.9-r2 | 3.5.9-r2 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-121482](https://scout.docker.com/v/CVE-2026-121482) | 3.5.10-r0 | 3.5.10-r0 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-107496](https://scout.docker.com/v/CVE-2026-107496) | 3.5.9-r1 | 3.5.9-r1 |
| nx941eval-libs | openssl 3.5.9-r0 | HIGH | [CVE-2026-107494](https://scout.docker.com/v/CVE-2026-107494) | 3.5.10-r0 | 3.5.10-r0 |
| nx941eval-libs | openssl 3.5.9-r0 | MEDIUM | [CVE-2026-88822](https://scout.docker.com/v/CVE-2026-88822) | 3.5.9-r1 | 3.5.9-r1 |
| nx941eval-libs | openssl 3.5.9-r0 | MEDIUM | [CVE-2026-84785](https://scout.docker.com/v/CVE-2026-84785) | 3.5.10-r0 | 3.5.10-r0 |
| nx941eval-libs | openssl 3.5.9-r0 | MEDIUM | [CVE-2026-120666](https://scout.docker.com/v/CVE-2026-120666) | 3.5.10-r0 | 3.5.10-r0 |
| nx941eval-libs | busybox 1.37.0-r31 | HIGH | [CVE-2026-140044](https://scout.docker.com/v/CVE-2026-140044) | 1.38.0-r9 | 1.37.0-r32 |
| nx941eval-libs | busybox 1.37.0-r31 | HIGH | [CVE-2026-124747](https://scout.docker.com/v/CVE-2026-124747) | 1.38.0-r12 | 1.37.0-r35 |
| nx941eval-libs | busybox 1.37.0-r31 | MEDIUM | [CVE-2025-60876](https://scout.docker.com/v/CVE-2025-60876) | 1.38.0-r11 | 1.37.0-r35 |
| nx941eval-libs | busybox 1.37.0-r31 | UNSPECIFIED | [CVE-2026-38755](https://scout.docker.com/v/CVE-2026-38755) | 1.38.0-r13 | 1.37.0-r35 |
| nx941eval-libs | busybox 1.37.0-r31 | UNSPECIFIED | [CVE-2026-38754](https://scout.docker.com/v/CVE-2026-38754) | 1.38.0-r2 | 1.37.0-r33 |
| nx941eval-libs | busybox 1.37.0-r31 | UNSPECIFIED | [CVE-2026-38753](https://scout.docker.com/v/CVE-2026-38753) | 1.38.0-r10 | 1.37.0-r34 |
| nx941eval-libs | musl 1.2.6-r3 | HIGH | [CVE-2026-107891](https://scout.docker.com/v/CVE-2026-107891) | 1.2.6-r6 | 1.2.6-r3 |
