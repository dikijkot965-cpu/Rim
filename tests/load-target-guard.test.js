import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLoadTestTarget, parseLoadTestVus, parseAccessTokenPool, validateTokenPoolForVus, parseLoadTestHoldSeconds } from './load/target-guard.js';

const valid = {
  baseUrl: 'https://abcdefghijklmnopqrst.supabase.co',
  projectRef: 'abcdefghijklmnopqrst',
  allowStaging: 'YES'
};

test('load harness accepts only an explicit HTTPS staging project origin', () => {
  assert.equal(validateLoadTestTarget(valid), valid.baseUrl);
  assert.throws(() => validateLoadTestTarget({ ...valid, allowStaging: 'NO' }), /explicit/);
  assert.throws(() => validateLoadTestTarget({ ...valid, baseUrl: 'http://abcdefghijklmnopqrst.supabase.co' }), /HTTPS/);
  assert.throws(() => validateLoadTestTarget({ ...valid, baseUrl: 'https://other.supabase.co' }), /hostname/);
  assert.throws(() => validateLoadTestTarget({ ...valid, baseUrl: valid.baseUrl + '/rest/v1' }), /origin only/);
  assert.throws(() => validateLoadTestTarget({ ...valid, baseUrl: 'https://user:pass@abcdefghijklmnopqrst.supabase.co' }), /credentials/);
});

test('load harness hard-blocks known RIM production project refs', () => {
  for (const projectRef of ['xxvcsaomkyknudoaixbs', 'rmfjdzlybnuxywnqhcaj']) {
    assert.throws(() => validateLoadTestTarget({
      baseUrl: 'https://' + projectRef + '.supabase.co',
      projectRef,
      allowStaging: 'YES'
    }), /known production/);
  }
});

test('virtual user count is bounded to 10000', () => {
  assert.equal(parseLoadTestVus('10000'), 10000);
  assert.equal(parseLoadTestVus('100'), 100);
  assert.throws(() => parseLoadTestVus('10001'), /1 to 10000/);
  assert.throws(() => parseLoadTestVus('1.5'), /integer/);
});

test('load harness accepts multiple staging test users and rejects malformed token pools', () => {
  assert.deepEqual(parseAccessTokenPool({ jsonTokens: '["token-a","token-b"]' }), ['token-a', 'token-b']);
  assert.deepEqual(parseAccessTokenPool({ singleToken: 'token-one' }), ['token-one']);
  assert.throws(() => parseAccessTokenPool({ jsonTokens: '{bad json' }), /JSON array/);
  assert.throws(() => parseAccessTokenPool({ jsonTokens: '["token-a",4]' }), /non-empty strings/);
  assert.throws(() => parseAccessTokenPool({}), /Provide a staging access-token pool/);
});


test('load harness rejects duplicate tokens rather than overstating identity diversity', () => {
  assert.throws(() => parseAccessTokenPool({ jsonTokens: '["same-token","same-token"]' }), /duplicate tokens/);
});

test('load profile requires a bounded session fan-out across dedicated staging accounts', () => {
  const tokens = Array.from({ length: 100 }, (_, index) => 'token-' + index);
  assert.equal(validateTokenPoolForVus(tokens, 1000), tokens);
  assert.throws(() => validateTokenPoolForVus(['one-token'], 1000), /at least 100 distinct staging test accounts/);
  assert.equal(validateTokenPoolForVus(['one-token'], 10)[0], 'one-token');
  assert.throws(() => validateTokenPoolForVus(tokens, 10001), /1 to 10000/);
});


test('load-test hold duration is bounded and rejects NaN or fractional input', () => {
  assert.equal(parseLoadTestHoldSeconds('600'), 600);
  assert.equal(parseLoadTestHoldSeconds(''), 600);
  assert.equal(parseLoadTestHoldSeconds('60'), 60);
  assert.equal(parseLoadTestHoldSeconds('900'), 900);
  for (const value of ['0', '-1', '901', 'NaN', '1.5', 'Infinity']) {
    assert.throws(() => parseLoadTestHoldSeconds(value), /integer from 60 to 900/);
  }
});

test('Realtime load runner has bounded join waits and no post-test hour-long sleep', async () => {
  const { readFile } = await import('node:fs/promises');
  const realtime = await readFile(new URL('./load/rim-realtime-load.js', import.meta.url), 'utf8');
  const workflow = await readFile(new URL('../.github/workflows/rim-staging-capacity-test.yml', import.meta.url), 'utf8');
  assert.match(realtime, /parseLoadTestHoldSeconds/);
  assert.match(realtime, /joinTimeoutMs/);
  assert.doesNotMatch(realtime, /sleep\(3600\)/);
  assert.match(workflow, /timeout-minutes: 75/);
});
