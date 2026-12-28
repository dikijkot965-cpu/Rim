import test from 'node:test';
import assert from 'node:assert/strict';
import { OfflineMessageCache } from '../src/application/offline-message-cache.js';

test('offline cache refuses ID-only reads because security mode is unknown', async () => {
  let openCalls = 0;
  const cache = new OfflineMessageCache({
    indexedDBRef: {
      open() {
        openCalls += 1;
        throw new Error('IndexedDB must not be opened for an unscoped read.');
      }
    },
    cryptoRef: globalThis.crypto
  });

  assert.deepEqual(await cache.read('user-1', 'conversation-1'), []);
  assert.deepEqual(await cache.read('user-1', { id: 'conversation-1', type: 'direct', e2e_mode: 'required' }), []);
  assert.deepEqual(await cache.read('user-1', { id: 'conversation-1', type: 'direct', e2e_mode: 'off', is_secret: true }), []);
  assert.deepEqual(await cache.read('user-1', { id: 'conversation-1', type: 'channel', e2e_mode: 'off' }), []);
  assert.deepEqual(await cache.read('', { id: 'conversation-1', type: 'direct', e2e_mode: 'off' }), []);
  assert.equal(openCalls, 0, 'untrusted or ineligible conversation metadata must be rejected before storage access');
});

test('offline cache accepts only an explicitly ordinary conversation for scoped reads', async () => {
  let openCalls = 0;
  const cache = new OfflineMessageCache({
    indexedDBRef: {
      open() {
        openCalls += 1;
        throw new Error('Test stops at the database boundary.');
      }
    },
    cryptoRef: globalThis.crypto
  });

  assert.deepEqual(await cache.read('user-1', { id: 'conversation-1', type: 'direct', e2e_mode: 'off' }), []);
  assert.equal(openCalls, 1, 'eligible ordinary conversations may reach the encrypted cache');
});

test('offline cache closes a database connection that succeeds after a blocked open', async () => {
  let request;
  let closeCalls = 0;
  const lateDatabase = { close() { closeCalls += 1; } };
  const cache = new OfflineMessageCache({
    indexedDBRef: {
      open() {
        request = {};
        return request;
      }
    },
    cryptoRef: globalThis.crypto
  });

  const result = cache.read('user-1', {
    id: 'conversation-1',
    type: 'direct',
    e2e_mode: 'off'
  });
  assert.equal(typeof request.onblocked, 'function');
  request.onblocked();
  assert.deepEqual(await result, []);

  request.result = lateDatabase;
  request.onsuccess();
  assert.equal(closeCalls, 1, 'late IndexedDB success must close its connection after the read has already failed');
});
