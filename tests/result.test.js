import test from 'node:test';
import assert from 'node:assert/strict';
import { Err, Ok, fromSupabase } from '../src/core/result.js';

test('Ok and Err create immutable discriminated results', () => {
  const success = Ok({ id: 'c1' });
  const failure = Err(new Error('offline'));
  assert.equal(success.ok, true);
  assert.deepEqual(success.value, { id: 'c1' });
  assert.equal(failure.ok, false);
  assert.equal(failure.error.message, 'offline');
  assert.equal(Object.isFrozen(success), true);
  assert.equal(Object.isFrozen(failure), true);
});

test('fromSupabase preserves successful data, null data and original errors', () => {
  const data = { id: 'c1' };
  const error = new Error('database unavailable');
  assert.deepEqual(fromSupabase({ data, error: null }), { ok: true, value: data });
  assert.deepEqual(fromSupabase({ data: null, error: null }), { ok: true, value: null });
  const failed = fromSupabase({ data: null, error });
  assert.equal(failed.ok, false);
  assert.equal(failed.error, error);
});
