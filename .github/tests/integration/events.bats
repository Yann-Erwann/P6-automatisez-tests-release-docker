setup() {
  : "${P6_EXPRESSIONS_MODULE:?Définir le chemin absolu de @actions/expressions/dist/index.js}"
  export GITHUB_OUTPUT="$BATS_TEST_TMPDIR/github-output"
  workflows="$BATS_TEST_DIRNAME/../../workflows"
  events="$BATS_TEST_DIRNAME/../events"
}

guard_from_yaml() {
  yq -er "explode(.) | $2" "$workflows/$1.yml"
}

github_context() {
  jq -c "${2:-.}" "$events/$1.json" | jq -c '
    (if .pull_request then "refs/pull/\(.number)/merge" else .ref end) as $ref |
    {event: ., ref: $ref, repository: .repository.full_name, actor: "contributor", cancelled: false,
     event_name: (if .pull_request then "pull_request" else "push" end),
     ref_type: (if $ref | startswith("refs/tags/") then "tag" else "branch" end),
     ref_name: ($ref | sub("^refs/(heads|tags|pull)/"; ""))}
  '
}

expect_decision() {
  local guard=$1 context=$2 expected=$3
  run node --input-type=module - "$guard" "$context" <<'NODE'
import { pathToFileURL } from 'node:url';
const { Lexer, Parser, Evaluator, data } = await import(pathToFileURL(process.env.P6_EXPRESSIONS_MODULE));
const [expression, fixture] = process.argv.slice(2);
const { cancelled, needs = {}, ...github } = JSON.parse(fixture);
const status = { name: 'cancelled', minArgs: 0, maxArgs: 0, call: () => new data.BooleanData(cancelled) };
const source = expression.trim().replace(/^\$\{\{\s*|\s*\}\}$/g, '');
const tree = new Parser(new Lexer(source).lex().tokens, ['github', 'needs'], [status]).parse();
const contexts = JSON.parse(JSON.stringify({ github, needs }), data.reviver);
console.log(new Evaluator(tree, contexts, new Map([[status.name, status]])).evaluate().coerceString());
NODE
  if [ "$status" -ne 0 ] || [ "$output" != "$expected" ]; then
    printf 'Guard %s returned %s (expected %s) for %s\n' "$guard" "$output" "$expected" "$context" >&2
    return 1
  fi
}

expect_route() {
  local context=$1 expected=$2 published
  : > "$GITHUB_OUTPUT"
  run env GITHUB_EVENT_NAME="$(jq -r '.event_name' <<< "$context")" \
    GITHUB_REF="$(jq -r '.ref' <<< "$context")" DEFAULT_BRANCH="$(jq -r '.event.repository.default_branch' <<< "$context")" \
    bash -euo pipefail -c "$target"
  [ "$status" -eq 0 ]
  published=$(cat "$GITHUB_OUTPUT")
  [ "$published" = "publish=$expected" ]
  context=$(jq -c --arg result "${published#publish=}" '.needs = {gate: {outputs: {publish: $result}}}' <<< "$context")
  expect_decision "$caller" "$context" "$expected"
}

@test "le gate transmet au workflow appelant la cible exacte de publication" {
  local target caller
  target=$(guard_from_yaml ci '.jobs.gate.steps[] | select(.id == "target") | .run')
  caller=$(guard_from_yaml ci '.jobs.release.if')
  [ "$(guard_from_yaml ci '.jobs.gate.outputs.publish')" = "\${{ steps.target.outputs.publish }}" ]
  expect_route "$(github_context push-main)" true
  # Une exécution manuelle peut viser la même référence qu'un push.
  expect_route "$(github_context push-main | jq -c '.event_name = "workflow_dispatch"')" false
  expect_route "$(github_context push-main '.ref = "refs/heads/Main"')" false
  expect_route "$(github_context push-main '.ref = "refs/heads/feature/docs"')" false
  expect_route "$(github_context pull-request)" false
  expect_route "$(github_context push-tag)" false
  expect_route "$(github_context push-tag '.ref = "refs/tags/main"')" false
  expect_route "$(github_context push-main '.ref = "refs/heads/trunk" | .repository.default_branch = "trunk"')" true
}

@test "les trois jobs de livraison filtrent le type d'événement et la branche" {
  local main feature pull tag job guard
  main=$(github_context push-main)
  feature=$(github_context push-main '.ref = "refs/heads/feature/docs"')
  pull=$(github_context pull-request)
  tag=$(github_context push-tag '.ref = "refs/tags/main"')
  for job in publish attest semantic; do
    guard=$(guard_from_yaml reusable-release ".jobs.$job.if")
    expect_decision "$guard" "$main" true
    expect_decision "$guard" "$feature" false
    expect_decision "$guard" "$pull" false
    expect_decision "$guard" "$tag" false
  done
}

@test "le job GHCR refuse une branche de casse différente avant de transmettre la candidate" {
  local candidate
  export APP=angular GITHUB_EVENT_NAME=push
  export GITHUB_SHA DEFAULT_BRANCH CANDIDATE
  GITHUB_SHA=$(jq -r .after "$events/push-main.json")
  DEFAULT_BRANCH=$(jq -r .repository.default_branch "$events/push-main.json")
  CANDIDATE=$(jq -nc --arg sha "$GITHUB_SHA" '{
    app: "angular", commit: $sha, archive: "11", reports: "12", name: "olympic-games",
    digest: ("sha256:" + ("a" * 64)), postgres: ""
  }')
  candidate=$(guard_from_yaml reusable-release '.jobs.publish.steps[] | select(.id == "candidate") | .run')
  run env GITHUB_REF=refs/heads/Main bash -euo pipefail -c "$candidate"
  [ "$status" -ne 0 ]
  [ ! -s "$GITHUB_OUTPUT" ]
  run env GITHUB_EVENT_NAME=workflow_dispatch GITHUB_REF=refs/heads/main bash -euo pipefail -c "$candidate"
  [ "$status" -ne 0 ]
  [ ! -s "$GITHUB_OUTPUT" ]
  run env GITHUB_REF=refs/heads/main bash -euo pipefail -c "$candidate"
  [ "$status" -eq 0 ]
  grep -Fxq 'name=olympic-games' "$GITHUB_OUTPUT"
}

@test "la transmission SARIF et le gate s’accordent sur les PR internes, forks, Dependabot et push" {
  local reports expected push internal mixed_case fork bot guard
  reports=$(guard_from_yaml ci '.jobs.reports.if')
  expected=$(guard_from_yaml ci '.jobs.gate.steps[] | select(.env.REPORTS_EXPECTED != null) | .env.REPORTS_EXPECTED')
  push=$(github_context push-main)
  internal=$(github_context pull-request | jq -c '.event.pull_request.head.repo.full_name = .repository')
  mixed_case=$(jq -c '.event.pull_request.head.repo.full_name |= ascii_upcase' <<< "$internal")
  fork=$(jq -c '.event.pull_request.head.repo.full_name = "contributor/fork"' <<< "$internal")
  bot=$(jq -c '.actor = "dependabot[bot]"' <<< "$internal")
  for guard in "$reports" "$expected"; do
    expect_decision "$guard" "$push" true
    expect_decision "$guard" "$internal" true
    expect_decision "$guard" "$mixed_case" true
    expect_decision "$guard" "$fork" false
    expect_decision "$guard" "$bot" false
  done
  expect_decision "$reports" "$(jq -c '.cancelled = true' <<< "$internal")" false
}
