import {execFileSync} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';

export const manifestPaths = {
  angular: ['front/package.json', 'front/package-lock.json'],
  'spring-boot': ['back/build.gradle']
};

export const manifestKeys = {
  'front/package.json': 'package',
  'front/package-lock.json': 'lock',
  'back/build.gradle': 'gradle'
};

export function gitBlob(commit, file, cwd) {
  if (!/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(commit)
      || !Object.hasOwn(manifestKeys, file)) {
    throw new Error('Invalid Git blob coordinates.');
  }
  return execFileSync('git', ['show', `${commit}:${file}`], {cwd, maxBuffer: 16 * 1024 * 1024});
}

// Keep the exact layout of the starters, including the final newline and the Gradle blank lines.
export function withVersion(file, original, version) {
  if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(version)) {
    throw new Error(`Invalid stable version: ${version}`);
  }
  if (file === 'back/build.gradle') {
    const assignment = /^(version[ \t]*=[ \t]*)(['"])([^'"\r\n]+)\2[ \t]*$/gm;
    const matches = [...original.matchAll(assignment)];
    if (matches.length !== 1) {
      throw new Error(`Expected one top-level Gradle version, found ${matches.length}.`);
    }
    const [match] = matches;
    const start = match.index + match[1].length + 1;
    return original.slice(0, start) + version + original.slice(start + match[3].length);
  }
  const expected = JSON.parse(original);
  const lock = file === 'front/package-lock.json';
  if (!manifestPaths.angular.includes(file) || typeof expected.version !== 'string'
      || (lock && typeof expected.packages?.['']?.version !== 'string')) {
    throw new Error(`Missing project version in ${file}.`);
  }
  expected.version = version;
  if (lock) expected.packages[''].version = version;
  let remaining = lock ? 2 : 1;
  const updated = original.replace(/("version"\s*:\s*")([^"]+)"/g,
    (match, prefix) => remaining-- > 0 ? `${prefix}${version}"` : match);
  // Refuse an unfamiliar layout rather than changing the version of a dependency.
  if (!isDeepStrictEqual(JSON.parse(updated), expected)) {
    throw new Error(`Cannot update only the project version in ${file}.`);
  }
  return updated;
}

export function checkSourceVersion(file, content, version) {
  const original = content.toString('utf8');
  if (withVersion(file, original, version) !== original) {
    throw new Error(`${file} must declare ${version} in the qualified commit before tagging.`);
  }
}
