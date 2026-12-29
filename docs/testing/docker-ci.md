# Docker verification

[Workflow](../../.github/workflows/docker.yml) · [Build scripts](../../.github/docker/) · [Application CI](ci.md) · [Release decision](../deployment/final-release-plan.md)

The workflow runs on GitHub-hosted Ubuntu 24.04 for pull requests targeting main, pushes to main and manual dispatch. It has read-only repository contents access. The existing seven CI checks remain independent. There is no registry login, image push, AWS connection or deployment step.

## What runs

One runner keeps images local throughout the job. Each image uses the checked-out revision as its tag and carries OCI source and revision labels. For pull requests the revision normally identifies GitHub's test merge.

| Dockerfile | Exported intermediate targets | Final runtime |
| --- | --- | --- |
| [Frontend](../../client/Dockerfile) | build | Nginx serving the Vite bundle |
| [Default backend](../../server/Dockerfile) | dependencies | Debian distroless |
| [Alternative backend](../../server/Dockerfile.alpine) | dependencies, libraries, production | Alpine scratch with native canvas check |

Buildx uses a digest-pinned BuildKit daemon and targets linux/amd64. The Dockerfiles pin base images and install from npm lockfiles. The frontend verifies APK downloads by checksum. Its download-only and base aliases feed the final Nginx image. The builder checks the revision timestamp, platform, image configuration digest, provenance metadata and expected runtime users. Each final build reuses intermediate layers. Only main pushes export new mode=max layer caches for subsequent runs. Cache contents can be visible to pull requests. Keep secrets out of the build context, arguments and layers.

**Reproducibility limit.** The Alpine libraries stage resolves packages from a signed, changing repository on cache misses. Runner tools and the vulnerability database can change too. Compare build metadata, inventories and versions for each run. Bit-for-bit repeatability is unverified. A missing pinned APK or mismatched checksum requires upstream review.

## Isolated integration tests

The [verification overlay](../../.github/docker/compose.verify.yaml) follows base Compose and the test overlay. It clears build definitions and selects local revision tags. Compose starts with builds and pulls disabled after the amd64 MongoDB 8.0.17 fixture has been pulled by digest. The backend and database use the internal network. Only Nginx publishes a loopback port. Each variant gets a fresh signing secret, disposable replica set and [mock provider](../deployment/mock.mjs).

The [browser suite](../deployment/smoke.mjs) uses locked Playwright with Chromium. It checks worker formats, health, routing, stream cancellation, authentication, document retrieval, memory, sharing, PDF export and admin boundaries. An exit trap tears down each stack and volumes. Review service status and the job log on failure. The development fixture cannot establish production TLS, AWS connectivity or real-provider behavior.

## Evidence and failure policy

Open the run summary for build, Debian smoke, Alpine smoke and scan outcomes. Download the seven-day docker-verification artifact for the following files.

| Files | Interpretation |
| --- | --- |
| versions.txt, *.image, *.build.json | Tool versions, local image identities and unsigned Buildx provenance metadata. These are not signed OCI attestations. |
| *.ps.txt, *.smoke.txt | Service state and last completed browser checks. Inspect the failed step for stderr and recent service logs. |
| *.trivy.json, *.cdx.json, summary.md | Per-image vulnerability reports, CycloneDX SBOMs and severity totals. Inspect package name, installed version, advisory ID and fixed version. Shared layers can repeat findings. |

Checksum-verified Trivy 0.77.0 downloads a fresh database and scans local images from a clean directory. Scans run even after smoke failures. All severities and unfixed findings remain in the reports. High or Critical findings in any stage fail verification. Scanner errors, missing reports and incomplete inventories also fail. The gate checks the copied Alpine APK inventory in the final scratch image and libc6 in Debian. If the build stops early, review the first failed build step before the missing-report errors.

**Security approval remains separate.** The [previous Scout review](../security/container-release-review.md) records Debian glibc findings, frontend and builder findings, and unresolved Alpine Rust inventory. Scanner coverage varies. A green Trivy run cannot close earlier findings without review. Reconcile inventories, document fixes and rerun affected checks. Keep the existing HOLD until the separate provenance, security, rehearsal and recovery gates pass.

## Publish the workflow for review

1. Review the workflow, helper files and documentation on a feature branch. Publish that branch through the normal review process and open a pull request targeting main. No registry, AWS or provider secrets are needed.
2. In Actions, inspect Docker verification alongside all seven existing CI checks. For a fork, a maintainer may need to approve the run. Review the reports even when the build passes.
3. After the workflow reaches the default branch, use Actions → Docker verification → Run workflow to repeat it on a selected ref. A push to main also runs it automatically.

Only verification evidence is uploaded. Images expire with the runner. These builds have no release identity or approval. Never substitute their IDs into the Phase 9.4.5 lock or release overlay. Any future image publication requires a separately reviewed transfer process, immutable artifact identities, verified provenance and explicit authorization under the release plan.
