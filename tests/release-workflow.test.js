import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(join(root, '.github/workflows/iteration-180-build.yml'), 'utf8');

test('release packaging exports the iteration consumed by release publishing', () => {
  const packageStep = workflow.split('      - name: Package complete source project')[1]?.split('      - name: Publish downloadable GitHub release')[0] ?? '';
  const releaseStep = workflow.split('      - name: Publish downloadable GitHub release')[1] ?? '';

  assert.match(packageStep, /ITERATION="\$\{VERSION##\*-iteration\.\}"
/);
  assert.match(packageStep, /echo "ITERATION=\$ITERATION" >> "\$GITHUB_ENV"/);
  assert.match(releaseStep, /:\s*"\$\{ITERATION:\?Iteration number was not passed from the packaging step\}"/);
  assert.match(releaseStep, /RELEASE_NOTES_\*_ITERATION_\$\{ITERATION\}\.md/);
});

test('release publishing rejects missing or ambiguous iteration notes', () => {
  const releaseStep = workflow.split('      - name: Publish downloadable GitHub release')[1] ?? '';
  assert.match(releaseStep, /\[\s*"\$\{#NOTES_MATCHES\[@\]\}"\s*-ne\s*1\s*\]/);
  assert.match(releaseStep, /Expected exactly one release-notes file/);
});
