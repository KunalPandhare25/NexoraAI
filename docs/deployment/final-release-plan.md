# Phase 9.4.5 — Final release plan and deployment gate review

29 December 2026 IST · **HOLD** · Candidate pair F + A · No risk acceptance or release authorization

| Environment | Decision |
|---|---|
| Existing private staging | Continue only previously authorized isolated checks within the current boundary. No change to that environment. |
| Restricted AWS rehearsal | Plan prepared. Requires separate written approval, an approved artifact transfer, identity verification and an isolated target. |
| Real-service staging | **NO-GO** until the restricted rehearsal and security, data and operational gates pass. Separate approval is required for real services. |
| Public production | **NO-GO** until the complete checklist passes, including an approved public-safe rollback or tested maintenance fallback. |

[Proxy security](proxy-security.md) supersedes the two local proxy failures in [production readiness](production-readiness.md). [Container release review](../security/container-release-review.md) remains the security baseline. Local client attribution passed. AWS forwarding, provenance and recovery objectives are still unverified. No new CVE investigation, rebuild, AWS calls, signing, image publication or deployment took place.

## 1. Immutable release inputs

The [deployment manifest](../../compose.release.yaml) is the final overlay after [base Compose](../../compose.yaml) and [production ingress](../../compose.ingress.yaml). The [release lock](release-9.4.5.lock.json) records raw SHA-256 file hashes, the TLS listener, both OCI indexes, amd64 manifests, attestation manifests and SLSA statements. Preserve exact bytes including line endings. Do not substitute a tag or a single-platform export.

| ID | Local candidate | OCI index SHA-256 |
|---|---|---|
| F | nx944-frontend:proxy | `ba9a1855574b61b8a128af882afa44736ca83eff9331eb1491a425960db03e8d` |
| A | nx944-alpine:proxy | `a7d9311a8f79ad094ba9c57a13c1211d57fce47a36b62f0c8bf7c85ac3875be5` |

The registry is intentionally unassigned. An independently approved record must bind NX_RELEASE_REGISTRY to one exact private ECR hostname, account and region, with repositories nx944-frontend and nx944-alpine. The variable alone cannot enforce that allowlist. Use a clean release environment, reject extra Compose files and environment overrides, and compare the rendered image strings with that record. Both services require linux/amd64 and pull_policy never. Prestage verified digest references separately. A missing local digest must stop startup. The overlay prevents builds but cannot enforce approval by itself.

**Earlier local evidence.** The existing rehearsal notes report matching image IDs, a dummy Compose render with only 443 → 8443 and no builds, rejection of a missing registry, matching archive blobs and SLSA subjects, empty builder IDs and rejection of a changed backend manifest. This review checked the four file hashes and index references statically. Docker was unavailable here. Reconfirm local images, archive and rendered configuration before transfer. No approved source revision, signer or registry digest was established.

Workspace SHA-256 observations for independent comparison (these are unsigned)

- Lock `12e7a60e8e7ac46096b4a47b39af08668566ac31224824d0dcb7009678d1682c`
- Checker `29236b60a843d419eea2c4e403b065fb3f843d4cbdeeed098e752b55d37ebc1c`

Preserve all tags, indexes, children, attestations and intermediate stages. No prune, overwrite, retag or rebuild in place. Inventory and protect the following additional local indexes against garbage collection before a change. Independently verify availability and configuration of the actual prior deployment. Local IDs alone cannot identify what runs on AWS.

| ID | Retain only | Index SHA-256 |
|---|---|---|
| D | nx944-debian:proxy | `d0d4011a3d6bf415a8870620cab227f6d77cd8a9cf23d2fa3fcb95079b97cebb` |
| F0 | nx921verify-frontend:latest | `2954bbafbebd68ff1a2c7b7fe64229bdf0fe1e02a487fac81a236f77d2e499ea` |
| D0 | nx921verify-backend:latest | `4e56e0054b33d7128c35bc6086aff8436094de7bad5668652e1eac2f1f4a0568` |
| A0 | nx941eval-325:musl | `b1b091de0e6fe012e6852d8f0305d676e77e7cb8a42625649aa0ba12582ab70c` |

Repeat only on a trusted workstation with both local artifacts. Use a new protected archive path outside the repository and remove the temporary archive after verification.

```sh
docker image save -o "$ARCHIVE" nx944-frontend:proxy nx944-alpine:proxy
python3 -B docs/deployment/verify-release.py "$ARCHIVE"
```

The [offline checker](verify-release.py) performs no network calls or extraction. Exit 1 means integrity failure. Exit 2 means the locked content matched but authorization remains blocked. Neither result permits deployment. It checks the locked objects, not a registry, tag mapping or signer. Verify the lock and checker against an independent approved record before relying on them. The current lock stays blocked as historical evidence.

## 2. Signing and provenance workflow

**Preparation only.** The commands below describe a future release job with distinct approvals. No signing profile, key, registry or approval is assumed to exist. Never send application images or private metadata to a public registry or transparency service.

1. **Source and builder gate.** Release Engineering supplies an approved source revision, clean source tree digest, lockfile and Dockerfile hashes, exact BuildKit identity, platform, base digests, resolved APK inputs, SBOM and scan reports. A separate reviewer verifies these against a trusted build record and both platform subjects. Check the [BuildKit attestation structure](https://docs.docker.com/build/metadata/attestations/attestation-storage/). A signature added today cannot retrospectively identify the builder. If authenticated evidence for these exact bytes is unavailable, produce replacements in a controlled builder under new tags, create a new lock, and repeat applicable tests and scans. Do not edit old statements.
2. **Separate responsibilities.** Use short-lived federated CI roles for private publication, signing and independent read-only verification. Restrict the publisher to the two approved repositories. Restrict the signing job to the approved AWS Signer profile and OCI signature writes. Exclude deploy and signing rights from builders. The verifier cannot sign or push. Pin and verify Notation and plugin distributions. Use the ECR credential helper. No exported private keys, static access keys, credentials in fixtures, debug dumps or command-line tokens.
3. **Publication requires an explicit decision.** After approval only, copy the complete indexes with all platform and attestation objects into immutable private ECR repositories. Preserve the reviewed digests and disable tag replacement. Independently resolve and rehash registry content, including the child and statement digests. Reject schema conversion, missing attestations, rewritten digests and an unapproved registry. Record the two exact repository@sha256 references. Do not use a platform-only push.
4. **Sign each approved index.** Use the AWS Signer Notation profile platform Notation-OCI-SHA384-ECDSA. A protected manual approval must name both digests. Sign the index, which binds the referenced platform and attestation manifests. Check signature expiry and revocation before each promotion. Follow [AWS Signer signing instructions](https://docs.aws.amazon.com/signer/latest/developerguide/image-signing-steps.html).
5. **Verify independently.** On a clean verifier import the official signing authority trust store for the approved partition using the [AWS verification procedure](https://docs.aws.amazon.com/signer/latest/developerguide/image-verification.html). Render the policy below from independently controlled values, with an exact account, region and profile ARN. Reject unresolved placeholders, wildcard scopes or identities, permissive policies, stale revocation checks and unexpected subject digests. Fail on plugin, trust or network errors. Require negative tests against an unsigned object, an unauthorized signer, altered content and the wrong repository before trusting the workflow.

```json
{
  "version": "1.0",
  "trustPolicies": [{
    "name": "nexora-release",
    "registryScopes": ["<approved-ecr-host>/nx944-frontend", "<approved-ecr-host>/nx944-alpine"],
    "signatureVerification": {"level": "strict"},
    "trustStores": ["signingAuthority:aws-signer-ts"],
    "trustedIdentities": ["arn:aws:signer:<region>:<account>:/signing-profiles/<approved-profile>"]
  }]
}
```

Future signing job only, once per verified immutable reference. This writes an OCI signature and requires publication approval.

```sh
notation sign "$REFERENCE" --plugin com.amazonaws.signer.notation.plugin --id "$APPROVED_PROFILE_ARN"
```

Future independent verifier, with both references taken from the signed release record.

```sh
set -eu
notation policy import approved-policy.json
notation verify "$FRONTEND_REFERENCE"
notation verify "$BACKEND_REFERENCE"
```

6. **Bind configuration and prevent replay.** A different release approver signs a canonical, versioned release record containing the lock hash, checker and overlay hashes, exact references, approved source and builder evidence, verified policy hash, deployment environment, redacted configuration hash, secret version identifiers, issue and expiry times, rollback references and decision IDs. Use a non-exportable asymmetric KMS signing key with an independently pinned key ARN. For an ECC NIST P-256 signing key use ECDSA_SHA_256 and the 32 raw SHA-256 digest bytes with MessageType DIGEST in [KMS Sign](https://docs.aws.amazon.com/cli/latest/reference/kms/sign.html) and [KMS Verify](https://docs.aws.amazon.com/cli/latest/reference/kms/verify.html). Require SignatureValid, the expected key and algorithm, current approval and a non-replayed release ID. Keep credentials outside records and logs. Grant a separate explicit rollback authorization for older versions.
7. **Admission.** Verify again immediately before activation, including source, builder, registry, exact host-local digests, configuration and current risk decisions. Archive redacted results, signatures, scan IDs and approver identities in write-protected storage. Any discrepancy stops the release. A matching local hash cannot replace this workflow.

## 3. Restricted AWS verification runbook

This is a proposed change window on a **new disposable host**. No existing staging target, production DNS, real service configuration or live traffic is in scope.

1. Record the change ID, named operator and observer, UTC start and automatic teardown deadline (maximum four hours), account, region, dedicated VPC/subnet, spend cap and exact A/B source addresses. Require two controlled external clients with separate public IPv4 addresses and IPv6 addresses in different /56 prefixes. Use native IPv6. No shared NAT, CDN, ALB, host HTTP proxy or client VPN that masks both clients. Do not infer IPv6 success from IPv4.
2. Use a clean Linux amd64 EC2 host with kernel at least 6.12 for this Node/musl pair. Record kernel, Docker, Compose, CPU, credits, RAM, free disk and clock. Start with the [AWS plan](aws-plan.md) reference of two vCPUs and 4 GiB. Verify no subnet collision with 172.29.44.0/28. Require encrypted storage, IMDSv2, patched host and a separate restricted management channel. Allow inbound TCP 443 only from the two /32 and two /128 client addresses. Deny public HTTP, SSH and service ports 5000, 8080, 8081, 8443 and 27017. Permit required IPv6 control traffic under the network policy. No unrestricted inbound rule. Test a third non-allowlisted source for denial.
3. Prestage verified artifacts and tooling using the approved management plane. Use a fresh project and a separately reviewed fixture overlay applied after the locked files. Explicitly replace backend env_file with an empty list and remove its outbound network. Use synthetic environment values only. Attach backend solely to the internal app bridge, frontend to the dual-stack ingress bridge and app at 172.29.44.2, and MongoDB solely to app. Restrict frontend egress to required internal traffic and established responses. Deny workload access to metadata, external DNS, service endpoints, host credentials and the Docker socket. Confirm no external route from backend or fixture. Prove egress denial against a controlled test sink without probing real services. Use a pinned, verified MongoDB fixture image and ephemeral storage. Do not use compose.test.yaml, which switches to development mode.
4. Create a fresh single-member replica set rs0 at fixture:27017. Use NODE_ENV=production, PORT=5000, TRUSTED_PROXY_IPV4=172.29.44.2, CLIENT_URL=https://edge.test:8443, MONGODB_URI=mongodb://fixture:27017/nx9431?replicaSet=rs0, random disposable JWT material, 15m/7d expiries, GEMINI_API_KEY=fixture-only and NX943_ISOLATED=true. Mount the reviewed [test preload](readiness/provider.mjs) read-only at /opt/provider.mjs through NODE_OPTIONS=--import=/opt/provider.mjs. Pin its hash in the rehearsal record. Require startup failure for a mismatched namespace or missing preload file. Abort if any real credential, production env file, persistent data mount or unexpected network is present.
5. Use a short-lived test CA kept off-host. Mount only the edge.test leaf chain and leaf key read-only to non-root Nginx. Trust only the CA certificate on the test clients. The guard expects logical authority edge.test:8443. Map that authority to the host's physical 443 without changing SNI or Host. For example, with HOST_V4 and HOST_V6 supplied by the approved change record, run on both clients:

```sh
curl --noproxy '*' -4 --cacert ca.pem --connect-to "edge.test:8443:$HOST_V4:443" \
  -H 'X-Probe: 944' -H 'X-Forwarded-For: 192.0.2.99' -H 'X-Forwarded-Proto: http' \
  -H 'X-Forwarded-Host: wrong.test' -H 'Forwarded: for=192.0.2.99;proto=http' \
  --max-time 10 --fail https://edge.test:8443/api/health
curl --noproxy '*' -6 --cacert ca.pem --connect-to "edge.test:8443:[$HOST_V6]:443" \
  -H 'X-Probe: 944' --max-time 10 --fail https://edge.test:8443/api/health
```

6. Require both containers healthy within 120 seconds, loopback backend HEAD /health and Nginx 8081/index.html successful, root frontend assets available and external /api/health returning production and connected. Require valid TLS 1.2/1.3, correct SAN and chain, HSTS on API, and rejection with untrusted CA, wrong SNI and invalid Host. Test plain HTTP rejection. Verify direct backend access is unreachable externally and returns 403 with forged headers from a temporary untrusted internal peer. Remove that peer.
7. Compare each EXPRESS944 observation to the independently recorded source address, expected https and edge.test with Forwarded absent. Compare IPv6 numerically. Repeat spoof probes on both families. Record only pseudonymous client labels and comparison results in general logs. Restrict raw evidence and delete after review. A gateway, shared proxy IP or incorrect scheme fails the gate.
8. Use fresh limiter windows per family, keeping one backend process throughout each A/B pair. Pause external API polling during the quota sequence. Reproduce the [probe](readiness/proxy-probe.mjs) using the same physical connection mapping. A sends one health request, ten alternating malformed login/registration requests (400), then one of each (429), then 87 health successes. Request 101 must return 429 despite varying forwarded fields. Without restart B must get health 200, registration 201 and login 200. Repeat for IPv6. Verify secure cookie attributes and rotation, bad origin and CSRF 403, successful authorized refresh, ownership denial, unbuffered SSE, abort propagation and drain within 150 seconds. A client-side transport adaptation is required for the external port mapping. The Windows-only local runner is not an EC2 deployment command.
9. Disconnect only the disposable fixture, require health 503 within 60 seconds, restore its alias and require 200 within 120 seconds without an API restart. Exercise alarms and the rollback drill below. Remove ingress rules, tear down the disposable project, volumes, test keys, host and temporary access, verify absence and record costs before expiry. Never copy fixture environment or hooks into a real release.

The rehearsal validates physical port 443 with a test authority. Before any real-service traffic, separately require a reviewed synthetic canary with the intended canonical hostname and default HTTPS authority. The current fixture guard intentionally refuses that origin. Prepare a separately reviewed test-only configuration for it rather than bypassing the guard.

### Rehearsal controls and evidence

Before rendering, use a clean working copy without dotenv files, explicit synthetic interpolation inputs and a dummy NEXORA_ENV_FILE outside the tree. Never let Compose resolve a real default file. Require support for !reset and !override. Validate effective services, mounts, networks, non-root users, read-only roots, dropped capabilities, no-new-privileges and resource limits privately. Record only allowlisted non-secret fields. Verify signed fixture inputs separately. Use no-build, pull-never startup. A missing fixture overlay, missing import option or unexpected provider response must stop the test before client access. Keep operator credentials on the management plane.

Record effective host firewall and Docker forwarding paths for each family. Require same-family forwarding with no address replacement. From A and B separately record UTC, family, test ID, status and latency. Require three consecutive 200 responses per family from each client, then repeat with forged headers. Require verification failure with wrong hostname or CA, 403 for wrong HTTP Host with correct SNI, and no application response on blocked ports or from the third source. Check both TLS versions individually and reject older versions. Require two independent CANCEL944_OK observations per family. Any missing observation fails. Keep both families closed on failure pending a new scoped decision. Never widen Express trust.

Before real services, test DNS/SRV, certificate validation, replica failover and time handling against isolated substitutes. Rehearse certificate replacement, configuration validation, graceful reload and reversion with test keys. Separately review canonical DNS, public chain, renewal, browser cookies and restricted outbound rules. Keep live credentials in a managed secret store with scoped retrieval, rotation and audited access. Restrict host and Docker administration. Check image layers, logs and collected evidence for leakage using synthetic markers. Disable all fixture mounts, hooks and flags in the release configuration.

## 4. Operational acceptance and rollback

The following are **proposed thresholds awaiting named owner approval**. Record agreed values before testing. A missing measurement is an open gate. The 48-operation Alpine result (752 ms P95, 159.59 MiB peak, 6.512 s drain) and earlier 2.234 s same-host dump/restore are local controls only.

| Gate and owner | Required demonstration |
|---|---|
| Capacity / Performance lead | Compare A and D in separate isolated runs with F on identical host classes, 2 CPU and 768 MiB backend limit. Use separate approved windows if needed. Warm up 10 min, sustain 60 min at 12 completed operations/minute or higher, then 10 min at 18/minute. Equal mix of ready PDFs, authenticated incremental streams and project reads. Cap at six concurrent operations, demonstrate two simultaneous operations of each type. Use enough distinct authorized synthetic users and source groups to stay within unchanged limits. Count throttles and queue time. |
| Quality / Service owner | Measure scheduled start to completion per class, including PDF readiness and final SSE event. Require P95 ≤2 s, P99 ≤5 s, first delta P95 ≤1 s with the substitute, unexpected errors including 429 ≤0.5%, zero corrupt results or incomplete successful streams. Record sample counts and throughput by class. Exclude only declared fault and quota probes. Live provider latency requires separate approval and measurement. |
| Resources / SRE | Sample every 5 s. Mean CPU ≤75% of allocation, peak backend memory ≤614 MiB, final 10-minute mean memory ≤110% of first steady 10 minutes, free host disk ≥25%, no credit exhaustion, OOM, restart or forced kill. All active streams complete on SIGTERM, backend exits 0 within 150 s. Verify frontend drain within 130 s separately. |
| Backups / Data owner | Proposed RPO ≤15 min and RTO ≤60 min. Require continuous point-in-time coverage with lag ≤15 min, daily encrypted snapshots retained 35 days and an independently protected off-host copy. Test restricted restore and key access, failed backup alarms and deletion protection. Verify coverage daily and rehearse monthly and before schema changes. Require separate redacted evidence for the actual service policy. |
| Recovery / Data owner and SRE | Write timestamped synthetic markers every minute. Simulate host loss twice, restore independently to a clean host and new namespace. Measure loss from incident to newest continuous recovered marker and elapsed time from incident to validated service. Both runs must meet RPO/RTO. Match every collection, count, canonical content checksum and index definition at the selected point. Verify login, project ownership, reads, writes and SSE. Never restore over the source. |
| Monitoring / On-call lead | Probe each family every 60 s from dedicated allowed sources outside quota tests (use A/B outside their measurement windows). Collect health, 5xx, 429, P95, SSE aborts, worker faults, CPU, memory, disk, restarts, certificate lifetime and backup lag. No payloads, tokens or raw addresses in dashboards. Exercise each alarm with synthetic events, require delivery within 2 min of threshold and acknowledgement within 5 min, then escalate to secondary. |

Page and pause on two consecutive failed probes, missing telemetry for 2 min, 5xx or unexpected 429 above 1% over 5 min, P95 above the approved class limit for 5 min, CPU or memory above 85% for 5 min, disk below 20% free, backup gap above RPO or no daily backup for 25 h. Warn at 30 days to certificate expiry and block promotion at 14 days. Immediately isolate on identity, TLS, authorization, data integrity or secret failure, OOM or unexpected restart. Roll back if any critical failure occurs or a paused threshold persists for another 5 min.

### Rollout and stop procedure

1. After restricted testing, require separate signed real-service staging approval and a 24-hour healthy staging soak. No fixture may connect to those services. Agree live endpoint latency, error budgets and expected peak first. Block if peak exceeds tested capacity.
2. Require a separate public change decision. Keep one backend process. Start with operator-only access for 30 min, then an explicitly allowlisted pilot for 60 min, then general access only after a recorded review at each step. Require at least 100 representative operations per step, passing operational thresholds, healthy backups and zero critical events. Extend observation if samples are insufficient. Monitor for 24 h after opening. Never split traffic across independent in-memory limiters.
3. On stop, close ingress and freeze writes immediately. Confirm external denial within 5 min. Preserve redacted evidence and a protected recovery point. Drain safely, check schema compatibility and restore the signed prior pair, matched network, listener, trust settings and secret versions together. Restore data only if necessary with Data owner approval. Aim for verified private rollback within 15 min when no restore is needed.
4. Rehearse F0 + D0 only behind the original loopback 127.0.0.1:8080 and restricted tunnel with matching private mode and synthetic configuration. Verify the prior mode's fixture compatibility independently. Never reuse the production preload outside its guard. Confirm closed external ports, health, login, ownership, projects and streams. The older chain loses scheme and quota isolation. D and A0 are not automatic substitutes.
5. Keep traffic closed if checks fail. Public rollback requires an independently qualified signed TLS pair or a tested maintenance response with application access blocked. Demonstrate restoration of safe service within RTO. Maintenance alone does not satisfy recovery. Require incident lead and release owner approval before reopening.

## 5. Residual-risk decision register

All rows are **open, unaccepted**. Owners below are accountable roles, with individual assignees pending. Scope includes downstream environments of each build. Review by 5 January 2027 or before affected use, whichever comes first. No current waiver exists. Expiry below is the maximum proposed lifetime from a future signature, bounded by the change window and invalidated immediately by changed evidence, artifacts or controls. Hard gates have no waiver. On any listed trigger stop promotion and apply section 4 if active.

| ID and exposure | Artifacts and environment | Required mitigation and monitored evidence | Owner | Expiry | Stop or rollback trigger |
|---|---|---|---|---|---|
| R1 Vendor findings | F and F0, all uses | Match exact APK revisions to the [seven branch fixes](../security/container-release-review.md#frontend-vendor-reconciliation) and historical zlib fix. Keep raw counts. F0 evidence alone cannot clear F. | Product Security | On package or feed change | Missing fix or contradictory advisory |
| R2 Native PDF loading | A, D, A0, D0, all uses | RUSTSEC-2026-0659, 0650 and 0649 remain unresolved. Require feature and binary evidence or corrected canvas with serde_json ≥1.0.157. Keep worker isolation, track crashes, timeouts and native memory. | Backend lead and Security | 7 days | Reachable trigger, worker crash or memory breach |
| R3 Debian runtime | D and D0, comparison and private fallback | Track glibc CVE-2026-146837, 146838 and 84243 plus three Medium and 13 Low. Restrict access, patch supported base and requalify. | Platform Security | 7 days, private only | Wider exposure, applicable exploit or isolation loss |
| R4 npm supply chain | nx944-webbuild, debdeps, alpdeps and prune stages, prior equivalents and outputs, CI through production | Track bundled tar, promzard, glob, minimatch and selector parser. Require ephemeral secret-free builds, restricted sources, lock integrity, script review and corrected supported tooling. Monitor build logs and SBOM differences. | Build lead | 7 days | Unexpected download, script or material drift |
| R5 Debian builders | nx944-webbuild and nx944-debdeps, prior equivalents and outputs | Resolve Perl CVE-2026-151128, 151129, 148636, glibc and remaining [build matches](../security/container-release-review.md#build-stage-assessment). Retain evidence for zlib misattribution CVE-2026-76844 only where applicable. Verify libs stage and final inventory separately. | Build Security | 7 days | Unreviewed critical finding or lost builder isolation |
| R6 Platform support | A and A0, EC2 | Verify actual Node version, x64 kernel ≥6.12 and musl ≥1.2.5 for v24.24.0, native PNG and seven formats, DNS, TLS, timezone and failover tests. Monitor addon errors. | Platform lead | Hard gate | Unsupported host or failed native check |
| R7 Artifact substitution | All images, CI, registry and hosts | Require section 2 evidence, including trusted builder and source, signed configuration and revocation checks. | Release Engineering | Hard gate | Missing evidence, drift, expiry or revocation |
| R8 Proxy and TLS | F + A, AWS and live ingress | Enforce section 3, fixed peer, restricted bridge and host access. Monitor family probes, certificate and quota separation. | Network lead | Hard gate | Spoof accepted, source lost, bypass or TLS failure |
| R9 Shared quotas and single host | F + A, staging and production | NAT and IPv6 /56 sharing, counter resets and global AI cap remain. Monitor 429 and saturation. Require shared enforcement before scaling out. | Service owner | 7 days | Unplanned replica, repeated throttling or restart |
| R10 Secrets and external services | Hosts, fixtures, database and AI, all environments | Separate synthetic and live configurations, audit access and rotation, verify provider limits, redaction and egress. | Security lead | Hard gate | Leak, unexpected route or fixture crossover |
| R11 Data loss and downtime | Database, backup store and prior pair, staging and production | Verify backup age, restore checksums, schema compatibility and timed rollback with private fallback only. | Data owner | Hard gate | RPO/RTO miss or restore mismatch |
| R12 Capacity and blind spots | F + A, rehearsal through production | Enforce section 4 workload, alarm drills, staged access and staffed incident response. | SRE lead | Hard gate | Threshold breach or missing telemetry |

For each disposition attach the row ID, all full affected digests including build stages, environment, named accountable owner and independent approver, exposure, rationale, evidence links, controls, alert destination, UTC start and expiry, rollback trigger and signed decision (remediate, reject or explicitly accept where eligible). Missing fields or expired decisions block use. Never inherit acceptance from another digest or environment.

## 6. Single release checklist

Keep this as the decision record. Attach dated evidence, named reviewer and outcome to each item. All items remain pending. Authorization for one step grants no later permissions.

- [ ] Release Engineering verifies protected inventory, full archive linkage, lock and clean Compose render including missing-registry rejection. Record the actual private rollback set.
- [ ] Build and Security authenticate source and builder, review exact SBOMs and baseline findings R1–R5. For replacements issue new tags and lock, repeat all-stage scans, full suites, lint, build, native, browser, auth/admin, recovery and drain checks.
- [ ] Release owner names decision makers, records scoped dispositions and approves exact private repositories and transfer separately. Obtain signing approval and verify both signatures, negative controls and signed release record before admission.
- [ ] SRE, Data and Service owners sign thresholds, budget, timelines, incident contacts and stop authority. Obtain separate written AWS window approval including teardown.
- [ ] Platform and Security approve fixture overlay, client mapping, host support, egress denial, synthetic-only inputs and R6–R10 controls before opening restricted access.
- [ ] Network lead records both families, source comparisons, TLS, port denial, quotas, auth, SSE and health fault results. Verify canonical-origin canary separately.
- [ ] SRE and Data attach passing capacity, alarm, backup, independent restore and rollback reports, R11–R12 evidence and verified removal of all rehearsal resources.
- [ ] Security closes or records eligible decisions for every row. Verify live secret isolation, outbound policy, certificate lifecycle and absence of fixtures. Obtain independent real-service staging approval.
- [ ] Service owner records staging soak, live budgets and tested public fallback. Reverify signatures, expiry and configuration. Obtain explicit public approval for the exact release and window.
- [ ] Incident lead records each rollout checkpoint, 24-hour observation, unresolved actions and final close or rollback decision.
