# Phase 9.4.2 — Container security and release decision

29 December 2026 IST · Linux amd64 · [Phase 9.4.1 evidence](alpine-runtime-evaluation.md)

## Decision

| Environment | Recommendation | Boundary |
|---|---|---|
| Existing private AWS staging | **Conditional GO for continued isolated verification only** | Keep the existing hardened images and current private boundary. Use synthetic data, mock providers and restricted operator access. If those controls or prior authorization cannot be confirmed, pause use. No new exposure or promotion. |
| Real-service staging | **NO-GO** | Confirm target kernel, outbound DNS and TLS, secrets isolation, rollback, production configuration and load behavior with isolated substitutes first. Resolve or obtain explicit owner decisions on residual build and runtime risks before introducing real data or credentials. |
| Public production | **NO-GO** | The current backend has three vendor-confirmed High glibc findings. The alternative has unresolved Rust inventory findings and a vulnerable build toolchain. Neither has completed the release gates below. |

No risk was accepted. This assessment did not inspect or change AWS. It used local images, public registries, upstream source, synthetic data and offline containers. No Atlas or Gemini calls, deployment, push or commit. Only this review was added. No runtime, application, UI, lockfile or build change was justified by the available upstream releases.

## Fresh evidence and rollback

Local Docker Desktop. Re-ran `docker scout cves --locations local://IMAGE` without severity filters or exceptions. The following are per-image counts. Repeated stages share findings.

| Image | ID prefix | Critical | High | Medium | Low | Unspecified |
|---|---|---:|---:|---:|---:|---:|
| nx921verify-frontend:latest | 2954bbafbebd | 0 | 3 | 1 | 0 | 3 |
| nx921verify-backend:latest | 4e56e0054b33 | 0 | 3 | 3 | 13 | 3 |
| nx921verify-builder:latest | b367f104d1e1 | 2 | 28 | 14 | 42 | 2 |
| nx921verify-dependencies:latest | c9b4e6c1cf6b | 2 | 28 | 14 | 42 | 5 |
| nx941eval-325:musl | b1b091de0e6f | 0 | 0 | 0 | 0 | 3 |
| nx941eval-builder:musl | 3c0d4feae02c | 0 | 23 | 6 | 0 | 3 |
| nx941eval-prod:musl (pruning stage) | 77206f7572a6 | 0 | 23 | 6 | 0 | 3 |
| nx941eval-libs325:musl | ddc5eb63d9dc | 0 | 0 | 0 | 0 | 0 |

Preserved rollback references, verified by local image ID. Verify the corresponding registry manifests separately before any future rollout. The Alpine image remains an experimental alternative to the existing staging default.

- Hardened backend `sha256:4e56e0054b33d7128c35bc6086aff8436094de7bad5668652e1eac2f1f4a0568`
- Alpine backend `sha256:b1b091de0e6fe012e6852d8f0305d676e77e7cb8a42625649aa0ba12582ab70c`
- Hardened frontend `sha256:2954bbafbebd68ff1a2c7b7fe64229bdf0fe1e02a487fac81a236f77d2e499ea`

## Embedded Rust advisories

**No corrected compatible published canvas release was found.** The lockfile uses pdfjs-dist 6.5.438, which accepts @napi-rs/canvas ^1.0.13. The [wrapper](https://registry.npmjs.org/@napi-rs%2fcanvas), [GNU](https://registry.npmjs.org/@napi-rs%2fcanvas-linux-x64-gnu) and [musl](https://registry.npmjs.org/@napi-rs%2fcanvas-linux-x64-musl) registries all reported 1.2.1 latest, published November 25. No later 1.x publication was present. The [Rust index](https://index.crates.io/se/rd/serde_json) dates 1.0.156 and 1.0.157 to December 6 and 7. Scout located serde_json 1.0.154 in both platform packages' sbom.cdx.json on Debian and the musl package on Alpine. A JavaScript dependency override cannot replace Rust code compiled into an addon.

| Advisory | Trigger and fix | Reachability assessment |
|---|---|---|
| [RUSTSEC-2026-0659](https://rustsec.org/advisories/RUSTSEC-2026-0659.html) | Direct JSON text deserialization into a Rust map keyed by bool can produce an invalid UTF-8 error and undefined behavior. Fixed in 1.0.156. | No boolean-key map deserializer found in the inspected canvas path. Uploaded JSON uses JavaScript JSON.parse. |
| [RUSTSEC-2026-0650](https://rustsec.org/advisories/RUSTSEC-2026-0650.html) | Deserializing untrusted JSON to Value through special RawValue handling can defeat nesting protection and exhaust the stack. Fixed in 1.0.157. | No JSON-to-Value parser found on the extraction path. The relevant branch is gated by raw_value in 1.0.154. Neither direct dependency declaration inspected requests it. |
| [RUSTSEC-2026-0649](https://rustsec.org/advisories/RUSTSEC-2026-0649.html) | Conversion from an untrusted Map into RawValue can bypass validation. Direct JSON text parsing alone does not establish this trigger. Fixed in 1.0.157. | No Map-to-RawValue conversion identified. The same feature uncertainty applies. |

### Source and runtime checks

1. [Project file service](../../server/src/services/projectFiles.service.js) passes uploads through validation and the [document processor](../../server/src/services/knowledge/processor.js). The child has a 128 MiB V8 old-space limit, 20-second deadline, empty environment and restricted file reads. Only PDF workers receive addon permission. These controls limit exposure but do not cap all native memory or prove safety.
2. [Extraction](../../server/src/services/knowledge/extract.js#L74) imports PDF.js for PDF data, disables evaluation, system fonts, worker fetch and XFA, limits page count to 400 and consumes streamTextContent. It never requests page rendering. The installed PDF.js legacy module loads canvas for DOMMatrix and Path2D during initialization. JSON validation at line 114 uses JSON.parse.
3. In separate read-only, network-disabled containers for each rollback backend, an ephemeral Node stdin probe called extract directly on synthetic JSON and the [generated Lumen PDF](../../server/tests/knowledge.test.js). It counted module loads and wrapped the exported createCanvas function. JSON returned the expected text with zero canvas loads. PDF returned Lumen with one canvas load, the appropriate GNU or musl .node file in the module cache and zero observed createCanvas calls on each image. This proves PDF-triggered native loading. The probe bypassed the worker wrapper and did not trace every native call or possible PDF.
4. Inspected the [published canvas source revision](https://github.com/Brooooooklyn/canvas/tree/040880ce4d72e7353319657d816536878fd478f8) identified by npm gitHead. [Cargo.lock](https://github.com/Brooooooklyn/canvas/blob/040880ce4d72e7353319657d816536878fd478f8/Cargo.lock) lists canvas and napi 3.16.1 as serde_json consumers. The direct use found in canvas Rust source was [font-family serialization](https://github.com/Brooooooklyn/canvas/blob/040880ce4d72e7353319657d816536878fd478f8/src/global_fonts.rs#L498) via to_vec. The separate Lottie API delegates to Skottie and is not called by this application. The [napi crate](https://docs.rs/crate/napi/3.16.1/source/Cargo.toml) enables optional serde_json for JS value conversion. [serde_json source](https://docs.rs/crate/serde_json/1.0.154/source/src/value/de.rs) gates special RawValue processing on a feature. Cargo.lock and the shipped inventory do not attest to the complete enabled feature set or exact binary call graph.

**Disposition for all three** — present in inventory, affected operation not demonstrated, residual uncertainty unresolved. Obtain upstream build provenance and feature evidence or a signed release with both native packages carrying a corrected serde_json version at least 1.0.157. Recheck the actual binaries and SBOM, PDF path and all supported formats. Keep the findings visible until then.

## Build-stage assessment

The current Docker Hub indexes for node:24-alpine and node:24-bookworm-slim still matched the pinned digests in the two backend Dockerfiles. Rebuilding unchanged bases alone provides no verified toolchain fix.

- Scout located tar and promzard under /usr/local/lib/node_modules/npm/node_modules. Inspected the published [npm 11.21.3](https://registry.npmjs.org/npm/11.21.3) and [npm 12.2.3](https://registry.npmjs.org/npm/12.2.3) tarballs without executing their scripts. Both bundle tar 7.5.22, glob 13.0.6, minimatch 10.2.5 and postcss-selector-parser 7.1.6. The installed npm is 11.21.3. npm 12.2.3 supports this Node version but moves promzard from 3.0.1 to 4.0.0, still [affected through 4.0.0](https://github.com/advisories/GHSA-fc4x-77cm-c82f).
- The npm bulk advisory check for the newer bundle returned 23 tar, one promzard, two glob, two minimatch and one selector-parser advisories. Tar contributes 22 Highs and one Medium. [Individual matches](alpine-runtime-evaluation.md#finding-register) remain relevant. A standalone tar 8.x release does not upgrade npm's bundled copy. Promzard is associated with initialization, which the Dockerfiles do not invoke. Dependency installation does unpack archives. Do not dismiss the entire builder as unreachable.
- Both Debian build images additionally report two Critical Perl findings. Debian marks 5.36.0-7+deb12u4 vulnerable for [CVE-2026-151128](https://security-tracker.debian.org/tracker/CVE-2026-151128) and [151129](https://security-tracker.debian.org/tracker/CVE-2026-151129). Retain the [Perl YAML High](https://security-tracker.debian.org/tracker/CVE-2026-148636), glibc findings and other lower-severity build matches for review. The Alpine stages demonstrate that these Debian packages can be avoided for the candidate backend. This does not change the existing frontend build.
- **Confirmed attribution error** — Scout assigns CVE-2026-76844 to Debian zlib in each Debian builder. The [CNA record](https://www.cve.org/CVERecord?id=CVE-2026-76844) identifies webpack-dev-middleware and [Debian](https://security-tracker.debian.org/tracker/CVE-2026-76844) marks it NOT-FOR-US. Neither lockfile nor either builder's application node_modules contained that package. This specific zlib match is non-applicable. Counts above remain raw.

Prefer an official updated Node image or supported npm release shipping corrected dependencies as a unit, with refreshed supported Debian packages or a validated maintained builder base. Check actual bundled files, lockfile compatibility and fresh scans. Until then isolate builders from production credentials, restrict registry access, verify lockfile integrity, use ephemeral workers and review install scripts. These are proposed controls, not evidence of remediation. No manual npm surgery, arbitrary overrides, SBOM removal or scanner exclusions were used.

## Node amd64 musl support correction

The [Docker image README](https://github.com/nodejs/docker-node#supported-architectures) still describes amd64 musl as experimental. The more specific [Node v24.24.0 platform matrix](https://github.com/nodejs/node/blob/v24.24.0/BUILDING.md#platform-list) lists Linux x64 **Tier 2** for kernel 6.12 or later and musl 1.2.5 or later. Tier 2 receives test coverage and test failures block releases, though infrastructure problems can delay binaries. The [official release checksums](https://nodejs.org/dist/v24.24.0/SHASUMS256.txt) include linux-x64-musl, and the [Alpine Docker recipe](https://github.com/nodejs/docker-node/blob/main/24/alpine3.25/Dockerfile) uses the official distribution. This updates the prior generic classification.

Local x64 kernel 6.18.58.1-microsoft-standard-WSL2 and musl 1.2.6-r7 qualify. The container shares its host kernel. EC2 kernel and architecture remain unverified. If below the minimum, retain the existing runtime pending a supported host or different candidate. Validate musl-specific addons on every upgrade, DNS/SRV and TLS behavior, timezones without OS tzdata, native memory under concurrency, and recovery during replica changes. Keep an independent glibc rollback path. Node support does not extend automatically to third-party native modules.

## Frontend vendor reconciliation

Read the installed APK inventory from nx921verify-frontend in an offline container. It uses Alpine 3.24.4, Nginx 1.30.9-r1, BusyBox 1.37.0-r35 including binsh and ssl_client, musl 1.2.6-r3 and zlib 1.4-r0. Compared each Scout match to the current [Alpine 3.24 main security database](https://secdb.alpinelinux.org/v3.24/main.json). Each installed revision meets or exceeds the branch fix.

| Advisory | Scout severity | Scout fix | Alpine 3.24 fix |
|---|---|---|---|
| CVE-2026-140044 | High | BusyBox 1.38.0-r9 | 1.37.0-r32 |
| CVE-2026-124747 | High | BusyBox 1.38.0-r12 | 1.37.0-r35 |
| CVE-2025-60876 | Medium | BusyBox 1.38.0-r11 | 1.37.0-r35 |
| CVE-2026-38755 | Unspecified | BusyBox 1.38.0-r13 | 1.37.0-r35 |
| CVE-2026-38754 | Unspecified | BusyBox 1.38.0-r2 | 1.37.0-r33 |
| CVE-2026-38753 | Unspecified | BusyBox 1.38.0-r10 | 1.37.0-r34 |
| CVE-2026-107891 | High | musl 1.2.6-r6 | 1.2.6-r3 |

All seven are vendor-fixed on this branch. The historical zlib Critical CVE-2026-4738 was fixed at 1.4-r0 and is absent from the new scan. This finding-level reconciliation is specific to this image and branch.

## Final risk register

| Classification | Scope and evidence | Required action |
|---|---|---|
| Remediated | Frontend zlib Critical. Alpine candidate eliminates Debian glibc and runtime npm tooling and exceeds the [3.25 musl fix](https://secdb.alpinelinux.org/v3.25/main.json). | Preserve pins and rescan rebuilt artifacts. No credit transferred to staging's Debian backend. |
| Verified vendor backports | Seven frontend matches above. | Retain the branch evidence. Recheck on package or feed changes. |
| Confirmed non-applicable | CVE-2026-76844 attributed to Debian zlib. Builder-only Perl and npm packages are absent from the final Alpine runtime. | Report the mapping error. Keep actual builder exposure in scope. |
| Unresolved | Debian glibc 2.36-9+deb12u15 remains vulnerable per Debian for [146837](https://security-tracker.debian.org/tracker/CVE-2026-146837), [146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) and [84243](https://security-tracker.debian.org/tracker/CVE-2026-84243). Three Medium and 13 Low baseline matches also remain. | Patch via supported base or qualify the alternative. Preserve [baseline details](alpine-runtime-evaluation.md#finding-register). |
| Unresolved | Three Rust advisories in both backends, npm tooling in both build paths and Debian build-stage findings. | Obtain corrected releases or stronger evidence, rebuild under distinct tags and revalidate. |
| Explicit owner decision required | Any continued exposure to unresolved findings, including build supply-chain risk, or exception to support and testing requirements. | Record the exact artifact, environment, named owner, rationale, compensating controls, monitoring, expiry and rollback trigger. No acceptance recorded here. |

## Evidence still required for promotion

This was an assessment-only pass. No new image was built. Phase 9.4.1 recorded 153 backend and 91 frontend passes, seven formats, canvas PNG, Edge smoke, database recovery and shutdown. Those are historical results. Its development-mode mock and point-in-time statistics do not establish production-mode compatibility or sustained capacity.

For any replacement, use a new tag and repeat the full suites, lint, frontend production build, native load and PNG checks, seven-format workers, browser integration, authentication, admin, recovery, SIGTERM and all-stage scans. Run production-mode configuration with disposable MongoDB and a test-only provider substitute that fails closed on outbound traffic. The existing development-only mock cannot be reused unchanged. Run sustained concurrent uploads, PDF workers and streams against the baseline under equal limits. Record throughput, tail latency, errors, memory growth, CPU, OOM events and successful draining against agreed service limits. Confirm target-host support and rehearse rollback before requesting a release decision.
