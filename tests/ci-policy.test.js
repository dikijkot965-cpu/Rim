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

test('PR verification is read-only and privileged publishing is isolated to trusted main pushes', () => {
  const workflow = readWorkflow('iteration-180-build.yml');
  assert.match(workflow, /^permissions:\\n  contents: read$/m, 'workflow default token must be read-only');

  const verifyJob = workflow.split('  publish-main:')[0];
  assert.ok(verifyJob.includes('verify-build-package:'), 'verification job must exist');
  assert.ok(!/permissions:\\n\\s+contents:\\s+write/.test(verifyJob), 'verification job must not receive write permissions');
  assert.ok(!verifyJob.includes('git push origin HEAD:main'), 'untrusted verification must not push to main');
  assert.ok(!verifyJob.includes('gh release create'), 'untrusted verification must not publish releases');

  const publishJob = workflow.split('  publish-main:')[1] ?? '';
  assert.ok(publishJob.includes("if: github.event_name == 'push' && github.ref == 'refs/heads/main'"), 'publisher must run only for main pushes');
  assert.ok(publishJob.includes('needs: verify-build-package'), 'publisher must wait for successful verification');
  assert.match(publishJob, /permissions:\\n\\s+contents: write/, 'only publisher receives write permission');
  assert.ok(publishJob.includes('actions/download-artifact@v4'), 'publisher must consume verified build output');
  assert.ok(publishJob.includes('git push origin HEAD:main'), 'trusted publisher retains generated bundle publication');
  assert.ok(publishJob.includes('gh release create') && publishJob.includes('gh release upload'), 'trusted publisher retains release publication');
  assert.ok(!publishJob.includes('npm ci') && !publishJob.includes('npm install'), 'write-token job must not execute dependency install scripts');
});

test('release inputs are short-lived and generated only for main', () => {
  const workflow = readWorkflow('iteration-180-build.yml');
  const marker = '- name: Stage trusted release inputs';
  const stage = workflow.slice(workflow.indexOf(marker));
  assert.ok(stage.includes("if: github.event_name == 'push' && github.ref == 'refs/heads/main'"), 'release input artifact must be main-only');
  assert.ok(stage.includes('retention-days: 3'), 'release input artifact must expire after three days');
});
