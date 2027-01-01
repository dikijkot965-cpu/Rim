# ADR — E2E media crypto TypeScript ownership and byte lifecycle

- Date: 2027-01-01
- Status: Accepted

## Context

The E2E media helper performs AES-256-GCM encryption before object-storage upload and decryption after download. Its descriptor carries the content key and authenticated metadata inside a Signal-protected message. The implementation was JavaScript-only, so callers and descriptor fields were not compiler-checked.

The previous encryption path could retain a reference to a caller-owned `Uint8Array` across asynchronous digest and encryption operations. A caller mutating that array after invoking encryption could cause the digest and ciphertext to describe different byte sequences. The decryption path decoded the content key before validating the nonce and digest, but its cleanup `finally` block began only after those parsing operations. Malformed metadata could therefore bypass content-key zeroization.

## Decision

Make `src/security/e2e/media-crypto.ts` the authoritative source and retain `src/security/e2e/media-crypto.js` as the generated ESM compatibility entrypoint.

- Snapshot byte input before the first asynchronous operation.
- Keep the owned plaintext copy and raw content-key bytes inside a `try/finally` lifecycle and clear them on every exit path.
- Begin decryption cleanup immediately after decoding the content key, before parsing nonce, digest and ciphertext metadata.
- Validate the descriptor as an untrusted record, enforce canonical base64url key/nonce/digest encodings, and preserve the existing version/algorithm, MIME, size and ciphertext-length checks.
- Keep WebCrypto inputs backed by ordinary `ArrayBuffer` allocations so the strict TypeScript DOM contracts accept them without unsafe casts.

## Compatibility

Preserve:
- AES-256-GCM with a 128-bit authentication tag;
- SHA-256 integrity verification;
- AAD binding to account, conversation, message, MIME type, size and digest;
- the 10 MiB plaintext upload limit;
- the descriptor fields `version`, `algorithm`, `key`, `iv`, `mimeType`, `size` and `sha256`;
- the existing Signal-protected descriptor transport and JavaScript ESM import path.

No database, RLS, storage path, message payload, Signal envelope or deployed service changes are part of this decision.

## Consequences

- TypeScript checks media input, encryption/decryption options, descriptor output and crypto dependencies.
- Caller mutation cannot race the digest and encryption stages.
- Owned plaintext and content-key byte arrays are cleared on success and failure, including malformed descriptor parsing.
- The public descriptor and cryptographic wire format remain compatible.
- Runtime and type-level regressions cover the memory-safety and malformed-input contracts.

## Verification

- Strict TypeScript compiler and generated JavaScript parity.
- Existing E2E media round-trip, AAD identity binding, tamper detection and size/MIME tests.
- New caller-buffer snapshot, malformed descriptor and key-zeroization tests.
- Full project, security, browser smoke and Signal relay integration checks.
