setup() {
  ci="$BATS_TEST_DIRNAME/../../workflows/ci.yml"
  gate=$(yq -er '.jobs.gate.steps[] | select(.env.CHECKS != null) | .run' "$ci")
  needs=$(yq -o=json '.jobs.gate.needs' "$ci")
  green=$(jq -c 'map({key: ., value: {result: "success"}}) | from_entries' <<< "$needs")
}

verdict() {
  local checks=$1 expected_upload=$2 expected_status=$3
  run env CHECKS="$checks" REPORTS_EXPECTED="$expected_upload" bash -euo pipefail -c "$gate"
  if [ "$status" -ne "$expected_status" ]; then
    printf 'Gate status %s (expected %s) for %s with REPORTS_EXPECTED=%s\n%s\n' \
      "$status" "$expected_status" "$checks" "$expected_upload" "$output" >&2
    return 1
  fi
}

@test "la livraison dépend du gate, qui évalue tous les contrôles même en échec" {
  jq -e 'contains(["validation","test","sources","images","reports"])' <<< "$needs" > /dev/null
  yq -er '.jobs.release.needs[] | select(. == "gate")' "$ci" > /dev/null
  [ "$(yq -er '.jobs.gate.if' "$ci")" = "\${{ always() }}" ]
  [ "$(yq -er '.jobs.gate.steps[] | select(.env.CHECKS != null) | .env.CHECKS' "$ci")" = "\${{ toJSON(needs) }}" ]
  verdict "$green" true 0
}

@test "un contrôle obligatoire en échec, ignoré ou annulé bloque la livraison" {
  local job result checks
  for job in $(jq -r '.[]' <<< "$needs"); do
    for result in failure skipped cancelled; do
      checks=$(jq -c --arg job "$job" --arg result "$result" '.[$job].result = $result' <<< "$green")
      verdict "$checks" true 1
    done
  done
}

@test "sans autorisation d’upload, seul le job reports doit être ignoré" {
  local skipped bad
  skipped=$(jq -c '.reports.result = "skipped"' <<< "$green")
  verdict "$skipped" false 0
  for bad in success failure cancelled; do
    verdict "$(jq -c --arg bad "$bad" '.reports.result = $bad' <<< "$green")" false 1
  done
  verdict "$(jq -c '.images.result = "skipped"' <<< "$skipped")" false 1
}
