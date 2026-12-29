# Phase 9.2.2 container security review

27 December 2026 · Windows, WSL 2, Docker Desktop Linux amd64 · Engine 29.10.2 · Compose 5.8.1 · Scout 1.28.0

**Local verification only. Public release remains blocked.** The [complete finding inventory](container-findings.md) records advisory IDs, feeds, versions, fixes, layers and runtime relevance. Counts include every severity Scout returned. No exceptions or ignore filters were applied.

## Public deployment decision

**NO-GO. No risks have been accepted.** The installed Alpine packages contain vendor fixes for all three frontend highs. Debian still lists the installed libc6 as vulnerable to three highs. Release requires a supported Bookworm fix or an explicit, time-limited decision by the security owner for each residual high. The build pipeline and [production controls](../deployment/aws-plan.md) also need review. Decisions must identify the artifact digest, named approver, exposure, compensating controls, expiry, monitoring and rollback trigger. Reopen on changes to the image, input paths or advisory.

### Six runtime highs

| Vendor advisory | Installed package | Scout fix | Vendor fix and disposition |
|---|---|---|---|
| [CVE-2026-140044](https://security.alpinelinux.org/vuln/CVE-2026-140044) | busybox 1.37.0-r35 | 1.38.0-r9 | **Remediated** in Alpine 3.24 at 1.37.0-r32. The extras OpenRC HTTP service is absent and Nginx starts directly. |
| [CVE-2026-124747](https://www.cve.org/CVERecord?id=CVE-2026-124747) | busybox 1.37.0-r35 | 1.38.0-r12 | **Remediated** at 1.37.0-r35. The fixed local HTTP probe uses neither FTP nor resume. Keep its URL independent of requests. |
| [CVE-2026-107891](https://security.alpinelinux.org/vuln/CVE-2026-107891) | musl 1.2.6-r3 | 1.2.6-r6 | **Remediated** at 1.2.6-r3. No untrusted regex compilation was identified. Keep routing patterns under configuration control. |
| [CVE-2026-146837](https://security-tracker.debian.org/tracker/CVE-2026-146837) | libc6 2.36-9+deb12u15 | None | **Requires explicit risk acceptance** if shipped unpatched. No Bookworm fix. Debian unstable lists 2.44-7. Restrict LANG, LC_MESSAGES and NLSPATH because catopen resolves message catalogs. |
| [CVE-2026-84243](https://security-tracker.debian.org/tracker/CVE-2026-84243) | libc6 2.36-9+deb12u15 | None | **Requires explicit risk acceptance** if shipped unpatched. No Bookworm fix. Trixie security lists 2.41-12+deb13u6 and unstable 2.43-8. Keep LANGUAGE and gettext catalog selection outside request control. |
| [CVE-2026-146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) | libc6 2.36-9+deb12u15 | None | **Requires explicit risk acceptance** if shipped unpatched. No Bookworm fix. Unstable lists 2.43-10. Avoid CP1255 locale conversion through wcrtomb or wcsrtombs. Require UTF-8 processing and restrict locale module paths. |

The Alpine 3.24.4 package list and [branch security records](https://secdb.alpinelinux.org/v3.24/main.json) agree on the backports. Scout compares the installed revisions with higher thresholds. The version discrepancy explains the matches without establishing a scanner implementation error. The same branch records cover the other four BusyBox findings. Keep every match in the inventory. Reconcile again after each refresh.

The API image reported glibc 2.36 with the exact Debian revision above. The fixture had no LANG, LANGUAGE, LC_*, LOCPATH, GCONV_PATH or NLSPATH settings. The locale archive was absent but CP1255.so was present. No direct affected calls or request-driven locale assignments were found in server source. Workers start with an empty environment, and native addons are permitted only for PDF processing. Native transitive paths remain possible. Reject unapproved environment overrides during deployment and retain read-only filesystems and restricted workers. Do not mix libc packages across releases.

### Build pipeline decision

Both build stages carry **two critical and 28 high findings each**. The two Perl module-loading criticals and one YAML high remain in the toolchain. No application Perl invocation was found. The other highs cover glibc (3), the disputed zlib mapping (1), tar (22) and promzard (1). They can affect artifact integrity before the final filesystem is assembled. Neither stage should be published as an application image.

The pinned builder ships npm 11.21.3 with tar 7.5.22 and promzard 3.0.1. Scout lists tar 8.0.0. The checked npm 12.2.3 manifest still requests tar ^7.5.22. Replacing npm internals across a major version is unverified. Both lockfiles provide integrity metadata for resolved entries. npm ci still extracts archives and can run lifecycle scripts, including the server's protobufjs postinstall. Integrity hashes cannot establish that a reviewed input is benign. Build in disposable, least-privilege runners with no deployment secrets or host socket, restrict dependency sources, separate untrusted caches, review lockfile and script changes, and verify signed provenance and SBOMs before promotion. Retest a compatible patched builder when available.

### Phase 9.2.2 evidence

Fresh all-severity Scout SARIF comparisons matched every recorded ID, package URL, severity and fixed version for both runtime images and both build stages. No compatible additional runtime patch was verified. Only documentation changed, so the reviewed images were reused. The complete backend suite passed 153 tests. The targeted client run passed 18 tests for AI requests, attachments, exports and projects. Compose validation, Nginx syntax and the isolated Edge smoke run passed, including seven formats, mocked streams, cancellation, authentication, retrieval, memory, sharing, PDF and administration. The disposable project was removed. The measurements and full frontend run below are Phase 9.2.1 evidence.

## Runtime comparison

| Image and short ID | Critical | High | Medium | Low | Unspecified | No Scout fix | Disk usage |
|---|---:|---:|---:|---:|---:|---:|---:|
| Original frontend 42ab3d2b5798 | 1 | 13 | 4 | 1 | 4 | 0 | 107 MB |
| Rebuilt frontend 2954bbafbebd | 0 | 3 | 1 | 0 | 3 | 0 | 36.6 MB |
| Original backend 64fa356188e2 | 2 | 5 | 8 | 42 | 3 | 57 | 554 MB |
| Rebuilt backend 4e56e0054b33 | 0 | 3 | 3 | 13 | 3 | 19 | 421 MB |

Disk usage comes from Docker image ls and includes shared layers. No Scout fix counts findings with no listed fixed version across all severities. A published fix may apply to another distribution branch. Versions and scan results can change independently.

## Image decisions

The official Node 24 Bookworm slim and Nginx stable Alpine tags resolved to the same digests as Phase 9.2. Both Dockerfiles pin image indexes. Keep the [Node LTS line](https://nodejs.org/en/about/previous-releases) and glibc ABI used by the locked PDF.js and canvas packages. Recheck digests, architecture and vendor support at release time.

The frontend uses the official slim Nginx 1.30.9 variant. Removing the extras layer removes curl and libxslt, which the configuration does not use. The original Alpine base layer 75f1d9657d88 supplied zlib, musl and BusyBox. Layer f935031e0cf1 added curl and libxslt. The new update layer 40f108fd6b16 installs zlib 1.4-r0 and BusyBox 1.37.0-r35 with matching shell and TLS helper packages. BuildKit verifies architecture-specific SHA-256 digests and apk verifies signatures offline. The [Alpine zlib advisory](https://security.alpinelinux.org/vuln/CVE-2026-4738) identifies the stable fix. The scanner match alone did not establish reachability of the affected optional decompressor through Nginx.

The original Debian base layer ec942b7e34ff supplied Perl, glibc and zlib. The API does not run Perl. Debian records unresolved [module loading](https://security-tracker.debian.org/tracker/CVE-2026-151128), [path handling](https://security-tracker.debian.org/tracker/CVE-2026-151129) and [YAML parsing](https://security-tracker.debian.org/tracker/CVE-2026-148636) issues. Scout associated CVE-2026-76844 with Debian zlib, while the [Debian entry](https://security-tracker.debian.org/tracker/CVE-2026-76844) describes webpack middleware. Retain the discrepancy for review. The final API does not ship that OS zlib package. Node's bundled libraries need separate upstream review.

A trial [distroless](https://github.com/GoogleContainerTools/distroless) cc-debian12 image introduced older glibc and unused OpenSSL shared libraries. Its scan showed 1 critical, 12 high, 13 medium, 18 low and 3 unspecified findings. We rejected it. The final static-debian12 nonroot base supplies a minimal filesystem and trust store. The build copies Node 24.24.0 and the required Debian libc6, libgcc-s1 and libstdc++6 files, licenses and dpkg records from the pinned Node stage. Library layer 3447b09335c6 remains visible to Scout. Dependency layer c27f17da49c4 contains production packages. No shell, npm, npx or Perl is needed in the final API. Rebuild and retest the library set whenever Node or native dependencies change.

## Remaining risk and controls

* **Frontend.** All seven Scout matches have branch fixes at or below the installed versions per the [Alpine 3.24 security database](https://secdb.alpinelinux.org/v3.24/main.json). This includes [musl regex handling](https://security.alpinelinux.org/vuln/CVE-2026-107891) in 1.2.6-r3 and BusyBox CVE-2026-140044 and CVE-2026-124747 in 1.37.0-r32 and r35. Nginx runs directly. The health command uses a fixed loopback URL. No BusyBox HTTP daemon is configured. Keep the scanner discrepancies visible and confirm backports before release.
* **Backend.** Debian glibc 2.36-9+deb12u15 has three unfixed high matches. [CVE-2026-146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) involves CP1255 wide-character conversion. [CVE-2026-84243](https://security-tracker.debian.org/tracker/CVE-2026-84243) and [CVE-2026-146837](https://security-tracker.debian.org/tracker/CVE-2026-146837) concern locale-controlled catalog paths. Keep deployment environment files operator-only, prohibit untrusted locale overrides and use UTF-8. No application path setting these variables from web input was identified. Native code still uses libc. Require a patched rebuild or explicit risk acceptance.
* **Lower severities.** The API retains glibc and GCC runtime matches. The canvas Linux binary's SBOM reports three unspecified serde_json advisories at 1.0.154. Scout lists 1.0.156 or 1.0.157 as fixes. The installed canvas 1.2.1 matched the latest npm version checked. Track a rebuilt upstream binary and retest PDF extraction. Keep isolated workers, deadlines, input limits and restricted addon access. Do not edit the SBOM to change the scan.
* **Build stages.** Vite and API dependency stages include the Node image's OS tools and npm dependencies. The npm tar and promzard findings concern installation tooling. Keep build inputs reviewed, use isolated builders without runtime credentials and refresh the official build image when patched. Do not publish intermediate stages. Final-stage results cannot clear the supply-chain risk.

## Isolation and secrets

Both services use non-root identities, read-only roots, all capabilities dropped, no-new-privileges and ephemeral noexec, nosuid, nodev temporary storage. Only the loopback frontend is published. The test API uses an internal network. The base network allows outbound Atlas and Gemini access. No service is privileged or mounts the Docker socket. Keep Docker access restricted because runtime environment variables are inspectable.

An initial read-only context probe found benchmark JSON under server. Explicit child exclusions now close that gap. A repeat probe verified the two lockfiles, source, favicon and shared imports, and rejected environment files, Git paths, host packages, logs, benchmark artifacts and tests. Local checks of image configuration, history and layer files compared selected non-empty project credential values and looked for key and URI patterns without reporting values. No checked project secrets were identified. Generic patterns also match library documentation, npm defaults and example connection strings. These checks cannot exclude every encoding, unknown credential or dependency compromise.

## Measured local workload

The intermediate Vite stage b367f104d1e1 returned 2 critical, 28 high, 14 medium and 42 low findings. The dependency stage c9b4e6c1cf6b returned those counts plus three unspecified Rust advisories. Each had 58 findings without a Scout fix. Both are local audit tags only. The checksum download stages hold signed package archives and are never run as services.

The first isolated start took 39.12 seconds. A fresh repeat took 38.53 seconds from Compose up through all healthy checks, including replica-set election and probe intervals. Builds and pulls were excluded. Docker stats provided 80 samples per application at roughly half-second intervals during the repeat. CPU can exceed 100% across cores. Memory is in MiB.

| Service | Idle mean memory | Idle mean CPU | Peak observed memory | Peak observed CPU |
|---|---:|---:|---:|---:|
| Nginx | 11.34 | 0.00% | 12.60 | 4.54% |
| Express and child processes | 52.05 | 1.04% | 139.60 | 134.72% |

The nine idle samples preceded the seven-format document suite. The API peak coincided with worker execution. The browser then sent three concurrent mock guest streams, cancelled another, authenticated, uploaded a document, generated and retried a conversation, shared it, exported PDF and checked project retrieval and memory. One sample near the admin reporting pass reached 63.17 MiB and 41.07% API CPU. Windows scheduling and Docker sampling can miss short peaks or repeat measurements. The whole run had one synthetic user and no external model or Atlas traffic.

For EC2 capacity planning, budget for at least two schedulable CPU threads in the next benchmark to reproduce the observed burst. Test simultaneous maximum-size uploads, two 128 MiB worker heaps plus native memory, parent heap growth, monitoring, tmpfs, OS and Docker overhead before choosing RAM or an instance type. The short run does not establish production concurrency or sustained CPU needs. Exclude the fixture from host sizing.

## Verification

Pausing only the disposable MongoDB fixture for 48 seconds produced HTTP 503 on both the internal HEAD probe and the proxied health request. A repeat GET returned 200 after recovery. All three services reported healthy. On shutdown, the API logged SIGTERM and database disconnection. Both application containers exited with code 0. The disposable stack was removed.

Host tests passed with 153 server and 91 client tests, no skips. Client lint, production build, both Compose configurations, both image builds, Nginx syntax and the expanded Edge harness passed. The admin checks cover denial for an ordinary user, overview, directory, analytics, AI usage, security overview and events, audit logs, health, metrics and incidents. These are representative API reads. The harness uses fixture-only role changes and the browser download fallback.

To repeat the hardening run follow the [Docker guide](../deployment/docker.md) with project name nx921verify in place of nx92verify and run `node docs/deployment/smoke.mjs --hardening`. Use a fresh fixture and preserve the temporary key for the entire run. Start `docker stats nx921verify-frontend-1 nx921verify-backend-1` in a second terminal before the harness. For each tagged image use `docker scout cves --format sarif --output report.json local://IMAGE` with a distinct output path. Scan the build and dependencies targets separately. Protect raw reports and avoid publishing environment or inspect output.

## Release gates

Recheck the entire inventory, pin reviewed replacements, validate artifact signatures and provenance, repeat scans and run the [local verification procedure](../deployment/docker.md). Require production TLS, secure cookies, exact origins, trusted proxy configuration, private diagnostics, staging Atlas restore tests, secret rotation, monitoring and a tested rollback. No public infrastructure was created.
