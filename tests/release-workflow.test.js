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
