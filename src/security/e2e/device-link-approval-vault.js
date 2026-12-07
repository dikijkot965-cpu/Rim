const DATABASE_NAME = 'rim-e2e-device-link-approval';
const DATABASE_VERSION = 1;
const STORE_NAME = 'approvalKeys';
const PKCS8_ED25519_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20
]);

function encodeBase64Url(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '');
}

function decodeBase64(value) {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

function asBytes(value) {
  if (typeof value === 'string') return decodeBase64(value);
  if (value instanceof Uint8Array) return new Uint8Array(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new TypeError('Unsupported Ed25519 private-key representation.');
}

function openDatabase(indexedDBRef) {
  return new Promise((resolve, reject) => {
    const request = indexedDBRef.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: 'userId' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Unable to open device approval-key storage.'));
    request.onblocked = () => reject(new Error('Device approval-key storage is blocked by another tab.'));
  });
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result ?? null);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

async function indexedDbGet(database, userId) {
  const transaction = database.transaction(STORE_NAME, 'readonly');
  return requestResult(transaction.objectStore(STORE_NAME).get(userId));
}

async function indexedDbAdd(database, record) {
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  store.add(record);
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB add failed.'));
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB add aborted.'));
  });
}

async function indexedDbPut(database, record) {
  const transaction = database.transaction(STORE_NAME, 'readwrite');
  const store = transaction.objectStore(STORE_NAME);
  store.put(record);
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB update failed.'));
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB update aborted.'));
  });
}

class IndexedDBApprovalKeyStore {
  constructor(indexedDBRef) {
    this.indexedDBRef = indexedDBRef;
    this.databasePromise = null;
  }
  async #database() {
    if (!this.databasePromise) this.databasePromise = openDatabase(this.indexedDBRef);
    return this.databasePromise;
  }
  async get(userId) { return indexedDbGet(await this.#database(), userId); }
  async add(record) { return indexedDbAdd(await this.#database(), record); }
  async put(record) { return indexedDbPut(await this.#database(), record); }
  async close() {
    const database = await this.databasePromise?.catch(() => null);
    database?.close?.();
    this.databasePromise = null;
  }
}

export function createPrimaryApprovalKeyEnrollmentChallenge(userId, publicKey) {
  if (typeof userId !== 'string' || !userId || typeof publicKey !== 'string' || !publicKey) {
    throw new TypeError('Primary approval-key enrollment requires an account and public key.');
  }
  return new TextEncoder().encode([
    'RIM-E2E-PRIMARY-DEVICE-APPROVAL-KEY-ENROLLMENT-V1',
    userId,
    publicKey
  ].join('\\n'));
}

export async function createDeviceLinkApprovalChallenge({
  userId, address, deviceId, expiresAt, linkToken, envelope, newDeviceApprovalPublicKey, cryptoRef = globalThis.crypto
}) {
  if (!userId || !address || !linkToken || !envelope || !newDeviceApprovalPublicKey
    || !Number.isInteger(Number(deviceId)) || !Number.isSafeInteger(Number(expiresAt))) {
    throw new TypeError('Device-link approval challenge fields are incomplete.');
  }
  const envelopeHash = new Uint8Array(await cryptoRef.subtle.digest('SHA-256', new TextEncoder().encode(envelope)));
  const hashHex = [...envelopeHash].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return new TextEncoder().encode([
    'RIM-E2E-DEVICE-LINK-APPROVAL-V2',
    String(userId),
    String(address),
    String(Number(deviceId)),
    String(Number(expiresAt)),
    String(linkToken),
    hashHex,
    String(newDeviceApprovalPublicKey)
  ].join('\\n'));
}

export async function signSignalIdentityChallenge(privateKey, challenge, cryptoRef = globalThis.crypto) {
  const bytes = asBytes(privateKey);
  let pkcs8;
  if (bytes.length === 32) {
    pkcs8 = new Uint8Array(PKCS8_ED25519_PREFIX.length + bytes.length);
    pkcs8.set(PKCS8_ED25519_PREFIX);
    pkcs8.set(bytes, PKCS8_ED25519_PREFIX.length);
  } else if (bytes.length >= 16 && bytes[0] === 0x30) {
    pkcs8 = bytes;
  } else {
    throw new TypeError('Signal Ed25519 private key must be a 32-byte seed or PKCS#8 value.');
  }
  const key = await cryptoRef.subtle.importKey('pkcs8', pkcs8, { name: 'Ed25519' }, false, ['sign']);
  return encodeBase64Url(new Uint8Array(await cryptoRef.subtle.sign({ name: 'Ed25519' }, key, challenge)));
}

export class RimE2EDeviceLinkApprovalVault {
  constructor({ userId, store = null, cryptoRef = globalThis.crypto, indexedDBRef = globalThis.indexedDB } = {}) {
    if (typeof userId !== 'string' || !userId) throw new TypeError('A signed-in account is required for device approval keys.');
    if (!cryptoRef?.subtle?.generateKey || !cryptoRef?.subtle?.sign) throw new TypeError('WebCrypto Ed25519 is required for device approval.');
    this.userId = userId;
    this.crypto = cryptoRef;
    this.store = store || new IndexedDBApprovalKeyStore(indexedDBRef);
    this.recordPromise = null;
  }

  async getOrCreate() {
    if (this.recordPromise) return this.recordPromise;
    const task = (async () => {
      const existing = await this.store.get(this.userId);
      if (existing) return this.#validateRecord(existing);
      const pair = await this.crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
      if (pair.privateKey.extractable !== false) throw new Error('Device approval private key must be non-exportable.');
      const publicBytes = new Uint8Array(await this.crypto.subtle.exportKey('raw', pair.publicKey));
      if (publicBytes.length !== 32) throw new Error('Generated device approval public key has an invalid length.');
      const record = {
        userId: this.userId,
        deviceId: null,
        publicKey: encodeBase64Url(publicBytes),
        privateKey: pair.privateKey,
        createdAt: Date.now()
      };
      try {
        await this.store.add(record);
        return this.#validateRecord(record);
      } catch (error) {
        if (error?.name !== 'ConstraintError') throw error;
        const winner = await this.store.get(this.userId);
        if (!winner) throw new Error('Concurrent device approval-key creation did not produce a stored key.');
        return this.#validateRecord(winner);
      }
    })();
    this.recordPromise = task;
    try { return await task; }
    catch (error) {
      if (this.recordPromise === task) this.recordPromise = null;
      throw error;
    }
  }

  #validateRecord(record) {
    if (record?.userId !== this.userId || typeof record.publicKey !== 'string'
      || record.privateKey?.type !== 'private' || record.privateKey.extractable !== false
      || !record.privateKey.usages?.includes?.('sign')
      || record.deviceId !== null && (!Number.isInteger(record.deviceId) || record.deviceId < 1 || record.deviceId > 5)) {
      throw new Error('Stored device approval key is invalid or belongs to another device.');
    }
    return Object.freeze({ userId: this.userId, deviceId: record.deviceId ?? null, publicKey: record.publicKey });
  }

  async bindDeviceId(deviceId) {
    const slot = Number(deviceId);
    if (!Number.isInteger(slot) || slot < 1 || slot > 5) throw new Error('Device approval key slot must be an integer from 1 to 5.');
    await this.getOrCreate();
    const record = await this.store.get(this.userId);
    if (!record) throw new Error('Primary device approval key is missing.');
    if (record.deviceId != null && record.deviceId !== slot) throw new Error('Approval key is already bound to another device slot.');
    if (record.deviceId !== slot) await indexedDbPutOrStore(this.store, { ...record, deviceId: slot });
    this.recordPromise = null;
    return slot;
  }

  async signApproval(input) {
    const publicRecord = await this.getOrCreate();
    if (publicRecord.deviceId !== 1) throw new Error('Only the locally bound primary device can approve a linked device.');
    const record = await this.store.get(this.userId);
    if (!record?.privateKey || record.privateKey.extractable !== false) throw new Error('Primary device approval key is unavailable.');
    const challenge = await createDeviceLinkApprovalChallenge({ ...input, cryptoRef: this.crypto });
    return encodeBase64Url(new Uint8Array(await this.crypto.subtle.sign({ name: 'Ed25519' }, record.privateKey, challenge)));
  }

  async dispose() {
    this.recordPromise = null;
    await this.store.close?.();
  }
}

async function indexedDbPutOrStore(store, record) {
  if (typeof store.put === 'function') return store.put(record);
  throw new Error('Device approval-key storage does not support updates.');
}
