#!/usr/bin/env bash
set -euo pipefail
repo=$PWD
poc=$repo/.github/bun-poc
work=$RUNNER_TEMP/bun-poc
mkdir -p "$work"/{context,reports,reference,candidate}
cd "$work"
git -C "$repo" archive HEAD client/package.json client/package-lock.json client/src client/tests \
  client/scripts client/public client/.oxlintrc.json client/index.html client/vite.config.js shared | tar -x -C context
sha256sum context/client/package*.json > reports/locks.sha256
python3 "$poc/compare.py" preflight
bash "$poc/tools.sh"
bash "$poc/scan.sh" installer
docker buildx create --name poc --driver docker-container --use --bootstrap \
  --driver-opt image=moby/buildkit@sha256:8733a13224e377fe2559853a728b8fe73f07aa810a159bfd8120b0e83750c483
export BUILDX_METADATA_PROVENANCE=max
epoch=$(git -C "$repo" show -s --format=%ct HEAD)
build() {
  docker buildx build --platform linux/amd64 --load --progress plain --target "$1" \
    --tag "poc:$1" --metadata-file "reports/$1.build.json" --build-arg "SOURCE_DATE_EPOCH=$epoch" \
    -f "$repo/client/Dockerfile.bun-experiment" context
  id=$(docker image inspect "poc:$1" --format '{{.Id}}')
  jq -e --arg id "$id" '."containerimage.config.digest"==$id and
    (."buildx.build.provenance"|type=="object")' "reports/$1.build.json"
  bash "$poc/scan.sh" "$1"
}
build tools
# Negative control uses an isolated manifest and the unmodified lock. Require
# an explicit frozen-lock rejection, never a network or executable failure.
mkdir negative
cp context/client/package-lock.json negative/
jq '.dependencies.react="0.0.0"' context/client/package.json > negative/package.json
if docker run --rm --network none -v "$work/negative:/input:ro" poc:tools \
    sh -ec 'cp /input/package*.json .; bun install --frozen-lockfile --ignore-scripts' \
    >reports/frozen-negative.log 2>&1; then
  echo "Installer accepted a mismatched manifest" >&2
  exit 1
fi
grep -Ei 'frozen|lockfile.*(change|match|out of date)' reports/frozen-negative.log
# Independent npm control on the same platform, never copied into the candidate.
docker run --name control -v "$work/context/client:/input:ro" -w /control \
  node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f \
  sh -ec 'cp /input/package*.json .; npm ci --cache=/cache --include=dev --ignore-scripts --no-audit --no-fund'
docker cp control:/control/node_modules reference/
docker cp control:/cache/_cacache/content-v2 .
build dependencies
docker create --name installed poc:dependencies /bin/true
docker cp installed:/app/client/node_modules candidate/
for file in package.json package-lock.json; do
  docker cp "installed:/app/client/$file" candidate/
  cmp "context/client/$file" "candidate/$file"
done
python3 "$poc/compare.py"
build builder
# Verify the final image independently in case a dependency layer was rebuilt.
docker create --name final-tree poc:builder /bin/true
docker cp final-tree:/app/client/node_modules ./final-modules
# Vite may leave an empty .vite-temp directory. Compare all files and links.
tree() {
  (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum &&
    find . -type l -printf '%p -> %l\n' | LC_ALL=C sort)
}
tree candidate/node_modules > installed.tree
tree final-modules > built.tree
diff -u installed.tree built.tree
sha256sum built.tree > reports/tree.sha256
docker export final-tree | tar -tf - > final-files
if grep -E '(^|/)node_modules/(npm|promzard|tar)(/|$)|(^|/)bin/(npm|npx)$' final-files; then exit 1; fi
docker run --rm --network none poc:builder sh -ec '
  for bin in npm npx; do if command -v "$bin"; then exit 1; fi; done
  for dep in @oxlint/binding @rolldown/binding lightningcss; do
    test -f "node_modules/$dep-linux-x64-musl/package.json"
  done
  sha256sum /usr/local/bin/node /usr/local/bin/bun
  test -s dist/index.html
  find dist -type f -print0 | sort -z | xargs -0 sha256sum
' > reports/assets.sha256
sed 's@  context/@  /usr/local/bin/@' reports/tools.sha256 | diff -u - <(head -n 2 reports/assets.sha256)
# Test-only side effects in a disposable writable container, never in any output image.
npm ci --prefix "$repo/.github/browser" --ignore-scripts --no-audit --no-fund
docker run -d --name tests --user 0 -v "$repo/.github/browser/node_modules:/browser:ro" \
  poc:builder sleep 1800
docker exec tests sh -ec 'apk add --no-cache chromium; mkdir -p /opt/google/chrome;
  ln -s "$(command -v chromium)" /opt/google/chrome/chrome'
docker network disconnect bridge tests
status=0
docker exec --user 65532:65532 -e NODE_PATH=/browser -e BROWSER_CHANNEL=chrome tests \
  node --test --test-concurrency=1 --test-reporter=spec --test-reporter-destination=stdout \
  --test-reporter=junit --test-reporter-destination=/tmp/results.xml || status=$?
docker cp tests:/tmp/results.xml reports/results.xml
(cd context/client && python3 "$repo/.github/check-results.py" "$work/reports/results.xml")
test "$status" = 0
sha256sum -c reports/locks.sha256
git -C "$repo" diff --exit-code HEAD -- ':(glob)**/package-lock.json'
for stage in tools dependencies builder; do
  jq -r '.Results[].Packages[]? | [.Name,.Version,.FilePath] | @json' "reports/$stage.trivy.json" \
    | LC_ALL=C sort > "reports/$stage.packages"
done
(cd reports && sha256sum archives.sha256 tools.sha256 tree.sha256 locks.sha256 reference.json candidate.json \
  delta.json assets.sha256 *.packages > reproducible.sha256)
