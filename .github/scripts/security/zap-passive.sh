#!/usr/bin/env bash
set -euo pipefail
umask 077
reports="$RUNNER_TEMP/dast"
scratch=$(mktemp -d "$RUNNER_TEMP/p6-dast-XXXXXXXX")
project=${scratch##*/}
project=${project,,}
proxy="$project-zap"
compose=()

cleanup() {
  docker rm -f "$proxy" > /dev/null 2>&1 || true
  if (( ${#compose[@]} )); then "${compose[@]}" down --volumes; fi
  rm -rf -- "$scratch"
}
trap cleanup EXIT

if [[ "$APP" == angular ]]; then
  recipe=olympic
  origin=http://web
else
  recipe=workshop
  origin=http://app:8080
  export WORKSHOP_DB_ADMIN_PASSWORD_FILE="$scratch/admin" WORKSHOP_DB_APP_PASSWORD_FILE="$scratch/app"
  for path in "$WORKSHOP_DB_ADMIN_PASSWORD_FILE" "$WORKSHOP_DB_APP_PASSWORD_FILE"; do
    openssl rand -hex 32 | tr -d '\n' > "$path"
    chmod 0444 "$path"
  done
  export DAST_SCHEMA
  DAST_SCHEMA=$(realpath "$PROJECT_PATH/db/00001_0.0.0_init_create.sql")
fi

# Seuls des chemins locaux sont acceptés par la recette de lecture.
paths=$(yq -o=json '.paths[strenv(APP)]' .github/config/zap.yaml | jq -er '
  if type == "array" and length > 0 and all(.[]; type == "string" and test("^/[a-zA-Z0-9._/-]*$"))
  then .[] else error("Chemins de recette ZAP invalides") end')
urls=()
while IFS= read -r path; do
  urls+=("$origin$path")
done <<< "$paths"

docker pull "$ZAP_IMAGE"
compose=(
  docker compose --env-file /dev/null -p "$project"
  -f "docker/$recipe/docker-compose.yml"
  -f ".github/config/dast/$recipe.compose.yml"
)
"${compose[@]}" up --no-build -d --wait --wait-timeout 180
network="${project}_default"
test "$(docker network inspect --format '{{.Internal}}' "$network")" = true

key=$(openssl rand -hex 32)
echo "::add-mask::$key"
docker run -d --pull=never --no-healthcheck --network "$network" --name "$proxy" "$ZAP_IMAGE" \
  zap.sh -daemon -silent -host 127.0.0.1 -port 8080 -config "api.key=$key"
api() {
  docker exec "$proxy" curl --noproxy '*' -fsS --max-time 10 -H "X-ZAP-API-Key: $key" "http://127.0.0.1:8080/JSON/$1"
}
for _ in {1..60}; do
  if api core/view/version/ > "$reports/version.json" 2>/dev/null; then break; fi
  sleep 2
done
jq -e '.version | type == "string" and length > 0' "$reports/version.json" > /dev/null
api 'core/action/setMode/?mode=safe' | jq -e '.Result == "OK"' > /dev/null
api core/view/mode/ | jq -e '.mode == "safe"' > /dev/null
api pscan/view/scanOnlyInScope/ | jq -e '.scanOnlyInScope == "false"' > /dev/null
api pscan/view/scanners/ > "$reports/rules.json"
jq -e 'any(.scanners[]?; (.enabled | tostring) == "true")' "$reports/rules.json" > /dev/null

for url in "${urls[@]}"; do
  status=$(docker exec "$proxy" curl --silent --show-error --max-time 15 --noproxy '' \
    --proxy http://127.0.0.1:8080 --output /dev/null --write-out '%{http_code}' "$url")
  test "$status" = 200
done
api core/view/messages/ | jq '[.messages[] |
  (.requestHeader | split("\r\n")[0] | split(" ")) as $request |
  (.responseHeader | split("\r\n")[0] | split(" ")[1] | tonumber) as $status |
  select($status > 0) | {method:$request[0], url:$request[1], status:$status}]' > "$reports/requests.json"
jq -e --argjson count "${#urls[@]}" 'length == $count' "$reports/requests.json" > /dev/null
for url in "${urls[@]}"; do
  jq -e --arg url "$url" 'any(.[]; .method == "GET" and .url == $url and .status == 200)' \
    "$reports/requests.json" > /dev/null
done

for _ in {1..60}; do
  queued=$(api pscan/view/recordsToScan/ | jq -er '.recordsToScan | tonumber')
  active=$(api pscan/view/currentTasks/ | jq -er '.currentTasks | arrays | length')
  if (( queued == 0 && active == 0 )); then break; fi
  sleep 2
done
(( queued == 0 && active == 0 ))
api alert/view/alerts/ > "$reports/alerts.json"
jq -e '.alerts | type == "array" and all(.[]; .risk | IN("High", "Medium", "Low", "Informational"))' \
  "$reports/alerts.json" > /dev/null
jq --slurpfile findings "$reports/alerts.json" \
  '. + {complete:true, finishedAt:(now | todateiso8601), alerts:($findings[0].alerts|length),
    high:([$findings[0].alerts[] | select(.risk == "High")]|length)}' "$reports/result.json" > "$reports/result-complete.tmp"
mv "$reports/result-complete.tmp" "$reports/result.json"
