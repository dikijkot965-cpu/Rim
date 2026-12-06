import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readWorkflow = name => fs.readFileSync(path.join(root, '.github', 'workflows', name), 'utf8');

for (const name of [
  'iteration-175-build.yml',
  'iteration-176-build.yml',
  'iteration-177-build.yml',
  'rim-ci.yml'
]) {
  test(`${name} is retained for manual use without automatic triggers`, () => {
    const workflow = readWorkflow(name);
    const triggerBlock = workflow.match(/^on:\\n([\\s\\S]*?)(?=^permissions:)/m)?.[1] ?? '';
    assert.match(triggerBlock, /^\\s+workflow_dispatch:\\s*$/m);
    assert.doesNotMatch(triggerBlock, /^\\s+(?:push|pull_request|schedule):/m);
  });
}

test('the current build workflow keeps PR artifacts short-lived and avoids a duplicate main artifact', () => {
  const workflow = readWorkflow('iteration-180-build.yml');
  assert.equal((workflow.match(/uses: actions\\/upload-artifact@v4/g) ?? []).length, 1);
  assert.match(workflow, /- uses: actions\\/upload-artifact@v4\\n\\s+if: github\\.event_name == 'pull_request'/);
  assert.match(workflow, /retention-days: 3/);
  assert.match(workflow, /if: github\\.event_name == 'push' && github\\.ref == 'refs\\/heads\\/main'[\\s\\S]*?gh release (?:upload|create)/);
});
