import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readWorkflow = name => fs.readFileSync(path.join(root, '.github', 'workflows', name), 'utf8');

const retainedManualWorkflows = [
  'iteration-175-build.yml',
  'iteration-176-build.yml',
  'iteration-177-build.yml',
  'iteration-178-build.yml',
  'rim-ci.yml'
];

for (const name of retainedManualWorkflows) {
  test(`${name} is retained for manual use without automatic triggers`, () => {
    const workflow = readWorkflow(name);
    const triggerBlock = workflow.split('permissions:')[0];
    assert.ok(triggerBlock.includes('workflow_dispatch:'), 'manual trigger must remain available');
    assert.ok(!triggerBlock.includes('push:'), 'legacy workflow must not run on pushes');
    assert.ok(!triggerBlock.includes('pull_request:'), 'legacy workflow must not run on pull requests');
    assert.ok(!triggerBlock.includes('schedule:'), 'legacy workflow must not run on a schedule');
    assert.ok(workflow.includes('permissions:\n  contents: read'), 'manual validation workflow must use read-only permissions');
    assert.ok(!workflow.includes('contents: write'), 'manual validation workflow must not receive write permissions');
  });
}

test('PR verification is read-only and privileged publishing is isolated to trusted main pushes', () => {
  const workflow = readWorkflow('iteration-180-build.yml');
  assert.ok(workflow.includes('permissions:\n  contents: read'), 'workflow default token must be read-only');

  const verifyJob = workflow.split('  publish-main:')[0];
  assert.ok(verifyJob.includes('verify-build-package:'), 'verification job must exist');
  assert.ok(!verifyJob.includes('contents: write'), 'verification job must not receive write permissions');
  assert.ok(!verifyJob.includes('git push origin HEAD:main'), 'untrusted verification must not push to main');
  assert.ok(!verifyJob.includes('gh release create'), 'untrusted verification must not publish releases');

  const publishJob = workflow.split('  publish-main:')[1] ?? '';
  assert.ok(publishJob.includes("if: github.event_name == 'push' && github.ref == 'refs/heads/main'"), 'publisher must run only for main pushes');
  assert.ok(publishJob.includes('needs: verify-build-package'), 'publisher must wait for successful verification');
  assert.match(publishJob, /permissions:\s+contents: write/, 'only publisher receives write permission');
  assert.ok(publishJob.includes('ref: ${{ github.sha }}'), 'publisher must check out the exact verified source commit');
  assert.ok(publishJob.includes('actions/download-artifact@37930b1c2abaa49bbe596cd826c3c89aef350131'), 'publisher must consume verified build output');
  assert.ok(publishJob.includes('git push origin HEAD:main'), 'trusted publisher retains generated bundle publication');
  assert.ok(publishJob.includes('gh release create') && publishJob.includes('gh release upload'), 'trusted publisher retains release publication');
  assert.ok(!publishJob.includes('npm ci') && !publishJob.includes('npm install'), 'write-token job must not execute dependency install scripts');
  assert.ok(workflow.includes('name: rim-release-inputs'), 'verification must stage one named release artifact');
  assert.ok(workflow.includes('path: ${{ runner.temp }}/rim-release-inputs/'), 'verification must upload the staged release directory');
  assert.ok(publishJob.includes('name: rim-release-inputs'), 'publisher must download the same named artifact');
  assert.ok(publishJob.includes('path: ${{ runner.temp }}/rim-release-inputs'), 'publisher must download to the expected staging directory');
  assert.ok(publishJob.includes('RIM_${VERSION%%-iteration.*}_ITERATION_${ITERATION}.zip'), 'publisher archive naming must match the package step');
  assert.ok(publishJob.includes('CHECKSUM="$ARCHIVE.sha256"'), 'publisher checksum path must match the archive');
  assert.ok(publishJob.includes('cd "$STAGING"'), 'checksum verification must run from the artifact staging directory');
  assert.ok(publishJob.includes('sha256sum --check "$(basename "$CHECKSUM")"'), 'checksum sidecar must resolve its relative archive path from staging');
  assert.ok(workflow.includes("'./dist/*' './dist/**' './cloudflare-pages/*' './cloudflare-pages/**'"), 'source archive must exclude duplicate generated deployment trees');
  assert.ok(workflow.includes("grep -E '^(dist|cloudflare-pages)/'"), 'archive validation must reject duplicate generated deployment trees');
});

test('Iteration 178 remains read-only and delegates generated asset publication to Iteration 180', () => {
  const workflow = readWorkflow('iteration-178-build.yml');
  assert.ok(workflow.includes('permissions:\n  contents: read'), 'manual legacy workflow must remain read-only');
  assert.ok(!workflow.includes('contents: write'), 'manual legacy workflow must not receive write permission');
  assert.ok(!workflow.includes('git push origin HEAD:main'), 'legacy workflow must not publish directly to main');
  assert.ok(workflow.includes('npm ci --no-audit --no-fund'), 'legacy workflow must use the committed lockfile');
});

test('E2E SDK bootstrap is read-only and only runs on main changes or manual dispatch', () => {
  const workflow = readWorkflow('rim-e2e-sdk-download.yml');
  const triggerBlock = workflow.split('permissions:')[0];
  assert.ok(triggerBlock.includes('workflow_dispatch:'), 'SDK bootstrap must remain manually runnable');
  assert.ok(triggerBlock.includes('push:'), 'SDK bootstrap must retain its main-branch bootstrap trigger');
  assert.ok(triggerBlock.includes('branches:\n      - main'), 'SDK bootstrap push trigger must be limited to main');
  assert.ok(workflow.includes('permissions:\n  contents: read'), 'SDK bootstrap must use read-only permissions');
  assert.ok(!workflow.includes('contents: write'), 'SDK bootstrap must not receive write permission');
});

test('release inputs are short-lived and generated only for main', () => {
  const workflow = readWorkflow('iteration-180-build.yml');
  const marker = '- name: Stage trusted release inputs';
  const stage = workflow.slice(workflow.indexOf(marker));
  assert.ok(stage.includes("if: github.event_name == 'push' && github.ref == 'refs/heads/main'"), 'release input artifact must be main-only');
  assert.ok(stage.includes('retention-days: 3'), 'release input artifact must expire after three days');
});

test('every retained workflow pins GitHub Actions to reviewed immutable commits', () => {
  const expected = new Map([
    ['actions/checkout', 'd23441a48e516b6c34aea4fa41551a30e30af803'],
    ['actions/setup-node', '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce'],
    ['actions/upload-artifact', 'cf430e030ddbb5b0abf93d22962f4752f3646cd9'],
    ['actions/download-artifact', '37930b1c2abaa49bbe596cd826c3c89aef350131']
  ]);
  const workflowNames = [...retainedManualWorkflows, 'rim-e2e-sdk-download.yml', 'iteration-180-build.yml'];
  let actionCount = 0;

  for (const name of workflowNames) {
    const workflow = readWorkflow(name);
    const actionRefs = workflow.split('\n')
      .filter(line => /^\s*(?:-\s+)?uses:\s+/.test(line))
      .map(line => line.trim().match(/^(?:-\s+)?uses:\s+([^\s@]+)@([^\s#]+)/)?.slice(1))
      .filter(Boolean);

    for (const [action, ref] of actionRefs) {
      assert.ok(expected.has(action), `${name} uses an unreviewed action: ${action}`);
      assert.equal(ref, expected.get(action), `${name} must use the reviewed immutable commit for ${action}`);
      assert.match(ref, /^[0-9a-f]{40}$/, 'action reference must be a full immutable commit SHA');
      actionCount += 1;
    }
  }

  assert.equal(actionCount, 21, 'all 21 action references across retained workflows must be reviewed and pinned');
});

test('legacy Iteration 178 workflow cannot publish with a privileged token', () => {
  const workflow = readWorkflow('iteration-178-build.yml');
  assert.ok(workflow.includes('permissions:\n  contents: read'), 'legacy verifier must use read-only permissions');
  assert.ok(!workflow.includes('contents: write'), 'legacy verifier must not receive a write token');
  assert.ok(!workflow.includes('git push origin HEAD:main'), 'legacy verifier must not push generated assets');
  assert.ok(!workflow.includes('Publish generated browser assets to main'), 'publishing must remain in the isolated active workflow');
  assert.ok(workflow.includes('iteration-180-build.yml'), 'the active workflow must own generated asset publishing');
  assert.ok(!workflow.includes('npm install'), 'legacy validation must use the committed lockfile without rewriting dependencies');
});

test('SDK bootstrap workflow remains read-only and its actions are covered by the global pin audit', () => {
  const workflow = readWorkflow('rim-e2e-sdk-download.yml');
  assert.ok(workflow.includes('permissions:\n  contents: read'), 'SDK bootstrap token must remain read-only');
  assert.ok(!workflow.includes('contents: write'), 'SDK bootstrap must not receive write permission');
  assert.ok(workflow.includes('actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce'));
  assert.ok(workflow.includes('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'));
});


test('manual legacy source archives use short artifact retention', () => {
  for (const name of ['iteration-175-build.yml', 'iteration-176-build.yml', 'iteration-177-build.yml', 'iteration-178-build.yml']) {
    const workflow = readWorkflow(name);
    assert.match(workflow, /retention-days:\s*3/, `${name} artifacts must expire after three days`);
  }
});
