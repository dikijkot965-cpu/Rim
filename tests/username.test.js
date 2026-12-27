import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeUsername, validateUsername } from '../src/domain/username.js';

test('username normalization trims, removes leading at-signs and lowercases', () => {
  assert.equal(normalizeUsername('  @@Example_123  '), 'example_123');
  assert.equal(normalizeUsername(null), '');
  assert.equal(normalizeUsername(123), '123');
});

test('username validation enforces the supported ASCII handle contract', () => {
  assert.deepEqual(validateUsername('Example_123'), { ok: true, username: 'example_123' });
  assert.equal(validateUsername('ab').ok, false);
  assert.equal(validateUsername('a'.repeat(25)).ok, false);
  assert.equal(validateUsername('имяпользователя').ok, false);
  assert.equal(validateUsername('bad-name').ok, false);
  assert.equal(validateUsername('   ').ok, false);
});
