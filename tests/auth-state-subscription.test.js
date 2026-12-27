import test from 'node:test';
import assert from 'node:assert/strict';
import { bindAuthStateSubscription } from '../src/core/auth-state-subscription.js';

const handler = () => {};

test('binds the standard Supabase subscription and disposes it only once', () => {
  let unsubscribed = 0;
  let receivedHandler;
  const dispose = bindAuthStateSubscription({
    auth: {
      onAuthStateChange(callback) {
        receivedHandler = callback;
        return { data: { subscription: { unsubscribe() { unsubscribed += 1; } } } };
      }
    }
  }, handler);

  assert.equal(typeof dispose, 'function');
  assert.equal(receivedHandler, handler);
  dispose();
  dispose();
  assert.equal(unsubscribed, 1);
});

test('supports direct and raw subscription adapter shapes', () => {
  for (const registration of [
    { subscription: { unsubscribe() {} } },
    { unsubscribe() {} }
  ]) {
    assert.equal(typeof bindAuthStateSubscription({
      auth: { onAuthStateChange: () => registration }
    }, handler), 'function');
  }
});

test('returns null when the client or registration does not expose unsubscribe', () => {
  assert.equal(bindAuthStateSubscription(null, handler), null);
  assert.equal(bindAuthStateSubscription({ auth: {} }, handler), null);
  assert.equal(bindAuthStateSubscription({
    auth: { onAuthStateChange: () => ({ data: { subscription: {} } }) }
  }, handler), null);
});

test('contains subscription registration failures and logs safe error context', () => {
  const warnings = [];
  const dispose = bindAuthStateSubscription({
    auth: { onAuthStateChange() { throw new Error('registration failed'); } }
  }, handler, { warn: (...args) => warnings.push(args) }, 'session');

  assert.equal(dispose, null);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][0], 'auth.state.subscribe.failed');
  assert.deepEqual(warnings[0][1], { label: 'session', message: 'registration failed' });
});

test('contains synchronous unsubscribe failures and does not retry disposal', () => {
  let calls = 0;
  const warnings = [];
  const dispose = bindAuthStateSubscription({
    auth: { onAuthStateChange: () => ({ unsubscribe() { calls += 1; throw new Error('cleanup failed'); } }) }
  }, handler, { warn: (...args) => warnings.push(args) });

  dispose();
  dispose();
  assert.equal(calls, 1);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][1].message, 'cleanup failed');
});

test('handles rejecting thenables without requiring a non-standard catch method', async () => {
  const warnings = [];
  const dispose = bindAuthStateSubscription({
    auth: {
      onAuthStateChange: () => ({
        unsubscribe: () => ({
          then(_resolve, reject) { reject(new Error('async cleanup failed')); }
        })
      })
    }
  }, handler, { warn: (...args) => warnings.push(args) });

  dispose();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][0], 'auth.state.unsubscribe.failed');
  assert.equal(warnings[0][1].message, 'async cleanup failed');
});

test('logger failures cannot break subscription registration or disposal', () => {
  let unsubscribed = false;
  const logger = { warn() { throw new Error('logger failed'); } };
  const dispose = bindAuthStateSubscription({
    auth: { onAuthStateChange: () => ({ unsubscribe() { unsubscribed = true; throw new Error('cleanup'); } }) }
  }, handler, logger);

  assert.equal(typeof dispose, 'function');
  assert.doesNotThrow(dispose);
  assert.equal(unsubscribed, true);
});
