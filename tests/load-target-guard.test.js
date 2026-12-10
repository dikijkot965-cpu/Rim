import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLoadTestTarget, parseLoadTestVus } from './load/target-guard.js';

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
