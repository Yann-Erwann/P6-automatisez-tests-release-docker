setup() {
  export RUNNER_TEMP="$BATS_TEST_TMPDIR"
  mkdir "$RUNNER_TEMP/source-tools" "$RUNNER_TEMP/reports"
  cd "$BATS_TEST_DIRNAME/../../.." || return 1
  cat > "$RUNNER_TEMP/source-tools/gitleaks" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$RUNNER_TEMP/scanner-args"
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

@test "seules les deux empreintes du modèle PostgreSQL historique sont reconnues" {
  printf '%s\n' '{"version":"2.1.0","runs":[{"results":[]}]}' > "$RUNNER_TEMP/raw-test.sarif"
  run env SCANNER_STATUS=0 bash .github/scripts/security/scan-git-secrets.sh
  [ "$status" -eq 0 ]
  local exceptions
  exceptions=$(awk '$0 == "--gitleaks-ignore-path" {getline; print}' "$RUNNER_TEMP/scanner-args")
  [ "$exceptions" = ".github/config/.gitleaksignore" ]
  diff -u <(cat <<'FINGERPRINTS'
00ebc3ae2000fb5af482235aee0d12f8c8551835:back/k8s/secret.yaml:kubernetes-secret-yaml:3
85ca57abc5bd605dd86a7820e0f8ed7ccbc40f35243fae84d7d01a1536b1b688:back/k8s/secret.yaml:kubernetes-secret-yaml:3
FINGERPRINTS
  ) <(grep -vE '^[[:space:]]*(#|$)' "$exceptions")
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

@test "un diff partiel du modèle demeure bloquant même après restauration du contenu" {
  local script="$PWD/.github/scripts/security/scan-git-secrets.sh"
  local fixture="$RUNNER_TEMP/repo" path=back/k8s/secret.yaml commit
  mkdir -p "$fixture/back/k8s" "$fixture/.github/config"
  cd "$fixture" || return 1
  git init -q
  git config user.name "CI"
  git config user.email "ci@example.invalid"
  printf 'kind: Secret\ndata:\n  username: cG9zdGdyZXM=\n' > "$path"
  git add -- "$path"
  git -c commit.gpgsign=false commit -qm fixture
  commit=$(git rev-parse HEAD)
  printf '%s:%s:kubernetes-secret-yaml:1\n' "$commit" "$path" > .github/config/.gitleaksignore
  printf '%s\n' '{"version":"2.1.0","runs":[{"results":[]}]}' > "$RUNNER_TEMP/raw-test.sarif"
  run env SCANNER_STATUS=0 bash "$script"
  [ "$status" -eq 0 ]
  printf '  nouveau: dGVzdA==\n' >> "$path"
  git -c commit.gpgsign=false commit -qam 'extend fixture'
  run env SCANNER_STATUS=0 bash "$script"
  [ "$status" -ne 0 ]
  [[ "$output" == *"$path a changé"* ]]
  git restore --source="$commit" -- "$path"
  git -c commit.gpgsign=false commit -qam 'restore fixture'
  run env SCANNER_STATUS=0 bash "$script"
  [ "$status" -ne 0 ]
  [[ "$output" == *"$path a changé"* ]]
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
