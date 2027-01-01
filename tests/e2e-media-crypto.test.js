import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  decryptE2EMedia,
  encryptE2EMedia,
  E2E_MEDIA_MAX_BYTES
} from '../src/security/e2e/media-crypto.js';

const context = {
  userId: 'account-media-test',
  conversationId: 'private-conversation-42',
  messageId: 'message-unique-001'
};

test('E2E media encryption round-trips bytes and keeps the content key in its descriptor', async () => {
  const original = Uint8Array.from({ length: 8192 }, (_, index) => (index * 31) % 256);
  const encrypted = await encryptE2EMedia(original, {
    ...context, mimeType: 'image/webp', cryptoRef: webcrypto
  });
  assert.notDeepEqual(encrypted.ciphertext, original);
  assert.equal(encrypted.ciphertext.length, original.length + 16);
  assert.equal(encrypted.descriptor.version, 1);
  assert.equal(encrypted.descriptor.algorithm, 'AES-256-GCM');
  assert.equal(encrypted.descriptor.mimeType, 'image/webp');
  assert.equal(encrypted.descriptor.size, original.length);
  assert.equal(typeof encrypted.descriptor.key, 'string');
  assert.equal('fileName' in encrypted.descriptor, false);

  const decrypted = await decryptE2EMedia(encrypted.ciphertext, encrypted.descriptor, {
    ...context, cryptoRef: webcrypto
  });
  assert.deepEqual(decrypted.bytes, original);
  assert.equal(decrypted.mimeType, 'image/webp');
});

test('E2E media encryption snapshots caller bytes before asynchronous digest and encryption', async () => {
  const input = Uint8Array.from([11, 22, 33, 44, 55, 66, 77, 88]);
  const expected = input.slice();
  const pending = encryptE2EMedia(input, {
    ...context, mimeType: 'application/octet-stream', cryptoRef: webcrypto
  });
  input.fill(0);
  const encrypted = await pending;
  const decrypted = await decryptE2EMedia(encrypted.ciphertext, encrypted.descriptor, {
    ...context, cryptoRef: webcrypto
  });
  assert.deepEqual(decrypted.bytes, expected);
});

test('E2E media zeroizes the decoded content key when descriptor parsing fails', async () => {
  const encrypted = await encryptE2EMedia(new Uint8Array([1, 2, 3]), {
    ...context, mimeType: 'application/octet-stream', cryptoRef: webcrypto
  });
  const originalFill = Uint8Array.prototype.fill;
  const clearedBuffers = [];
  Uint8Array.prototype.fill = function (value, ...args) {
    const result = originalFill.call(this, value, ...args);
    if (value === 0 && this.length === 32) clearedBuffers.push(Array.from(this));
    return result;
  };
  try {
    await assert.rejects(() => decryptE2EMedia(encrypted.ciphertext, {
      ...encrypted.descriptor, iv: 'malformed!'
    }, { ...context, cryptoRef: webcrypto }), /nonce is malformed/);
  } finally {
    Uint8Array.prototype.fill = originalFill;
  }
  assert.ok(clearedBuffers.some(bytes => bytes.every(byte => byte === 0)),
    'the decoded 256-bit content key must be cleared even when nonce parsing fails');
});

test('E2E media validates untrusted descriptor shapes and canonical key material', async () => {
  const encrypted = await encryptE2EMedia(new Uint8Array([9, 8, 7]), {
    ...context, mimeType: 'application/octet-stream', cryptoRef: webcrypto
  });
  await assert.rejects(() => decryptE2EMedia(encrypted.ciphertext, null, {
    ...context, cryptoRef: webcrypto
  }), /descriptor version or algorithm/);
  await assert.rejects(() => decryptE2EMedia(encrypted.ciphertext, {
    ...encrypted.descriptor, key: 'not-base64url!'
  }, { ...context, cryptoRef: webcrypto }), /content key is malformed/);
  await assert.rejects(() => decryptE2EMedia(encrypted.ciphertext, {
    ...encrypted.descriptor, sha256: 'bad'
  }, { ...context, cryptoRef: webcrypto }), /digest is malformed/);
});

test('E2E media authentication binds account, conversation and message identity', async () => {
  const original = new TextEncoder().encode('private attachment payload');
  const encrypted = await encryptE2EMedia(original, {
    ...context, mimeType: 'application/pdf', cryptoRef: webcrypto
  });
  await assert.rejects(() => decryptE2EMedia(encrypted.ciphertext, encrypted.descriptor, {
    ...context, conversationId: 'another-conversation', cryptoRef: webcrypto
  }));
  await assert.rejects(() => decryptE2EMedia(encrypted.ciphertext, encrypted.descriptor, {
    ...context, userId: 'another-account', cryptoRef: webcrypto
  }));
  await assert.rejects(() => decryptE2EMedia(encrypted.ciphertext, encrypted.descriptor, {
    ...context, messageId: 'different-message', cryptoRef: webcrypto
  }));
});

test('E2E media rejects ciphertext tampering and altered descriptors', async () => {
  const original = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const encrypted = await encryptE2EMedia(original, {
    ...context, mimeType: 'audio/webm', cryptoRef: webcrypto
  });
  const tampered = new Uint8Array(encrypted.ciphertext);
  tampered[tampered.length - 1] ^= 0x01;
  await assert.rejects(() => decryptE2EMedia(tampered, encrypted.descriptor, {
    ...context, cryptoRef: webcrypto
  }));
  await assert.rejects(() => decryptE2EMedia(encrypted.ciphertext, {
    ...encrypted.descriptor, size: encrypted.descriptor.size + 1
  }, { ...context, cryptoRef: webcrypto }));
});

test('E2E media enforces size and MIME bounds before encryption', async () => {
  await assert.rejects(() => encryptE2EMedia(new Uint8Array(), {
    ...context, mimeType: 'image/png', cryptoRef: webcrypto
  }), /empty or exceeds/);
  await assert.rejects(() => encryptE2EMedia(new Uint8Array(32), {
    ...context, mimeType: 'image/png', cryptoRef: webcrypto, maxBytes: 16
  }), /empty or exceeds/);
  await assert.rejects(() => encryptE2EMedia(new Uint8Array(1), {
    ...context, mimeType: 'not-a-mime', cryptoRef: webcrypto
  }), /MIME type/);
  assert.equal(E2E_MEDIA_MAX_BYTES, 10 * 1024 * 1024);
});
