setup() {
  cd "$BATS_TEST_DIRNAME/../../.." || return 1
  export RUNNER_TEMP="$BATS_TEST_TMPDIR" REPORTS="$BATS_TEST_TMPDIR/reports"
  export GITHUB_STEP_SUMMARY="$BATS_TEST_TMPDIR/summary" GITHUB_OUTPUT="$BATS_TEST_TMPDIR/outputs"
  mkdir "$REPORTS"
  images=$(yq -er '.runs.steps[] | select(.id == "result") | .run' .github/actions/scan-image/action.yml)
  osv=$(yq -er '.runs.steps[] | select(.id == "kev") | .run' .github/actions/source-policy/action.yml)
  # Les commandes des actions utilisent le même catalogue local, sans appel réseau.
  export PYTHON_BIN
  PYTHON_BIN=$(command -v python3)
  cat > "$RUNNER_TEMP/python3" <<'STUB'
#!/usr/bin/env bash
exec "$PYTHON_BIN" "$@" --catalog "$RUNNER_TEMP/catalog.json"
STUB
  chmod +x "$RUNNER_TEMP/python3"
  export PATH="$RUNNER_TEMP:$PATH"
  echo '{"dateReleased":"2026-12-11T20:00:00Z","count":1,"vulnerabilities":[{"cveID":"CVE-2026-1234"}]}' > "$RUNNER_TEMP/catalog.json"
}

@test "une CVE faible du KEV sur PostgreSQL bloque le lot, même répétée dans deux paquets" {
  echo '{"Results":[{}]}' > "$REPORTS/spring-boot.trivy.json"
  cat > "$REPORTS/postgres.trivy.json" <<'JSON'
{"Results":[{"Vulnerabilities":[
  {"Severity":"LOW","VulnerabilityID":"CVE-2026-1234"},
  {"Severity":"LOW","VulnerabilityID":"CVE-2026-1234"}
]}]}
JSON
  run env APP=spring-boot bash -c "$images"
  [ "$status" -eq 0 ]
  grep -qx 'eligible=false' "$GITHUB_OUTPUT"
  jq -e '.high == 0 and .critical == 0 and .kev == 1 and [.images[].kev] == [0,1]' "$REPORTS/eligibility.json"
}

@test "le seuil HIGH et CRITICAL reste actif hors KEV et les avis sans CVE restent visibles" {
  cat > "$REPORTS/angular.trivy.json" <<'JSON'
{"Results":[{"Vulnerabilities":[
  {"Severity":"HIGH","VulnerabilityID":"GHSA-xxxx-xxxx-xxxx"},
  {"Severity":"CRITICAL","VulnerabilityID":"CVE-2026-9999"}
]}]}
JSON
  run env APP=angular bash -c "$images"
  [ "$status" -eq 0 ]
  grep -qx 'eligible=false' "$GITHUB_OUTPUT"
  jq -e '.high == 1 and .critical == 1 and .kev == 0' "$REPORTS/eligibility.json"
  jq -e '.reports["angular.trivy.json"].withoutCve == 1' "$REPORTS/kev.json"
}

@test "OSV retrouve la CVE d’un alias uniquement si le résultat est présent" {
  cat > "$REPORTS/osv.sarif" <<'JSON'
{"runs":[{"tool":{"driver":{"rules":[{"id":"GHSA-test","deprecatedIds":["CVE-2026-1234"]}]}},
          "results":[{"ruleId":"GHSA-test"}]}]}
JSON
  run bash -c "$osv"
  [ "$status" -eq 1 ]
  jq -e '.reports["osv.sarif"].matches == ["CVE-2026-1234"]' "$REPORTS/kev.json"
  jq '.runs[0].results[0].ruleId = "CVE-2026-9999"' "$REPORTS/osv.sarif" > "$RUNNER_TEMP/other"
  mv "$RUNNER_TEMP/other" "$REPORTS/osv.sarif"
  run bash -c "$osv"
  [ "$status" -eq 0 ]
  jq -e '.reports["osv.sarif"].cves == ["CVE-2026-9999"]' "$REPORTS/kev.json"
}

@test "un catalogue incomplet ne permet pas de déclarer une image éligible" {
  echo '{"Results":[{"Vulnerabilities":[{"Severity":"MEDIUM","VulnerabilityID":"CVE-2026-1234"}]}]}' > "$REPORTS/angular.trivy.json"
  echo '{"count":1,"vulnerabilities":[]}' > "$RUNNER_TEMP/catalog.json"
  run env APP=angular bash -c "$images"
  [ "$status" -ne 0 ]
  [ ! -e "$GITHUB_OUTPUT" ]
  echo '{"Results":[{}]}' > "$REPORTS/angular.trivy.json"
  run env APP=angular bash -c "$images"
  [ "$status" -eq 0 ]
  grep -qx 'eligible=true' "$GITHUB_OUTPUT"
  jq -e '.catalog == null' "$REPORTS/kev.json"
}
