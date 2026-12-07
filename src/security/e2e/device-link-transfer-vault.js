import {
  DEVICE_LINK_HYBRID_LENGTHS,
  generateDeviceLinkReceiverKeys,
  wipeDeviceLinkReceiverKeys
} from './device-link-transfer-crypto.js';

const DB_NAME = 'rim-e2e-device-transfer-vault';
const STORE_NAME = 'requests';
const encoder = new TextEncoder();

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value, expectedLength, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error(`${label} is malformed.`);
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (bytes.length !== expectedLength || toBase64Url(bytes) !== value) throw new Error(`${label} has a non-canonical encoding.`);
  return bytes;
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
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted.'));
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed.'));
  });
}

async function openVault(indexedDBRef) {
  const opening = indexedDBRef.open(DB_NAME, 1);
  opening.onupgradeneeded = () => {
    const db = opening.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: 'id' });
  };
  return requestResult(opening);
}

async function indexedGet(indexedDBRef, id) {
  const db = await openVault(indexedDBRef);
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const done = transactionDone(tx);
    const record = await requestResult(tx.objectStore(STORE_NAME).get(id));
    await done;
    return record ?? null;
  } finally { db.close(); }
}

async function indexedAdd(indexedDBRef, record) {
  const db = await openVault(indexedDBRef);
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    try {
      await requestResult(tx.objectStore(STORE_NAME).add(record));
      await done;
    } catch (error) {
      try { await done; } catch { /* preserve the add failure */ }
      throw error;
    }
  } finally { db.close(); }
}

async function indexedPut(indexedDBRef, record) {
  const db = await openVault(indexedDBRef);
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    await requestResult(tx.objectStore(STORE_NAME).put(record));
    await done;
  } finally { db.close(); }
}

async function indexedDelete(indexedDBRef, id) {
  const db = await openVault(indexedDBRef);
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const done = transactionDone(tx);
    await requestResult(tx.objectStore(STORE_NAME).delete(id));
    await done;
  } finally { db.close(); }
}

/**
 * Persists one-time receiver secrets for a pending device link.
 * Private X25519 and ML-KEM bytes are AES-GCM wrapped by a non-exportable
 * CryptoKey stored by IndexedDB structured cloning; raw secrets are never
 * persisted as ordinary record fields.
 */
export class RimE2EDeviceLinkTransferVault {
  constructor({ userId, indexedDBRef = globalThis.indexedDB, cryptoRef = globalThis.crypto, store = null } = {}) {
    if (typeof userId !== 'string' || !userId || userId.length > 128) throw new TypeError('A RIM account ID is required for the transfer vault.');
    if (!store && typeof indexedDBRef?.open !== 'function') throw new Error('IndexedDB CryptoKey persistence is required for device linking.');
    if (store && ['get','add','put','delete'].some(name => typeof store[name] !== 'function')) {
      throw new TypeError('Transfer vault store must implement get, add and delete.');
    }
    if (!cryptoRef?.subtle || !cryptoRef?.getRandomValues) throw new Error('Web Crypto is required for the transfer vault.');
    this.userId = userId;
    this.indexedDB = indexedDBRef;
    this.crypto = cryptoRef;
    this.store = store;
  }

  #id(address) {
    fromBase64Url(address, 16, 'Device-link address');
    return `${this.userId}:${address}`;
  }

  async #get(id) {
    return this.store ? this.store.get(id) : indexedGet(this.indexedDB, id);
  }

  async #add(record) {
    return this.store ? this.store.add(record) : indexedAdd(this.indexedDB, record);
  }

  async #put(record) {
    return this.store ? this.store.put(record) : indexedPut(this.indexedDB, record);
  }

  async #delete(id) {
    return this.store ? this.store.delete(id) : indexedDelete(this.indexedDB, id);
  }

  async bindRequest(address, { deviceId, expiresAt, deviceLinkApprovalPublicKey }) {
    const id = this.#id(address);
    const record = await this.#get(id);
    if (!record || record.id !== id || record.userId !== this.userId || record.address !== address) {
      throw new Error('Transfer receiver keys must exist and match this account before binding the server request.');
    }
    if (!Number.isInteger(Number(deviceId)) || Number(deviceId) < 2 || Number(deviceId) > 5 ||
        !Number.isSafeInteger(Number(expiresAt)) || Number(expiresAt) <= Date.now()) {
      throw new TypeError('Server-assigned device-link slot or expiry is invalid.');
    }
    fromBase64Url(deviceLinkApprovalPublicKey, 32, 'New-device approval public key');
    if (record.deviceId != null && Number(record.deviceId) !== Number(deviceId)) {
      throw new Error('Transfer receiver keys are already bound to another device slot.');
    }
    await this.#put({ ...record, deviceId: Number(deviceId), expiresAt: Number(expiresAt), deviceLinkApprovalPublicKey });
    return Object.freeze({ deviceId: Number(deviceId), expiresAt: Number(expiresAt) });
  }

  async create(address) {
    const id = this.#id(address);
    if (await this.#get(id)) throw new Error('A transfer request already exists for this device-link address.');
    const keys = await generateDeviceLinkReceiverKeys(this.crypto);
    let plaintext = null;
    try {
      const wrappingKey = await this.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt']);
      const iv = this.crypto.getRandomValues(new Uint8Array(12));
      const aad = encoder.encode(`RIM-E2E-DEVICE-LINK-VAULT-V1|${id}`);
      plaintext = new Uint8Array(keys.x25519PrivateKey.length + keys.kemSecretKey.length);
      plaintext.set(keys.x25519PrivateKey, 0);
      plaintext.set(keys.kemSecretKey, keys.x25519PrivateKey.length);
      const ciphertext = new Uint8Array(await this.crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, wrappingKey, plaintext));
      await this.#add({
        id,
        userId: this.userId,
        address,
        wrappingKey,
        iv: toBase64Url(iv),
        ciphertext: toBase64Url(ciphertext),
        x25519PublicKey: toBase64Url(keys.x25519PublicKey),
        kemPublicKey: toBase64Url(keys.kemPublicKey),
        createdAt: Date.now(),
        deviceId: null,
        expiresAt: null,
        deviceLinkApprovalPublicKey: null
      });
      return Object.freeze({
        x25519PublicKey: toBase64Url(keys.x25519PublicKey),
        kemPublicKey: toBase64Url(keys.kemPublicKey)
      });
    } finally {
      plaintext?.fill?.(0);
      wipeDeviceLinkReceiverKeys(keys);
    }
  }

  async get(address) {
    const id = this.#id(address);
    const record = await this.#get(id);
    if (!record) return null;
    if (record.id !== id || record.userId !== this.userId || record.address !== address ||
        !record.wrappingKey || record.wrappingKey.type !== 'secret' ||
        record.wrappingKey.extractable !== false || record.wrappingKey.algorithm?.name !== 'AES-GCM' ||
        !record.wrappingKey.usages?.includes('decrypt') || !Number.isSafeInteger(record.createdAt)) {
      throw new Error('Stored device-link transfer record failed account or wrapping-key validation.');
    }
    const iv = fromBase64Url(record.iv, 12, 'Transfer vault nonce');
    const xLength = DEVICE_LINK_HYBRID_LENGTHS.x25519;
    const x25519PublicKey = fromBase64Url(record.x25519PublicKey, xLength, 'Stored X25519 public key');
    const kemPublicKey = fromBase64Url(record.kemPublicKey, DEVICE_LINK_HYBRID_LENGTHS.kemPublic, 'Stored ML-KEM public key');
    const deviceId = record.deviceId == null ? null : Number(record.deviceId);
    const expiresAt = record.expiresAt == null ? null : Number(record.expiresAt);
    if (deviceId !== null && (!Number.isInteger(deviceId) || deviceId < 2 || deviceId > 5)) {
      throw new Error('Stored device-link slot is invalid.');
    }
    if (expiresAt !== null && !Number.isSafeInteger(expiresAt)) throw new Error('Stored device-link expiry is invalid.');
    if (expiresAt !== null && expiresAt <= Date.now()) {
      await this.#delete(id);
      return null;
    }
    if (record.deviceLinkApprovalPublicKey) fromBase64Url(record.deviceLinkApprovalPublicKey, 32, 'Stored device approval public key');
    const ciphertext = fromBase64Url(record.ciphertext, DEVICE_LINK_HYBRID_LENGTHS.x25519 + DEVICE_LINK_HYBRID_LENGTHS.kemSecret + 16, 'Wrapped transfer secrets');
    const aad = encoder.encode(`RIM-E2E-DEVICE-LINK-VAULT-V1|${id}`);
    const plaintext = new Uint8Array(await this.crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, record.wrappingKey, ciphertext));
    try {
      const kLength = DEVICE_LINK_HYBRID_LENGTHS.kemSecret;
      if (plaintext.length !== xLength + kLength) throw new Error('Stored transfer secret length is invalid.');
      return {
        x25519PrivateKey: plaintext.slice(0, xLength),
        x25519PublicKey,
        kemSecretKey: plaintext.slice(xLength),
        kemPublicKey,
        deviceId,
        expiresAt,
        deviceLinkApprovalPublicKey: record.deviceLinkApprovalPublicKey || null
      };
    } finally {
      plaintext.fill(0);
    }
  }

  async delete(address) {
    await this.#delete(this.#id(address));
  }
}
