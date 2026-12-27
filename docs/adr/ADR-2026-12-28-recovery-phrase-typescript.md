# ADR-2026-12-28 — TypeScript ownership for recovery phrase rules

## Status
Accepted.

## Context
RIM's custom recovery phrase formats were implemented in an untyped domain
module and consumed by the account recovery service. The formats are security
sensitive: the 24-word variant uses 184 bits of entropy plus an 8-bit SHA-256
checksum, while the 12-word variant uses 128 bits of entropy plus a 4-bit
checksum encoded in a separate 2,048-token dictionary. Neither format is
BIP-39-compatible.

The existing security tests checked source-level invariants but did not
exercise generation and checksum validation end to end.

## Decision
Make `src/domain/recovery-phrase.ts` the source of truth and retain the
existing JavaScript ESM runtime path. Define explicit Crypto, unknown-input,
word-count and return types. Preserve dictionary ordering, entropy lengths,
checksum encoding, normalization and error messages. Add deterministic
WebCrypto-backed tests for both round trips, checksum tampering, dictionary
cardinality and unavailable crypto.

Do not change the Edge Function, HMAC/HKDF derivation, database operations,
authentication/session transitions or E2E cryptography in this migration.

## Consequences
- Existing JavaScript consumers continue importing the same named exports.
- TypeScript callers can only request the supported 12- and 24-word formats.
- Both custom formats remain explicitly separate from BIP-39.
- Runtime tests now cover the actual entropy/checksum behavior rather than
  relying only on source-pattern assertions.

## Verification
Run strict TypeScript checks, committed runtime parity, recovery phrase tests
before and after generation, recovery-code security regression, full tests,
security checks and Cloudflare build.
