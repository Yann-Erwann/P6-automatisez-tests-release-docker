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

@test "CodeQL analyse la révision Git détachée dans une copie limitée au projet" {
  local workflow="$BATS_TEST_DIRNAME/../../workflows/reusable-security.yml"
  local prepare project copy
  prepare=$(yq -er '.jobs.codeql.steps[] | select(.id == "source") | .run' "$workflow")
  git init -q "$BATS_TEST_TMPDIR/checkout"
  cd "$BATS_TEST_TMPDIR/checkout"
  git config user.name "CI"
  git config user.email "ci@example.invalid"
  mkdir front back
  touch front/app.ts back/App.java shared.js
  git add .
  git commit -qm initial
  git checkout -q --detach
  echo 'version PR' > front/app.ts
  git commit -qam 'révision détachée'
  GITHUB_SHA=$(git rev-parse HEAD)

  for project in front back .; do
    export PROJECT="$project" RUNNER_TEMP="$BATS_TEST_TMPDIR/run-${project}"
    mkdir "$RUNNER_TEMP"
    run bash -c "$prepare"
    [ "$status" -eq 0 ]
    copy="$RUNNER_TEMP/source"
    [ "$(git -C "$copy" rev-parse --show-toplevel)" = "$copy" ]
    [ "$(git -C "$copy" rev-parse HEAD)" = "$GITHUB_SHA" ]
    case "$project" in
      front) [[ ! -e "$copy/back" && ! -e "$copy/shared.js" ]] ;;
      back)  [[ ! -e "$copy/front" && ! -e "$copy/shared.js" ]] ;;
      .)     [ -f "$copy/shared.js" ] ;;
    esac
    if [[ "$project" != back ]]; then cmp front/app.ts "$copy/front/app.ts"; fi
    if [[ "$project" != front ]]; then cmp back/App.java "$copy/back/App.java"; fi
    touch "$copy/$project/build-output"
    [ -z "$(git status --porcelain)" ]
  done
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
