#!/usr/bin/env bash
set -euo pipefail
export VARIANT=$1
export NODE_PATH="$PWD/.github/browser/node_modules" BROWSER_CHANNEL=chromium
export FIXTURE_SECRET
FIXTURE_SECRET=$(openssl rand -hex 48)
echo "::add-mask::$FIXTURE_SECRET"
dc=(docker compose -p nx92verify -f compose.yaml -f compose.test.yaml -f .github/docker/compose.verify.yaml)
cleanup() {
  local status=$?
  trap - EXIT
  "${dc[@]}" ps -a > "reports/$VARIANT.ps.txt" || status=1
  if ((status)); then
    echo "::error::Check $VARIANT service health, container exits and smoke output"
    "${dc[@]}" logs --tail 60 --no-color
  fi
  "${dc[@]}" down -v --remove-orphans --timeout 10
  exit "$status"
}
trap cleanup EXIT
"${dc[@]}" config -q
"${dc[@]}" up --no-build --pull never --wait --wait-timeout 180
for service in frontend backend fixture; do
  cid=$("${dc[@]}" ps -q "$service")
  [[ $(docker inspect -f '{{.State.Health.Status}}' "$cid") == healthy ]]
done
timeout 6m node docs/deployment/smoke.mjs | tee "reports/$VARIANT.smoke.txt"
