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
elif [[ "$APP" == spring-boot ]]; then
  recipe=workshop
  origin=http://app:8080
  export WORKSHOP_DB_ADMIN_PASSWORD_FILE="$scratch/admin" WORKSHOP_DB_APP_PASSWORD_FILE="$scratch/app"
  for path in "$WORKSHOP_DB_ADMIN_PASSWORD_FILE" "$WORKSHOP_DB_APP_PASSWORD_FILE"; do
    openssl rand -hex 32 | tr -d '\n' > "$path"
    chmod 0444 "$path"
  done
  export DAST_SCHEMA
  DAST_SCHEMA=$(realpath "$PROJECT_PATH/db/00001_0.0.0_init_create.sql")
else
  echo "Application DAST inconnue : $APP" >&2
  exit 1
fi

requests=$(yq -o=json '.requests[strenv(APP)]' .github/config/zap.yaml | jq -ce '
  def local_path: . == "/api/workshops/{workshopId}" or
    (test("^/[a-zA-Z0-9._/-]*(\\?limit=[0-9]+)?$") and (contains("//") or contains("..") | not));
  if type == "array" and length > 0 and all(.[];
    (.path | local_path) and (.method | IN("GET","POST")) and
    (.status | type == "number") and ((.bytes // 0) | . == floor and . >= 0 and . <= 1048577) and
    ((.mediaType // "application/json") | IN("application/json","text/plain")))
  then .[] else error("Parcours de recette ZAP invalide") end')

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

: > "$scratch/expected.jsonl"
workshop_id=''
observed_all=true
while IFS= read -r request; do
  read -r method path expected < <(jq -r '[.method,.path,.status] | @tsv' <<< "$request")
  if [[ "$path" == '/api/workshops/{workshopId}' ]]; then
    path="/api/workshops/$workshop_id"
  fi
  url="$origin$path"
  options=(--request "$method")
  : > "$scratch/body"
  if [[ "$method" == POST ]]; then
    jq -j 'if has("bytes") then "x" * .bytes
           elif (.body | type) == "object" then .body | tojson else .body end' <<< "$request" > "$scratch/body"
    media=$(jq -r '.mediaType // (if has("bytes") then "text/plain" else "application/json" end)' <<< "$request")
    options+=(--header "Content-Type: $media" --header 'Expect:' --data-binary @-)
  fi
  bytes=$(wc -c < "$scratch/body")
  jq -cn --arg method "$method" --arg url "$url" --argjson status "$expected" --argjson bytes "$bytes" \
    '{method:$method, url:$url, status:$status, bytes:$bytes}' >> "$scratch/expected.jsonl"
  status=$(docker exec -i "$proxy" curl --silent --show-error --max-time 15 --noproxy '' \
    --proxy http://127.0.0.1:8080 --output /tmp/p6-response --write-out '%{http_code}' \
    "${options[@]}" "$url" < "$scratch/body")
  if [[ "$status" != "$expected" ]]; then
    echo "::error::$method $url ($bytes octets) : HTTP $status, attendu $expected"
    observed_all=false
  fi
  if [[ "$method $path $expected" == 'POST /api/workshops 200' ]]; then
    if ! workshop_id=$(docker exec "$proxy" cat /tmp/p6-response | jq -er '.id | numbers | select(. > 0 and . == floor)'); then
      echo "::error::Identifiant manquant pour relire l'atelier créé."
      observed_all=false
      break
    fi
  elif [[ -n "$workshop_id" && "$method $path" == "GET /api/workshops/$workshop_id" ]]; then
    if ! docker exec "$proxy" cat /tmp/p6-response | jq -se --argjson id "$workshop_id" \
      'length == 1 and .[0].id == $id' > /dev/null; then
      echo "::error::La réponse de $url ne contient pas l'atelier créé."
      observed_all=false
    fi
  fi
done <<< "$requests"

jq -s 'sort' "$scratch/expected.jsonl" > "$reports/expected.json"
api core/view/messages/ | jq '[.messages[] |
  (.requestHeader | split("\r\n")) as $headers |
  ($headers[0] | split(" ")) as $request |
  (.responseHeader | split("\r\n")[0] | split(" ")[1] | tonumber) as $status |
  select($status > 0) |
  ([$headers[] | select(ascii_downcase | startswith("content-length:"))
     | split(":")[1] | gsub("^[ \t]+|[ \t]+$"; "") | tonumber][0] // 0) as $bytes |
  {method:$request[0], url:$request[1], status:$status, bytes:$bytes}] | sort' > "$reports/requests.json"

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
diff -u "$reports/expected.json" "$reports/requests.json"
[[ "$observed_all" == true ]]
jq --slurpfile findings "$reports/alerts.json" \
  '. + {complete:true, finishedAt:(now | todateiso8601), alerts:($findings[0].alerts|length),
    high:([$findings[0].alerts[] | select(.risk == "High")]|length)}' "$reports/result.json" > "$reports/result-complete.tmp"
mv "$reports/result-complete.tmp" "$reports/result.json"
