import test from 'node:test';
import assert from 'node:assert/strict';
import { DisposableScope } from '../src/core/disposable-scope.js';

test('scope disposes resources once in reverse order', () => {
  const order = [];
  const scope = new DisposableScope();
  scope.add(() => order.push('first'));
  scope.add(() => order.push('second'));
  scope.dispose();
  scope.dispose();
  assert.deepEqual(order, ['second', 'first']);
  assert.equal(scope.size, 0);
});

test('scope removes listeners and disconnects observers', () => {
  const scope = new DisposableScope();
  const events = [];
  const target = {
    addEventListener: (type, fn) => events.push(['add', type, fn]),
    removeEventListener: (type, fn) => events.push(['remove', type, fn])
  };
  const listener = () => {};
  scope.listen(target, 'click', listener);
  let disconnected = 0;
  const observer = { observe() {}, disconnect() { disconnected++; } };
  scope.observe(observer, {}, {});
  scope.dispose();
  assert.equal(events[0][0], 'add');
  assert.equal(events[1][0], 'remove');
  assert.equal(events[1][2], listener);
  assert.equal(disconnected, 1);
});

test('adding a disposer after disposal runs it immediately', () => {
  const scope = new DisposableScope();
  scope.dispose();
  let called = 0;
  scope.add(() => called++);
  assert.equal(called, 1);
});


test('manually released resources are removed from the active scope', () => {
  const scope = new DisposableScope();
  let calls = 0;
  const release = scope.add(() => { calls += 1; });
  assert.equal(scope.size, 1);
  release();
  release();
  assert.equal(calls, 1);
  assert.equal(scope.size, 0);
  scope.dispose();
  assert.equal(calls, 1);
});

test('completed timeouts release their lifecycle registration', async () => {
  const scope = new DisposableScope();
  let calls = 0;
  scope.timeout(() => { calls += 1; }, 0);
  assert.equal(scope.size, 1);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(calls, 1);
  assert.equal(scope.size, 0);
  assert.equal(scope.timeouts.size, 0);
  scope.dispose();
});


test('cleanup continues when the error reporter itself throws', () => {
  const calls = [];
  const scope = new DisposableScope({ onError: () => { throw new Error('reporter failed'); } });
  scope.add(() => { throw new Error('first disposer failed'); });
  scope.add(() => calls.push('second'));
  assert.doesNotThrow(() => scope.dispose());
  assert.deepEqual(calls, ['second']);
  assert.equal(scope.size, 0);
});

test('timeout callback failures are reported without escaping the timer task', async () => {
  const errors = [];
  const scope = new DisposableScope({ onError: error => errors.push(error.message) });
  scope.timeout(() => { throw new Error('timeout callback failed'); }, 0);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(errors, ['timeout callback failed']);
  assert.equal(scope.size, 0);
  assert.equal(scope.timeouts.size, 0);
  scope.dispose();
});

test('rejected async cleanup is reported even if the reporter throws', async () => {
  let reported = 0;
  const scope = new DisposableScope({ onError: () => { reported += 1; throw new Error('reporter failed'); } });
  scope.add(async () => { throw new Error('async cleanup failed'); });
  assert.doesNotThrow(() => scope.dispose());
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(reported, 1);
});

test('releasing one ResizeObserver target does not disconnect its other targets', () => {
  const scope = new DisposableScope();
  const observed = new Set();
  let disconnects = 0;
  const observer = {
    observe(target) { observed.add(target); },
    unobserve(target) { observed.delete(target); },
    disconnect() { disconnects += 1; observed.clear(); }
  };
  const first = {};
  const second = {};
  const releaseFirst = scope.observe(observer, first);
  scope.observe(observer, second);
  releaseFirst();
  assert.equal(observed.has(first), false);
  assert.equal(observed.has(second), true);
  assert.equal(disconnects, 0);
  scope.dispose();
  assert.equal(observed.size, 0);
  assert.equal(disconnects, 0);
});
