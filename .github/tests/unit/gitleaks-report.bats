setup() {
  export RUNNER_TEMP="$BATS_TEST_TMPDIR"
  mkdir "$RUNNER_TEMP/source-tools" "$RUNNER_TEMP/reports"
  cd "$BATS_TEST_DIRNAME/../../.." || return 1
  cat > "$RUNNER_TEMP/source-tools/gitleaks" <<'STUB'
#!/usr/bin/env bash
while (( $# )); do
  if [[ "$1" == "--report-path" ]]; then
    cp "$RUNNER_TEMP/raw-test.sarif" "$2"
    exit "$SCANNER_STATUS"
  fi
  shift
done
exit 2
STUB
  chmod +x "$RUNNER_TEMP/source-tools/gitleaks"
  report="$RUNNER_TEMP/reports/gitleaks.sarif"
}

@test "le rapport Gitleaks conserve la règle et le chemin, et retire les extraits et métadonnées" {
  jq -n '{version:"2.1.0", runs:[{tool:{driver:{name:"Gitleaks"}}, results:[{
    ruleId:"test-rule", message:{text:"confidentiel"}, partialFingerprints:{commitMessage:"confidentiel"},
    locations:[{physicalLocation:{artifactLocation:{uri:"conf.env"},region:{startLine:42,snippet:{text:"confidentiel"}}}}]
  }]}]}' > "$RUNNER_TEMP/raw-test.sarif"
  run env SCANNER_STATUS=23 bash .github/scripts/security/scan-git-secrets.sh
  [ "$status" -eq 0 ]
  [[ "$output" != *confidentiel* ]]
  jq -e '(.runs[0].results | length == 1) and (.runs[0].results[0] |
    .ruleId == "test-rule" and .locations[0].physicalLocation == {artifactLocation:{uri:"conf.env"},region:{startLine:42}})
    and (tostring | contains("confidentiel") | not)' "$report" > /dev/null
}

@test "une erreur ou un rapport Gitleaks incohérent empêche le transfert" {
  printf '%s\n' '{"version":"2.1.0","runs":[{"results":[]}]}' > "$RUNNER_TEMP/raw-test.sarif"
  run env SCANNER_STATUS=1 bash .github/scripts/security/scan-git-secrets.sh
  [ "$status" -ne 0 ]
  [ ! -s "$report" ]
  run env SCANNER_STATUS=23 bash .github/scripts/security/scan-git-secrets.sh
  [ "$status" -ne 0 ]
  [ ! -s "$report" ]
}
