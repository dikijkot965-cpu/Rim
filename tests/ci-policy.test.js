import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readWorkflow = name => fs.readFileSync(path.join(root, '.github', 'workflows', name), 'utf8');

const retainedManualWorkflows = ['rim-ci.yml'];

for (const name of retainedManualWorkflows) {
  test(`${name} is retained as a manual read-only validation workflow`, () => {
    const workflow = readWorkflow(name);
    const triggerBlock = workflow.split('permissions:')[0];
    assert.ok(triggerBlock.includes('workflow_dispatch:'), 'manual trigger must remain available');
    assert.ok(!triggerBlock.includes('push:'), 'manual workflow must not run on pushes');
    assert.ok(!triggerBlock.includes('pull_request:'), 'legacy workflow must not run on pull requests');
    assert.ok(!triggerBlock.includes('schedule:'), 'legacy workflow must not run on a schedule');
    assert.ok(workflow.includes('permissions:\n  contents: read'), 'manual validation workflow must use read-only permissions');
    assert.ok(!workflow.includes('contents: write'), 'manual validation workflow must not receive write permissions');
  });
}


test('primary RIM verification runs on main pushes and pull requests', () => {
  const workflow = readWorkflow('rim-pr-verification.yml');
  const triggerBlock = workflow.split('permissions:')[0];
  assert.ok(triggerBlock.includes('push:'), 'primary verification must run on pushes');
  assert.ok(triggerBlock.includes('pull_request:'), 'primary verification must run on pull requests');
  assert.ok(triggerBlock.includes('branches: [main]'), 'primary verification must be scoped to main');
  assert.ok(workflow.includes('npm run verify'), 'primary verification must execute the complete project verification command');
  assert.ok(workflow.includes('permissions:\\n  contents: read'), 'verification must use read-only repository permissions');
});

test('superseded iteration build workflows are retired and Iteration 180 is authoritative', () => {
  for (const name of [
    'iteration-175-build.yml',
    'iteration-176-build.yml',
    'iteration-177-build.yml',
    'iteration-178-build.yml'
  ]) {
    assert.equal(
      fs.existsSync(path.join(root, '.github', 'workflows', name)),
      false,
      `${name} must not reintroduce a stale manual build entrypoint`
    );
  }
  const current = readWorkflow('iteration-180-build.yml');
  assert.ok(current.includes('npm run test:e2e:required'), 'current pipeline must require browser smoke tests');
  assert.ok(current.includes('npm test'), 'current pipeline must run the full regression suite');
  assert.ok(current.includes('npm run test:e2e:relay'), 'current pipeline must retain Signal relay integration coverage');
  assert.ok(current.includes('npm run build:cloudflare'), 'current pipeline must build production browser assets');
});

test('PR verification is read-only and privileged publishing is isolated to trusted main pushes', () => {
  const workflow = readWorkflow('iteration-180-build.yml');
  assert.ok(workflow.includes('permissions:\n  contents: read'), 'workflow default token must be read-only');

  const verifyJob = workflow.split('  publish-browser-assets:')[0];
  assert.ok(verifyJob.includes('verify-build-package:'), 'verification job must exist');
  assert.ok(!verifyJob.includes('contents: write'), 'verification job must not receive write permissions');
  assert.ok(!verifyJob.includes('git push origin HEAD:main'), 'untrusted verification must not push to main');
  assert.ok(!verifyJob.includes('gh release create'), 'untrusted verification must not publish releases');

  const publishJob = workflow.split('  publish-browser-assets:')[1]?.split('  publish-main:')[0] ?? '';
  assert.ok(publishJob.includes("if: github.event_name == 'push' && github.ref == 'refs/heads/main'"), 'browser publisher must run only for main pushes');
  assert.ok(publishJob.includes('needs: verify-build-package'), 'browser publisher must wait for successful verification');
  assert.match(publishJob, /permissions:\s+contents: write/, 'only trusted publisher receives write permission');
  assert.ok(publishJob.includes('ref: ${{ github.sha }}'), 'browser publisher must check out the exact verified source commit');
  assert.ok(publishJob.includes('actions/download-artifact@37930b1c2abaa49bbe596cd826c3c89aef350131'), 'browser publisher must consume verified build output');
  assert.ok(publishJob.includes('git push origin HEAD:main'), 'trusted publisher must publish generated browser assets on every main build');
  assert.ok(!publishJob.includes('gh release create'), 'browser publishing must not create releases');
  assert.ok(!publishJob.includes('npm ci') && !publishJob.includes('npm install'), 'write-token job must not execute dependency install scripts');

  const releaseJob = workflow.split('  publish-main:')[1] ?? '';
  assert.ok(releaseJob.includes('needs: [verify-build-package, publish-browser-assets]'), 'release publisher must wait for verified browser assets');
  assert.ok(releaseJob.includes('gh release create'), 'release publisher creates a new release');
  assert.ok(!releaseJob.includes('gh release upload'), 'publisher must not upload over an existing release');
  assert.ok(!releaseJob.includes('--clobber'), 'publisher must not overwrite release assets');
  assert.ok(workflow.includes('name: rim-release-inputs'), 'verification must stage one named release artifact');
  assert.ok(workflow.includes('path: ${{ runner.temp }}/rim-release-inputs/'), 'verification must upload the staged release directory');
  assert.ok(publishJob.includes('name: rim-release-inputs'), 'publisher must download the same named artifact');
  assert.ok(publishJob.includes('path: ${{ runner.temp }}/rim-release-inputs'), 'publisher must download to the expected staging directory');
  assert.ok(releaseJob.includes('RIM_${VERSION%%-iteration.*}_ITERATION_${ITERATION}.zip'), 'publisher archive naming must match the package step');
  assert.ok(releaseJob.includes('CHECKSUM="$ARCHIVE.sha256"'), 'publisher checksum path must match the archive');
  assert.ok(releaseJob.includes('cd "$STAGING"'), 'checksum verification must run from the artifact staging directory');
  assert.ok(releaseJob.includes('sha256sum --check "$(basename "$CHECKSUM")"'), 'checksum sidecar must resolve its relative archive path from staging');
  assert.ok(workflow.includes("'./dist/*' './dist/**' './cloudflare-pages/*' './cloudflare-pages/**'"), 'source archive must exclude duplicate generated deployment trees');
  assert.ok(workflow.includes("grep -E '^(dist|cloudflare-pages)/'"), 'archive validation must reject duplicate generated deployment trees');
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

  assert.equal(actionCount, 11, 'all 11 action references across retained workflows must be reviewed and pinned');
});

test('SDK bootstrap workflow remains read-only and its actions are covered by the global pin audit', () => {
  const workflow = readWorkflow('rim-e2e-sdk-download.yml');
  assert.ok(workflow.includes('permissions:\n  contents: read'), 'SDK bootstrap token must remain read-only');
  assert.ok(!workflow.includes('contents: write'), 'SDK bootstrap must not receive write permission');
  assert.ok(workflow.includes('actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce'));
  assert.ok(workflow.includes('actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'));
});




test('release publisher treats Git tags and GitHub Releases as immutable', () => {
  const workflow = readWorkflow('iteration-180-build.yml');
  const verifyJob = workflow.split('  publish-main:')[0];
  const publishJob = workflow.split('  publish-main:')[1] ?? '';

  assert.ok(verifyJob.includes('Ensure this PR uses a new immutable release version'), 'PRs must reject an already published version');
  assert.ok(verifyJob.includes('gh release view "$TAG" --repo "$GITHUB_REPOSITORY"'), 'PR preflight must check existing GitHub Releases');
  assert.ok(verifyJob.includes('git ls-remote --exit-code origin "refs/tags/$TAG"'), 'PR preflight must check existing Git tags');

  assert.ok(publishJob.includes("!contains(github.event.head_commit.message, '[skip-release]')"), 'source-only maintenance commits must be able to skip release publication');
  assert.ok(publishJob.includes('gh release view "$TAG" --repo "$GITHUB_REPOSITORY"'), 'publisher must refuse an existing Release');
  assert.ok(publishJob.includes('git ls-remote --exit-code origin "refs/tags/$TAG"'), 'publisher must refuse an existing Git tag');
  assert.ok(publishJob.includes('gh release create "$TAG"'), 'publisher must create a new Release');
  assert.ok(!publishJob.includes('gh release upload'), 'publisher must never upload over an existing Release');
  assert.ok(!publishJob.includes('--clobber'), 'publisher must never clobber immutable release assets');
  assert.ok(!publishJob.includes('gh release edit'), 'publisher must never retarget or edit a previously published Release');
  assert.ok(publishJob.includes('git fetch origin "refs/tags/$TAG:refs/tags/$TAG"'), 'publisher must fetch the newly created tag');
  assert.ok(publishJob.includes('TAG_COMMIT="$(git rev-parse "$TAG^{commit}")"'), 'publisher must resolve the actual tagged commit');
  assert.ok(publishJob.includes('if [[ "$TAG_COMMIT" != "$SOURCE_COMMIT" ]]'), 'publisher must fail if the tag does not resolve to the intended commit');
});
