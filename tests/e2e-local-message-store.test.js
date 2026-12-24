import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { RimE2ELocalMessageStore } from '../src/security/e2e/local-message-store.js';

class FakeStore {
  constructor() {
    this.rows = new Map();
    this.indexes = new Set();
    this.indexPaths = new Map();
    this.indexNames = { contains: name => this.indexes.has(name) };
  }
  createIndex(name, keyPath) { this.indexes.add(name); this.indexPaths.set(name, keyPath); }
  put(row) { this.rows.set(row.messageId ?? row.id, row); return makeRequest(row); }
  add(row) {
    const key = row.messageId ?? row.id;
    if (this.rows.has(key)) {
      const request = { result: undefined, error: Object.assign(new Error('ConstraintError'), { name: 'ConstraintError' }) };
      setTimeout(() => request.onerror?.(), 0);
      return request;
    }
    this.rows.set(key, row);
    return makeRequest(row);
  }
  get(key) { return makeRequest(this.rows.get(key)); }
  getAll() { return makeRequest([...this.rows.values()]); }
  getAllKeys() { return makeRequest([...this.rows.keys()]); }
  delete(key) { this.rows.delete(key); return makeRequest(undefined); }
  clear() { this.rows.clear(); return makeRequest(undefined); }
  index(name) {
    const keyPath = this.indexPaths.get(name) || name;
    const keyFor = row => Array.isArray(keyPath) ? keyPath.map(key => row[key]) : row[keyPath];
    return {
      getAll: value => makeRequest([...this.rows.values()].filter(row => row[name] === value)),
      getAllKeys: value => makeRequest([...this.rows.values()].filter(row => row[name] === value).map(row => row.messageId)),
      openCursor: (range, direction) => {
        const compare = (a, b) => {
          if (Array.isArray(a) && Array.isArray(b)) {
            for (let i = 0; i < Math.min(a.length, b.length); i++) {
              const delta = compare(a[i], b[i]);
              if (delta) return delta;
            }
            return a.length - b.length;
          }
          return a < b ? -1 : a > b ? 1 : 0;
        };
        const rows = [...this.rows.values()].filter(row => {
          const key = keyFor(row);
          return !range || (compare(key, range.lower) >= 0 && compare(key, range.upper) <= 0);
        }).sort((a, b) => compare(keyFor(a), keyFor(b)));
        if (direction === 'prev') rows.reverse();
        return makeRequest(rows.length ? { value: rows[0] } : null);
      }
    };
  }
}
function makeRequest(result) {
  const request = { result, error: null };
  setTimeout(() => request.onsuccess?.(), 0);
  return request;
}
class FakeDatabase {
  constructor() {
    this.stores = new Map();
    this.objectStoreNames = { contains: name => this.stores.has(name) };
  }
  createObjectStore(name) { const store = new FakeStore(); this.stores.set(name, store); return store; }
  transaction(names) {
    const tx = this;
    const list = Array.isArray(names) ? names : [names];
    const transaction = { error: null, objectStore(name) { if (!list.includes(name)) throw new Error('store not in transaction'); return tx.stores.get(name); } };
    setTimeout(() => transaction.oncomplete?.(), 0);
    return transaction;
  }
  close() { this.closed = true; }
}
class FakeIndexedDB {
  constructor() { this.dbs = new Map(); }
  open(name) {
    if (!this.dbs.has(name)) this.dbs.set(name, new FakeDatabase());
    const database = this.dbs.get(name);
    const request = { result: database, error: null, transaction: { objectStore: storeName => database.stores.get(storeName) } };
    setTimeout(() => { request.onupgradeneeded?.(); request.onsuccess?.(); }, 0);
    return request;
  }
}
class FailOnceIndexedDB extends FakeIndexedDB {
  constructor() { super(); this.failNext = true; }
  open(name) {
    if (this.failNext) {
      this.failNext = false;
      const request = { result: null, error: new Error('temporary IndexedDB open failure') };
      setTimeout(() => request.onerror?.(), 0);
      return request;
    }
    return super.open(name);
  }
}
class BlockOnceIndexedDB extends FakeIndexedDB {
  constructor() { super(); this.blockFirst = true; this.blockedDatabase = null; }
  open(name) {
    if (this.blockFirst) {
      this.blockFirst = false;
      const database = new FakeDatabase();
      this.blockedDatabase = database;
      const request = { result: database, error: null };
      setTimeout(() => request.onblocked?.(), 0);
      setTimeout(() => { request.onupgradeneeded?.(); request.onsuccess?.(); }, 10);
      return request;
    }
    return super.open(name);
  }
}



test('E2E local message store encrypts decrypted chat text before writing IndexedDB', async () => {
  const indexedDBRef = new FakeIndexedDB();
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, userId: 'user-a' });
  const saved = await store.put({
    messageId: 'message-1', conversationId: 'conversation-1', body: 'секретный текст',
    senderId: 'user-a', recipientId: 'user-b', direction: 'outgoing', timestamp: 123,
  });
  assert.equal(saved.body, 'секретный текст');
  const raw = indexedDBRef.dbs.values().next().value.stores.get('messages').rows.get('message-1');
  assert.ok(raw.ciphertext);
  assert.equal(JSON.stringify(raw).includes('секретный текст'), false);
  const restored = await store.getConversation('conversation-1');
  assert.equal(restored.length, 1);
  assert.equal(restored[0].body, 'секретный текст');
  assert.equal(restored[0].direction, 'outgoing');
});



test('latest local E2E preview uses the compound conversation/timestamp index', async () => {
  const indexedDBRef = new FakeIndexedDB();
  const keyRangeRef = { bound: (lower, upper) => ({ lower, upper }) };
  const store = new RimE2ELocalMessageStore({
    indexedDBRef, cryptoRef: webcrypto, keyRangeRef, userId: 'user-latest'
  });
  await store.put({ messageId: 'old', conversationId: 'secret-chat', body: 'старое', senderId: 'user-latest', timestamp: 100 });
  await store.put({ messageId: 'new', conversationId: 'secret-chat', body: 'последнее', senderId: 'user-latest', timestamp: 200 });
  await store.put({ messageId: 'other', conversationId: 'other-chat', body: 'чужое', senderId: 'user-latest', timestamp: 300 });
  const latest = await store.getLatestConversationMessage('secret-chat', { expectedUserId: 'user-latest' });
  assert.equal(latest.messageId, 'new');
  assert.equal(latest.body, 'последнее');
});

test('blocked E2E IndexedDB open closes a late connection and allows a clean retry', async () => {
  const indexedDBRef = new BlockOnceIndexedDB();
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, userId: 'blocked-account' });

  await assert.rejects(
    () => store.put({ messageId: 'blocked-1', conversationId: 'blocked-chat', body: 'first attempt', senderId: 'blocked-account' }),
    /blocked by another tab/
  );
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(indexedDBRef.blockedDatabase.closed, true);
  assert.equal(store.dbPromise, null);

  const saved = await store.put({ messageId: 'blocked-2', conversationId: 'blocked-chat', body: 'second attempt', senderId: 'blocked-account' });
  assert.equal(saved.body, 'second attempt');
  assert.equal((await store.getConversation('blocked-chat'))[0].body, 'second attempt');
});

test('E2E local message store can retry after a transient IndexedDB open failure', async () => {
  const indexedDBRef = new FailOnceIndexedDB();
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, userId: 'retry-account' });

  await assert.rejects(
    () => store.put({ messageId: 'retry-1', conversationId: 'retry-chat', body: 'first attempt', senderId: 'retry-account' }),
    /temporary IndexedDB open failure/
  );
  assert.equal(store.dbPromise, null);
  assert.equal(store.keyPromise, null);

  const saved = await store.put({ messageId: 'retry-2', conversationId: 'retry-chat', body: 'second attempt', senderId: 'retry-account' });
  assert.equal(saved.body, 'second attempt');
  assert.equal((await store.getConversation('retry-chat'))[0].body, 'second attempt');
});

test('parallel tabs converge on one local content key without making cached messages unreadable', async () => {
  const indexedDBRef = new FakeIndexedDB();
  const firstTab = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, userId: 'shared-account' });
  const secondTab = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, userId: 'shared-account' });

  await Promise.all([
    firstTab.put({ messageId: 'tab-a-message', conversationId: 'shared-chat', body: 'written by tab A', senderId: 'shared-account', direction: 'outgoing' }),
    secondTab.put({ messageId: 'tab-b-message', conversationId: 'shared-chat', body: 'written by tab B', senderId: 'shared-account', direction: 'outgoing' }),
  ]);

  const fromFirstTab = await firstTab.getConversation('shared-chat');
  const fromSecondTab = await secondTab.getConversation('shared-chat');
  assert.deepEqual(new Set(fromFirstTab.map(message => message.body)), new Set(['written by tab A', 'written by tab B']));
  assert.deepEqual(new Set(fromSecondTab.map(message => message.body)), new Set(['written by tab A', 'written by tab B']));
  const keyRows = [...indexedDBRef.dbs.values()][0].stores.get('keys').rows;
  assert.equal(keyRows.size, 1);
});

test('E2E local message store accepts only the RIM encrypted text envelope format', async () => {
  const store = new RimE2ELocalMessageStore({ indexedDBRef: new FakeIndexedDB(), cryptoRef: webcrypto, userId: 'user-a' });
  const accepted = await store.acceptIncoming({
    messageId: 'message-2', senderId: 'user-b', timestamp: 456,
    content: JSON.stringify({ type: 'rim.chat.text.v1', version: 1, messageId: 'message-2', conversationId: 'conversation-2', body: 'Привет', recipientId: 'user-a', timestamp: 456 }),
  });
  assert.equal(accepted.body, 'Привет');
  assert.equal(accepted.direction, 'incoming');
  assert.equal(await store.acceptIncoming({ messageId: 'bad', content: 'not-json' }), null);
  assert.equal(await store.acceptIncoming({ messageId: 'bad-2', content: JSON.stringify({ type: 'other', body: 'no' }) }), null);
});

test('E2E local message store unwraps sent-sync transcripts and deduplicates group fan-out copies', async () => {
  const store = new RimE2ELocalMessageStore({ indexedDBRef: new FakeIndexedDB(), cryptoRef: webcrypto, userId: 'user-a' });
  const inner = {
    type: 'rim.chat.text.v1', version: 1, messageId: 'group-send-1',
    conversationId: 'group-1', body: 'секретное групповое сообщение',
    recipientId: 'user-b,user-c', timestamp: 456
  };
  const serializedContent = Buffer.from(JSON.stringify(inner), 'utf8').toString('base64');
  const sentEnvelope = recipientUserId => ({
    senderId: 'user-a', timestamp: 456,
    content: JSON.stringify({
      syncMessage: {
        type: 'sent',
        sent: { serializedContent, conversationId: `dm:${recipientUserId}`, recipientUserId, timestamp: 456 }
      }
    })
  });

  const first = await store.acceptIncoming({ ...sentEnvelope('user-b'), messageId: 'sync-copy-b' });
  const second = await store.acceptIncoming({ ...sentEnvelope('user-c'), messageId: 'sync-copy-c' });
  assert.equal(first.messageId, 'user-a:group-send-1');
  assert.equal(second.messageId, first.messageId);
  assert.equal(first.conversationId, 'group-1');
  assert.equal(first.direction, 'outgoing');
  const history = await store.getConversation('group-1');
  assert.equal(history.length, 1);
  assert.equal(history[0].body, 'секретное групповое сообщение');
});

test('E2E local message store rejects a sent-sync transcript attributed to another account', async () => {
  const store = new RimE2ELocalMessageStore({ indexedDBRef: new FakeIndexedDB(), cryptoRef: webcrypto, userId: 'user-a' });
  const serializedContent = Buffer.from(JSON.stringify({
    type: 'rim.chat.text.v1', version: 1, messageId: 'forged', conversationId: 'group-1', body: 'not local'
  }), 'utf8').toString('base64');
  const accepted = await store.acceptIncoming({
    messageId: 'forged-sync', senderId: 'user-b',
    content: JSON.stringify({ syncMessage: { type: 'sent', sent: { serializedContent } } })
  });
  assert.equal(accepted, null);
});


test('E2E local content databases are isolated by authenticated account', async () => {
  const indexedDBRef = new FakeIndexedDB();
  let currentUser = 'alice';
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, getUser: () => ({ id: currentUser }) });
  await store.put({ messageId: 'same-id', conversationId: 'same-conversation', body: 'Alice', senderId: 'alice', direction: 'outgoing' });
  const aliceDbName = store.dbName;
  currentUser = 'bob';
  await store.put({ messageId: 'same-id', conversationId: 'same-conversation', body: 'Bob', senderId: 'bob', direction: 'outgoing' });
  const bobDbName = store.dbName;
  assert.notEqual(aliceDbName, bobDbName);
  assert.equal((await store.getConversation('same-conversation'))[0].body, 'Bob');
  assert.equal(indexedDBRef.dbs.size, 2);
});

test('E2E local message write aborts if the authenticated account changes during encryption', async () => {
  const indexedDBRef = new FakeIndexedDB();
  let currentUser = 'alice';
  const cryptoRef = {
    getRandomValues: webcrypto.getRandomValues.bind(webcrypto),
    subtle: {
      digest: webcrypto.subtle.digest.bind(webcrypto.subtle),
      generateKey: webcrypto.subtle.generateKey.bind(webcrypto.subtle),
      encrypt: async (...args) => {
        const encrypted = await webcrypto.subtle.encrypt(...args);
        currentUser = 'bob';
        return encrypted;
      },
      decrypt: webcrypto.subtle.decrypt.bind(webcrypto.subtle)
    }
  };
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef, getUser: () => ({ id: currentUser }) });
  await assert.rejects(() => store.put({
    messageId: 'race-message', conversationId: 'race-chat', body: 'Alice private content', senderId: 'alice', direction: 'incoming'
  }, { expectedUserId: 'alice' }), /Аккаунт изменился во время шифрования/);
  assert.equal(indexedDBRef.dbs.size, 1);
  const db = indexedDBRef.dbs.values().next().value;
  assert.equal(db.stores.get('messages').rows.size, 0);
});

test('incoming E2E envelope is rejected when its SDK account no longer matches the active account', async () => {
  const indexedDBRef = new FakeIndexedDB();
  let currentUser = 'bob';
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, getUser: () => ({ id: currentUser }) });
  await assert.rejects(() => store.acceptIncoming({
    messageId: 'old-account-message', senderId: 'peer',
    content: JSON.stringify({ type: 'rim.chat.text.v1', version: 1, messageId: 'old-account-message', conversationId: 'chat', body: 'Alice content' })
  }, { expectedUserId: 'alice' }), /не совпадает с владельцем E2E-сообщения/);
  assert.equal(indexedDBRef.dbs.size, 0);
});

test('E2E local history read aborts rather than returning old-account plaintext after an auth switch', async () => {
  const indexedDBRef = new FakeIndexedDB();
  let currentUser = 'alice';
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, getUser: () => ({ id: currentUser }) });
  await store.put({ messageId: 'history-race', conversationId: 'chat', body: 'Alice-only', senderId: 'alice', direction: 'incoming' });
  const decrypt = webcrypto.subtle.decrypt.bind(webcrypto.subtle);
  const cryptoRef = {
    getRandomValues: webcrypto.getRandomValues.bind(webcrypto),
    subtle: {
      digest: webcrypto.subtle.digest.bind(webcrypto.subtle),
      generateKey: webcrypto.subtle.generateKey.bind(webcrypto.subtle),
      encrypt: webcrypto.subtle.encrypt.bind(webcrypto.subtle),
      decrypt: async (...args) => {
        const plaintext = await decrypt(...args);
        currentUser = 'bob';
        return plaintext;
      }
    }
  };
  const racingStore = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef, getUser: () => ({ id: currentUser }) });
  // The second store uses the same account database/key; only the active identity changes during decryption.
  await assert.rejects(() => racingStore.getConversation('chat', { expectedUserId: 'alice' }), /Аккаунт изменился при расшифровке/);
});

test('E2E local message store persists authenticated media descriptors only inside encrypted local records', async () => {
  const indexedDBRef = new FakeIndexedDB();
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, userId: 'user-a' });
  const media = {
    version: 1,
    algorithm: 'AES-256-GCM',
    messageId: 'media-message-1', senderId: 'user-b',
    path: 'user-b/conversation-media/e2e/media-message-1.bin',
    key: 'A'.repeat(43),
    iv: 'A'.repeat(16),
    sha256: 'A'.repeat(43),
    mimeType: 'image/png',
    size: 1234
  };
  const accepted = await store.acceptIncoming({
    messageId: 'transport-media-1',
    senderId: 'user-b',
    timestamp: 789,
    content: JSON.stringify({
      type: 'rim.chat.media.v1',
      version: 1,
      messageId: media.messageId,
      conversationId: 'conversation-media',
      recipientId: 'user-a',
      body: '',
      media,
      timestamp: 789
    })
  });
  assert.equal(accepted.messageId, 'user-b:media-message-1');
  assert.deepEqual(accepted.media, media);
  const raw = [...indexedDBRef.dbs.values()][0].stores.get('messages').rows.get('user-b:media-message-1');
  assert.ok(raw.ciphertext);
  assert.equal(JSON.stringify(raw).includes(media.key), false);
  assert.deepEqual((await store.getConversation('conversation-media'))[0].media, media);
});

test('E2E local message store rejects media descriptors with cross-account paths or malformed keys', async () => {
  const store = new RimE2ELocalMessageStore({ indexedDBRef: new FakeIndexedDB(), cryptoRef: webcrypto, userId: 'user-a' });
  const base = {
    version: 1, algorithm: 'AES-256-GCM', messageId: 'media-message-2', senderId: 'user-b',
    path: 'user-b/conversation-media/e2e/media-message-2.bin',
    key: 'A'.repeat(43), iv: 'A'.repeat(16), sha256: 'A'.repeat(43),
    mimeType: 'image/jpeg', size: 100
  };
  const payload = media => JSON.stringify({
    type: 'rim.chat.media.v1', version: 1, messageId: base.messageId,
    conversationId: 'conversation-media', body: '', media
  });
  assert.equal(await store.acceptIncoming({
    messageId: 'bad-media-path', senderId: 'user-b',
    content: payload({ ...base, path: 'user-c/conversation-media/e2e/media-message-2.bin' })
  }), null);
  assert.equal(await store.acceptIncoming({
    messageId: 'bad-media-key', senderId: 'user-b',
    content: payload({ ...base, key: 'not-a-valid-key' })
  }), null);
});


test('E2E local search matches decrypted text without exposing the query to a server', async () => {
  const store = new RimE2ELocalMessageStore({ indexedDBRef: new FakeIndexedDB(), cryptoRef: webcrypto, userId: 'search-user' });
  await store.put({ messageId: 'search-1', conversationId: 'secret-chat', body: 'Тайное сообщение о проекте', senderId: 'search-user', timestamp: 100 });
  await store.put({ messageId: 'search-2', conversationId: 'secret-chat', body: 'Другая запись', senderId: 'peer-user', timestamp: 200 });
  await store.put({ messageId: 'other-1', conversationId: 'other-chat', body: 'Тайное сообщение о проекте', senderId: 'search-user', timestamp: 300 });
  const results = await store.searchConversation('secret-chat', 'ПРОЕКТ');
  assert.equal(results.length, 1);
  assert.equal(results[0].messageId, 'search-1');
  assert.equal(results[0].body, 'Тайное сообщение о проекте');
  await assert.rejects(() => store.searchConversation('secret-chat', 'x'), /не менее двух символов/);
});


test('removeConversation deletes only the selected account-local conversation history', async () => {
  const indexedDBRef = new FakeIndexedDB();
  let currentUser = 'delete-account';
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, getUser: () => ({ id: currentUser }) });
  await store.put({ messageId: 'delete-a', conversationId: 'delete-chat', body: 'remove me', senderId: currentUser });
  await store.put({ messageId: 'keep-b', conversationId: 'keep-chat', body: 'keep me', senderId: currentUser });
  assert.equal(await store.removeConversation('delete-chat', { expectedUserId: 'delete-account' }), 1);
  assert.deepEqual(await store.getConversation('delete-chat'), []);
  assert.equal((await store.getConversation('keep-chat'))[0].body, 'keep me');
  await assert.rejects(
    () => store.removeConversation('keep-chat', { expectedUserId: 'another-account' }),
    /Аккаунт изменился/
  );
  assert.equal((await store.getConversation('keep-chat'))[0].body, 'keep me');
});


test('encrypted pending E2E outbox stores ciphertext only and removes items from retry list after delivery', async () => {
  const indexedDBRef = new FakeIndexedDB();
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, userId: 'user-outbox' });
  const queued = await store.putPendingOutgoing({
    messageId: 'user-outbox:client-queue-1', clientMessageId: 'client-queue-1',
    conversationId: 'direct-outbox', body: 'plaintext must stay encrypted',
    senderId: 'user-outbox', recipientId: '', direction: 'outgoing',
    scopeType: 'direct', scopeEpoch: 12, timestamp: 1700000000000
  }, { expectedUserId: 'user-outbox' });
  assert.equal(queued.deliveryState, 'pending');
  const raw = indexedDBRef.dbs.values().next().value.stores.get('messages').rows.get('user-outbox:client-queue-1');
  assert.ok(raw.ciphertext);
  assert.equal(JSON.stringify(raw).includes('plaintext must stay encrypted'), false);
  const pending = await store.listPendingOutgoing({ expectedUserId: 'user-outbox' });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].body, 'plaintext must stay encrypted');
  assert.equal(pending[0].scopeEpoch, 12);
  assert.equal(await store.updateOutgoingDeliveryState(queued.messageId, 'sent', { expectedUserId: 'user-outbox' }), true);
  assert.deepEqual(await store.listPendingOutgoing({ expectedUserId: 'user-outbox' }), []);
  const history = await store.getConversation('direct-outbox', { expectedUserId: 'user-outbox' });
  assert.equal(history[0].deliveryState, 'sent');
});


test('encrypted pending E2E outbox rejects a missing scope epoch', async () => {
  const store = new RimE2ELocalMessageStore({ indexedDBRef: new FakeIndexedDB(), cryptoRef: webcrypto, userId: 'user-outbox' });
  await assert.rejects(() => store.putPendingOutgoing({
    messageId: 'user-outbox:missing-epoch', clientMessageId: 'missing-epoch',
    conversationId: 'direct-outbox', body: 'secret', senderId: 'user-outbox',
    scopeType: 'direct', scopeEpoch: null
  }, { expectedUserId: 'user-outbox' }), /scope epoch/i);
});


test('E2E scope metadata survives reload encrypted at rest and is excluded from visible history', async () => {
  const indexedDBRef = new FakeIndexedDB();
  const store = new RimE2ELocalMessageStore({ indexedDBRef, cryptoRef: webcrypto, userId: 'scope-owner' });
  await store.putScopeMetadata({ conversationId: 'direct-scope', scopeType: 'direct', scopeEpoch: 31 }, { expectedUserId: 'scope-owner' });
  const metadata = await store.getScopeMetadata('direct-scope', { expectedUserId: 'scope-owner' });
  assert.deepEqual(metadata, { conversationId: 'direct-scope', scopeType: 'direct', scopeEpoch: 31 });
  const history = await store.getConversation('direct-scope', { expectedUserId: 'scope-owner' });
  assert.deepEqual(history, []);
  const raw = indexedDBRef.dbs.values().next().value.stores.get('messages').rows.get('__rim_e2e_scope__:direct-scope');
  assert.ok(raw.ciphertext);
  assert.equal(JSON.stringify(raw).includes('scopeEpoch'), false);
  assert.equal(JSON.stringify(raw).includes('scopeType'), false);
});
