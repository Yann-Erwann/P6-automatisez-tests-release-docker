setup() {
  cd "$BATS_TEST_DIRNAME/../../.." || return 1
  export RUNNER_TEMP="$BATS_TEST_TMPDIR" CHECK=infrastructure
  mkdir "$RUNNER_TEMP/reports"
  policy=.github/scripts/security/trivy-policy.py
}

findings() {
  local target=${1:-docker/workshop/postgres.Dockerfile} severity=${2:-HIGH} count=${3:-1} rule=${4:-DS-0002}
  jq -n --arg target "$target" --arg severity "$severity" --arg rule "$rule" --argjson count "$count" '
    {SchemaVersion: 2, Results: [{Class: "config", Type: "dockerfile", Target: $target,
      Misconfigurations: [range($count) | {ID: $rule, Severity: $severity, Status: "FAIL"}]}]}
  ' > "$RUNNER_TEMP/reports/trivy.json"
}

@test "un démarrage privilégié de PostgreSQL bloque la publication sans exception" {
  findings docker/workshop/postgres.Dockerfile HIGH 2
  run python3 "$policy"
  [ "$status" -eq 1 ]
  jq -e '.detected == 2 and .excepted == 0 and .blocked == 2' "$RUNNER_TEMP/reports/policy.json"
}

@test "le contrôle de configuration refuse toute gravité critique et accepte une analyse sans échec" {
  findings docker/olympic/Dockerfile CRITICAL 1 DS-0001
  run python3 "$policy"
  [ "$status" -eq 1 ]
  jq -e '.detected == 1 and .blocked == 1' "$RUNNER_TEMP/reports/policy.json"
  findings docker/workshop/postgres.Dockerfile HIGH 0
  run python3 "$policy"
  [ "$status" -eq 0 ]
  jq -e '.detected == 0 and .blocked == 0' "$RUNNER_TEMP/reports/policy.json"
}
