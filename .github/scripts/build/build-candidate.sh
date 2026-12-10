#!/usr/bin/env bash
set -euo pipefail
context="$PROJECT_PATH"
report=candidate
case "$COMPONENT" in
  angular)
    image=olympic-games
    dockerfile=docker/olympic/Dockerfile
    version=$(jq -er .version "$context/package.json")
    ;;
  spring-boot)
    image=workshop-organizer
    dockerfile=docker/workshop/Dockerfile
    version=$(sed -nE "s/^version *= *['\"]([^'\"]+)['\"]$/\1/p" "$context/build.gradle")
    ;;
  postgres)
    image=workshop-postgres
    report=postgres-candidate
    db=$(WORKSHOP_DB_ADMIN_PASSWORD_FILE=/dev/null WORKSHOP_DB_APP_PASSWORD_FILE=/dev/null \
      docker compose -f docker/workshop/docker-compose.yml config --format json | jq -ec '.services.db')
    version=$(jq -er '.image | capture("^workshop-postgres:(?<version>[0-9]+[.][0-9]+)$").version' <<< "$db")
    context=$(jq -er '.build.context' <<< "$db")
    file=$(jq -er '.build.dockerfile' <<< "$db")
    dockerfile="$context/$file"
    ;;
  *)
    echo "Composant inconnu : $COMPONENT" >&2
    exit 1
    ;;
esac
test -n "$version"

directory="$RUNNER_TEMP/candidates"
mkdir -p "$directory"
archive="$directory/$image.tar"
layout="$RUNNER_TEMP/layout-$image"
docker buildx build --platform linux/amd64 --provenance=false --sbom=false \
  --label "org.opencontainers.image.source=$GITHUB_SERVER_URL/$GITHUB_REPOSITORY" \
  --label "org.opencontainers.image.revision=$GITHUB_SHA" \
  --label "org.opencontainers.image.version=$version" \
  --output "type=oci,dest=$archive" -f "$dockerfile" "$context"

mkdir "$layout"
tar -xf "$archive" -C "$layout"
manifest=$(skopeo inspect --raw "oci:$layout" | sha256sum)
digest="sha256:${manifest%% *}"
config=$(jq -er '.config.digest' "$layout/blobs/sha256/${digest#sha256:}")
skopeo copy "oci:$layout" "docker-daemon:$image:p6-ci"
test "$(docker image inspect --format '{{.Id}}' "$image:p6-ci")" = "$config"

jq -n --arg app "$image" --arg version "$version" --arg sha "$GITHUB_SHA" --arg digest "$digest" \
  '{application:$app, version:$version, commit:$sha, platform:"linux/amd64", digest:$digest}' \
  > "$directory/$report.json"
printf 'image-name=%s\ndigest=%s\n' "$image" "$digest" >> "$GITHUB_OUTPUT"
