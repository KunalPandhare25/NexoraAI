# Phase 9.4.4 — Trusted ingress and client quotas

29 December 2026 IST · Linux amd64 · Local production-mode verification

The [Phase 9.4.3 failures](production-readiness.md) were a lost HTTPS scheme and a quota shared by independent clients. Both pass with the candidate topology in isolation. **Real-service staging and public production remain NO-GO.** This review does not authorize a change to the existing private AWS deployment.

## Intended AWS path

```text
Client IPv4 or IPv6
  → EC2 native TCP 443, source-preserving Docker forwarding
  → frontend Nginx TLS 8443 (only HTTP proxy)
  → private app bridge, source 172.29.44.2
  → Express backend:5000
```

This is a single Linux host, one frontend and one backend process. No upstream HTTP load balancer, CDN, host HTTP proxy, PROXY protocol, or second TLS terminator is trusted. The previous extra TLS edge converted HTTPS to HTTP before the frontend. The candidate terminates TLS in the frontend itself. TLS ends at Nginx. The app bridge carries private HTTP and assumes a trusted host and Docker control plane.

- [Production overlay](../../compose.ingress.yaml) extends [base Compose](../../compose.yaml). It replaces the loopback publication with TCP 443 to 8443 and separates the frontend public network, internal app bridge and backend outbound bridge. The backend publishes no port. The app subnet is 172.29.44.0/28 with dynamic allocation restricted to 172.29.44.8/29. The frontend address 172.29.44.2 is reserved outside that pool. Do not attach unrelated workloads. Resolve any subnet conflict by changing the bridge, fixed address and trusted peer together.
- Use only an approved immutable frontend/backend pair. The base build still points to the Debian Dockerfile. The overlay does not select Alpine or authorize a deployment. Set CLIENT_URL to the exact externally served HTTPS origin with canonical authority. Use the protected runtime environment file and set NEXORA_TLS_DIR to a restricted directory outside source control with fullchain.pem and privkey.pem readable by the non-root Nginx user. Only Nginx mounts that directory, read-only. Provide certificate rotation and reload procedures before release.
- [TLS listener](../../client/production-listen.conf) replaces the image's default development listener. It accepts TLS 1.2/1.3 on IPv4 and IPv6. The local health listener binds 127.0.0.1:8081 and serves only /index.html. Direct API traffic cannot use it. No TLS private key or test provider is copied into an image.
- Restrict public application ingress to TCP 443. Block direct access to 5000, 8080, 8081 and 8443 at the host and security groups. Preserve the actual source address through native same-family forwarding. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/) can translate IPv6 traffic to IPv4 through a userland proxy. Verify source preservation with independent external IPv4 and IPv6 clients on the target host before enabling either family. A gateway address replacing all client addresses fails this gate. Do not repair it by trusting additional request headers.
- The production overlay requires Compose support for !override. The merged configuration was validated with synthetic inputs. The isolated harness used separate internal client and application networks without publishing ports, plus a disposable database. It exercised the same TLS listener and fixed proxy address. EC2, external DNS, a public certificate and host-port translation were not exercised.

## Trust and enforcement

[Frontend Nginx](../../client/nginx.conf) discards Forwarded, X-Real-IP and X-Forwarded-Port. It replaces X-Forwarded-For with one TLS socket address, X-Forwarded-Proto with its own scheme and X-Forwarded-Host with the request authority. It never appends a supplied address chain. Host and forwarded host must both match the configured authority at the API. Static files do not provide identity or authorization. Proxy buffering remains off and client disconnects propagate upstream.

[Express ingress](../../server/src/middleware/ingress.js) runs before CORS, logging, body parsing, authentication and quotas. Production requires a single private IPv4 address via TRUSTED_PROXY_IPV4. The trust callback accepts only hop zero matching that exact address, including its IPv4-mapped socket form. A private subnet, hop count alone and unrestricted proxy trust are prohibited. This follows [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies/).

A non-proxy peer, a residual Forwarded header, a missing, scoped or multi-address client field, an authority mismatch, a non-HTTPS scheme or inconsistent Express identity yields 403. The sole direct exception is loopback HEAD /health for Docker. Production startup fails without a valid peer. Nginx is a trusted component. An attacker controlling the frontend, host or Docker network could falsify attribution and is outside this boundary.

Existing limiter and auth policies are unchanged. The global API limit is 100 requests per 15 minutes, auth routes allow 60, and registration and login share a 10-attempt credential budget. Endpoint-specific limits remain active. The limiter uses separate IPv4 addresses and its existing IPv6 /56 grouping. Users behind one NAT or in a common IPv6 prefix can share a budget. The global AI capacity cap intentionally spans clients. In-memory counters reset on restart and are per process. Multiple replicas need a shared, reviewed store or equivalent enforcement.

## Verification

The [unit tests](../../server/tests/ingress.test.js) cover peer selection, forwarded-field validation, address keys and disabled development trust. The [production runner](readiness/run.mjs) with [client probes](readiness/proxy-probe.mjs) uses a temporary CA and hostname-validated TLS. The [provider preload](readiness/provider.mjs) records synthetic Express request metadata and observes cancellation. No application diagnostic endpoint was added. Use the following command from the repository root on the local Docker Desktop test host with the verified tags, OpenSSL and Node 24 or later.

```sh
node docs/deployment/readiness/run.mjs --proxy
```

The runner checks candidate ID prefixes. Recheck complete digests and update the expected prefixes for future builds. Without --proxy it retains the Phase 9.4.3 historical control. Never use the fixture overlay or provider preload with a real deployment.

### Results for both candidate backends

| Check | Phase 9.4.3 | Phase 9.4.4 |
|---|---|---|
| Scheme at backend | http | Express protocol https, secure true, hostname edge.test, authority edge.test:8443 |
| Client A exhausts total API limit | 429 | 429 on request 101, despite changing spoofed addresses |
| Independent client B's next request | 429 | 200 on first health request |
| B can authenticate after A exhausts the credential budget | Shared proxy identity | Registration 201 and login 200 |
| Direct backend request with otherwise correct forwarding fields | No production peer guard | 403 from an untrusted container on the API network |

The same checks passed four times across two backend images and two address families. Express recorded the following synthetic clients, with Forwarded absent. Each client supplied a forged host, scheme, address chain and Forwarded value in the proxy headers. A separate incorrect HTTP Host returned 403. The initial wrong-host probe also changed TLS SNI and failed certificate validation before reaching HTTP. The corrected probe keeps SNI at edge.test while varying HTTP Host. Certificate verification stayed on throughout. Negative controls rejected an untrusted CA and a wrong TLS hostname.

| Family | A | B |
|---|---|---|
| IPv4 | 172.29.45.10 | 172.29.45.11 |
| IPv6 | fd94:44:1:100::10 | fd94:44:1:200::11 |

A alternated ten invalid registration and login requests that reached validation (400). Subsequent login and registration each returned 429. B then completed the successful requests above. The API test included the credential requests in the total. Unit coverage verifies IPv6 grouping within and across /56 prefixes. The proxy regression required two cancellations per backend to reach the substitute's abort signal. Loopback 8081 served the frontend probe and plain 8080 refused connections in TLS mode.

| Test | Result |
|---|---|
| Full backend suite on each candidate with networking disabled | 158/158 on Debian and 158/158 on Alpine, no skips. Includes ownership, authorization and all seven document formats. |
| Serial frontend suite with Edge | 91/91, no skips. Frontend lint and Vite production build exited 0. |
| Production authentication | Both cookies were Secure, HttpOnly, SameSite=None, host-only and scoped to /api/auth. Refresh rotated the pair. Wrong-origin registration and refresh, empty CSRF and incorrect CSRF returned 403. |
| Production workload on Debian | 48/48 successful in 28.72 s, P95 733 ms, peak 164.83 MiB, mean CPU 14.56%, SIGTERM drain 6.576 s. |
| Production workload on Alpine | 48/48 successful in 28.74 s, P95 752 ms, peak 159.59 MiB, mean CPU 20.18%, SIGTERM drain 6.512 s. |

Each isolated run used two CPUs and 768 MiB, with 16 PDF uploads reaching ready state, 16 authenticated SSE streams with incremental output and 16 project reads. Both additional in-flight shutdown streams completed. Zero OOM kills or restarts, exit 0. These bounded checks use the [prior measurement method](production-readiness.md#bounded-load-results) and do not establish sustained capacity. No Atlas or Gemini services were used.

### New images and unfiltered Docker Scout scans

All tags below use the suffix `:proxy`. The last five are build targets. Counts apply individually and overlap across stages.

| Repository | Image ID prefix | Critical | High | Medium | Low | Unspecified |
|---|---|---:|---:|---:|---:|---:|
| nx944-frontend | ba9a1855574b | 0 | 3 | 1 | 0 | 3 |
| nx944-debian | d0d4011a3d6b | 0 | 3 | 3 | 13 | 3 |
| nx944-alpine | a7d9311a8f79 | 0 | 0 | 0 | 0 | 3 |
| nx944-webbuild | 01b3946a855a | 2 | 28 | 14 | 42 | 2 |
| nx944-debdeps | 820cf88a6e38 | 2 | 28 | 14 | 42 | 5 |
| nx944-alpdeps | 1b17606c174a | 0 | 23 | 6 | 0 | 3 |
| nx944-prune | 84aedf78ffca | 0 | 23 | 6 | 0 | 3 |
| nx944-libs | b00c71cf76fd | 0 | 0 | 0 | 0 | 0 |

Full local runtime index digests:

- Frontend `sha256:ba9a1855574b61b8a128af882afa44736ca83eff9331eb1491a425960db03e8d`
- Debian `sha256:d0d4011a3d6bf415a8870620cab227f6d77cd8a9cf23d2fa3fcb95079b97cebb`
- Alpine `sha256:a7d9311a8f79ad094ba9c57a13c1211d57fce47a36b62f0c8bf7c85ac3875be5`

Built locally from the project root with the frontend Dockerfile and both server Dockerfiles. Scanned with `docker scout cves local://<repository>:proxy`. No filtering or exceptions. The seven frontend advisory IDs and three Alpine Rust advisories recur. Retain the [Phase 9.4.2 register](../security/container-release-review.md#final-risk-register) and verify applicability against the exact artifacts before promotion. The proxy fix does not resolve the Debian glibc, native Rust or build-stage issues. Target-host validation, signed provenance, operational capacity, recovery objectives and documented owner dispositions remain open. No risks accepted.

### Development and rollback

Without the ingress overlay, Nginx retains HTTP 8080 and base Compose publishes only 127.0.0.1:8080. Development Express ignores forwarding headers. The SSH tunnel therefore continues to use the private loopback route with no client attribution promise. Use development mode and the matching loopback origin. Production requires the TLS listener and dedicated peer.

The separate private integration project used loopback 19444 to avoid disturbing port 8080. Browser smoke passed all seven document formats, routing, guest streaming and cancellation, login and refresh, projects, document ingestion, authenticated streaming, regeneration, sharing, PDF export, memory, admin authorization, analytics, monitoring and logout. This exercised the SSH tunnel's HTTP target, without opening a real SSH connection.

Rollback requires reverting the frontend, backend and network configuration as a unit behind the original private boundary. Retained local IDs include 2954bbafbebd (frontend), 4e56e0054b33 (hardened backend) and b1b091de0e6f (Alpine). Reverting to the earlier chain reintroduces the known proxy failure. Do not use it as a public fallback.
