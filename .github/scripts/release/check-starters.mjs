import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gitBlob, manifestPaths, withVersion} from './source-manifests.mjs';

const git = (...args) => execFileSync('git', args, {maxBuffer: 16 * 1024 * 1024});
const roots = ['front/', 'back/', 'frontend/'];
const references = {
  sha1: 'f1e87304f0544099043eee6318c69cc40c7ad1aa',
  sha256: '05875b22f88c018c4b9b89c2441611d2895793dd9f30bdb82fa321e6569967e7'
};
// Hash the approved npm files with only the application versions normalized.
const npmHashes = {
  'front/package.json': '199b7c9798429ec94e638ae62dd9be3c9dc8aa497d870da50a087c09c1c5bc93',
  'front/package-lock.json': '3c86e72f5f335cbd8455e38b93f5a74c8dbfd9d4b79c86f6bb411cdf9b615a4d'
};
const approvedFiles = {
  'front/k8s/deployment-app.yaml': '429412bbdf9f4220b1736feecd35f7101e51f26484dd80b41cb9d3ce9a44c16f',
  'back/k8s/deployment-app.yaml': 'ef50c38dbd22ced81eb05ca1c31afb3e8f222ccc2af5e4278c2d555a6f77c8e8',
  'back/k8s/deployment-db.yaml': '6bbb815b88a230e221bca8b787629b20c8954f6d6b48e0be88ae9998f7d7eaf8',
  'front/README.md': '2cc701d0b8f6060c42d4f7a17a7e70f3a37bd22d3e7e9250f0ab59d1722f09c4',
  'back/README.md': '3c9306e38c9ade1fcf0df4b2ae42e7d0ae2c8feecb717b3f35e793098b128a82'
};

function checkStarters() {
  if (git('rev-parse', '--show-prefix').toString().trim()) {
    throw new Error('Lancer ce contrôle à la racine du dépôt.');
  }
  const reference = references[git('rev-parse', '--show-object-format').toString().trim()];
  if (!reference) throw new Error('Format Git non pris en charge.');

  // With renames disabled each raw record contains a mode pair and one path.
  const files = Object.values(manifestPaths).flat();
  const staged = file => git('cat-file', 'blob', `:${file}`);
  const changes = git('diff', '--cached', '--raw', '--no-renames', '-z', reference, '--', ...roots)
    .toString().split('\0');
  for (let i = 0; i < changes.length - 1; i += 2) {
    const [before, after] = changes[i].slice(1).split(' ');
    const file = changes[i + 1];
    if (before === after && (files.includes(file) || Object.hasOwn(approvedFiles, file))) continue;
    throw new Error(`Modification interdite dans l’index pour ${file}.`);
  }
  for (const [file, hash] of Object.entries(approvedFiles)) {
    if (createHash('sha256').update(staged(file)).digest('hex') !== hash) {
      throw new Error(`Empreinte non approuvée pour ${file}.`);
    }
  }

  const versions = {
    angular: JSON.parse(staged(manifestPaths.angular[0]).toString()).version,
    'spring-boot': /^version = '([^']+)'$/m.exec(staged(manifestPaths['spring-boot'][0]).toString())?.[1]
  };
  for (const [app, paths] of Object.entries(manifestPaths)) {
    for (const file of paths) {
      if (Object.hasOwn(npmHashes, file)) {
        const actual = staged(file).toString();
        const normalized = withVersion(file, actual, '0.0.0');
        if (withVersion(file, actual, versions[app]) !== actual ||
            createHash('sha256').update(normalized).digest('hex') !== npmHashes[file]) {
          throw new Error(`Écart hors version dans ${file}.`);
        }
        continue;
      }
      const expected = withVersion(file, gitBlob(reference, file).toString(), versions[app]);
      if (!staged(file).equals(Buffer.from(expected))) throw new Error(`Écart hors version dans ${file}.`);
    }
  }
  if (git('diff', '--name-only', '--', ...roots).length ||
      git('ls-files', '--others', '--exclude-standard', '--', ...roots).length) {
    throw new Error('Modifications non indexées ou fichiers non suivis dans les starters.');
  }
  console.log(`Intégrité vérifiée pour Olympic ${versions.angular} et Workshop ${versions['spring-boot']}.`);
}

try {
  checkStarters();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
