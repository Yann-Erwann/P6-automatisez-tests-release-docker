setup() {
  cd "$BATS_TEST_DIRNAME/../../.." || return 1
  export RUNNER_TEMP="$BATS_TEST_TMPDIR" CHECK=infrastructure
  mkdir "$RUNNER_TEMP/reports"
  config=.github/config/trivy/postgres-bootstrap.json
  policy=.github/scripts/security/trivy-policy.py
}

findings() {
  local target=${1:-docker/workshop/postgres.Dockerfile} severity=${2:-HIGH} count=${3:-1} rule=${4:-DS-0002}
  jq -n --arg target "$target" --arg severity "$severity" --arg rule "$rule" --argjson count "$count" '
    {SchemaVersion: 2, Results: [{Class: "config", Type: "dockerfile", Target: $target,
      Misconfigurations: [range($count) | {ID: $rule, Severity: $severity, Status: "FAIL"}]}]}
  ' > "$RUNNER_TEMP/reports/trivy.json"
}

check_day() {
  local boundary=$1 offset=$2 active=$3 detected=$4 excepted=$5
  local blocked=$((detected - excepted))
  rm -f "$RUNNER_TEMP/reports/policy.json"
  run python3 - "$policy" "$config" "$boundary" "$offset" <<'PY'
import json
import sys
import runpy
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

program, config, boundary, offset = sys.argv[1:]
start = datetime.fromisoformat(json.loads(Path(config).read_text())[boundary])
with patch('datetime.datetime') as clock:
    clock.now.return_value = start.replace(tzinfo=timezone.utc) + timedelta(days=int(offset))
    runpy.run_path(program, run_name="__main__")
PY
  [ "$status" -eq "$((blocked > 0))" ]
  jq -e --slurpfile config "$config" --argjson active "$active" --argjson detected "$detected" \
    --argjson excepted "$excepted" --argjson blocked "$blocked" '
      .policy == "IaC HIGH/CRITICAL" and .detected == $detected and .excepted == $excepted and
      .blocked == $blocked and .exception == ($config[0] + {active: $active})
    ' "$RUNNER_TEMP/reports/policy.json" > /dev/null
}

@test "l’exception PostgreSQL inclut sa date de début UTC et exclut sa date d’expiration" {
  findings
  check_day validFromUTC -1 false 1 0
  check_day validFromUTC 0 true 1 1
  check_day expiresExclusiveUTC -1 true 1 1
  check_day expiresExclusiveUTC 0 false 1 0
}

@test "seul le premier DS-0002 HIGH du Dockerfile PostgreSQL est exempté" {
  findings docker/workshop/postgres.Dockerfile HIGH 2
  check_day validFromUTC 0 true 2 1
  findings docker/workshop/Dockerfile
  check_day validFromUTC 0 true 1 0
  findings docker/workshop/postgres.Dockerfile CRITICAL
  check_day validFromUTC 0 true 1 0
  findings docker/workshop/postgres.Dockerfile HIGH 1 DS-0001
  check_day validFromUTC 0 true 1 0
}
