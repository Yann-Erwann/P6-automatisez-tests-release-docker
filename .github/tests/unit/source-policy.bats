setup() {
  export RUNNER_TEMP="$BATS_TEST_TMPDIR"
  mkdir "$RUNNER_TEMP/reports"
  report="$RUNNER_TEMP/reports/analyse.sarif"
  outcome="$RUNNER_TEMP/reports/policy.json"
  local action="$BATS_TEST_DIRNAME/../../actions/source-policy/action.yml"
  policy=$(yq -er '.runs.steps[] | select(.env.POLICY != null) | .run' "$action")
}

# L'extension fournit la règle. Le résultat y fait référence comme dans un rapport CodeQL.
finding() {
  jq -n --argjson properties "$1" --arg level "${2:-warning}" '{
    version: "2.1.0", runs: [{
      tool: {driver: {name: "scanner"}, extensions: [{name: "queries", rules: [
        {id: "finding", properties: $properties}
      ]}]},
      results: [{ruleId: "finding", level: $level}]
    }]
  }' > "$report"
}

check_policy() {
  local name=$1 expected=$2 blocked=$3 unscored=$4
  run env POLICY="$name" python3 -c "$policy"
  [ "$status" -eq "$expected" ]
  jq -e --arg name "$name" --argjson blocked "$blocked" --argjson unscored "$unscored" '
    . == {policy: $name, results: 1, blocked: $blocked, withoutSecurityScore: $unscored}
  ' "$outcome" > /dev/null
}

@test "le seuil de sécurité accepte 6.9 et bloque dès 7.0" {
  for name in codeql-score osv-score; do
    finding '{"security-severity":"6.9"}'
    check_policy "$name" 0 0 0
    finding '{"security-severity":"7.0"}'
    check_policy "$name" 1 1 0
  done
}

@test "sans score, un avis OSV et une règle de sécurité CodeQL bloquent" {
  finding '{"tags":["quality"]}'
  check_policy codeql-score 0 0 1
  check_policy osv-score 1 1 1
  finding '{"tags":["security"]}'
  check_policy codeql-score 1 1 1
}

@test "la politique high-level distingue warning et error, all bloque les deux" {
  finding '{}' warning
  check_policy high-level 0 0 0
  check_policy all 1 1 0
  finding '{}' error
  check_policy high-level 1 1 0
  check_policy all 1 1 0
}

@test "un scan terminé sans résultat produit un bilan à zéro" {
  cp "$BATS_TEST_DIRNAME/../fixtures/scan-clean.sarif" "$report"
  run env POLICY=all python3 -c "$policy"
  [ "$status" -eq 0 ]
  jq -e '. == {policy: "all", results: 0, blocked: 0, withoutSecurityScore: 0}' "$outcome" > /dev/null
}

@test "une invocation en échec bloque même si aucun résultat n’est rapporté" {
  cp "$BATS_TEST_DIRNAME/../fixtures/scan-failed.sarif" "$report"
  run env POLICY=all python3 -c "$policy"
  [ "$status" -eq 1 ]
  [[ "$output" == *"erreur d’exécution"* ]]
  [ ! -e "$outcome" ]
}
