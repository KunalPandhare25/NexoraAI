#!/usr/bin/env bash
# Execute from an empty, job-local working directory.
set -euo pipefail
fetch() {
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 3 "$1" -o "$2"
  echo "$3  $2" | sha256sum -c -
}
node=https://nodejs.org/dist/v24.24.0
bun=https://github.com/oven-sh/bun/releases/download/bun-v1.5.0
fetch https://raw.githubusercontent.com/nodejs/release-keys/aa9c60e03ede6da1e133786ee621a6083b3a5e71/gpg-only-active-keys/pubring.kbx node.kbx 1a27df3b391ebb75841536d27cc649c2baca2b8ad6588eb035b42e492c7bfab7
fetch https://github.com/robobun.gpg robobun.asc 055e269809b16331442a12958e57f1a7ec3b39c1ad206acb6d26bcafb2bea4a7
gpg --batch --dearmor -o bun.gpg robobun.asc
verify() {
  local url=$1 key=$2 name=$3 hash=$4 fingerprint=$5 manifest=$6
  fetch "$url/SHASUMS256.txt.asc" "$name.asc" "$manifest"
  gpgv --keyring "./$key" --status-fd 1 --output "$name.sums" "$name.asc" > "reports/$name.signature"
  grep -F "[GNUPG:] VALIDSIG $fingerprint " "reports/$name.signature"
  grep -Fx "$hash  $name" "$name.sums"
  fetch "$url/$name" "$name" "$hash"
  sha256sum "$name" >> reports/archives.sha256
}
verify "$node" node.kbx node-v24.24.0-linux-x64-musl.tar.xz \
  7b35d1d9da56face34504facaebbcdc8118cfcd691d20ae7cf23eeffac6fa595 \
  5BE8A3F6C8A5C01D106C0AD820B1A390B168D356 c72c1756262c6a8e044c73da5773727c8a693a5d30122216afd2e13ffee52e18
verify "$bun" bun.gpg bun-linux-x64-musl.zip \
  f8fbc2b0bdb495733e70306a627e4ea86d82ae6d4193b7f0a1c941a7c33f7d71 \
  F3DCC08A8572C0749B3E18888EAB4D40A7B22B59 144b37d16608a8b6e819333651b598f3ded8f5af722f5ade4cd8233cf8dd0fbe
tar -xOf node-v24.24.0-linux-x64-musl.tar.xz node-v24.24.0-linux-x64-musl/bin/node > context/node
unzip -p bun-linux-x64-musl.zip bun-linux-x64-musl/bun > context/bun
chmod 755 context/node context/bun
grep -qw avx2 /proc/cpuinfo
for tool in context/node context/bun; do
  readelf -h "$tool" | grep 'X86-64'
  readelf -l "$tool" > "reports/${tool##*/}.elf"
  if grep -q INTERP "reports/${tool##*/}.elf"; then
    grep -F '/lib/ld-musl-x86_64.so.1' "reports/${tool##*/}.elf"
  else
    # A static executable must not require shared libraries.
    readelf -d "$tool" > "reports/${tool##*/}.dynamic"
    if grep -q NEEDED "reports/${tool##*/}.dynamic"; then exit 1; fi
  fi
done
sha256sum context/node context/bun > reports/tools.sha256
fetch https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-64bit.tar.gz trivy.tar.gz c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6
tar -xzf trivy.tar.gz trivy
./trivy image --download-db-only
./trivy --version > reports/scanner.txt
