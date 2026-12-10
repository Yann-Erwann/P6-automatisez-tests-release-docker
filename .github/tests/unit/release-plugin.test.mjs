import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {
  commitsForApplication,
  semanticVersion,
  tagQualifiedImage,
  verifyQualifiedImageTag
} from '../../scripts/release/release-plugin.mjs';

function rawDigest(raw) {
  return `sha256:${createHash('sha256').update(raw).digest('hex')}`;
}

test('commit attribution follows application paths and ignores documentation', () => {
  const commits = [
    {hash: '1'.repeat(40), message: 'feat(olympics): add a view'},
    {hash: '2'.repeat(40), message: 'fix(workshops): fix the API'},
    {hash: '3'.repeat(40), message: 'feat(docs): document a feature'}
  ];
  const paths = new Map([
    [commits[0].hash, ['front/app.ts']],
    [commits[1].hash, ['back/App.java']],
    [commits[2].hash, ['docs/README.md']]
  ]);
  const options = {repositoryRoot: '/unused', filesForCommit: (hash) => paths.get(hash)};

  assert.deepEqual(commitsForApplication('angular', commits, options).map(({hash}) => hash), [commits[0].hash]);
  assert.deepEqual(commitsForApplication('spring-boot', commits, options).map(({hash}) => hash), [commits[1].hash]);
});

test('image tagging publishes a missing version tag and verifies its digest', () => {
  const manifest = '{"schemaVersion":2,"config":{"digest":"sha256:abc"}}';
  const expectedDigest = rawDigest(manifest);
  let targetExists = false;
  const calls = [];
  const run = (command, arguments_) => {
    calls.push([command, ...arguments_]);
    if (arguments_[0] === 'inspect' && arguments_.at(-1).includes('@')) {
      return {status: 0, stdout: manifest, stderr: ''};
    }
    if (arguments_[0] === 'inspect' && !targetExists) {
      return {status: 1, stdout: '', stderr: 'manifest unknown'};
    }
    if (arguments_[0] === 'copy') {
      targetExists = true;
      return {status: 0, stdout: '', stderr: ''};
    }
    return {status: 0, stdout: manifest, stderr: ''};
  };

  const result = tagQualifiedImage({
    registry: 'ghcr.io/example/project', name: 'olympic-games', expectedDigest, version: '1.2.3', run
  });
  assert.equal(result.reused, false);
  assert.equal(result.digest, expectedDigest);
  assert.equal(calls.filter((call) => call[1] === 'copy').length, 1);
});

test('image tagging is idempotent and refuses a conflicting version tag', () => {
  const source = '{"schemaVersion":2,"value":"source"}';
  const other = '{"schemaVersion":2,"value":"other"}';
  const expectedDigest = rawDigest(source);
  const same = (_command, arguments_) => ({status: 0, stdout: source, stderr: ''});
  assert.equal(tagQualifiedImage({
    registry: 'ghcr.io/example/project', name: 'workshop-organizer', expectedDigest, version: '1.0.1', run: same
  }).reused, true);

  let inspections = 0;
  const conflict = (_command, arguments_) => {
    if (arguments_[0] === 'inspect') {
      inspections += 1;
      return {status: 0, stdout: inspections === 1 ? source : other, stderr: ''};
    }
    throw new Error('copy must not run');
  };
  assert.throws(() => tagQualifiedImage({
    registry: 'ghcr.io/example/project', name: 'workshop-organizer', expectedDigest, version: '1.0.1', run: conflict
  }), /already targets another digest/);
});

test('image promotion and verification enforce OCI tag syntax before contacting the registry', (t) => {
  const manifest = '{"schemaVersion":2}';
  const run = t.mock.fn(() => ({status: 0, stdout: manifest, stderr: ''}));
  const coordinates = {
    registry: 'ghcr.io/example/project', name: 'olympic-games', expectedDigest: rawDigest(manifest), run
  };
  const maxLengthVersion = '1.2.3-' + 'a'.repeat(122);

  for (const operation of [tagQualifiedImage, verifyQualifiedImageTag]) {
    for (const version of ['1.2.3+build.7', maxLengthVersion + 'a']) {
      assert.equal(semanticVersion(version), true);
      assert.throws(() => operation({...coordinates, version}));
    }
  }
  assert.equal(run.mock.callCount(), 0);
  for (const operation of [tagQualifiedImage, verifyQualifiedImageTag]) {
    const result = operation({...coordinates, version: maxLengthVersion});
    assert.equal(result.tag, `ghcr.io/example/project/olympic-games:${maxLengthVersion}`);
  }
});

test('a tooling-only change does not release either application', () => {
  const commits = [{hash: '1'.repeat(40), message: 'fix(release): update the configuration'}];
  const options = {
    repositoryRoot: '/unused',
    filesForCommit: () => ['.github/scripts/release/release-plugin.mjs', '.github/workflows/reusable-release.yml']
  };
  for (const id of ['angular', 'spring-boot']) {
    assert.deepEqual(commitsForApplication(id, commits, options), []);
  }
});

test('semantic versions retain build metadata and reject noncanonical spellings', () => {
  assert.equal(semanticVersion('1.2.3'), true);
  assert.equal(semanticVersion('1.2.3-alpha.1+build.7'), true);
  assert.equal(semanticVersion('1.2'), false);
  assert.equal(semanticVersion('01.2.3'), false);
  assert.equal(semanticVersion('1.2.3-01'), false);
  assert.equal(semanticVersion('1.2.3-alpha..1'), false);
  assert.equal(semanticVersion('latest'), false);
  for (const version of ['v1.2.3', ' 1.2.3', '1.2.3 ', '=1.2.3', null]) {
    assert.equal(semanticVersion(version), false);
  }
});
