export interface E2EMediaDescriptor {
  readonly version: 1;
  readonly algorithm: 'AES-256-GCM';
  readonly key: string;
  readonly iv: string;
  readonly mimeType: string;
  readonly size: number;
  readonly sha256: string;
}
export interface E2EEncryptedMedia {
  readonly ciphertext: Uint8Array;
  readonly descriptor: E2EMediaDescriptor;
}
export interface E2EMediaEncryptionOptions {
  readonly userId: string;
  readonly conversationId: string;
  readonly messageId: string;
  readonly mimeType: string;
  readonly cryptoRef?: Crypto;
  readonly maxBytes?: number;
}
export function encryptE2EMedia(
  inputBytes: Uint8Array | ArrayBuffer,
  options: E2EMediaEncryptionOptions
): Promise<E2EEncryptedMedia>;
export function decryptE2EMedia(
  ciphertextBytes: Uint8Array | ArrayBuffer,
  descriptor: E2EMediaDescriptor,
  options: Omit<E2EMediaEncryptionOptions, 'mimeType'>
): Promise<{ readonly bytes: Uint8Array; readonly mimeType: string; readonly sha256: string }>;
export const E2E_MEDIA_MAX_BYTES: number;
