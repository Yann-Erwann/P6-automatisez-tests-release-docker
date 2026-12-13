setup() {
  export RUNNER_TEMP="$BATS_TEST_TMPDIR"
  mkdir "$RUNNER_TEMP/reports"
  report="$RUNNER_TEMP/reports/spring-boot.trivy.json"
  check=$(yq -er '.jobs.scan.steps[] | select(.id == "alpine") | .run' \
    "$BATS_TEST_DIRNAME/../../workflows/reusable-container.yml")
}

@test "Workshop exige Alpine et curl dans le rapport système de l’API" {
  cat > "$report" <<'JSON'
{"Metadata":{"OS":{"Family":"alpine"}},"Results":[
  {"Class":"os-pkgs","Type":"alpine","Packages":[{"Name":"curl"}]}
]}
JSON
  run bash -c "$check"
  [ "$status" -eq 0 ]

  cp "$report" "$RUNNER_TEMP/reports/postgres.trivy.json"
  for change in '.Metadata.OS.Family = "ubuntu"' '.Results[0].Type = "ubuntu"' '.Results[0].Packages = []'; do
    jq "$change" "$RUNNER_TEMP/reports/postgres.trivy.json" > "$report"
    run bash -c "$check"
    [ "$status" -ne 0 ]
  done
}
