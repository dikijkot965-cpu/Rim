import test from 'node:test';
import assert from 'node:assert/strict';
import { Container } from '../src/core/container.js';

test('container lazily creates and caches one singleton per token', () => {
  const container = new Container();
  let calls = 0;
  container.factory('service', () => ({ id: ++calls }));
  assert.equal(container.has('service'), true);
  assert.equal(container.get('service'), container.get('service'));
  assert.equal(calls, 1);
});

test('container rejects duplicate value registration instead of silently replacing the first value', () => {
  const container = new Container();
  const first = { id: 'first' };
  container.value('service', first);
  assert.throws(() => container.value('service', { id: 'second' }), /Dependency already registered: service/);
  assert.equal(container.get('service'), first);
});

test('container preserves object and symbol tokens for untyped extension points', () => {
  const container = new Container();
  const token = Symbol('service');
  const value = { id: 'symbol-service' };
  container.value(token, value);
  assert.equal(container.get(token), value);
});

test('container detects circular factory resolution and restores the resolution stack', () => {
  const container = new Container();
  container.factory('a', current => current.get('b'));
  container.factory('b', current => current.get('a'));
  assert.throws(() => container.get('a'), /Circular dependency detected: a -> b -> a/);
});

test('container disposes in reverse creation order and aggregates cleanup failures', async () => {
  const container = new Container();
  const order = [];
  container.value('first', { dispose() { order.push('first'); } });
  container.value('second', { async close() { order.push('second'); } });
  await container.dispose();
  assert.deepEqual(order, ['second', 'first']);
  await container.dispose();
  assert.throws(() => container.get('first'), /Dependency container has been disposed/);

  const failing = new Container();
  failing.value('one', { dispose() { throw new Error('one'); } });
  failing.value('two', { close() { throw new Error('two'); } });
  await assert.rejects(failing.dispose(), error => {
    assert.equal(error instanceof AggregateError, true);
    assert.equal(error.errors.length, 2);
    return true;
  });
});
