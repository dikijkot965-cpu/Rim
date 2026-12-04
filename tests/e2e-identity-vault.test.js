import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { RimE2EIdentityVault } from '../src/security/e2e/identity-vault.js';

class MemoryStore {
  constructor(keyPath) { this.keyPath = keyPath; this.rows = new Map(); }
  bind(transaction) {
    return {
      get: key => transaction.request(() => this.rows.get(String(key)) || undefined),
      add: row => transaction.request(() => {
        const key = String(row[this.keyPath]);
        if (this.rows.has(key)) {
          const error = new Error('Duplicate key');
          error.name = 'ConstraintError';
          throw error;
        }
        this.rows.set(key, row);
        return row;
      }),
      put: row => transaction.request(() => {
        this.rows.set(String(row[this.keyPath]), row);
        return row;
      }),
      delete: key => transaction.request(() => this.rows.delete(String(key)))
    };
  }
}

class MemoryTransaction {
  constructor(database, names, mode) {
    this.database = database;
    this.names = Array.isArray(names) ? names : [names];
    this.mode = mode;
    this.pending = 0;
    this.finished = false;
    this.operationTail = Promise.resolve();
    if (mode === 'readwrite') {
      const previous = database.writeTail;
      let release;
      database.writeTail = new Promise(resolve => { release = resolve; });
      this.ready = previous;
      this.release = release;
    } else {
      this.ready = Promise.resolve();
      this.release = null;
    }
  }
  objectStore(name) {
    if (!this.names.includes(name)) throw new Error('Object store is outside this transaction');
    const store = this.database.stores.get(name);
    if (!store) throw new Error('Unknown object store');
    return store.bind(this);
  }
  request(operation) {
    const request = { result: undefined, error: null, onsuccess: null, onerror: null };
    this.pending += 1;
    const operationPromise = this.operationTail.then(() => this.ready).then(operation);
    this.operationTail = operationPromise.then(result => {
      request.result = result;
      request.onsuccess?.();
    }, error => {
      request.error = error;
      let prevented = false;
      request.onerror?.({ preventDefault() { prevented = true; } });
      if (!prevented) this.abort(error);
    }).finally(() => {
      this.pending -= 1;
      this.finishIfIdle();
    });
    return request;
  }
  finishIfIdle() {
    if (this.pending !== 0 || this.finished) return;
    this.finished = true;
    queueMicrotask(() => {
      this.oncomplete?.();
      this.release?.();
    });
  }
  abort(error) {
    if (this.finished) return;
    this.finished = true;
    this.error = error;
    this.onabort?.();
    this.release?.();
  }
}

class MemoryDatabase {
  constructor() {
    this.stores = new Map();
    this.writeTail = Promise.resolve();
    this.objectStoreNames = { contains: name => this.stores.has(name) };
  }
  createObjectStore(name, options) {
    const store = new MemoryStore(options.keyPath);
    this.stores.set(name, store);
    return store;
  }
  transaction(names, mode = 'readonly') { return new MemoryTransaction(this, names, mode); }
  close() {}
}

class MemoryIndexedDB {
  constructor() { this.databases = new Map(); }
  open(name) {
    if (!this.databases.has(name)) this.databases.set(name, new MemoryDatabase());
    const database = this.databases.get(name);
    const request = { result: database, error: null };
    setTimeout(() => {
      if (!database.objectStoreNames.contains('identities')) request.onupgradeneeded?.();
      request.onsuccess?.();
    }, 0);
    return request;
  }
}

test('parallel tabs converge on one persisted E2E identity', async () => {
  const indexedDBRef = new MemoryIndexedDB();
  const first = new RimE2EIdentityVault({ indexedDBRef, cryptoRef: webcrypto });
  const second = new RimE2EIdentityVault({ indexedDBRef, cryptoRef: webcrypto });

  const [a, b] = await Promise.all([
    first.getOrCreate('account-a', { oneTimePrekeyCount: 1 }),
    second.getOrCreate('account-a', { oneTimePrekeyCount: 1 })
  ]);

  assert.equal(a.deviceId, b.deviceId);
  assert.equal(a.fingerprint, b.fingerprint);
  assert.equal(a.privateKey, b.privateKey);
  const stored = await first.get('account-a');
  assert.equal(stored.deviceId, a.deviceId);
});

test('a one-time prekey can be consumed by only one concurrent tab', async () => {
  const indexedDBRef = new MemoryIndexedDB();
  const first = new RimE2EIdentityVault({ indexedDBRef, cryptoRef: webcrypto });
  const second = new RimE2EIdentityVault({ indexedDBRef, cryptoRef: webcrypto });
  const identity = await first.getOrCreate('account-b', { oneTimePrekeyCount: 1 });
  const expected = identity.oneTimePrekeys[0];

  const claimed = await Promise.all([
    first.consumeOneTimePrekey('account-b', expected.keyId),
    second.consumeOneTimePrekey('account-b', expected.keyId)
  ]);

  assert.equal(claimed.filter(Boolean).length, 1);
  assert.equal(claimed.filter(value => value === null).length, 1);
  assert.equal((await first.get('account-b')).oneTimePrekeys.length, 0);
});

test('getOrCreate fails closed instead of reusing an incomplete stored identity', async () => {
  for (const field of ['deviceId', 'oneTimePrekeys', 'signPublicKey', 'fingerprint']) {
    const indexedDBRef = new MemoryIndexedDB();
    const vault = new RimE2EIdentityVault({ indexedDBRef, cryptoRef: webcrypto });
    const identity = await vault.getOrCreate('damaged-account', { oneTimePrekeyCount: 1 });
    delete identity[field];

    await assert.rejects(
      () => vault.getOrCreate('damaged-account', { oneTimePrekeyCount: 1 }),
      /Stored RIM E2E identity is incomplete or inconsistent/
    );
    assert.equal((await vault.get('damaged-account'))[field], undefined);
  }
});

test('getOrCreate rejects duplicate one-time prekey identifiers in stored identity', async () => {
  const indexedDBRef = new MemoryIndexedDB();
  const vault = new RimE2EIdentityVault({ indexedDBRef, cryptoRef: webcrypto });
  const identity = await vault.getOrCreate('duplicate-prekeys', { oneTimePrekeyCount: 2 });
  identity.oneTimePrekeys[1].keyId = identity.oneTimePrekeys[0].keyId;

  await assert.rejects(
    () => vault.getOrCreate('duplicate-prekeys', { oneTimePrekeyCount: 2 }),
    /Stored RIM E2E identity is incomplete or inconsistent/
  );
});

test('getOrCreate rejects stored CryptoKeys with the wrong algorithm and malformed public JWKs', async () => {
  const indexedDBRef = new MemoryIndexedDB();
  const vault = new RimE2EIdentityVault({ indexedDBRef, cryptoRef: webcrypto });
  const identity = await vault.getOrCreate('wrong-key-material', { oneTimePrekeyCount: 1 });
  identity.privateKey = identity.signPrivateKey;

  await assert.rejects(
    () => vault.getOrCreate('wrong-key-material'),
    /Stored RIM E2E identity is incomplete or inconsistent/
  );

  const secondIndexedDB = new MemoryIndexedDB();
  const secondVault = new RimE2EIdentityVault({ indexedDBRef: secondIndexedDB, cryptoRef: webcrypto });
  const secondIdentity = await secondVault.getOrCreate('bad-public-jwk', { oneTimePrekeyCount: 1 });
  secondIdentity.publicKey = { kty: 'EC', crv: 'P-384', x: 'invalid', y: 'invalid' };

  await assert.rejects(
    () => secondVault.getOrCreate('bad-public-jwk'),
    /Stored RIM E2E identity is incomplete or inconsistent/
  );
});

test('getOrCreate cryptographically verifies the stored signed prekey before reuse', async () => {
  const indexedDBRef = new MemoryIndexedDB();
  const vault = new RimE2EIdentityVault({ indexedDBRef, cryptoRef: webcrypto });
  const identity = await vault.getOrCreate('tampered-signed-prekey', { oneTimePrekeyCount: 1 });
  identity.signedPrekey = { ...identity.signedPrekey, signature: 'AAAA' };

  await assert.rejects(
    () => vault.getOrCreate('tampered-signed-prekey'),
    /Stored RIM E2E identity is incomplete or inconsistent/
  );
});

