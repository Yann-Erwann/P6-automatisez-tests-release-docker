import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  writeFileSync
} from 'node:fs';
import path from 'node:path';
import {analyzeCommits as conventionalAnalyze} from '@semantic-release/commit-analyzer';
import {generateNotes as conventionalNotes} from '@semantic-release/release-notes-generator';
import semver from 'semver';

const APPLICATIONS = {
  angular: {
    id: 'angular',
    title: 'Olympic Participation Tracker',
    tagPrefix: 'olympic',
    paths: ['front/', 'docker/olympic/'],
    manifest: 'front/package.json',
    images: [
      {name: 'olympic-games', digestEnv: 'RELEASE_IMAGE_DIGEST', report: 'angular'}
    ]
  },
  'spring-boot': {
    id: 'spring-boot',
    title: 'Workshop Organizer Web API',
    tagPrefix: 'workshop',
    paths: ['back/', 'docker/workshop/'],
    manifest: 'back/build.gradle',
    images: [
      {name: 'workshop-organizer', digestEnv: 'RELEASE_IMAGE_DIGEST', report: 'spring-boot'},
      {name: 'workshop-postgres', digestEnv: 'RELEASE_POSTGRES_DIGEST', report: 'postgres'}
    ]
  }
};

export function applicationFor(id) {
  const application = APPLICATIONS[id];
  if (!application) {
    throw new Error(`Unknown release application: ${id}`);
  }
  return application;
}

export function semanticVersion(value) {
  const parsed = semver.parse(value);
  if (!parsed) {
    return false;
  }
  const build = parsed.build.length ? `+${parsed.build.join('.')}` : '';
  return value === parsed.version + build;
}

export function digest(value) {
  return typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value);
}

function git(arguments_, cwd) {
  return execFileSync('git', arguments_, {cwd, encoding: 'utf8'}).trim();
}

export function repositoryRoot(cwd) {
  return git(['rev-parse', '--show-toplevel'], cwd);
}

export function filesForCommit(hash, cwd) {
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(hash)) {
    throw new Error(`Invalid commit identifier: ${hash}`);
  }
  const parents = git(['rev-list', '--parents', '-n', '1', hash], cwd).split(/\s+/);
  const output = parents.length > 1
    ? git(['diff', '--name-only', '--diff-filter=ACDMRTUXB', parents[1], hash], cwd)
    : git([
      'diff-tree', '--root', '--no-commit-id', '--name-only',
      '--diff-filter=ACDMRTUXB', '-r', hash
    ], cwd);
  return output ? output.split('\n') : [];
}

export function commitsForApplication(appId, commits, options = {}) {
  const application = applicationFor(appId);
  const cwd = options.repositoryRoot ?? repositoryRoot(options.cwd ?? process.cwd());
  const changedFiles = options.filesForCommit ?? ((hash) => filesForCommit(hash, cwd));
  return commits.filter((commit) => changedFiles(commit.hash)
    .some((file) => application.paths.some((prefix) => file.startsWith(prefix))));
}

export async function analyzeCommits(pluginConfig, context) {
  const commits = commitsForApplication(pluginConfig.app, context.commits, {cwd: context.cwd});
  context.logger.log('%d commit(s) concern %s.', commits.length, applicationFor(pluginConfig.app).title);
  return conventionalAnalyze({}, {...context, commits});
}

export async function generateNotes(pluginConfig, context) {
  const application = applicationFor(pluginConfig.app);
  const commits = commitsForApplication(pluginConfig.app, context.commits, {cwd: context.cwd});
  const notes = await conventionalNotes({}, {...context, commits});
  return `# ${application.title}\n\n${notes}`;
}

function sha256(content) {
  return `sha256:${createHash('sha256').update(content).digest('hex')}`;
}

function parseJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function releaseOutputDirectory(environment, {requireEmpty = false} = {}) {
  const runner = realpathSync(environment.RUNNER_TEMP);
  const requested = path.resolve(environment.RELEASE_OUTPUT);
  if (!requested.startsWith(`${runner}${path.sep}`)) {
    throw new Error('Release assets must stay under RUNNER_TEMP.');
  }
  if (requireEmpty) {
    mkdirSync(requested, {recursive: true});
  }
  if (!existsSync(requested)) {
    throw new Error(`Release output is missing: ${requested}`);
  }
  const output = realpathSync(requested);
  if (!output.startsWith(`${runner}${path.sep}`)) {
    throw new Error('Release output resolves outside RUNNER_TEMP.');
  }
  if (requireEmpty && readdirSync(output).length !== 0) {
    throw new Error(`Release output is not empty: ${output}`);
  }
  return output;
}

export function versionAngularManifests(repository, output, version) {
  const directory = path.join(output, 'manifest');
  mkdirSync(directory);
  const sourcePackage = path.join(repository, 'front/package.json');
  const sourceLock = path.join(repository, 'front/package-lock.json');
  const packageContent = readFileSync(sourcePackage);
  const lockContent = readFileSync(sourceLock);
  const before = {
    package: sha256(packageContent),
    lock: sha256(lockContent)
  };
  const transformed = versionAngularDocuments(packageContent, lockContent, version);
  writeFileSync(path.join(directory, 'package.json'), transformed.packageContent);
  writeFileSync(path.join(directory, 'package-lock.json'), transformed.lockContent);
  if (sha256(readFileSync(sourcePackage)) !== before.package || sha256(readFileSync(sourceLock)) !== before.lock) {
    throw new Error('An Angular starter manifest changed while preparing the release.');
  }
  return {sourceVersion: transformed.sourceVersion, sourceDigests: before};
}

export function versionAngularDocuments(packageContent, lockContent, version) {
  const packageJson = JSON.parse(packageContent.toString('utf8'));
  const lock = JSON.parse(lockContent.toString('utf8'));
  if (typeof packageJson.version !== 'string' || typeof lock.version !== 'string'
      || typeof lock.packages?.['']?.version !== 'string') {
    throw new Error('The Angular manifests do not expose the three expected version fields.');
  }
  const sourceVersion = packageJson.version;
  packageJson.version = version;
  lock.version = version;
  lock.packages[''].version = version;
  return {
    sourceVersion,
    packageContent: `${JSON.stringify(packageJson, null, 2)}\n`,
    lockContent: `${JSON.stringify(lock, null, 2)}\n`
  };
}

export function versionWorkshopManifest(repository, output, version) {
  const directory = path.join(output, 'manifest');
  mkdirSync(directory);
  const source = path.join(repository, 'back/build.gradle');
  const original = readFileSync(source, 'utf8');
  const transformed = versionWorkshopDocument(original, version);
  const destination = path.join(directory, 'build.gradle');
  writeFileSync(destination, transformed.content);
  const sourceDigest = sha256(original);
  if (sha256(readFileSync(source)) !== sourceDigest) {
    throw new Error('The Workshop starter manifest changed while preparing the release.');
  }
  return {sourceVersion: transformed.sourceVersion, sourceDigests: {gradle: sourceDigest}};
}

export function versionWorkshopDocument(original, version) {
  const expression = /^version\s*=\s*(['"])([^'"]+)\1\s*$/gm;
  const matches = [...original.matchAll(expression)];
  if (matches.length !== 1) {
    throw new Error(`Expected one top-level Gradle version, found ${matches.length}.`);
  }
  const updated = original.replace(expression, `version = '${version}'`);
  if (![...updated.matchAll(expression)].some((match) => match[2] === version)) {
    throw new Error('The versioned Gradle manifest cannot be verified.');
  }
  return {sourceVersion: matches[0][2], content: updated};
}

function defaultCommand(command, arguments_, options = {}) {
  const result = spawnSync(command, arguments_, {encoding: 'utf8'});
  if (result.error) {
    throw result.error;
  }
  if (!options.allowFailure && result.status !== 0) {
    throw new Error(`${command} failed (${result.status}): ${result.stderr.trim()}`);
  }
  return {status: result.status, stdout: result.stdout, stderr: result.stderr};
}

function inspectDigest(reference, run) {
  const result = run('skopeo', ['inspect', '--raw', reference], {allowFailure: true});
  return result.status === 0
    ? {status: 0, digest: sha256(result.stdout)}
    : {status: result.status, stderr: result.stderr};
}

function validImageVersion(version) {
  return semanticVersion(version) && version.length <= 128 && !version.includes('+');
}

function qualifiedTag({registry, name, expectedDigest, version}) {
  if (!digest(expectedDigest) || !validImageVersion(version) || !/^[a-z0-9._-]+$/.test(name)) {
    throw new Error(`Invalid image release coordinates for ${name}.`);
  }
  return `${registry}/${name}:${version}`;
}

export function tagQualifiedImage(coordinates) {
  const {registry, name, expectedDigest, run = defaultCommand} = coordinates;
  const tag = qualifiedTag(coordinates);
  const target = `docker://${tag}`;
  const source = `docker://${registry}/${name}@${expectedDigest}`;
  if (inspectDigest(source, run).digest !== expectedDigest) {
    throw new Error(`Qualified digest cannot be read for ${name}.`);
  }

  const existing = inspectDigest(target, run);
  if (existing.status === 0) {
    if (existing.digest !== expectedDigest) {
      throw new Error(`Version tag ${tag} already targets another digest.`);
    }
    return {name, digest: expectedDigest, tag, reused: true};
  }
  if (!/manifest unknown|name unknown/i.test(existing.stderr ?? '')) {
    throw new Error(`Registry lookup failed for ${tag}: ${(existing.stderr ?? '').trim()}`);
  }
  run('skopeo', ['copy', '--preserve-digests', source, target]);
  return {...verifyQualifiedImageTag(coordinates), reused: false};
}

export function verifyQualifiedImageTag(coordinates) {
  const {name, expectedDigest, run = defaultCommand} = coordinates;
  const tag = qualifiedTag(coordinates);
  if (inspectDigest(`docker://${tag}`, run).digest !== expectedDigest) {
    throw new Error(`Version tag verification failed for ${tag}.`);
  }
  return {name, digest: expectedDigest, tag, reused: true};
}

export function validateReleaseEnvironment(application, environment, nextRelease) {
  if (!validImageVersion(nextRelease.version)
      || nextRelease.gitTag !== `${application.tagPrefix}-v${nextRelease.version}`) {
    throw new Error('semantic-release supplied inconsistent version coordinates.');
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(environment.GITHUB_REPOSITORY ?? '')) {
    throw new Error('GITHUB_REPOSITORY is invalid.');
  }
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(environment.GITHUB_SHA ?? '')) {
    throw new Error('GITHUB_SHA is invalid.');
  }
  const candidate = JSON.parse(environment.RELEASE_CANDIDATE ?? 'null');
  if (!candidate || candidate.app !== application.id || candidate.commit !== environment.GITHUB_SHA
      || candidate.name !== application.images[0].name || candidate.name !== environment.RELEASE_IMAGE_NAME
      || candidate.digest !== environment.RELEASE_IMAGE_DIGEST
      || (application.id === 'spring-boot' && candidate.postgres !== environment.RELEASE_POSTGRES_DIGEST)
      || (application.id === 'angular' && candidate.postgres !== '')) {
    throw new Error('The qualified candidate does not match the semantic release inputs.');
  }
  for (const image of application.images) {
    if (!digest(environment[image.digestEnv])) {
      throw new Error(`Missing qualified digest for ${image.name}.`);
    }
  }
  return candidate;
}

export function releaseImageCoordinates(application, environment, version) {
  const registry = `ghcr.io/${environment.GITHUB_REPOSITORY.toLowerCase()}`;
  return application.images.map((image) => ({
    name: image.name,
    digest: environment[image.digestEnv],
    tag: `${registry}/${image.name}:${version}`,
    reference: `${registry}/${image.name}@${environment[image.digestEnv]}`
  }));
}

function copySboms(application, reports, output, environment) {
  if (!existsSync(reports)) {
    throw new Error(`Qualified reports are missing: ${reports}`);
  }
  const copied = [];
  for (const image of application.images) {
    const source = path.join(reports, `${image.report}.cdx.json`);
    const inventory = parseJson(path.join(reports, `${image.report}.image.json`));
    const destination = path.join(output, `${image.name}.sbom.cdx.json`);
    const sbom = parseJson(source);
    const expectedDigest = environment[image.digestEnv];
    const imageIds = sbom.metadata?.component?.properties
      ?.filter((property) => property.name === 'aquasecurity:trivy:ImageID')
      .map((property) => property.value) ?? [];
    if (sbom.bomFormat !== 'CycloneDX' || inventory.manifestDigest !== expectedDigest
        || !imageIds.includes(inventory.configDigest)) {
      throw new Error(`Invalid CycloneDX report for ${image.name}.`);
    }
    copyFileSync(source, destination);
    copied.push({image: image.name, file: path.basename(destination), digest: sha256(readFileSync(destination))});
  }
  return copied;
}

export async function prepare(pluginConfig, context) {
  const application = applicationFor(pluginConfig.app);
  const environment = context.env ?? process.env;
  validateReleaseEnvironment(application, environment, context.nextRelease);
  const repository = repositoryRoot(context.cwd);
  const output = releaseOutputDirectory(environment, {requireEmpty: true});
  const version = context.nextRelease.version;
  const manifest = application.id === 'angular'
    ? versionAngularManifests(repository, output, version)
    : versionWorkshopManifest(repository, output, version);
  const sboms = copySboms(application, path.resolve(environment.RELEASE_REPORTS), output, environment);
  const metadata = {
    application: application.title,
    applicationId: application.id,
    version,
    gitTag: context.nextRelease.gitTag,
    commit: environment.GITHUB_SHA,
    sourceManifest: application.manifest,
    sourceVersion: manifest.sourceVersion,
    sourceDigests: manifest.sourceDigests,
    promotion: 'pending',
    images: releaseImageCoordinates(application, environment, version),
    sboms
  };
  writeJson(path.join(output, 'release-metadata.json'), metadata);
  writeFileSync(path.join(output, 'CHANGELOG.md'), `${context.nextRelease.notes.trim()}\n`);
  context.logger.log('Prepared %s %s from qualified digests.', application.title, version);
}

export async function publish(pluginConfig, context) {
  const application = applicationFor(pluginConfig.app);
  const environment = context.env ?? process.env;
  validateReleaseEnvironment(application, environment, context.nextRelease);
  const output = releaseOutputDirectory(environment);
  const metadataFile = path.join(output, 'release-metadata.json');
  const metadata = parseJson(metadataFile);
  const planned = releaseImageCoordinates(application, environment, context.nextRelease.version);
  const validPlan = metadata.applicationId === application.id
    && metadata.version === context.nextRelease.version
    && metadata.gitTag === context.nextRelease.gitTag
    && metadata.commit === environment.GITHUB_SHA
    && metadata.promotion === 'pending'
    && Array.isArray(metadata.images)
    && metadata.images.length === planned.length
    && planned.every((expected) => metadata.images.some((image) =>
      image.name === expected.name && image.digest === expected.digest
      && image.tag === expected.tag && image.reference === expected.reference));
  if (!validPlan) {
    throw new Error('Release metadata does not match the qualified image promotion plan.');
  }
  const registry = `ghcr.io/${environment.GITHUB_REPOSITORY.toLowerCase()}`;
  const images = application.images.map((image) => tagQualifiedImage({
    registry,
    name: image.name,
    expectedDigest: environment[image.digestEnv],
    version: context.nextRelease.version,
    run: pluginConfig.run ?? defaultCommand
  })).map((image) => ({...image, reference: `${registry}/${image.name}@${image.digest}`}));
  metadata.images = images;
  metadata.promotion = 'published';
  writeJson(metadataFile, metadata);
  context.logger.log('Published version tags for %s %s.', application.title, context.nextRelease.version);
}
