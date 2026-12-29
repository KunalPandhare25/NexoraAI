# Phase 11.8 | Container security for a portfolio demonstration

**Decision on 30 December 2026: NO-GO for a public live deployment.** A recorded walkthrough or isolated local demonstration using synthetic data and mocked services can proceed. Do not expose the API or share credentials. Keep both rollback options and existing release controls.

## What the hosted evidence shows

The latest available local artifact was Docker verification 52589978658-1, revision a66b6e118b4f79daeab0ac29a7cad4c36efb848c, linux/amd64. Trivy 0.77.0 used the 29 December 13:11 UTC database. All eight Buildx configuration digests matched the image records and Trivy IDs. The eight CycloneDX inventories were converted from Trivy and provide a consistency check. Both integration smoke logs passed, including the seven worker formats and PDF export. This evidence predates the current hardening changes.

| Target | Critical | High | Medium | Low | Unknown |
|---|---:|---:|---:|---:|---:|
| frontend-build | 1 | 34 | 108 | 89 | 12 |
| frontend | 0 | 0 | 0 | 0 | 0 |
| debian-dependencies | 1 | 34 | 108 | 89 | 12 |
| debian | 0 | 1 | 31 | 13 | 4 |
| alpine-dependencies | 0 | 23 | 6 | 0 | 0 |
| alpine-libraries | 0 | 0 | 0 | 0 | 0 |
| alpine-production (intermediate) | 0 | 23 | 6 | 0 | 0 |
| alpine | 0 | 0 | 0 | 0 | 0 |
| **Occurrences** | **2** | **115** | **259** | **191** | **28** |

Five targets fail. Shared layers and copied files account for repeated matches. The 117 blocking occurrences represent 31 distinct CVEs. The [BusyBox change](container-remediation-11-7-2.md) is confirmed. All three affected stages show busybox, busybox-binsh and ssl_client at 1.38.0-r13. Compared with 52527888599-1, nine High, 18 Medium and nine Low occurrences disappeared.

## Exposure and available fixes

| Classification | Blocking occurrences | Applicability and disposition |
|---|---:|---|
| Runtime OS | 1 | Debian copies libc6 2.36-9+deb12u15 into the API. [CVE-2026-146838](https://security-tracker.debian.org/tracker/CVE-2026-146838) involves CP1255 wide-character conversion. No direct application call was found. Native transitive use remains uncertain. Debian still lists this version as vulnerable. Rebuild from a corrected dependency stage when available. |
| Build OS | 24 | Two Bookworm builders each have 11 High matches across dpkg, gzip, ACL, glibc, systemd libraries, ncurses and Perl plus one Critical zlib match. Build tools process dependency inputs. Installed libraries alone do not establish a reachable network service. No fixed Bookworm version appears in these reports. [Debian](https://security-tracker.debian.org/tracker/CVE-2023-45853) says the affected MiniZip code was not built. The [binary check](container-remediation-11-7-2.md) supports low applicability to zlib1g. Both Critical matches remain visible and blocking. |
| Upstream npm toolchain | 92 | Four stages carry 22 High tar matches and one High promzard match each under /usr/local/lib/node_modules/npm. npm ci extracts archives, so hostile dependencies matter. The project does not run npm init or intentionally supply attacker-controlled promzard context keys. Neither package ships in these final images. |
| Application dependencies | 0 | No High or Critical Trivy match was attributed to application packages. Static browser assets and embedded native libraries are not fully assessed by runtime package scans. Retain npm audits and the native review below. |

Both published Node 24 base indexes still matched the project pins. [Node 24 npm](https://raw.githubusercontent.com/nodejs/node/v24.x/deps/npm/package.json) is 11.21.3. [npm 12.2.3](https://registry.npmjs.org/npm/12.2.3) still declares tar ^7.5.22. Standalone tar 8.2.3 is published and [8.0.2](https://github.com/isaacs/node-tar/security/advisories/GHSA-7c32-79xj-j3jp) is the highest reported minimum. Neither changes the bundled copy. [CERT/CC](https://www.kb.cert.org/vuls/id/685399) includes promzard 4.0.0 among affected releases. Wait for a supported corrected bundle and inspect its actual contents. Do not patch npm internals.

The Alpine API avoids glibc and the frontend has vendor backports. Their zero results do not clear the [earlier Scout register](container-release-review.md). Both APIs still inventory serde_json 1.0.154 inside native canvas. RUSTSEC-2026-0659, -0650 and -0649 concern specific Rust deserialization or conversion paths. The text extraction path has not demonstrated those triggers, and the complete build features remain unknown. The [wrapper](https://registry.npmjs.org/@napi-rs%2fcanvas/latest) and both Linux native releases remain 1.2.1. Seek a supported rebuild with serde_json at least 1.0.157 or verifiable upstream applicability evidence. Keep native PDF tests and both platforms.

## Changes and validation

Retired the [installer experiment](frontend-installer-11-8-1.md). All three Docker npm ci steps now disable lifecycle scripts. The locked frontend marks only Darwin-specific fsevents. The server also marks protobufjs 7.6.6, whose postinstall checks version syntax and can print a warning. All locked dependency records use the npm registry and SHA-512 integrity. Vite builds without network access after installation. These measures reduce script execution and outbound access. They do not fix archive extraction vulnerabilities or lower the measured count.

Offline clean Windows installs in disposable directories passed with scripts disabled. Client lint and Vite build passed. The server loaded protobufjs and PDF.js and generated a native canvas PNG. Recheck install hooks whenever the locks change. Linux builds and the two smoke tests still need a hosted rerun on this revision.

## Portfolio policy

- Prefer a synthetic walkthrough. Keep personal information, real customer files, cloud credentials and paid provider keys out of demonstrations and build jobs.
- Keep the seven CI checks, both smoke suites, all eight scans and complete inventories. Any Critical or High match, failed scan or missing evidence still blocks release. Review lower severities and prior scanner differences. Do not add exclusions.
- Review supported security updates before each demonstration release and monthly while publicly accessible. Prioritize reachable runtime and untrusted input paths. Recheck the exact candidate after changes.
- Before any live demo, require passing existing gates and separate release approval. Confirm HTTPS, authentication and admin boundaries, upload and request limits, cost controls, synthetic data reset and a tested shutdown or rollback. Use mock providers by default. Stop access if isolation or abuse controls fail. No exception or deployment is authorized here.
