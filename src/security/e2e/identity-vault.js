import { RimE2ECryptoEngine } from './crypto-engine.js';

const DB_NAME = 'rim-e2e-identity-v2';
const STORE_NAME = 'identities';

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

function isP256PublicKey(key) {
  return key?.kty === 'EC' && key?.crv === 'P-256' &&
    typeof key?.x === 'string' && typeof key?.y === 'string';
}

function isPrivateCryptoKey(key, algorithm) {
  return key?.type === 'private' && key?.algorithm?.name === algorithm &&
    Array.isArray(key?.usages) && key.usages.length > 0;
}

async function isUsableIdentity(row, userId, engine) {
  if (!row || String(row.userId || '') !== String(userId)) return false;
  if (typeof row.deviceId !== 'string' || !row.deviceId.trim()) return false;
  if (row.algorithm !== 'RIM-E2E-EXPERIMENTAL-PREKEY-v1') return false;
  if (!isPrivateCryptoKey(row.privateKey, 'ECDH') ||
      !isP256PublicKey(row.publicKey) ||
      !isPrivateCryptoKey(row.signPrivateKey, 'ECDSA') ||
      !isP256PublicKey(row.signPublicKey)) return false;
  if (typeof row.fingerprint !== 'string' || !row.fingerprint.trim()) return false;
  const signedId = Number(row.signedPrekey?.keyId);
  if (!isPrivateCryptoKey(row.signedPrekey?.privateKey, 'ECDH') ||
      !isP256PublicKey(row.signedPrekey?.publicKey) ||
      !Number.isSafeInteger(signedId) || signedId < 1 ||
      typeof row.signedPrekey?.signature !== 'string' || !row.signedPrekey.signature) return false;
  if (!Array.isArray(row.oneTimePrekeys)) return false;
  const seen = new Set();
  for (const key of row.oneTimePrekeys) {
    const id = Number(key?.keyId);
    if (!Number.isSafeInteger(id) || id < 1 ||
        !isPrivateCryptoKey(key?.privateKey, 'ECDH') ||
        !isP256PublicKey(key?.publicKey) || seen.has(id)) return false;
    seen.add(id);
  }
  try {
    return await engine.verifySignedPrekey(row.signPublicKey, row.signedPrekey);
  } catch {
    return false;
  }
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('E2E identity transaction failed.'));
    transaction.onabort = () => reject(transaction.error || new Error('E2E identity transaction aborted.'));
  });
}

/** Local device key vault. Private CryptoKeys remain in IndexedDB and are never uploaded. */
export class RimE2EIdentityVault {
  constructor({ indexedDBRef = globalThis.indexedDB, cryptoRef = globalThis.crypto } = {}) {
    if (!indexedDBRef?.open) throw new Error('IndexedDB is unavailable for E2E key storage.');
    if (!cryptoRef?.randomUUID || !cryptoRef?.subtle) throw new Error('Web Crypto is unavailable for E2E identity storage.');
    this.indexedDB = indexedDBRef;
    this.crypto = cryptoRef;
    this.engine = new RimE2ECryptoEngine({ cryptoRef });
    this.dbPromise = null;
  }

  open() {
    if (this.dbPromise) return this.dbPromise;
    let wasBlocked = false;
    const pending = new Promise((resolve, reject) => {
      const request = this.indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'userId' });
        }
      };
      request.onsuccess = () => {
        // IndexedDB may eventually succeed after onblocked. A rejected attempt
        // must not leave a late connection open or poison future retries.
        if (wasBlocked) {
          try { request.result.close(); } catch { /* best effort */ }
          return;
        }
        resolve(request.result);
      };
      request.onerror = () => reject(request.error || new Error('Could not open E2E key vault.'));
      request.onblocked = () => {
        wasBlocked = true;
        reject(new Error('E2E key vault upgrade is blocked by another open tab.'));
      };
    });
    this.dbPromise = pending;
    pending.catch(() => {
      if (this.dbPromise === pending) this.dbPromise = null;
    });
    return pending;
  }

  async get(userId) {
    if (!userId) throw new Error('userId is required.');
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const result = await requestResult(tx.objectStore(STORE_NAME).get(String(userId)));
    return result || null;
  }

  async getOrCreate(userId, { oneTimePrekeyCount = 100 } = {}) {
    if (!userId) throw new Error('userId is required.');
    const normalizedUserId = String(userId);
    const existing = await this.get(normalizedUserId);
    if (existing) {
      if (!await isUsableIdentity(existing, normalizedUserId, this.engine)) {
        // Never silently replace a damaged identity: doing so would change the
        // user's cryptographic identity and could make existing sessions unreadable.
        throw new Error('Stored RIM E2E identity is incomplete or inconsistent. Preserve the local vault and recover the original identity before continuing.');
      }
      return existing;
    }

    // Key generation is intentionally outside the IDB transaction. The unique
    // userId primary key below is the cross-tab first-writer-wins arbiter.
    const identity = await this.engine.createIdentity();
    const signedPrekey = await this.engine.createSignedPrekey(identity, 1);
    const oneTimePrekeys = await this.engine.createOneTimePrekeys(oneTimePrekeyCount, 1);
    const row = {
      userId: normalizedUserId,
      deviceId: this.crypto.randomUUID(),
      ...identity,
      signedPrekey,
      oneTimePrekeys,
      createdAt: new Date().toISOString()
    };

    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const completed = transactionDone(tx);
    const request = tx.objectStore(STORE_NAME).add(row);
    let inserted = false;
    let duplicate = false;
    request.onsuccess = () => { inserted = true; };
    request.onerror = event => {
      if (request.error?.name === 'ConstraintError') {
        // Preserve the transaction so it can complete; another tab won.
        event.preventDefault();
        duplicate = true;
      }
    };
    await completed;

    if (inserted) return row;
    if (duplicate) {
      const winner = await this.get(normalizedUserId);
      if (await isUsableIdentity(winner, normalizedUserId, this.engine)) return winner;
      throw new Error('A competing E2E identity initialization completed without a valid stored identity.');
    }
    throw new Error('Could not persist E2E identity.');
  }

  async consumeOneTimePrekey(userId, keyId) {
    if (!userId) throw new Error('userId is required.');
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const completed = transactionDone(tx);
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(String(userId));
    let consumed = null;

    // The read, removal and write occur in one readwrite transaction. IndexedDB
    // serializes overlapping readwrite transactions across tabs, so a prekey
    // can be claimed by at most one consumer.
    request.onsuccess = () => {
      const row = request.result;
      if (!row || !Array.isArray(row.oneTimePrekeys)) return;
      const index = row.oneTimePrekeys.findIndex(item => Number(item.keyId) === Number(keyId));
      if (index < 0) return;
      [consumed] = row.oneTimePrekeys.splice(index, 1);
      store.put(row);
    };
    await completed;
    return consumed;
  }

  async remove(userId) {
    if (!userId) return false;
    const db = await this.open();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const completed = transactionDone(tx);
    tx.objectStore(STORE_NAME).delete(String(userId));
    await completed;
    return true;
  }

  close() {
    this.dbPromise?.then(db => db.close()).catch(() => {});
    this.dbPromise = null;
  }
}
