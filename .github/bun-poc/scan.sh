#!/usr/bin/env bash
set -euo pipefail
stage=$1
out=reports/$stage
if [[ $stage == installer ]]; then
  # Explicit advisory identity for the standalone Bun executable. This is
  # supplemental, never a replacement for image detection or embedded-code review.
  jq -n --arg hash "$(sha256sum context/bun | cut -d' ' -f1)" \
    --arg node "$(sha256sum context/node | cut -d' ' -f1)" '{
    bomFormat:"CycloneDX", specVersion:"1.5", version:1,
    components:[{type:"application",name:"bun",version:"1.5.0",
      "bom-ref":"pkg:npm/bun@1.5.0",purl:"pkg:npm/bun@1.5.0",
      hashes:[{alg:"SHA-256",content:$hash}],
      externalReferences:[{type:"distribution",url:"https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-linux-x64-musl.zip"}]},
      {type:"application",name:"node",version:"24.24.0","bom-ref":"pkg:generic/node@24.24.0",
       purl:"pkg:generic/node@24.24.0",hashes:[{alg:"SHA-256",content:$node}],
       externalReferences:[{type:"distribution",url:"https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64-musl.tar.xz"}]}]
  }' > "$out.cdx.json"
  ./trivy sbom --skip-db-update --scanners vuln --list-all-pkgs --format json \
    --output "$out.trivy.json" "$out.cdx.json"
  jq -e 'any(.Results[].Packages[]?; .Name=="bun" and .Version=="1.5.0")' "$out.trivy.json"
else
  ./trivy image --image-src docker --skip-db-update --scanners vuln --list-all-pkgs \
    --format json --output "$out.trivy.json" "poc:$stage"
  ./trivy convert --format cyclonedx --output "$out.cdx.json" "$out.trivy.json"
  jq --slurpfile binaries reports/installer.cdx.json \
    '.components += $binaries[0].components' "$out.cdx.json" > "$out.with-tools.cdx.json"
  jq -e '.components | length > 0' "$out.cdx.json"
  jq -e '[.Results[].Packages[]?.Name] | index("musl") and
    (index("npm")==null and index("promzard")==null and index("tar")==null)' "$out.trivy.json"
  if [[ $stage != tools ]]; then
    jq -e 'any(.Results[].Packages[]?; .Name=="vite")' "$out.trivy.json"
  fi
fi
jq -e '(.Results|length)>0 and all(.Results[].Vulnerabilities[]?;
  .Severity=="MEDIUM" or .Severity=="LOW" or .Severity=="UNKNOWN")' "$out.trivy.json"
