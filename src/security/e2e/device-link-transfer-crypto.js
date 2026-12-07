let curvesPromise = null;
let kemPromise = null;

async function loadCurves() {
  curvesPromise ||= import('@noble/curves/ed25519.js');
  return curvesPromise;
}

async function loadKem() {
  kemPromise ||= import('@noble/post-quantum/ml-kem.js');
  return kemPromise;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const DOMAIN = 'RIM-E2E-DEVICE-LINK-HYBRID-V1';
const LENGTHS = Object.freeze({
  x25519: 32,
  kemPublic: 1184,
  kemSecret: 2400,
  kemCiphertext: 1088,
  salt: 32,
  iv: 12
});

function requireBytes(value, length, label) {
  if (!(value instanceof Uint8Array) || value.length !== length) {
    throw new TypeError(`${label} must contain exactly ${length} bytes.`);
  }
  return value;
}

function toBase64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value, length, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new TypeError(`${label} is not canonical Base64URL.`);
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  let bytes;
  try {
    const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='));
    bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  } catch {
    throw new TypeError(`${label} is not valid Base64URL.`);
  }
  if ((length !== undefined && bytes.length !== length) || toBase64Url(bytes) !== value) {
    throw new TypeError(`${label} has an invalid or non-canonical encoding.`);
  }
  return bytes;
}

function validateContext({ userId, deviceId, address, expiresAt, newDeviceApprovalPublicKey }) {
  if (typeof userId !== 'string' || !userId || userId.length > 128) {
    throw new TypeError('Device-link account identity is invalid.');
  }
  if (!Number.isInteger(Number(deviceId)) || Number(deviceId) < 2 || Number(deviceId) > 5) {
    throw new TypeError('Device-link target must be a server-assigned secondary slot.');
  }
  fromBase64Url(address, 16, 'Device-link address');
  if (!Number.isSafeInteger(Number(expiresAt)) || Number(expiresAt) <= 0) {
    throw new TypeError('Device-link expiry is invalid.');
  }
  fromBase64Url(newDeviceApprovalPublicKey, 32, 'New-device approval public key');
  return [
    DOMAIN,
    userId,
    String(Number(deviceId)),
    address,
    String(Number(expiresAt)),
    newDeviceApprovalPublicKey
  ].join('\\n');
}

function makeAad(context, ephemeralPublicKey, kemCiphertext) {
  return encoder.encode([context, toBase64Url(ephemeralPublicKey), toBase64Url(kemCiphertext)].join('\\n'));
}

async function deriveEnvelopeKey({ cryptoRef, dhSecret, kemSecret, salt, context }) {
  const input = new Uint8Array(dhSecret.length + kemSecret.length);
  input.set(dhSecret, 0);
  input.set(kemSecret, dhSecret.length);
  try {
    const material = await cryptoRef.subtle.importKey('raw', input, 'HKDF', false, ['deriveKey']);
    return await cryptoRef.subtle.deriveKey({
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info: encoder.encode(`${DOMAIN}|KEY-DERIVATION|${context}`)
    }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } finally {
    input.fill(0);
  }
}

/** Generate the X25519 + ML-KEM-768 receiver key material for one link request. */
export async function generateDeviceLinkReceiverKeys(cryptoRef = globalThis.crypto) {
  if (!cryptoRef?.getRandomValues) throw new Error('Secure random generation is required for device linking.');
  const { x25519 } = await loadCurves();
  const { ml_kem768 } = await loadKem();
  const x25519PrivateKey = cryptoRef.getRandomValues(new Uint8Array(LENGTHS.x25519));
  const kemSeed = cryptoRef.getRandomValues(new Uint8Array(64));
  let kemSecretKey = null;
  let kemKeyPair = null;
  try {
    kemKeyPair = ml_kem768.keygen(kemSeed);
    kemSecretKey = new Uint8Array(kemKeyPair.secretKey);
    const x25519PublicKey = x25519.getPublicKey(x25519PrivateKey);
    const kemPublicKey = new Uint8Array(kemKeyPair.publicKey);
    kemKeyPair.secretKey.fill(0);
    return Object.freeze({ x25519PrivateKey, x25519PublicKey, kemPublicKey, kemSecretKey });
  } catch (error) {
    x25519PrivateKey.fill(0);
    kemSecretKey?.fill?.(0);
    throw error;
  } finally {
    kemKeyPair?.secretKey?.fill?.(0);
    kemSeed.fill(0);
  }
}

/** Wipe mutable receiver secrets after an envelope is opened or a request is cancelled. */
export function wipeDeviceLinkReceiverKeys(keys) {
  keys?.x25519PrivateKey?.fill?.(0);
  keys?.kemSecretKey?.fill?.(0);
}

/**
 * Seal account identity and optional group state for the linked device.
 * X25519 and ML-KEM-768 secrets are combined before HKDF; the Relay receives
 * only the resulting AES-GCM ciphertext and the public encapsulation values.
 */
export async function sealDeviceLinkEnvelope(payload, {
  recipientX25519PublicKey,
  recipientKemPublicKey,
  context: contextInput,
  cryptoRef = globalThis.crypto
}) {
  if (!cryptoRef?.subtle || !cryptoRef?.getRandomValues) throw new Error('Web Crypto is required for device linking.');
  const context = validateContext(contextInput);
  const { x25519 } = await loadCurves();
  const { ml_kem768 } = await loadKem();
  requireBytes(recipientX25519PublicKey, LENGTHS.x25519, 'Recipient X25519 public key');
  requireBytes(recipientKemPublicKey, LENGTHS.kemPublic, 'Recipient ML-KEM-768 public key');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('Device-link payload must be an object.');

  const ephemeralPrivateKey = cryptoRef.getRandomValues(new Uint8Array(LENGTHS.x25519));
  const kemRandomness = cryptoRef.getRandomValues(new Uint8Array(32));
  const salt = cryptoRef.getRandomValues(new Uint8Array(LENGTHS.salt));
  const iv = cryptoRef.getRandomValues(new Uint8Array(LENGTHS.iv));
  let dhSecret;
  let kemSecret;
  let plaintext;
  try {
    const ephemeralPublicKey = x25519.getPublicKey(ephemeralPrivateKey);
    dhSecret = x25519.getSharedSecret(ephemeralPrivateKey, recipientX25519PublicKey);
    const encapsulated = ml_kem768.encapsulate(recipientKemPublicKey, kemRandomness);
    const kemCiphertext = new Uint8Array(encapsulated.cipherText);
    kemSecret = new Uint8Array(encapsulated.sharedSecret);
    encapsulated.sharedSecret.fill(0);
    const key = await deriveEnvelopeKey({ cryptoRef, dhSecret, kemSecret, salt, context });
    plaintext = encoder.encode(JSON.stringify(payload));
    if (plaintext.length > 262144) throw new RangeError('Device-link payload exceeds the encrypted transfer limit.');
    const ciphertext = new Uint8Array(await cryptoRef.subtle.encrypt({
      name: 'AES-GCM',
      iv,
      additionalData: makeAad(context, ephemeralPublicKey, kemCiphertext),
      tagLength: 128
    }, key, plaintext));
    const envelope = {
      v: 1,
      alg: DOMAIN,
      epk: toBase64Url(ephemeralPublicKey),
      kem: toBase64Url(kemCiphertext),
      salt: toBase64Url(salt),
      iv: toBase64Url(iv),
      ct: toBase64Url(ciphertext)
    };
    return toBase64Url(encoder.encode(JSON.stringify(envelope)));
  } finally {
    ephemeralPrivateKey.fill(0);
    kemRandomness.fill(0);
    dhSecret?.fill?.(0);
    kemSecret?.fill?.(0);
    plaintext?.fill?.(0);
  }
}

/** Open and authenticate a hybrid device-link envelope using the receiver's private keys. */
export async function openDeviceLinkEnvelope(envelopeText, {
  receiverKeys,
  context: contextInput,
  cryptoRef = globalThis.crypto
}) {
  if (!cryptoRef?.subtle) throw new Error('Web Crypto is required for device linking.');
  const context = validateContext(contextInput);
  const { x25519 } = await loadCurves();
  const { ml_kem768 } = await loadKem();
  requireBytes(receiverKeys?.x25519PrivateKey, LENGTHS.x25519, 'Receiver X25519 private key');
  requireBytes(receiverKeys?.kemSecretKey, LENGTHS.kemSecret, 'Receiver ML-KEM-768 secret key');
  if (typeof envelopeText !== 'string' || envelopeText.length > 400000) {
    throw new TypeError('Device-link envelope is missing or exceeds the transfer limit.');
  }
  const encoded = fromBase64Url(envelopeText, undefined, 'Device-link envelope');
  let parsed;
  try { parsed = JSON.parse(decoder.decode(encoded)); }
  catch { throw new TypeError('Device-link envelope is malformed.'); }
  if (!parsed || parsed.v !== 1 || parsed.alg !== DOMAIN) throw new TypeError('Unsupported device-link envelope version.');
  const ephemeralPublicKey = fromBase64Url(parsed.epk, LENGTHS.x25519, 'Envelope X25519 public key');
  const kemCiphertext = fromBase64Url(parsed.kem, LENGTHS.kemCiphertext, 'Envelope ML-KEM ciphertext');
  const salt = fromBase64Url(parsed.salt, LENGTHS.salt, 'Envelope salt');
  const iv = fromBase64Url(parsed.iv, LENGTHS.iv, 'Envelope nonce');
  const ciphertext = fromBase64Url(parsed.ct, undefined, 'Envelope ciphertext');
  if (ciphertext.length < 16 || ciphertext.length > 262160) throw new TypeError('Device-link ciphertext size is invalid.');

  let dhSecret;
  let kemSecret;
  let plaintext;
  try {
    dhSecret = x25519.getSharedSecret(receiverKeys.x25519PrivateKey, ephemeralPublicKey);
    kemSecret = ml_kem768.decapsulate(kemCiphertext, receiverKeys.kemSecretKey);
    const key = await deriveEnvelopeKey({ cryptoRef, dhSecret, kemSecret, salt, context });
    plaintext = new Uint8Array(await cryptoRef.subtle.decrypt({
      name: 'AES-GCM',
      iv,
      additionalData: makeAad(context, ephemeralPublicKey, kemCiphertext),
      tagLength: 128
    }, key, ciphertext));
    let payload;
    try { payload = JSON.parse(decoder.decode(plaintext)); }
    catch { throw new TypeError('Decrypted device-link payload is malformed.'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new TypeError('Decrypted device-link payload is invalid.');
    return payload;
  } finally {
    dhSecret?.fill?.(0);
    kemSecret?.fill?.(0);
    plaintext?.fill?.(0);
  }
}

export const DEVICE_LINK_HYBRID_LENGTHS = LENGTHS;
