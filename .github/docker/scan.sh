#!/usr/bin/env bash
set -euo pipefail
root=$PWD
work=$(mktemp -d)
cd "$work"
curl -fsSL --retry 3 https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz -o trivy.tar.gz
echo 'c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6  trivy.tar.gz' | sha256sum -c -
tar -xzf trivy.tar.gz trivy
./trivy image --download-db-only
./trivy --version | tee -a "$root/reports/versions.txt"
reports="$root/reports"
failed=0
while read -r name; do
  json="$reports/$name.trivy.json"
  echo "::group::Scan $name"
  if ! ./trivy image --image-src docker --scanners vuln --list-all-pkgs --skip-db-update \
      --format json --output "$json" "nxverify/$name:$GITHUB_SHA" ||
     ! ./trivy convert --format cyclonedx --output "$reports/$name.cdx.json" "$json"; then
    echo "::error::Trivy scan or conversion failed for $name"
    failed=1
  fi
  echo "::endgroup::"
done < "$reports/images.txt"
python3 "$root/.github/docker/gate.py" "$reports"
exit "$failed"
