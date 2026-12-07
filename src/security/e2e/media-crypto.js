const encoder = new TextEncoder();
const decoder = new TextDecoder();
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const DOMAIN = 'RIM-E2E-MEDIA-V1';

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value, length, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new TypeError(`${label} is malformed.`);
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (bytes.length !== length || toBase64Url(bytes) !== value) throw new TypeError(`${label} has an invalid or non-canonical length.`);
  return bytes;
}

function validateContext(context) {
  const normalized = {
    userId: String(context?.userId || ''),
    conversationId: String(context?.conversationId || ''),
    messageId: String(context?.messageId || '')
  };
  if (!normalized.userId || normalized.userId.length > 256 ||
      !normalized.conversationId || normalized.conversationId.length > 256 ||
      !normalized.messageId || normalized.messageId.length > 256) {
    throw new TypeError('E2E media context is incomplete.');
  }
  return normalized;
}

function validateMimeType(value) {
  if (typeof value !== 'string' || value.length > 128 || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(value)) {
    throw new TypeError('E2E media MIME type is invalid.');
  }
  return value.toLowerCase();
}

function makeAad(context, metadata) {
  return encoder.encode(JSON.stringify({
    domain: DOMAIN,
    userId: context.userId,
    conversationId: context.conversationId,
    messageId: context.messageId,
    mimeType: metadata.mimeType,
    size: metadata.size,
    sha256: metadata.sha256
  }));
}

async function digest(bytes, cryptoRef) {
  return toBase64Url(new Uint8Array(await cryptoRef.subtle.digest('SHA-256', bytes)));
}

/**
 * Encrypt media bytes before they are uploaded to object storage. The returned
 * descriptor contains the content key and is intended to travel only inside
 * an authenticated Signal message, never as a database column or URL parameter.
 */
export async function encryptE2EMedia(inputBytes, {
  userId,
  conversationId,
  messageId,
  mimeType,
  cryptoRef = globalThis.crypto,
  maxBytes = MAX_MEDIA_BYTES
} = {}) {
  if (!cryptoRef?.subtle || !cryptoRef?.getRandomValues) throw new Error('Web Crypto is required for E2E media.');
  const context = validateContext({ userId, conversationId, messageId });
  const type = validateMimeType(mimeType);
  const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes || []);
  if (!bytes.length || bytes.length > Math.min(MAX_MEDIA_BYTES, Number(maxBytes) || MAX_MEDIA_BYTES)) {
    throw new RangeError('E2E media is empty or exceeds the encrypted upload limit.');
  }
  const keyBytes = cryptoRef.getRandomValues(new Uint8Array(32));
  const iv = cryptoRef.getRandomValues(new Uint8Array(12));
  let key;
  try {
    const sha256 = await digest(bytes, cryptoRef);
    const metadata = { mimeType: type, size: bytes.length, sha256 };
    key = await cryptoRef.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
    const ciphertext = new Uint8Array(await cryptoRef.subtle.encrypt({
      name: 'AES-GCM',
      iv,
      additionalData: makeAad(context, metadata),
      tagLength: 128
    }, key, bytes));
    return Object.freeze({
      ciphertext,
      descriptor: Object.freeze({
        version: 1,
        algorithm: 'AES-256-GCM',
        key: toBase64Url(keyBytes),
        iv: toBase64Url(iv),
        mimeType: type,
        size: bytes.length,
        sha256
      })
    });
  } finally {
    keyBytes.fill(0);
  }
}

/** Decrypt and verify a downloaded E2E media object using its Signal-protected descriptor. */
export async function decryptE2EMedia(ciphertextBytes, descriptor, {
  userId,
  conversationId,
  messageId,
  cryptoRef = globalThis.crypto,
  maxBytes = MAX_MEDIA_BYTES
} = {}) {
  if (!cryptoRef?.subtle) throw new Error('Web Crypto is required for E2E media.');
  const context = validateContext({ userId, conversationId, messageId });
  if (!descriptor || descriptor.version !== 1 || descriptor.algorithm !== 'AES-256-GCM') {
    throw new TypeError('E2E media descriptor version or algorithm is unsupported.');
  }
  const mimeType = validateMimeType(descriptor.mimeType);
  const size = Number(descriptor.size);
  if (!Number.isSafeInteger(size) || size < 1 || size > Math.min(MAX_MEDIA_BYTES, Number(maxBytes) || MAX_MEDIA_BYTES)) {
    throw new RangeError('E2E media descriptor size is invalid.');
  }
  const keyBytes = fromBase64Url(descriptor.key, 32, 'E2E media content key');
  const iv = fromBase64Url(descriptor.iv, 12, 'E2E media nonce');
  const digestValue = fromBase64Url(descriptor.sha256, 32, 'E2E media digest');
  const ciphertext = ciphertextBytes instanceof Uint8Array ? ciphertextBytes : new Uint8Array(ciphertextBytes || []);
  if (ciphertext.length !== size + 16) {
    keyBytes.fill(0);
    digestValue.fill(0);
    throw new Error('E2E media ciphertext length does not match its authenticated descriptor.');
  }
  const metadata = { mimeType, size, sha256: descriptor.sha256 };
  let key;
  let plaintext;
  try {
    key = await cryptoRef.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
    plaintext = new Uint8Array(await cryptoRef.subtle.decrypt({
      name: 'AES-GCM',
      iv,
      additionalData: makeAad(context, metadata),
      tagLength: 128
    }, key, ciphertext));
    if (plaintext.length !== size) throw new Error('Decrypted E2E media size does not match its descriptor.');
    const actualDigest = await digest(plaintext, cryptoRef);
    if (actualDigest !== descriptor.sha256) throw new Error('Decrypted E2E media digest does not match its descriptor.');
    return Object.freeze({ bytes: plaintext, mimeType, sha256: actualDigest });
  } catch (error) {
    plaintext?.fill?.(0);
    throw error;
  } finally {
    keyBytes.fill(0);
    digestValue.fill(0);
  }
}

export const E2E_MEDIA_MAX_BYTES = MAX_MEDIA_BYTES;
