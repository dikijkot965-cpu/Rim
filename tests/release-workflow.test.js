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
