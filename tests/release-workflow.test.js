import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(join(root, '.github/workflows/iteration-180-build.yml'), 'utf8');

test('release publishing derives its iteration from the package version in the same step', () => {
  const releaseStep = workflow.split('      - name: Publish downloadable GitHub release')[1] ?? '';
  assert.match(releaseStep, /VERSION="\$\(node -p "require\('\.\/package\.json'\)\.version"\)"/);
  assert.match(releaseStep, /ITERATION="\$\{VERSION##\*-iteration\.\}"/);
  assert.match(releaseStep, /\[\[ "\$ITERATION" =~ \^\[0-9\]\+\$ \]\]/);
  assert.match(releaseStep, /RELEASE_NOTES_\*_ITERATION_\$\{ITERATION\}\.md/);
});

test('release publishing rejects missing or ambiguous iteration notes', () => {
  const releaseStep = workflow.split('      - name: Publish downloadable GitHub release')[1] ?? '';
  assert.match(releaseStep, /\[\s*"\$\{#NOTES_MATCHES\[@\]\}"\s*-ne\s*1\s*\]/);
  assert.match(releaseStep, /Expected exactly one release-notes file/);
});

test('source archive excludes Cloudflare local secrets and local worker state', () => {
  const packageStep = workflow.split('      - name: Package complete source project')[1]?.split('      - name: Publish downloadable GitHub release')[0] ?? '';
  const zipCommand = packageStep.split('\n').find(line => line.includes('zip -qr')) ?? '';
  for (const pattern of [
    "'./.dev.vars'", "'./.dev.vars.*'", "'./**/.dev.vars'", "'./**/.dev.vars.*'",
    "'./.wrangler/*'", "'./.wrangler/**'", "'./**/.wrangler/*'", "'./**/.wrangler/**'",
    "'./.worker/*'", "'./.worker/**'", "'./**/.worker/*'", "'./**/.worker/**'"
  ]) assert.ok(zipCommand.includes(pattern), `missing archive exclusion: ${pattern}`);
  assert.match(packageStep, /unzip -Z1 "\$ARCHIVE"/);
  assert.match(packageStep, /Refusing to publish an archive containing local environment or worker state/);
});

test('package, lockfile, module map and visible build marker stay on one iteration', async () => {
  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
  const moduleMap = JSON.parse(readFileSync(join(root, 'RIM_MODULE_MAP.json'), 'utf8'));
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  assert.equal(lock.version, packageJson.version);
  assert.equal(lock.packages[''].version, packageJson.version);
  assert.equal(moduleMap.version, packageJson.version);
  const match = packageJson.version.match(/-iteration\.(\d+)$/);
  assert.ok(match, 'package version must contain an iteration number');
  assert.match(html, new RegExp(`Iteration ${match[1]}\\b`));
  assert.ok(html.includes(packageJson.version.replace('-iteration.', '.')) || html.includes(`${packageJson.version.split('-iteration.')[0]}.${match[1]}-`));
});

test('release workflow runs when release manifests or generated deployment roots change', () => {
  for (const path of [".gitignore", "SHA256SUMS.txt", "dist/**", "cloudflare-pages/**"]) {
    assert.ok(workflow.includes(`      - '${path}'`), `missing release workflow path trigger: ${path}`);
  }
});

test('published release tags are immutable and verified against the intended commit', () => {
  const releaseStep = workflow.split('      - name: Publish downloadable GitHub release')[1] ?? '';
  assert.match(releaseStep, /gh release create "\$TAG"/);
  assert.match(releaseStep, /git ls-remote --exit-code origin "refs\/tags\/\$TAG"/);
  assert.match(releaseStep, /git fetch origin "refs\/tags\/\$TAG:refs\/tags\/\$TAG"/);
  assert.match(releaseStep, /TAG_COMMIT="\$\(git rev-parse "\$TAG\^\{commit\}"\)"/);
  assert.match(releaseStep, /if \[\[ "\$TAG_COMMIT" != "\$SOURCE_COMMIT" \]\]/);
  assert.doesNotMatch(releaseStep, /gh release edit|gh release upload|--clobber/);
});


test('release workflow rebuilds after changelog-only commits and refuses stale publisher pushes', () => {
  assert.ok(workflow.includes("      - 'CHANGELOG.md'"), 'CHANGELOG.md must trigger a fresh release build');
  const publishStep = workflow.split('      - name: Publish verified browser and TypeScript runtime assets to main')[1]?.split('  publish-main:')[0] ?? '';
  assert.match(publishStep, /unzip.*-p.*ARCHIVE/s);
  assert.match(publishStep, /sync-typescript-runtime\.mjs/);
  assert.match(publishStep, /git add assets\/js\/ src\//);
  assert.match(publishStep, /git fetch origin main/);
  assert.match(publishStep, /REMOTE_MAIN=/);
  assert.match(publishStep, /REMOTE_MAIN.*GITHUB_SHA/s);
  assert.match(publishStep, /Refusing to publish stale browser assets/);
  assert.ok(workflow.includes('publish-browser-assets:'), 'every verified main push must publish its generated browser and TypeScript runtime assets');
});


test('publishing a GitHub Release requires an explicit release commit marker', () => {
  const publishJob = workflow.split('  publish-main:')[1]?.split('\n    needs:')[0] ?? '';
  assert.match(publishJob, /contains\(github\.event\.head_commit\.message, '\[release\]'\)/);
  assert.match(publishJob, /!contains\(github\.event\.head_commit\.message, '\[skip-release\]'\)/);
});
