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
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  analyzeCommits,
  applicationFor,
  commitsForApplication,
  prepare,
  publish,
  versionAngularManifests,
  versionWorkshopManifest
} from '../../scripts/release/release-plugin.mjs';
import {
  applicationVersions,
  checkPreviousRelease,
  recordPublishedRelease,
  verifyExistingRelease
} from '../../scripts/release/release-evidence.mjs';

const requireRelease = createRequire(new URL('../../scripts/release/package.json', import.meta.url));
const semver = requireRelease('semver');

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
  const expectedDigest = `sha256:${createHash('sha256').update(manifest).digest('hex')}`;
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

test('retrying a revision superseded by a newer release records the decision', async (t) => {
  const repository = temporaryDirectory(t);
  git(repository, 'init', '-q');
  git(repository, 'config', 'user.name', 'Release Test');
  git(repository, 'config', 'user.email', 'release@example.test');
  const first = commitFile(repository, 'front/app.ts', 'one', 'feat(olympics): initial view');
  commitFile(repository, 'front/app.ts', 'two', 'fix(olympics): update view');
  git(repository, 'tag', 'olympic-v1.0.1');
  git(repository, 'checkout', '-q', '--detach', first.hash);
  const environment = {
    GITHUB_SHA: first.hash,
    GITHUB_OUTPUT: path.join(repository, 'outputs'),
    RELEASE_OUTPUT: path.join(repository, 'release')
  };

  const decision = await checkPreviousRelease(applicationFor('angular'), '1.0.1', environment, repository);
  assert.equal(decision.state, 'superseded');
  const result = JSON.parse(readFileSync(path.join(environment.RELEASE_OUTPUT, 'release-result.json')));
  assert.equal(result.applicationId, 'angular');
  assert.equal(result.state, 'superseded');
  assert.equal(result.released, false);
  assert.match(readFileSync(environment.GITHUB_OUTPUT, 'utf8'), /^state=superseded$/m);
});

test('first run verifies the checkout and records when no release is needed', async (t) => {
  const repository = temporaryDirectory(t);
  git(repository, 'init', '-q');
  git(repository, '-c', 'user.name=Release Test', '-c', 'user.email=release@example.test',
    'commit', '-q', '--allow-empty', '-m', 'docs: add project overview');
  const application = applicationFor('spring-boot');
  const environment = {
    GITHUB_SHA: git(repository, 'rev-parse', 'HEAD'),
    GITHUB_OUTPUT: path.join(repository, 'outputs'),
    RELEASE_OUTPUT: path.join(repository, 'release')
  };

  await assert.rejects(() => checkPreviousRelease(application, undefined, {
    ...environment, GITHUB_SHA: '0'.repeat(environment.GITHUB_SHA.length)
  }, repository), /GITHUB_SHA/);
  assert.deepEqual(applicationVersions(application, repository), []);
  assert.equal(await checkPreviousRelease(application, undefined, environment, repository), undefined);
  await recordPublishedRelease(application, false, environment);
  const result = JSON.parse(readFileSync(path.join(environment.RELEASE_OUTPUT, 'release-result.json')));
  assert.equal(result.applicationId, 'spring-boot');
  assert.equal(result.released, false);
  assert.equal(result.state, 'no-change');
  assert.match(readFileSync(environment.GITHUB_OUTPUT, 'utf8'), /^state=no-change$/m);
});

test('release retries select the latest semantic version for each application', {
  skip: process.env.P6_GIT_INTEGRATION !== 'true'
}, (t) => {
  const repository = temporaryDirectory(t);
  git(repository, 'init', '-q');
  git(repository, '-c', 'user.name=Release Test', '-c', 'user.email=release@example.test',
    'commit', '-q', '--allow-empty', '-m', 'test: initialize tag history');
  const olympic = applicationFor('angular');
  const workshop = applicationFor('spring-boot');
  git(repository, 'tag', 'workshop-v9.0.0+build.7');
  const latest = (application) => applicationVersions(application, repository).sort(semver.rcompare)[0];
  assert.equal(latest(olympic), undefined);

  git(repository, 'tag', 'olympic-v1.2.3-rc.10');
  git(repository, 'tag', 'olympic-v1.2.3-rc.2');
  assert.equal(latest(olympic), '1.2.3-rc.10');
  git(repository, 'tag', 'olympic-v1.2.3');
  assert.equal(latest(olympic), '1.2.3');
  git(repository, 'tag', 'olympic-v1.9.9');
  git(repository, 'tag', 'olympic-v1.10.0');
  assert.equal(latest(olympic), '1.10.0');

  git(repository, 'tag', 'olympic-v0.01.0');
  assert.throws(() => applicationVersions(olympic, repository), /olympic-v0\.01\.0/);
  assert.equal(latest(workshop), '9.0.0+build.7');
});
