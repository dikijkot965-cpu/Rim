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
    const triggerBlock = workflow.split('permissions:')[0];
    assert.ok(triggerBlock.includes('workflow_dispatch:'), 'manual trigger must remain available');
    assert.ok(!triggerBlock.includes('push:'), 'legacy workflow must not run on pushes');
    assert.ok(!triggerBlock.includes('pull_request:'), 'legacy workflow must not run on pull requests');
    assert.ok(!triggerBlock.includes('schedule:'), 'legacy workflow must not run on a schedule');
  });
}

test('the current build workflow keeps PR artifacts short-lived and avoids a duplicate main artifact', () => {
  const workflow = readWorkflow('iteration-180-build.yml');
  const uploadMarker = '- uses: actions/upload-artifact@v4';
  assert.equal(workflow.split(uploadMarker).length - 1, 1, 'there must be one artifact upload step');
  const artifactStep = workflow.slice(workflow.indexOf(uploadMarker));
  assert.ok(artifactStep.includes("if: github.event_name == 'pull_request'"), 'artifact upload must be PR-only');
  assert.ok(artifactStep.includes('retention-days: 3'), 'PR artifacts must expire after three days');
  assert.ok(workflow.includes("if: github.event_name == 'push' && github.ref == 'refs/heads/main'"), 'release publishing must remain main-only');
  assert.ok(workflow.includes('gh release create') && workflow.includes('gh release upload'), 'main builds must publish the archive as a release');
});
