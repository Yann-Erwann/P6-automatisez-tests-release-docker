@test "les appels internes chargent une action ou un workflow existant au même commit" {
  cd "$BATS_TEST_DIRNAME/../../.." || return 1
  local references ref path
  references=$(yq -Nr 'explode(.) | .. | select(tag == "!!map" and has("uses")) | .uses' \
    .github/workflows/*.yml .github/actions/*/action.yml)
  while IFS= read -r ref; do
    path=${ref:2}
    case "$ref" in
      '$/.github/workflows/'*) [ -f "$path" ] ;;
      '$/.github/actions/'*) [ -f "$path/action.yml" ] || [ -f "$path/action.yaml" ] ;;
      './'*|'$/'*) echo "Référence interne inattendue $ref" >&2; return 1 ;;
    esac
  done <<< "$references"
}

@test "la CD transmet au signataire chaque candidate qualifiée pour une ou deux applications" {
  local workflows="$BATS_TEST_DIRNAME/../../workflows"
  yq -o=json 'explode(.) | .jobs.release' "$workflows/ci.yml" > "$BATS_TEST_TMPDIR/caller.json"
  yq -o=json '.' "$workflows/cd.yml" > "$BATS_TEST_TMPDIR/cd.json"

  node --input-type=module - "$BATS_TEST_TMPDIR" <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { Lexer, Parser, Evaluator, data } = await import(pathToFileURL(process.env.P6_EXPRESSIONS_MODULE));
const read = file => JSON.parse(readFileSync(`${process.argv[2]}/${file}.json`, 'utf8'));
const caller = read('caller');
const cd = read('cd');
const delivery = cd.jobs.application;

function evaluate(expression, contexts) {
  const tokens = new Lexer(expression.slice(3, -2).trim()).lex().tokens;
  const tree = new Parser(tokens, Object.keys(contexts), []).parse();
  const result = new Evaluator(tree, JSON.parse(JSON.stringify(contexts), data.reviver)).evaluate();
  return JSON.parse(JSON.stringify(result, data.replacer));
}

assert.deepEqual(Object.keys(cd.on), ['workflow_call']);
assert.equal(caller.uses, '$/.github/workflows/cd.yml');
assert.deepEqual(caller.needs, ['gate', 'images']);
assert.equal(delivery.uses, '$/.github/workflows/reusable-release.yml');
assert.equal(delivery.strategy['fail-fast'], false);

const olympic = {app: 'angular', path: 'front'};
const workshop = {app: 'spring-boot', path: 'back'};
const commit = '2'.repeat(40);
const digest = value => 'sha256:' + value.repeat(64);
const qualified = {
  angular: JSON.stringify({app: olympic.app, name: 'olympic-games', commit, archive: '11', reports: '12',
    digest: digest('a'), postgres: ''}),
  'spring-boot': JSON.stringify({app: workshop.app, name: 'workshop-organizer', commit, archive: '21', reports: '22',
    digest: digest('b'), postgres: digest('c')})
};
for (const projects of [[olympic, workshop], [workshop], [olympic]]) {
  const vars = projects.length === 2 ? {} : {CI_TEST_PROJECTS: JSON.stringify(projects)};
  const outputs = Object.fromEntries(projects.map(({app}) => [app, qualified[app]]));
  const inputs = {
    projects: evaluate(caller.with.projects, {vars}),
    candidates: evaluate(caller.with.candidates, {needs: {images: {outputs}}})
  };
  const rows = evaluate(delivery.strategy.matrix.include, {inputs});
  assert.deepEqual(rows, projects);
  for (const matrix of rows) {
    const target = Object.fromEntries(Object.entries(delivery.with).map(
      ([key, expression]) => [key, evaluate(expression, {inputs, matrix})]
    ));
    assert.deepEqual(target, {app: matrix.app, 'project-path': matrix.path, candidate: qualified[matrix.app]});
  }
}
NODE
}

@test "la recette ZAP Olympic observe les lectures, le fichier absent et la limite de corps Nginx" {
  local plan="$BATS_TEST_DIRNAME/../../config/zap.yaml"
  yq -o=json '.requests.angular' "$plan" | jq -e '
    def covers($method; $path; $status):
      any(.[]; .method == $method and .path == $path and .status == $status);
    def post_size($bytes; $status):
      any(.[]; .method == "POST" and .path == "/index.html" and .bytes == $bytes and .status == $status);
    covers("GET"; "/"; 200) and covers("GET"; "/assets/mock/olympic.json"; 200) and
    any(.[]; .method == "GET" and (.path | endswith(".json")) and .status == 404) and
    post_size(1048576; 405) and post_size(1048577; 413)'
}

@test "la recette ZAP Workshop observe les opérations OpenAPI, les erreurs et la borne int32" {
  local plan="$BATS_TEST_DIRNAME/../../config/zap.yaml"
  local spec="$BATS_TEST_DIRNAME/../../../docker/workshop/openapi.yaml"
  yq -o=json '.paths' "$spec" > "$BATS_TEST_TMPDIR/paths.json"
  yq -o=json '.requests.spring-boot' "$plan" | jq -e --slurpfile paths "$BATS_TEST_TMPDIR/paths.json" '
    . as $requests |
    all($paths[0] | to_entries[] as $route | $route.value | to_entries[] |
        select(.value.operationId) | {path: ("/api" + $route.key), method: (.key | ascii_upcase)};
        . as $operation | any($requests[];
          (.path | split("?")[0]) == $operation.path and .method == $operation.method and .status == 200)) and
    any(.[]; .method == "POST" and .path == "/api/workshops" and .body == "" and .status == 400) and
    any(.[]; .method == "POST" and .path == "/api/notions" and .mediaType == "text/plain" and .status == 415) and
    any(.[]; .method == "GET" and .path == "/api/workshops?limit=2147483647" and .status == 200) and
    any(.[]; .method == "GET" and .path == "/api/workshops?limit=2147483648" and .status == 400)'
}
