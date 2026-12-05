import test from 'node:test';
import assert from 'node:assert/strict';
import { DisposableScope } from '../src/core/disposable-scope.js';
import { bindAuthStateSubscription } from '../src/composition/chat-runtime-surface.js';

test('chat runtime auth subscriptions are released with their lifecycle', () => {
  let listener = null;
  let unsubscribed = 0;
  const client = {
    auth: {
      onAuthStateChange(handler) {
        listener = handler;
        return { data: { subscription: { unsubscribe() { unsubscribed += 1; } } } };
      }
    }
  };
  const lifecycle = new DisposableScope();
  let events = 0;
  const unsubscribe = bindAuthStateSubscription(client, () => { events += 1; });
  lifecycle.add(unsubscribe);
  listener('SIGNED_IN');
  assert.equal(events, 1);
  lifecycle.dispose();
  lifecycle.dispose();
  assert.equal(unsubscribed, 1);
});

test('chat runtime auth subscription accepts direct adapter shape and is idempotent', () => {
  let unsubscribed = 0;
  const unsubscribe = bindAuthStateSubscription({
    auth: {
      onAuthStateChange() {
        return { unsubscribe() { unsubscribed += 1; } };
      }
    }
  }, () => {});
  assert.equal(typeof unsubscribe, 'function');
  unsubscribe();
  unsubscribe();
  assert.equal(unsubscribed, 1);
});

test('chat runtime auth subscription safely handles unsupported or throwing adapters', () => {
  const warnings = [];
  const logger = { warn: (...args) => warnings.push(args) };
  assert.equal(bindAuthStateSubscription({}, () => {}, logger), null);
  assert.equal(bindAuthStateSubscription({
    auth: { onAuthStateChange() { throw new Error('auth adapter unavailable'); } }
  }, () => {}, logger, 'test'), null);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0][0], 'auth.state.subscribe.failed');
});
