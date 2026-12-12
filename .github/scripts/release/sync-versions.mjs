import {execFileSync, spawnSync} from 'node:child_process';
import {appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import semver from 'semver';
import {analyzeCommits, applicationFor, repositoryRoot} from './release-plugin.mjs';
import {applicationVersions, tagIsAncestor} from './release-evidence.mjs';
import {gitBlob, manifestPaths, withVersion} from './source-manifests.mjs';

function git(cwd, ...args) {
  return execFileSync('git', args, {cwd, encoding: 'utf8'});
}

export async function plannedVersion(id, cwd, head) {
  const app = applicationFor(id);
  const [last] = applicationVersions(app, cwd)
    .filter((version) => !semver.prerelease(version)).sort(semver.rcompare);
  if (!last) {
    throw new Error(`Missing ${app.tagPrefix} release history. Fetch the tags before preparing versions.`);
  }
  const tag = `${app.tagPrefix}-v${last}`;
  if (!tagIsAncestor(tag, head, cwd)) {
    throw new Error(`Update the branch before calculating versions. HEAD does not contain ${tag}.`);
  }
  const fields = git(cwd, 'log', '-z', '--format=%H%x00%B', `${tag}..${head}`).split('\0');
  const commits = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const message = fields[i + 1].trim();
    // Match the analysis filter in @semantic-release/core.
    if (!/\[skip\s+release]|\[release\s+skip]/i.test(message)) {
      commits.push({hash: fields[i], message});
    }
  }
  const type = await analyzeCommits({app: id}, {commits, cwd, logger: {log() {}}});
  return type ? semver.inc(last, type) : last;
}

// Generate an ordinary git-apply patch from Git objects. Never write into a PR checkout.
export async function versionPatch(cwd) {
  if (git(cwd, 'rev-parse', '--is-shallow-repository').trim() !== 'false') {
    throw new Error('Release checks require the complete Git history and tags.');
  }
  const head = git(cwd, 'rev-parse', 'HEAD').trim();
  const temp = mkdtempSync(path.join(tmpdir(), 'p6-versions-'));
  try {
    const changed = [];
    for (const [id, files] of Object.entries(manifestPaths)) {
      const version = await plannedVersion(id, cwd, head);
      for (const file of files) {
        const source = gitBlob(head, file, cwd).toString('utf8');
        const updated = withVersion(file, source, version);
        if (source === updated) continue;
        changed.push(`${file} → ${version}`);
        for (const [side, content] of [['a', source], ['b', updated]]) {
          const target = path.join(temp, side, file);
          mkdirSync(path.dirname(target), {recursive: true});
          writeFileSync(target, content);
        }
      }
    }
    if (!changed.length) return '';
    const diff = spawnSync('git', ['diff', '--no-index', '--no-prefix', '--no-color', 'a', 'b'],
      {cwd: temp, encoding: 'utf8'});
    if (diff.status !== 1 || !diff.stdout) {
      throw diff.error ?? new Error(`Cannot generate the version patch: ${diff.stderr}`);
    }
    console.error(changed.join('\n'));
    return diff.stdout;
  } finally {
    rmSync(temp, {recursive: true, force: true});
  }
}

if (import.meta.main) {
  const patch = await versionPatch(repositoryRoot(process.cwd()));
  process.stdout.write(patch);
  if (patch && process.argv.includes('--check')) {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'patch=true\n');
    console.error('Apply versions.patch to the PR branch and commit the version changes before merging.');
    process.exitCode = 1;
  }
}
