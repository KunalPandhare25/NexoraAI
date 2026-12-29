#!/usr/bin/env bash
set -euo pipefail
export BUILDX_METADATA_PROVENANCE=max
export SOURCE_DATE_EPOCH
SOURCE_DATE_EPOCH=$(git show -s --format=%ct HEAD)

build() {
  local family=$1 file=$2 target=${3:-} name=$1${3:+-$3}
  local cache="$RUNNER_TEMP/nx-cache/$family"
  local args=()
  if [[ -f "$cache/index.json" ]]; then
    args+=(--cache-from "type=local,src=$cache")
  fi
  if [[ -n "$target" ]]; then
    args+=(--target "$target")
  elif [[ "$GITHUB_EVENT_NAME" == push && "$GITHUB_REF" == refs/heads/main ]]; then
    args+=(--cache-to "type=local,dest=$RUNNER_TEMP/nx-next/$family,mode=max")
  fi
  echo "::group::Build $name"
  local tag="nxverify/$name:$GITHUB_SHA"
  docker buildx build --platform linux/amd64 --load --progress plain \
    --file "$file" --tag "$tag" --metadata-file "reports/$name.build.json" \
    --label "org.opencontainers.image.revision=$GITHUB_SHA" \
    --label "org.opencontainers.image.source=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" \
    --build-arg "SOURCE_DATE_EPOCH=$SOURCE_DATE_EPOCH" "${args[@]}" .
  echo "::endgroup::"
  docker image inspect "$tag" --format '{{.Os}}/{{.Architecture}} {{.Id}} {{.Config.User}}' > "reports/$name.image"
  read -r platform id user < "reports/$name.image"
  [[ "$platform" == linux/amd64 ]]
  jq -e --arg id "$id" '."containerimage.config.digest" == $id and
    (."buildx.build.provenance" | type == "object")' "reports/$name.build.json" >/dev/null
  if [[ -z "$target" ]]; then
    case "$family:$user" in
      frontend:nginx|debian:65532:65532|alpine:65532:65532) ;;
      *) echo "::error::Unexpected runtime user for $name"; exit 1 ;;
    esac
  fi
  echo "$name" >> reports/images.txt
}

build frontend client/Dockerfile build
build frontend client/Dockerfile
build debian server/Dockerfile dependencies
build debian server/Dockerfile
for stage in dependencies libraries production; do
  build alpine server/Dockerfile.alpine "$stage"
done
build alpine server/Dockerfile.alpine

if [[ -d "$RUNNER_TEMP/nx-next" ]]; then
  if [[ -d "$RUNNER_TEMP/nx-cache" ]]; then
    mv "$RUNNER_TEMP/nx-cache" "$RUNNER_TEMP/nx-previous"
  fi
  mv "$RUNNER_TEMP/nx-next" "$RUNNER_TEMP/nx-cache"
fi
