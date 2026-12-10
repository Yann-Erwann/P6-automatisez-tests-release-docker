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
assert.equal(caller.uses, './.github/workflows/cd.yml');
assert.deepEqual(caller.needs, ['gate', 'images']);
assert.equal(delivery.uses, './.github/workflows/reusable-release.yml');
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
