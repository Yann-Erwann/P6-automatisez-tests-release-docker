import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {PassThrough} from 'node:stream';
import test from 'node:test';
import {getLogger, resolveConfig, resolveEnvCi} from '@semantic-release/core';
import {
  analyzeCommits,
  commitsForApplication,
  prepare,
  publish,
  tagQualifiedImage,
  versionAngularManifests,
  versionWorkshopManifest
} from '../app-release-plugin.mjs';
import {applicationFor, semanticVersion} from '../applications.mjs';
import {releaseConfiguration, verifyExistingRelease} from '../run-release.mjs';

function temporaryDirectory(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'p6-release-test-'));
  t.after(() => rmSync(directory, {recursive: true, force: true}));
  return directory;
}

function git(directory, ...arguments_) {
  return execFileSync('git', arguments_, {cwd: directory, encoding: 'utf8'}).trim();
}

function commitFile(directory, file, content, message) {
  const target = path.join(directory, file);
  mkdirSync(path.dirname(target), {recursive: true});
  writeFileSync(target, content);
  git(directory, 'add', file);
  git(directory, 'commit', '-q', '-m', message);
  return {hash: git(directory, 'rev-parse', 'HEAD'), message};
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

test('semantic analysis reads the Git history and keeps only the selected application', {
  skip: process.env.P6_GIT_INTEGRATION !== 'true'
}, async (t) => {
  const repository = temporaryDirectory(t);
  git(repository, 'init', '-q');
  git(repository, 'config', 'user.name', 'Release Test');
  git(repository, 'config', 'user.email', 'release@example.test');
  const commits = [
    commitFile(repository, 'front/app.ts', 'one\n', 'feat(olympics): add a view'),
    commitFile(repository, 'back/App.java', 'two\n', 'fix(workshops): fix the API'),
    commitFile(repository, 'docs/README.md', 'three\n', 'feat(docs): document a feature')
  ];
  const logger = {log() {}};

  assert.equal(await analyzeCommits({app: 'angular'}, {commits, cwd: repository, logger}), 'minor');
  assert.equal(await analyzeCommits({app: 'spring-boot'}, {commits, cwd: repository, logger}), 'patch');

  const baseBranch = git(repository, 'branch', '--show-current');
  git(repository, 'checkout', '-q', '-b', 'olympic-feature');
  commitFile(repository, 'front/merged.ts', 'merged\n', 'fix(olympics): prepare merged view');
  git(repository, 'checkout', '-q', baseBranch);
  git(repository, 'merge', '-q', '--no-ff', '-m', 'feat(olympics): merge the new view', 'olympic-feature');
  const mergeCommit = {hash: git(repository, 'rev-parse', 'HEAD'), message: 'feat(olympics): merge the new view'};
  assert.deepEqual(
    commitsForApplication('angular', [mergeCommit], {repositoryRoot: repository}).map(({hash}) => hash),
    [mergeCommit.hash]
  );
  assert.equal(await analyzeCommits({app: 'angular'}, {
    commits: [mergeCommit], cwd: repository, logger
  }), 'minor');
});

test('Angular release assets synchronize both lockfile version fields without changing the sources', (t) => {
  const repository = temporaryDirectory(t);
  const output = path.join(repository, 'output');
  mkdirSync(path.join(repository, 'front'), {recursive: true});
  mkdirSync(output);
  const packageFile = path.join(repository, 'front/package.json');
  const lockFile = path.join(repository, 'front/package-lock.json');
  writeFileSync(packageFile, '{"name":"olympic","version":"0.1.3"}\n');
  writeFileSync(lockFile, '{"name":"olympic","version":"0.1.3","packages":{"":{"version":"0.1.3"}}}\n');
  const originals = [readFileSync(packageFile, 'utf8'), readFileSync(lockFile, 'utf8')];

  const result = versionAngularManifests(repository, output, '1.2.3');
  const versionedPackage = JSON.parse(readFileSync(path.join(output, 'manifest/package.json')));
  const versionedLock = JSON.parse(readFileSync(path.join(output, 'manifest/package-lock.json')));
  assert.equal(result.sourceVersion, '0.1.3');
  assert.equal(versionedPackage.version, '1.2.3');
  assert.equal(versionedLock.version, '1.2.3');
  assert.equal(versionedLock.packages[''].version, '1.2.3');
  assert.deepEqual([readFileSync(packageFile, 'utf8'), readFileSync(lockFile, 'utf8')], originals);
});

test('Workshop release asset replaces exactly one top-level Gradle version', (t) => {
  const repository = temporaryDirectory(t);
  const output = path.join(repository, 'output');
  mkdirSync(path.join(repository, 'back'), {recursive: true});
  mkdirSync(output);
  const manifest = path.join(repository, 'back/build.gradle');
  const original = "plugins { id 'java' }\nversion = '0.2.4'\n";
  writeFileSync(manifest, original);

  const result = versionWorkshopManifest(repository, output, '2.0.0');
  assert.equal(result.sourceVersion, '0.2.4');
  assert.match(readFileSync(path.join(output, 'manifest/build.gradle'), 'utf8'), /^version = '2[.]0[.]0'$/m);
  assert.equal(readFileSync(manifest, 'utf8'), original);
});

test('Workshop release asset refuses ambiguous Gradle versions', (t) => {
  const repository = temporaryDirectory(t);
  const output = path.join(repository, 'output');
  mkdirSync(path.join(repository, 'back'), {recursive: true});
  mkdirSync(output);
  writeFileSync(path.join(repository, 'back/build.gradle'), "version = '0.2.4'\nversion = '0.2.5'\n");
  assert.throws(() => versionWorkshopManifest(repository, output, '2.0.0'), /Expected one/);
});

function rawDigest(raw) {
  return `sha256:${createHash('sha256').update(raw).digest('hex')}`;
}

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

test('prepare stages release evidence and publish promotes images before a verified retry', async (t) => {
  const repository = temporaryDirectory(t);
  git(repository, 'init', '-q');
  const runner = path.join(repository, 'runner');
  const reports = path.join(repository, 'reports');
  const output = path.join(runner, 'release');
  mkdirSync(path.join(repository, 'front'), {recursive: true});
  mkdirSync(runner);
  mkdirSync(reports);
  writeFileSync(path.join(repository, 'front/package.json'), '{"name":"olympic","version":"0.1.3"}\n');
  writeFileSync(path.join(repository, 'front/package-lock.json'),
    '{"name":"olympic","version":"0.1.3","packages":{"":{"version":"0.1.3"}}}\n');
  git(repository, 'config', 'user.name', 'Release Test');
  git(repository, 'config', 'user.email', 'release@example.test');
  git(repository, 'add', 'front/package.json', 'front/package-lock.json');
  git(repository, 'commit', '-q', '-m', 'feat(olympics): initial application');
  const commit = git(repository, 'rev-parse', 'HEAD');
  const manifest = '{"schemaVersion":2,"config":{"digest":"sha256:abc"}}';
  const expectedDigest = rawDigest(manifest);
  const configDigest = `sha256:${'b'.repeat(64)}`;
  const sbom = {
    bomFormat: 'CycloneDX',
    metadata: {component: {properties: [{name: 'aquasecurity:trivy:ImageID', value: configDigest}]}}
  };
  writeFileSync(path.join(reports, 'angular.cdx.json'), `${JSON.stringify(sbom)}\n`);
  writeFileSync(path.join(reports, 'angular.image.json'),
    `${JSON.stringify({manifestDigest: expectedDigest, configDigest})}\n`);
  const environment = {
    GITHUB_REPOSITORY: 'example/project',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_SHA: commit,
    RELEASE_CANDIDATE: JSON.stringify({
      app: 'angular', commit, name: 'olympic-games', digest: expectedDigest, postgres: ''
    }),
    RELEASE_IMAGE_DIGEST: expectedDigest,
    RELEASE_IMAGE_NAME: 'olympic-games',
    RELEASE_OUTPUT: output,
    RELEASE_REPORTS: reports,
    RUNNER_TEMP: runner
  };
  const nextRelease = {version: '1.0.0', gitTag: 'olympic-v1.0.0', notes: '# Olympic Participation Tracker\n'};
  const context = {cwd: repository, env: environment, nextRelease, logger: {log() {}}};

  await prepare({app: 'angular'}, context);
  assert.equal(JSON.parse(readFileSync(path.join(output, 'release-metadata.json'))).promotion, 'pending');

  let targetExists = false;
  let copies = 0;
  const run = (_command, arguments_) => {
    if (arguments_[0] === 'inspect' && arguments_.at(-1).includes('@')) {
      return {status: 0, stdout: manifest, stderr: ''};
    }
    if (arguments_[0] === 'inspect' && !targetExists) {
      return {status: 1, stdout: '', stderr: 'manifest unknown'};
    }
    if (arguments_[0] === 'copy') {
      copies += 1;
      targetExists = true;
      return {status: 0, stdout: '', stderr: ''};
    }
    return {status: 0, stdout: manifest, stderr: ''};
  };
  await publish({app: 'angular', run}, context);
  const metadata = JSON.parse(readFileSync(path.join(output, 'release-metadata.json')));
  assert.equal(metadata.promotion, 'published');
  assert.equal(copies, 1);

  const files = new Map([
    ['CHANGELOG.md', readFileSync(path.join(output, 'CHANGELOG.md'))],
    ['release-metadata.json', readFileSync(path.join(output, 'release-metadata.json'))],
    ['package.json', readFileSync(path.join(output, 'manifest/package.json'))],
    ['package-lock.json', readFileSync(path.join(output, 'manifest/package-lock.json'))],
    ['olympic-games.sbom.cdx.json', readFileSync(path.join(output, 'olympic-games.sbom.cdx.json'))]
  ]);
  const release = {
    tag_name: nextRelease.gitTag,
    draft: false,
    prerelease: false,
    html_url: 'https://github.com/example/project/releases/tag/olympic-v1.0.0',
    body: nextRelease.notes,
    assets: [...files].map(([name]) => ({name, url: `https://api.github.test/assets/${name}`}))
  };
  let verifiedImages = 0;
  const verified = await verifyExistingRelease(
    applicationFor('angular'), nextRelease.gitTag, commit, release, environment,
    {
      requireCurrentInputs: true,
      downloadAsset: async (asset) => files.get(asset.name),
      repositoryRoot: repository,
      verifyImage: async ({expectedDigest: actual}) => {
        assert.equal(actual, expectedDigest);
        verifiedImages += 1;
      }
    }
  );
  assert.equal(verified.version, '1.0.0');
  assert.equal(verifiedImages, 1);

  const alteredManifest = new Map(files);
  const alteredLock = JSON.parse(alteredManifest.get('package-lock.json'));
  alteredLock.tampered = true;
  alteredManifest.set('package-lock.json', Buffer.from(`${JSON.stringify(alteredLock, null, 2)}\n`));
  await assert.rejects(() => verifyExistingRelease(
    applicationFor('angular'), nextRelease.gitTag, commit, release, environment,
    {
      downloadAsset: async (asset) => alteredManifest.get(asset.name),
      repositoryRoot: repository,
      verifyImage: async () => {}
    }
  ), /manifests do not match the tagged sources/);

  const alteredChangelog = new Map(files);
  alteredChangelog.set('CHANGELOG.md', Buffer.from('# Olympic Participation Tracker\n\nAltered notes\n'));
  await assert.rejects(() => verifyExistingRelease(
    applicationFor('angular'), nextRelease.gitTag, commit, release, environment,
    {
      downloadAsset: async (asset) => alteredChangelog.get(asset.name),
      repositoryRoot: repository,
      verifyImage: async () => {}
    }
  ), /invalid changelog/);

  await assert.rejects(() => verifyExistingRelease(
    applicationFor('angular'), nextRelease.gitTag, commit,
    {...release, assets: release.assets.filter(({name}) => name !== 'package-lock.json')},
    environment,
    {downloadAsset: async (asset) => files.get(asset.name), verifyImage: async () => {}}
  ), /missing required asset package-lock[.]json/);
});

test('release configuration keeps independent tags and GitHub assets', () => {
  const environment = {
    DEFAULT_BRANCH: 'main',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REPOSITORY: 'example/project',
    RELEASE_OUTPUT: '/tmp/p6-release-assets'
  };
  const olympic = releaseConfiguration(applicationFor('angular'), environment);
  const workshop = releaseConfiguration(applicationFor('spring-boot'), environment);
  assert.equal(olympic.tagFormat, 'olympic-v${version}');
  assert.equal(workshop.tagFormat, 'workshop-v${version}');
  assert.equal(olympic.plugins[1][0], '@semantic-release/github');
});

test('semantic-release core resolves the explicit application plugin pipeline', async () => {
  const environment = {
    ...process.env,
    CI: 'true',
    DEFAULT_BRANCH: 'main',
    GITHUB_ACTIONS: 'true',
    GITHUB_EVENT_NAME: 'push',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_REF_NAME: 'main',
    GITHUB_REF_TYPE: 'branch',
    GITHUB_REPOSITORY: 'example/project',
    GITHUB_SERVER_URL: 'https://github.com',
    RELEASE_OUTPUT: '/tmp/p6-release-assets'
  };
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const context = {
    cwd: process.cwd(),
    env: environment,
    envCi: resolveEnvCi({cwd: process.cwd(), env: environment}),
    logger: getLogger({stdout, stderr}),
    stdout,
    stderr
  };
  const {options, plugins} = await resolveConfig(
    context,
    releaseConfiguration(applicationFor('angular'), environment),
    {buildPlugins: true}
  );

  assert.equal(options.tagFormat, 'olympic-v${version}');
  assert.equal(options.ci, true);
  assert.equal(typeof plugins.analyzeCommits, 'function');
  assert.equal(typeof plugins.prepare, 'function');
  assert.equal(typeof plugins.publish, 'function');
});

test('semantic version validation rejects ambiguous image tags', () => {
  assert.equal(semanticVersion('1.2.3'), true);
  assert.equal(semanticVersion('1.2.3-alpha.1+build.7'), true);
  assert.equal(semanticVersion('1.2'), false);
  assert.equal(semanticVersion('01.2.3'), false);
  assert.equal(semanticVersion('1.2.3-01'), false);
  assert.equal(semanticVersion('1.2.3-alpha..1'), false);
  assert.equal(semanticVersion('latest'), false);
});
