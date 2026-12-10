import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import semanticRelease, {
  getLogger,
  resolveConfig,
  resolveEnvCi
} from '@semantic-release/core';
import {
  releaseImageCoordinates,
  validateReleaseEnvironment,
  versionAngularDocuments,
  versionWorkshopDocument,
  verifyQualifiedImageTag
} from './app-release-plugin.mjs';
import {applicationFor, digest, semanticVersion} from './applications.mjs';

const releaseDirectory = path.dirname(fileURLToPath(import.meta.url));

function git(arguments_, options = {}) {
  const result = spawnSync('git', arguments_, {cwd: options.cwd ?? releaseDirectory, encoding: 'utf8'});
  if (result.error) {
    throw result.error;
  }
  if (!options.allowFailure && result.status !== 0) {
    throw new Error(`git ${arguments_.join(' ')} failed: ${result.stderr.trim()}`);
  }
  return {status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim()};
}

function gitBlob(commit, file, cwd = releaseDirectory) {
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(commit)
      || !/^[A-Za-z0-9._/-]+$/.test(file) || file.split('/').includes('..')) {
    throw new Error('Invalid Git blob coordinates.');
  }
  const result = spawnSync('git', ['show', `${commit}:${file}`], {
    cwd,
    maxBuffer: 16 * 1024 * 1024
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Cannot read ${file} at ${commit}: ${result.stderr.toString('utf8').trim()}`);
  }
  return result.stdout;
}

export function latestApplicationTag(application, cwd = releaseDirectory) {
  const tags = git(['tag', '--list', `${application.tagPrefix}-v*`, '--sort=-v:refname'], {cwd}).stdout
    .split('\n').filter(Boolean);
  for (const tag of tags) {
    const version = tag.slice(`${application.tagPrefix}-v`.length);
    if (!semanticVersion(version)) {
      throw new Error(`Malformed ${application.tagPrefix} release tag: ${tag}`);
    }
  }
  return tags[0] ?? '';
}

export function tagIsAncestor(tag, commit, cwd = releaseDirectory) {
  const result = git(['merge-base', '--is-ancestor', tag, commit], {cwd, allowFailure: true});
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`Cannot compare ${tag} with ${commit}: ${result.stderr}`);
  }
  return result.status === 0;
}

async function githubRelease(tag, environment) {
  const url = `${environment.GITHUB_API_URL}/repos/${environment.GITHUB_REPOSITORY}/releases/tags/${encodeURIComponent(tag)}`;
  const response = await fetch(url, {
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${environment.GITHUB_TOKEN}`,
      'x-github-api-version': '2022-11-28'
    }
  });
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new Error(`GitHub release lookup failed with HTTP ${response.status}.`);
  }
  return response.json();
}

async function githubAsset(asset, environment) {
  const api = environment.GITHUB_API_URL?.replace(/\/$/, '');
  const expected = `${api}/repos/${environment.GITHUB_REPOSITORY}/releases/assets/`;
  if (typeof asset?.url !== 'string' || !asset.url.startsWith(expected)) {
    throw new Error(`Unexpected GitHub asset URL for ${asset?.name ?? 'unknown asset'}.`);
  }
  const response = await fetch(asset.url, {
    headers: {
      accept: 'application/octet-stream',
      authorization: `Bearer ${environment.GITHUB_TOKEN}`,
      'x-github-api-version': '2022-11-28'
    }
  });
  if (!response.ok) {
    throw new Error(`GitHub asset download failed with HTTP ${response.status}.`);
  }
  return Buffer.from(await response.arrayBuffer());
}

function sha256(content) {
  return `sha256:${createHash('sha256').update(content).digest('hex')}`;
}

function parseJsonAsset(contents, name) {
  try {
    return JSON.parse(contents.get(name).toString('utf8'));
  } catch (error) {
    throw new Error(`Invalid JSON release asset: ${name}`, {cause: error});
  }
}

function requiredAssetNames(application) {
  const manifests = application.id === 'angular'
    ? ['package.json', 'package-lock.json']
    : ['build.gradle'];
  return [
    'CHANGELOG.md',
    'release-metadata.json',
    ...manifests,
    ...application.images.map((image) => `${image.name}.sbom.cdx.json`)
  ];
}

function validateVersionedManifest(application, version, contents, metadata, tagCommit, options) {
  const readSource = options.readSource
    ?? ((file) => gitBlob(tagCommit, file, options.repositoryRoot ?? releaseDirectory));
  if (application.id === 'angular') {
    const sourcePackage = readSource('front/package.json');
    const sourceLock = readSource('front/package-lock.json');
    const transformed = versionAngularDocuments(sourcePackage, sourceLock, version);
    if (metadata.sourceVersion !== transformed.sourceVersion
        || metadata.sourceDigests?.package !== sha256(sourcePackage)
        || metadata.sourceDigests?.lock !== sha256(sourceLock)
        || contents.get('package.json').toString('utf8') !== transformed.packageContent
        || contents.get('package-lock.json').toString('utf8') !== transformed.lockContent) {
      throw new Error('The Angular release manifests do not match the tagged sources.');
    }
    return;
  }
  const source = readSource('back/build.gradle');
  const transformed = versionWorkshopDocument(source.toString('utf8'), version);
  if (metadata.sourceVersion !== transformed.sourceVersion
      || metadata.sourceDigests?.gradle !== sha256(source)
      || contents.get('build.gradle').toString('utf8') !== transformed.content) {
    throw new Error('The Workshop release manifest does not match the tagged source.');
  }
}

export async function verifyExistingRelease(application, tag, tagCommit, release, environment, options = {}) {
  const version = tag.slice(`${application.tagPrefix}-v`.length);
  const releaseUrlPrefix = `${environment.GITHUB_SERVER_URL}/${environment.GITHUB_REPOSITORY}/releases/`;
  if (!semanticVersion(version) || release?.tag_name !== tag || release.draft !== false
      || release.prerelease !== false || typeof release.html_url !== 'string'
      || !release.html_url.startsWith(releaseUrlPrefix) || typeof release.body !== 'string'
      || !Array.isArray(release.assets)) {
    throw new Error(`GitHub Release ${tag} is incomplete or inconsistent.`);
  }
  const assets = new Map();
  for (const asset of release.assets) {
    if (typeof asset?.name !== 'string' || assets.has(asset.name)) {
      throw new Error(`GitHub Release ${tag} contains an invalid or duplicate asset.`);
    }
    assets.set(asset.name, asset);
  }
  const required = requiredAssetNames(application);
  for (const name of required) {
    if (!assets.has(name)) {
      throw new Error(`GitHub Release ${tag} is missing required asset ${name}.`);
    }
  }
  const download = options.downloadAsset ?? githubAsset;
  const contents = new Map(await Promise.all(required.map(async (name) => {
    const content = await download(assets.get(name), environment);
    return [name, Buffer.isBuffer(content) ? content : Buffer.from(content)];
  })));
  const metadata = parseJsonAsset(contents, 'release-metadata.json');
  const validMetadata = metadata.application === application.title
    && metadata.applicationId === application.id
    && metadata.version === version
    && metadata.gitTag === tag
    && metadata.commit === tagCommit
    && metadata.sourceManifest === application.manifest
    && metadata.promotion === 'published'
    && Array.isArray(metadata.images)
    && metadata.images.length === application.images.length
    && Array.isArray(metadata.sboms)
    && metadata.sboms.length === application.images.length;
  if (!validMetadata) {
    throw new Error(`GitHub Release ${tag} has inconsistent release metadata.`);
  }
  const registry = `ghcr.io/${environment.GITHUB_REPOSITORY.toLowerCase()}`;
  const verifyImage = options.verifyImage ?? verifyQualifiedImageTag;
  for (const expected of application.images) {
    const image = metadata.images.find((item) => item.name === expected.name);
    const sbomName = `${expected.name}.sbom.cdx.json`;
    const sbom = metadata.sboms.find((item) => item.image === expected.name && item.file === sbomName);
    if (!image || !digest(image.digest) || image.tag !== `${registry}/${expected.name}:${version}`
        || image.reference !== `${registry}/${expected.name}@${image.digest}`
        || typeof image.reused !== 'boolean' || !sbom || !digest(sbom.digest)
        || sha256(contents.get(sbomName)) !== sbom.digest
        || parseJsonAsset(contents, sbomName).bomFormat !== 'CycloneDX') {
      throw new Error(`GitHub Release ${tag} has inconsistent assets for ${expected.name}.`);
    }
    await verifyImage({registry, name: expected.name, expectedDigest: image.digest, version});
  }
  validateVersionedManifest(application, version, contents, metadata, tagCommit, options);
  const changelog = contents.get('CHANGELOG.md').toString('utf8');
  if (changelog !== `${release.body.trim()}\n` || !changelog.startsWith(`# ${application.title}`)) {
    throw new Error(`GitHub Release ${tag} has an invalid changelog.`);
  }
  if (options.requireCurrentInputs) {
    validateReleaseEnvironment(application, environment, {version, gitTag: tag});
    const expectedImages = releaseImageCoordinates(application, environment, version);
    if (!expectedImages.every((expected) => metadata.images.some((image) =>
      image.name === expected.name && image.digest === expected.digest
      && image.tag === expected.tag && image.reference === expected.reference))) {
      throw new Error(`GitHub Release ${tag} does not match the qualified candidate of this run.`);
    }
  }
  return {version, url: release.html_url};
}

function appendOutput(file, name, value) {
  if (file) {
    writeFileSync(file, `${name}=${value}\n`, {flag: 'a'});
  }
}

function persistResult(environment, result) {
  const output = path.resolve(environment.RELEASE_OUTPUT);
  mkdirSync(output, {recursive: true});
  writeFileSync(path.join(output, 'release-result.json'), `${JSON.stringify(result, null, 2)}\n`);
  for (const key of ['released', 'state', 'version', 'tag', 'url']) {
    appendOutput(environment.GITHUB_OUTPUT, key, result[key] ?? '');
  }
  if (environment.GITHUB_STEP_SUMMARY) {
    const link = result.url ? `[${result.tag}](${result.url})` : result.tag || '—';
    writeFileSync(environment.GITHUB_STEP_SUMMARY,
      `### Release sémantique · ${result.application}\n\nÉtat : **${result.state}** · Version : ${link}\n`, {flag: 'a'});
  }
}

export function releaseConfiguration(application, environment) {
  const output = path.resolve(environment.RELEASE_OUTPUT);
  return {
    branches: [environment.DEFAULT_BRANCH],
    ci: true,
    repositoryUrl: `${environment.GITHUB_SERVER_URL}/${environment.GITHUB_REPOSITORY}.git`,
    tagFormat: `${application.tagPrefix}-v\${version}`,
    plugins: [
      [path.join(releaseDirectory, 'app-release-plugin.mjs'), {app: application.id}],
      ['@semantic-release/github', {
        assets: [{path: `${output}/**/*`}],
        successComment: false,
        failComment: false,
        releasedLabels: false
      }]
    ]
  };
}

async function publishRelease(configuration, environment) {
  const context = {
    cwd: releaseDirectory,
    env: environment,
    envCi: resolveEnvCi({cwd: releaseDirectory, env: environment}),
    logger: getLogger({stdout: process.stdout, stderr: process.stderr}),
    stdout: process.stdout,
    stderr: process.stderr
  };
  const {options, plugins} = await resolveConfig(context, configuration, {buildPlugins: true});
  return semanticRelease({context: {...context, options}, plugins});
}

export async function run(environment = process.env) {
  const application = applicationFor(environment.RELEASE_APP);
  const commit = environment.GITHUB_SHA;
  const head = git(['rev-parse', 'HEAD']).stdout;
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(commit ?? '') || commit !== head) {
    throw new Error('The checked out revision does not match GITHUB_SHA.');
  }
  const latest = latestApplicationTag(application);
  if (latest && !tagIsAncestor(latest, commit)) {
    if (!tagIsAncestor(commit, latest)) {
      throw new Error(`Latest ${application.tagPrefix} tag is on a divergent history: ${latest}`);
    }
    const result = {application: application.title, applicationId: application.id,
      released: false, state: 'superseded', version: '', tag: '', url: ''};
    persistResult(environment, result);
    return result;
  }
  if (latest) {
    const tagCommit = git(['rev-parse', `${latest}^{commit}`]).stdout;
    const existing = await githubRelease(latest, environment);
    if (!existing) {
      throw new Error(`Git tag ${latest} exists without its GitHub Release; manual recovery is required.`);
    }
    const verified = await verifyExistingRelease(application, latest, tagCommit, existing, environment, {
      requireCurrentInputs: tagCommit === head
    });
    if (tagCommit === head) {
      const result = {
        application: application.title,
        applicationId: application.id,
        released: false,
        state: 'already-released',
        version: verified.version,
        tag: latest,
        url: verified.url
      };
      persistResult(environment, result);
      return result;
    }
  }
  const published = await publishRelease(releaseConfiguration(application, environment), environment);
  if (!published) {
    const result = {application: application.title, applicationId: application.id,
      released: false, state: 'no-change', version: '', tag: '', url: ''};
    persistResult(environment, result);
    return result;
  }
  const release = published.releases.find((item) => item.url);
  if (!release?.url) {
    throw new Error('semantic-release did not return the GitHub Release URL.');
  }
  const hosted = await githubRelease(published.nextRelease.gitTag, environment);
  if (!hosted) {
    throw new Error('semantic-release returned without a readable GitHub Release.');
  }
  const verified = await verifyExistingRelease(
    application,
    published.nextRelease.gitTag,
    head,
    hosted,
    environment,
    {requireCurrentInputs: true}
  );
  if (verified.url !== release.url) {
    throw new Error('semantic-release returned a GitHub Release URL that cannot be reconciled.');
  }
  const result = {
    application: application.title,
    applicationId: application.id,
    released: true,
    state: 'released',
    version: verified.version,
    tag: published.nextRelease.gitTag,
    url: verified.url
  };
  persistResult(environment, result);
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error instanceof Error ? error.stack : error);
    process.exitCode = 1;
  });
}
