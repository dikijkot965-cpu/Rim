const encoder = new TextEncoder();
const PKCS8_ED25519_PREFIX = Uint8Array.from([
  0x30,0x2e,0x02,0x01,0x00,0x30,0x05,0x06,0x03,0x2b,0x65,0x70,0x04,0x22,0x04,0x20
]);
const METADATA_KEY = 'rim.e2e.device-link-approval.v1';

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

function parseRecord(value) {
  if (typeof value !== 'string') throw new Error('Stored RIM device-link approval key is unavailable.');
  let record;
  try { record = JSON.parse(value); } catch { throw new Error('Stored RIM device-link approval key is invalid.'); }
  if (!record || record.version !== 1 || typeof record.publicKey !== 'string' || typeof record.privateKeyPkcs8 !== 'string') {
    throw new Error('Stored RIM device-link approval key is invalid.');
  }
  const publicKey = fromBase64(record.publicKey);
  const privateKey = fromBase64(record.privateKeyPkcs8);
  if (publicKey.length !== 32 || privateKey.length !== 48) {
    throw new Error('Stored RIM device-link approval key has an invalid length.');
  }
  const deviceId = record.deviceId == null ? null : requireDeviceId(record.deviceId);
  return { version: 1, publicKey: record.publicKey, privateKeyPkcs8: record.privateKeyPkcs8, deviceId };
}

async function importPrivateKey(cryptoRef, pkcs8Base64) {
  return cryptoRef.subtle.importKey('pkcs8', fromBase64(pkcs8Base64), { name: 'Ed25519' }, false, ['sign']);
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
  if (typeof userId !== 'string' || !userId || typeof publicKey !== 'string') {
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
  newDeviceApprovalPublicKey, cryptoRef = globalThis.crypto
}) {
  if (typeof userId !== 'string' || !userId || typeof address !== 'string' || !address ||
      typeof linkToken !== 'string' || !linkToken || typeof envelope !== 'string' || !envelope ||
      typeof newDeviceApprovalPublicKey !== 'string' || fromBase64(newDeviceApprovalPublicKey).length !== 32) {
    throw new TypeError('RIM device-link approval context is incomplete.');
  }
  const slot = requireDeviceId(deviceId);
  if (slot === 1) throw new TypeError('A device-link approval target must be a secondary device slot.');
  if (!Number.isFinite(Number(expiresAt)) || Number(expiresAt) <= 0) {
    throw new TypeError('RIM device-link approval expiry is invalid.');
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

/**
 * Device-specific Ed25519 approval key stored in the encrypted Signal SDK
 * local-store metadata. It is never uploaded; only the public key is sent.
 */
export class RimE2EDeviceLinkApprovalVault {
  constructor({ storage, cryptoRef = globalThis.crypto }) {
    if (typeof storage?.getMetadata !== 'function' || typeof storage?.setMetadata !== 'function') {
      throw new TypeError('Encrypted Signal SDK local-store metadata is required for device-link approval keys.');
    }
    if (!cryptoRef?.subtle) throw new Error('Web Crypto Ed25519 support is required for device-link approval.');
    this.storage = storage;
    this.crypto = cryptoRef;
    this.record = null;
  }

  async #assertKeyPair(record) {
    const privateKey = await importPrivateKey(this.crypto, record.privateKeyPkcs8);
    const publicKey = await this.crypto.subtle.importKey(
      'raw', fromBase64(record.publicKey), { name: 'Ed25519' }, false, ['verify']
    );
    const challenge = encoder.encode('RIM-E2E-DEVICE-LINK-APPROVAL-KEY-VALIDATION-V1');
    const signature = await this.crypto.subtle.sign({ name: 'Ed25519' }, privateKey, challenge);
    if (!await this.crypto.subtle.verify({ name: 'Ed25519' }, publicKey, signature, challenge)) {
      throw new Error('Stored RIM device-link approval key pair is inconsistent.');
    }
  }

  async #read() {
    if (this.record) return this.record;
    const stored = await this.storage.getMetadata(METADATA_KEY);
    if (stored == null) return null;
    const record = parseRecord(stored);
    await this.#assertKeyPair(record);
    this.record = record;
    return this.record;
  }

  async getOrCreate() {
    const existing = await this.#read();
    if (existing) return Object.freeze({ publicKey: existing.publicKey, deviceId: existing.deviceId });
    const pair = await this.crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const publicKey = new Uint8Array(await this.crypto.subtle.exportKey('raw', pair.publicKey));
    const privateKeyPkcs8 = new Uint8Array(await this.crypto.subtle.exportKey('pkcs8', pair.privateKey));
    if (publicKey.length !== 32 || privateKeyPkcs8.length !== 48) {
      throw new Error('Web Crypto returned an unexpected Ed25519 key format.');
    }
    const record = {
      version: 1,
      publicKey: toBase64Url(publicKey),
      privateKeyPkcs8: toBase64Url(privateKeyPkcs8),
      deviceId: null
    };
    await this.storage.setMetadata(METADATA_KEY, JSON.stringify(record));
    this.record = record;
    return Object.freeze({ publicKey: record.publicKey, deviceId: null });
  }

  async bindDeviceId(deviceId) {
    const slot = requireDeviceId(deviceId);
    const record = await this.#read();
    if (!record) throw new Error('RIM device-link approval key has not been created.');
    if (record.deviceId !== null && record.deviceId !== slot) {
      throw new Error('RIM device-link approval key is already bound to another device slot.');
    }
    if (record.deviceId !== slot) {
      const next = { ...record, deviceId: slot };
      await this.storage.setMetadata(METADATA_KEY, JSON.stringify(next));
      this.record = next;
    }
    return slot;
  }

  async sign(challenge) {
    if (!(challenge instanceof Uint8Array) || challenge.length === 0) {
      throw new TypeError('RIM device-link approval challenge must be non-empty bytes.');
    }
    const record = await this.#read();
    if (!record) throw new Error('RIM device-link approval key has not been created.');
    const key = await importPrivateKey(this.crypto, record.privateKeyPkcs8);
    const signature = new Uint8Array(await this.crypto.subtle.sign({ name: 'Ed25519' }, key, challenge));
    return toBase64Url(signature);
  }

  async signApproval(input) {
    const record = await this.#read();
    if (!record || record.deviceId !== 1) {
      throw new Error('Only the locally bound primary device can sign a RIM device-link approval.');
    }
    const challenge = await createDeviceLinkApprovalChallenge({ ...input, cryptoRef: this.crypto });
    return this.sign(challenge);
  }

  async matchesPublicKey(publicKey) {
    const record = await this.#read();
    return Boolean(record && record.publicKey === publicKey);
  }
}
