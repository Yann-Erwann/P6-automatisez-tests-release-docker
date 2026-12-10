setup() {
  export RUNNER_TEMP="$BATS_TEST_TMPDIR"
  export GITHUB_SHA=1111111111111111111111111111111111111111
  local workflow="$BATS_TEST_DIRNAME/../../workflows/reusable-security-reports.yml"
  collect=$(yq -er '.jobs.code-scanning.steps[] | select(.id == "collect") | .run' "$workflow")
  artifacts="$RUNNER_TEMP/source-artifacts"
  results="$RUNNER_TEMP/source-sarif"
  mkdir "$artifacts"
}

report() {
  local category=$1 attempt=$2
  local directory="$artifacts/$category-$GITHUB_SHA-$attempt"
  mkdir "$directory"
  echo '{}' > "$directory/policy.json"
  jq -n --arg version "$attempt" '{version:"2.1.0", runs:[{tool:{driver:{name:"fixture",version:$version}},results:[]}]}' \
    > "$directory/report.sarif"
}

@test "le transfert rassemble les catégories de la CI et des sources après une relance partielle" {
  report source-actionlint 2
  report source-actionlint 10
  report source-osv-angular 1
  run python3 -c "$collect"
  [ "$status" -eq 0 ]
  jq -e '.runs[0] | .automationDetails.id == "source-actionlint/" and .tool.driver.version == "10"' \
    "$results/source-actionlint.sarif" > /dev/null
  jq -e '.runs[0] | .automationDetails.id == "source-osv-angular/" and .tool.driver.version == "1"' \
    "$results/source-osv-angular.sarif" > /dev/null
}

@test "une tentative incomplète empêche de transmettre un ancien rapport de la même catégorie" {
  report source-zizmor 1
  mkdir "$artifacts/source-zizmor-$GITHUB_SHA-2"
  run python3 -c "$collect"
  [ "$status" -ne 0 ]
  [[ "$output" == *"Aucun rapport complet à transmettre"* ]]
  [ ! -e "$results/source-zizmor.sarif" ]
}

@test "seul le job CodeQL des analyses de sources reçoit la lecture des événements de sécurité" {
  local workflows="$BATS_TEST_DIRNAME/../../workflows"
  local grants='{"contents":"read","security-events":"read"}'
  yq -o=json '.jobs.sources.permissions' "$workflows/ci.yml" |
    jq -e --argjson grants "$grants" '. == $grants' > /dev/null
  yq -o=json '.' "$workflows/reusable-security.yml" |
    jq -e --argjson grants "$grants" '
      .permissions == {"contents":"read"} and .jobs.codeql.permissions == $grants and
      all(.jobs | to_entries[] | select(.key != "codeql"); .value.permissions["security-events"] == null) and
      any(.jobs.codeql.steps[]; (.uses // "" | startswith("github/codeql-action/analyze@")) and
          .with.upload == "never" and .with["upload-database"] == false)' > /dev/null
}
