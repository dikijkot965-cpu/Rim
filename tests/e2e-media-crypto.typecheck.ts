import {
  decryptE2EMedia,
  encryptE2EMedia
} from '../src/security/e2e/media-crypto.ts';
import type {
  DecryptE2EMediaOptions,
  E2EMediaContext,
  EncryptE2EMediaOptions
} from '../src/security/e2e/media-crypto.ts';

const context: E2EMediaContext = {
  userId: 'account-1',
  conversationId: 'conversation-1',
  messageId: 'message-1'
};
const encryptOptions: EncryptE2EMediaOptions = {
  ...context,
  mimeType: 'image/webp',
  maxBytes: 1024
};
const decryptOptions: DecryptE2EMediaOptions = { ...context };
const encrypted = encryptE2EMedia(new Uint8Array([1, 2, 3]), encryptOptions);
void encrypted.then(({ ciphertext, descriptor }) =>
  decryptE2EMedia(ciphertext, descriptor, decryptOptions)
);
void decryptE2EMedia(new Uint8Array(), null, decryptOptions);

// @ts-expect-error encrypted media input must be bytes or an ArrayBuffer
encryptE2EMedia('not-bytes', encryptOptions);
// @ts-expect-error encryption requires a MIME type
encryptE2EMedia(new Uint8Array([1]), context);
// @ts-expect-error decryption requires authenticated identity context
decryptE2EMedia(new Uint8Array(), null, { userId: 'account-1' });
