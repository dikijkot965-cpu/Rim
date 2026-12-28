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
  assert.equal(await cache.write('user-1', { id: 'conversation-1', type: 'direct', e2e_mode: 'required' }, [{ id: 'message-1' }]), false);
  assert.equal(await cache.write('user-1', { id: 'conversation-1', type: 'channel', e2e_mode: 'off' }, [{ id: 'message-1' }]), false);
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


class MemoryIndexedDB {
  stores = new Map([
    ['account_keys', new Map()],
    ['conversation_messages', new Map()]
  ]);

  open() {
    const request = {};
    queueMicrotask(() => {
      request.result = {
        objectStoreNames: { contains: name => this.stores.has(name) },
        createObjectStore: name => this.stores.set(name, new Map()),
        transaction: name => ({
          objectStore: () => {
            const store = this.stores.get(name);
            const run = (operation) => {
              const result = {};
              queueMicrotask(() => {
                try {
                  result.result = operation(store);
                  result.onsuccess?.();
                } catch (error) {
                  result.error = error;
                  result.onerror?.();
                }
              });
              return result;
            };
            return {
              get: key => run(items => items.get(JSON.stringify(key))),
              add: record => run(items => {
                const key = name === 'account_keys' ? record.userId : [record.userId, record.conversationId];
                items.set(JSON.stringify(key), record);
                return undefined;
              }),
              put: record => run(items => {
                const key = name === 'account_keys' ? record.userId : [record.userId, record.conversationId];
                items.set(JSON.stringify(key), record);
                return undefined;
              }),
              delete: key => run(items => items.delete(JSON.stringify(key)))
            };
          },
          set oncomplete(callback) {
            queueMicrotask(() => callback?.());
          },
          set onerror(_callback) {},
          set onabort(_callback) {}
        }),
        close() {}
      };
      request.onupgradeneeded?.();
      request.onsuccess?.();
    });
    return request;
  }
}

test('offline cache authenticates account and conversation identity with AES-GCM additional data', async () => {
  const indexedDBRef = new MemoryIndexedDB();
  const cache = new OfflineMessageCache({
    indexedDBRef,
    cryptoRef: globalThis.crypto
  });
  const conversationA = { id: 'conversation-a', type: 'direct', e2e_mode: 'off' };
  const conversationB = { id: 'conversation-b', type: 'direct', e2e_mode: 'off' };

  assert.equal(await cache.write('user-1', conversationA, [{ id: 'message-a', body: 'private cache payload' }]), true);
  assert.deepEqual(await cache.read('user-1', conversationA), [
    { id: 'message-a', body: 'private cache payload' }
  ]);

  const records = indexedDBRef.stores.get('conversation_messages');
  const recordA = records.get(JSON.stringify(['user-1', 'conversation-a']));
  records.set(JSON.stringify(['user-1', 'conversation-b']), {
    ...recordA,
    conversationId: 'conversation-b'
  });

  assert.deepEqual(
    await cache.read('user-1', conversationB),
    [],
    'a ciphertext copied to a different conversation key must fail AES-GCM authentication'
  );
});
