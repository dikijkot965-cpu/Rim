const encoder = new TextEncoder();
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const DOMAIN = 'RIM-E2E-MEDIA-V1';

export interface E2EMediaContext {
  readonly userId: string;
  readonly conversationId: string;
  readonly messageId: string;
}

export type E2EMediaByteInput = ArrayBuffer | ArrayLike<number> | null | undefined;

export interface EncryptE2EMediaOptions extends E2EMediaContext {
  readonly mimeType: string;
  readonly cryptoRef?: Crypto;
  readonly maxBytes?: number;
}

export interface DecryptE2EMediaOptions extends E2EMediaContext {
  readonly cryptoRef?: Crypto;
  readonly maxBytes?: number;
}

export interface E2EMediaDescriptor {
  readonly version: 1;
  readonly algorithm: 'AES-256-GCM';
  readonly key: string;
  readonly iv: string;
  readonly mimeType: string;
  readonly size: number;
  readonly sha256: string;
}

export interface EncryptedE2EMedia {
  readonly ciphertext: Uint8Array;
  readonly descriptor: E2EMediaDescriptor;
}

export interface DecryptedE2EMedia {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly sha256: string;
}

interface MediaMetadata {
  readonly mimeType: string;
  readonly size: number;
  readonly sha256: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(value: unknown, length: number, label: string): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TypeError(`${label} is malformed.`);
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  if (bytes.length !== length || toBase64Url(bytes) !== value) {
    throw new TypeError(`${label} has an invalid or non-canonical length.`);
  }
  return bytes;
}

function copyMediaBytes(inputBytes: E2EMediaByteInput, maxBytes: number): Uint8Array<ArrayBuffer> {
  if (inputBytes instanceof ArrayBuffer) {
    if (inputBytes.byteLength > maxBytes) {
      throw new RangeError('E2E media is empty or exceeds the encrypted upload limit.');
    }
    return new Uint8Array(inputBytes.slice(0));
  }
  const source = inputBytes ?? [];
  const length = Number(source.length ?? 0);
  if (!Number.isSafeInteger(length) || length < 0 || length > maxBytes) {
    throw new RangeError('E2E media is empty or exceeds the encrypted upload limit.');
  }
  const bytes = new Uint8Array(new ArrayBuffer(length));
  for (let index = 0; index < length; index += 1) bytes[index] = source[index] ?? 0;
  return bytes;
}

function validateContext(context: Partial<E2EMediaContext> | null | undefined): E2EMediaContext {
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

function validateMimeType(value: unknown): string {
  if (typeof value !== 'string' || value.length > 128 || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(value)) {
    throw new TypeError('E2E media MIME type is invalid.');
  }
  return value.toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeAad(context: E2EMediaContext, metadata: MediaMetadata): Uint8Array<ArrayBuffer> {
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

async function digest(bytes: Uint8Array<ArrayBuffer>, cryptoRef: Crypto): Promise<string> {
  return toBase64Url(new Uint8Array(await cryptoRef.subtle.digest('SHA-256', bytes)));
}

/**
 * Encrypt media bytes before they are uploaded to object storage. The returned
 * descriptor contains the content key and is intended to travel only inside
 * an authenticated Signal message, never as a database column or URL parameter.
 *
 * The input is snapshotted before the first asynchronous operation so a caller
 * cannot mutate the plaintext between digest calculation and AES-GCM encryption.
 */
export async function encryptE2EMedia(
  inputBytes: E2EMediaByteInput,
  {
    userId,
    conversationId,
    messageId,
    mimeType,
    cryptoRef = globalThis.crypto,
    maxBytes = MAX_MEDIA_BYTES
  }: EncryptE2EMediaOptions = {} as EncryptE2EMediaOptions
): Promise<EncryptedE2EMedia> {
  if (!cryptoRef?.subtle || !cryptoRef?.getRandomValues) {
    throw new Error('Web Crypto is required for E2E media.');
  }
  const context = validateContext({ userId, conversationId, messageId });
  const type = validateMimeType(mimeType);
  const limit = Math.min(MAX_MEDIA_BYTES, Number(maxBytes) || MAX_MEDIA_BYTES);
  const bytes = copyMediaBytes(inputBytes, limit);
  if (!bytes.length) {
    bytes.fill(0);
    throw new RangeError('E2E media is empty or exceeds the encrypted upload limit.');
  }

  const keyBytes = new Uint8Array(new ArrayBuffer(32));
  try {
    cryptoRef.getRandomValues(keyBytes);
    const iv = cryptoRef.getRandomValues(new Uint8Array(12));
    const sha256 = await digest(bytes, cryptoRef);
    const metadata: MediaMetadata = { mimeType: type, size: bytes.length, sha256 };
    const key = await cryptoRef.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['encrypt']);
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
    bytes.fill(0);
  }
}

/** Decrypt and verify a downloaded E2E media object using its Signal-protected descriptor. */
export async function decryptE2EMedia(
  ciphertextBytes: E2EMediaByteInput,
  descriptor: unknown,
  {
    userId,
    conversationId,
    messageId,
    cryptoRef = globalThis.crypto,
    maxBytes = MAX_MEDIA_BYTES
  }: DecryptE2EMediaOptions = {} as DecryptE2EMediaOptions
): Promise<DecryptedE2EMedia> {
  if (!cryptoRef?.subtle) throw new Error('Web Crypto is required for E2E media.');
  const context = validateContext({ userId, conversationId, messageId });
  if (!isRecord(descriptor) || descriptor.version !== 1 || descriptor.algorithm !== 'AES-256-GCM') {
    throw new TypeError('E2E media descriptor version or algorithm is unsupported.');
  }
  const mimeType = validateMimeType(descriptor.mimeType);
  const size = Number(descriptor.size);
  const limit = Math.min(MAX_MEDIA_BYTES, Number(maxBytes) || MAX_MEDIA_BYTES);
  if (!Number.isSafeInteger(size) || size < 1 || size > limit) {
    throw new RangeError('E2E media descriptor size is invalid.');
  }

  const keyBytes = fromBase64Url(descriptor.key, 32, 'E2E media content key');
  let digestValue: Uint8Array<ArrayBuffer> | undefined;
  let plaintext: Uint8Array<ArrayBuffer> | undefined;
  try {
    const iv = fromBase64Url(descriptor.iv, 12, 'E2E media nonce');
    if (typeof descriptor.sha256 !== 'string') {
      throw new TypeError('E2E media digest is malformed.');
    }
    digestValue = fromBase64Url(descriptor.sha256, 32, 'E2E media digest');
    const ciphertext = copyMediaBytes(ciphertextBytes, MAX_MEDIA_BYTES + 16);
    if (ciphertext.length !== size + 16) {
      throw new Error('E2E media ciphertext length does not match its authenticated descriptor.');
    }

    const metadata: MediaMetadata = { mimeType, size, sha256: descriptor.sha256 };
    const key = await cryptoRef.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, ['decrypt']);
    plaintext = new Uint8Array(await cryptoRef.subtle.decrypt({
      name: 'AES-GCM',
      iv,
      additionalData: makeAad(context, metadata),
      tagLength: 128
    }, key, ciphertext));
    if (plaintext.length !== size) {
      throw new Error('Decrypted E2E media size does not match its descriptor.');
    }
    const actualDigest = await digest(plaintext, cryptoRef);
    if (actualDigest !== descriptor.sha256) {
      throw new Error('Decrypted E2E media digest does not match its descriptor.');
    }
    return Object.freeze({ bytes: plaintext, mimeType, sha256: actualDigest });
  } catch (error) {
    plaintext?.fill(0);
    throw error;
  } finally {
    keyBytes.fill(0);
    digestValue?.fill(0);
  }
}

export const E2E_MEDIA_MAX_BYTES = MAX_MEDIA_BYTES;
