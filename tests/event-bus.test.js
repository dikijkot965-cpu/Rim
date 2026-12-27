import test from 'node:test';
import assert from 'node:assert/strict';
import { EventBus } from '../src/core/event-bus.js';

test('event bus dispatches synchronously and returns the delivered handler count', () => {
  const bus = new EventBus();
  const events = [];
  bus.on('message', payload => events.push(payload));
  assert.equal(bus.emit('message', { id: 'm1' }), 1);
  assert.deepEqual(events, [{ id: 'm1' }]);
  assert.equal(bus.listenerCount('message'), 1);
});

test('once listeners are removed before invocation and remain safe under reentrant emit', () => {
  const bus = new EventBus();
  let calls = 0;
  bus.once('ready', () => {
    calls += 1;
    bus.emit('ready', undefined);
  });
  assert.equal(bus.emit('ready', undefined), 1);
  assert.equal(calls, 1);
  assert.equal(bus.listenerCount('ready'), 0);
});

test('AbortSignal removes listeners and an already-aborted signal is ignored', () => {
  const bus = new EventBus();
  const controller = new AbortController();
  const listener = () => {};
  bus.on('change', listener, { signal: controller.signal });
  assert.equal(bus.listenerCount('change'), 1);
  controller.abort();
  assert.equal(bus.listenerCount('change'), 0);

  const alreadyAborted = new AbortController();
  alreadyAborted.abort();
  bus.on('change', listener, { signal: alreadyAborted.signal });
  assert.equal(bus.listenerCount('change'), 0);
});

test('subscriber failures are isolated and async rejections are reported', async () => {
  const errors = [];
  const bus = new EventBus({ onError: (error, type) => errors.push([error.message, type]) });
  bus.on('work', () => { throw new Error('sync failure'); });
  bus.on('work', async () => { throw new Error('async failure'); });
  bus.on('work', () => {});
  assert.equal(bus.emit('work', null), 2);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(errors, [['sync failure', 'work'], ['async failure', 'work']]);
});

test('a failing error reporter cannot interrupt dispatch and clear/dispose are idempotent', () => {
  const bus = new EventBus({ onError: () => { throw new Error('reporter failure'); } });
  let calls = 0;
  bus.on('event', () => { throw new Error('handler failure'); });
  bus.on('event', () => { calls += 1; });
  assert.equal(bus.emit('event', undefined), 1);
  assert.equal(calls, 1);
  bus.clear('event');
  bus.clear('event');
  assert.equal(bus.listenerCount('event'), 0);
  bus.dispose();
  bus.dispose();
});
