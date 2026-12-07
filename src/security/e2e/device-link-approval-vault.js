const encoder = new TextEncoder();
const PKCS8_ED25519_PREFIX = Uint8Array.from([
  0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20
]);
const DB_NAME = 'rim-e2e-device-approval-v1';
const STORE_NAME = 'device-keys';

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64(value) {
  const normalized = String(value).replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function requireDeviceId(value) {
  const deviceId = Number(value);
  if (!Number.isInteger(deviceId) || deviceId < 1 || deviceId > 5) {
    throw new TypeError('RIM E2E approval device ID must be an integer from 1 to 5.');
  }
  return deviceId;
}

function validateRecord(record, userId) {
  if (!record || record.version !== 1 || record.userId !== userId ||
      typeof record.publicKey !== 'string' || !record.privateKey ||
      record.privateKey.type !== 'private' || record.privateKey.extractable !== false ||
      record.privateKey.algorithm?.name !== 'Ed25519' ||
      !Array.isArray(record.privateKey.usages) || !record.privateKey.usages.includes('sign')) {
    throw new Error('Stored RIM device-link approval key is invalid or exportable.');
  }
  if (fromBase64(record.publicKey).length !== 32) {
    throw new Error('Stored RIM device-link approval public key has an invalid length.');
  }
  const deviceId = record.deviceId == null ? null : requireDeviceId(record.deviceId);
  return { ...record, deviceId };
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed.'));
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted.'));
  });
}

async function indexedDbGet(indexedDBRef, userId) {
  const opening = indexedDBRef.open(DB_NAME, 1);
  opening.onupgradeneeded = () => {
    const db = opening.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'userId' });
  };
  const db = await requestResult(opening);
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const done = transactionDone(tx);
    try {
      const record = await requestResult(tx.objectStore(STORE_NAME).get(userId));
      await done;
      return record ?? null;
    } catch (error) {
      try { await done; } catch { /* transaction may abort after a request error */ }
      throw error;
    }
  } finally {
    db.close();
  }
}

async function indexedDbAdd(indexedDBRef, record) {
  const opening = indexedDBRef.open(DB_NAME, 1);
  opening.onupgradeneeded = () => {
    const db = opening.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'userId' });
  };
  const db = await requestResult(opening);
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    try {
      await requestResult(tx.objectStore(STORE_NAME).add(record));
      await done;
    } catch (error) {
      try { await done; } catch { /* transaction may abort on a duplicate key */ }
      throw error;
    }
  } finally {
    db.close();
  }
}

async function indexedDbBind(indexedDBRef, userId, deviceId) {
  const opening = indexedDBRef.open(DB_NAME, 1);
  opening.onupgradeneeded = () => {
    const db = opening.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'userId' });
  };
  const db = await requestResult(opening);
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    let next = null;
    let failure = null;
    const request = tx.objectStore(STORE_NAME).get(userId);
    request.onsuccess = () => {
      try {
        if (!request.result) throw new Error('RIM device-link approval key has not been created.');
        const current = validateRecord(request.result, userId);
        if (current.deviceId !== null && current.deviceId !== deviceId) {
          throw new Error('RIM device-link approval key is already bound to another device slot.');
        }
        next = { ...current, deviceId };
        tx.objectStore(STORE_NAME).put(next);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
    request.onerror = () => { failure = request.error || new Error('IndexedDB approval key lookup failed.'); };
    try {
      await done;
    } catch (error) {
      throw failure || error;
    }
    if (!next) throw new Error('RIM device-link approval key binding did not complete.');
    return next;
  } finally {
    db.close();
  }
}

/** The Signal account identity signs only the one-time enrollment of the primary device key. */
export async function signSignalIdentityChallenge(privateKeyBase64, challenge, cryptoRef = globalThis.crypto) {
  if (!cryptoRef?.subtle || typeof privateKeyBase64 !== 'string' || !(challenge instanceof Uint8Array)) {
    throw new TypeError('A Signal identity private key, challenge bytes, and Web Crypto are required.');
  }
  const raw = fromBase64(privateKeyBase64);
  if (raw.length !== 32) throw new TypeError('Signal Ed25519 identity private key must contain 32 bytes.');
  const der = new Uint8Array(PKCS8_ED25519_PREFIX.length + raw.length);
  der.set(PKCS8_ED25519_PREFIX);
  der.set(raw, PKCS8_ED25519_PREFIX.length);
  const key = await cryptoRef.subtle.importKey('pkcs8', der, { name: 'Ed25519' }, false, ['sign']);
  const signature = new Uint8Array(await cryptoRef.subtle.sign({ name: 'Ed25519' }, key, challenge));
  return toBase64Url(signature);
}

export function createPrimaryApprovalKeyEnrollmentChallenge(userId, publicKey) {
  if (typeof userId !== 'string' || !userId || typeof publicKey !== 'string' || fromBase64(publicKey).length !== 32) {
    throw new TypeError('RIM primary approval key enrollment context is invalid.');
  }
  return encoder.encode([
    'RIM-E2E-DEVICE-LINK-PRIMARY-KEY-ENROLL-V1',
    userId,
    '1',
    publicKey
  ].join('\n'));
}

export async function createDeviceLinkApprovalChallenge({
  userId, address, deviceId, expiresAt, linkToken, envelope,
  newDeviceApprovalPublicKey, cryptoRef = globalThis.crypto, allowExpiredForRetry = false
}) {
  if (typeof userId !== 'string' || !userId || typeof address !== 'string' || !address ||
      typeof linkToken !== 'string' || !linkToken || typeof envelope !== 'string' || !envelope ||
      typeof newDeviceApprovalPublicKey !== 'string' || fromBase64(newDeviceApprovalPublicKey).length !== 32) {
    throw new TypeError('RIM device-link approval context is incomplete.');
  }
  const slot = requireDeviceId(deviceId);
  if (slot === 1) throw new TypeError('A device-link approval target must be a secondary device slot.');
  const expiry = Number(expiresAt);
  const now = Date.now();
  if (!Number.isSafeInteger(expiry) || expiry <= now || expiry > now + 15 * 60 * 1000) {
    throw new TypeError('RIM device-link approval expiry is invalid or expired.');
  }
  const digest = new Uint8Array(await cryptoRef.subtle.digest('SHA-256', encoder.encode(envelope)));
  const envelopeHash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  return encoder.encode([
    'RIM-E2E-DEVICE-LINK-APPROVAL-V2',
    userId,
    address,
    String(slot),
    String(Number(expiresAt)),
    linkToken,
    envelopeHash,
    newDeviceApprovalPublicKey
  ].join('\n'));
}

export async function createDeviceLinkRedeemChallenge({
  userId, address, deviceId, expiresAt, linkToken, envelope,
  newDeviceApprovalPublicKey, cryptoRef = globalThis.crypto
}) {
  if (typeof userId !== 'string' || !userId || typeof address !== 'string' || !address ||
      typeof linkToken !== 'string' || !linkToken || typeof envelope !== 'string' || !envelope ||
      typeof newDeviceApprovalPublicKey !== 'string' || fromBase64(newDeviceApprovalPublicKey).length !== 32) {
    throw new TypeError('RIM device-link redemption context is incomplete.');
  }
  const slot = requireDeviceId(deviceId);
  if (slot === 1) throw new TypeError('A device-link redemption target must be a secondary device slot.');
  const expiry = Number(expiresAt);
  const now = Date.now();
  if (!Number.isSafeInteger(expiry) || expiry <= 0
    || (!allowExpiredForRetry && expiry <= now) || expiry > now + 15 * 60 * 1000) {
    throw new TypeError('RIM device-link redemption expiry is invalid or expired.');
  }
  const tokenHash = new Uint8Array(await cryptoRef.subtle.digest('SHA-256', encoder.encode(linkToken)));
  const envelopeHash = new Uint8Array(await cryptoRef.subtle.digest('SHA-256', encoder.encode(envelope)));
  const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return encoder.encode([
    'RIM-E2E-DEVICE-LINK-REDEEM-V1',
    userId,
    address,
    String(slot),
    String(Number(expiresAt)),
    toHex(tokenHash),
    toHex(envelopeHash),
    newDeviceApprovalPublicKey
  ].join('\n'));
}

/**
 * Non-exportable per-device Ed25519 key. IndexedDB persists the CryptoKey
 * object itself; the private key is never serialized into application data.
 */
export class RimE2EDeviceLinkApprovalVault {
  constructor({ userId, indexedDBRef = globalThis.indexedDB, cryptoRef = globalThis.crypto, store = null }) {
    if (typeof userId !== 'string' || !userId) throw new TypeError('A RIM account ID is required for the device approval vault.');
    if (!store && typeof indexedDBRef?.open !== 'function') {
      throw new Error('IndexedDB CryptoKey persistence is required for device-link approval.');
    }
    if (store && (typeof store.get !== 'function' || typeof store.add !== 'function' || typeof store.bind !== 'function')) {
      throw new TypeError('Device approval key store must implement atomic get, add and bind operations.');
    }
    if (!cryptoRef?.subtle) throw new Error('Web Crypto Ed25519 support is required for device-link approval.');
    this.userId = userId;
    this.indexedDB = indexedDBRef;
    this.crypto = cryptoRef;
    this.store = store;
    this.record = null;
  }

  async #getRecord() {
    if (this.record) return this.record;
    const stored = this.store
      ? await this.store.get(this.userId)
      : await indexedDbGet(this.indexedDB, this.userId);
    if (stored == null) return null;
    const record = validateRecord(stored, this.userId);
    await this.#assertKeyPair(record);
    this.record = record;
    return record;
  }

  async #assertKeyPair(record) {
    const publicKey = await this.crypto.subtle.importKey(
      'raw', fromBase64(record.publicKey), { name: 'Ed25519' }, false, ['verify']
    );
    const challenge = encoder.encode('RIM-E2E-DEVICE-LINK-APPROVAL-KEY-VALIDATION-V1');
    const signature = await this.crypto.subtle.sign({ name: 'Ed25519' }, record.privateKey, challenge);
    if (!await this.crypto.subtle.verify({ name: 'Ed25519' }, publicKey, signature, challenge)) {
      throw new Error('Stored RIM device-link approval key pair is inconsistent.');
    }
  }

  async getOrCreate() {
    const existing = await this.#getRecord();
    if (existing) return Object.freeze({ publicKey: existing.publicKey, deviceId: existing.deviceId });
    const pair = await this.crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
    const publicKey = new Uint8Array(await this.crypto.subtle.exportKey('raw', pair.publicKey));
    if (publicKey.length !== 32 || pair.privateKey.extractable !== false) {
      throw new Error('Web Crypto did not create a non-exportable Ed25519 device key.');
    }
    const record = {
      version: 1,
      userId: this.userId,
      publicKey: toBase64Url(publicKey),
      privateKey: pair.privateKey,
      deviceId: null
    };
    try {
      if (this.store) await this.store.add(record);
      else await indexedDbAdd(this.indexedDB, record);
      this.record = record;
      return Object.freeze({ publicKey: record.publicKey, deviceId: null });
    } catch (error) {
      if (error?.name !== 'ConstraintError') throw error;
      this.record = null;
      const winner = await this.#getRecord();
      if (!winner) throw new Error('A concurrent device approval key registration did not persist.');
      return Object.freeze({ publicKey: winner.publicKey, deviceId: winner.deviceId });
    }
  }

  async bindDeviceId(deviceId) {
    const slot = requireDeviceId(deviceId);
    const record = await this.#getRecord();
    if (!record) throw new Error('RIM device-link approval key has not been created.');
    const next = this.store
      ? await this.store.bind(this.userId, slot)
      : await indexedDbBind(this.indexedDB, this.userId, slot);
    this.record = validateRecord(next, this.userId);
    await this.#assertKeyPair(this.record);
    return slot;
  }

  async sign(challenge) {
    if (!(challenge instanceof Uint8Array) || challenge.length === 0) {
      throw new TypeError('RIM device-link approval challenge must be non-empty bytes.');
    }
    const record = await this.#getRecord();
    if (!record) throw new Error('RIM device-link approval key has not been created.');
    const signature = new Uint8Array(await this.crypto.subtle.sign({ name: 'Ed25519' }, record.privateKey, challenge));
    return toBase64Url(signature);
  }

  async signApproval(input) {
    const record = await this.#getRecord();
    if (!record || record.deviceId !== 1) {
      throw new Error('Only the locally bound primary device can sign a RIM device-link approval.');
    }
    const challenge = await createDeviceLinkApprovalChallenge({ ...input, cryptoRef: this.crypto });
    return this.sign(challenge);
  }

  async signRedeem(input) {
    const record = await this.#getRecord();
    const slot = requireDeviceId(input?.deviceId);
    if (!record || record.publicKey !== input?.newDeviceApprovalPublicKey) {
      throw new Error('The local device approval key does not match the linked-device request.');
    }
    if (record.deviceId !== null && record.deviceId !== slot) {
      throw new Error('The local device approval key is already bound to another device slot.');
    }
    const challenge = await createDeviceLinkRedeemChallenge({ ...input, cryptoRef: this.crypto, allowExpiredForRetry: input.allowExpiredForRetry === true });
    return this.sign(challenge);
  }

  async matchesPublicKey(publicKey) {
    const record = await this.#getRecord();
    return Boolean(record && record.publicKey === publicKey);
  }
}
