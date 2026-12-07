# E2E device-link canonical Base64URL invariant

Date: 2026-12-07  
Status: merged to `main`; staged SQL only, not deployed to production  
PR: [#71](https://github.com/dikijkot965-cpu/Rim/pull/71)  
Merge commit: `7844f4d58f3f587529daadebbce24a5a8a9a1a57`

## Finding

The device-link browser client and authenticated Supabase Edge Function validated Base64URL characters and decoded byte lengths, but did not require canonical encoding. For values whose byte length is not divisible by three, unused trailing bits can be non-zero. A permissive decoder may accept multiple distinct strings that decode to the same byte sequence.

This matters for the 32-byte Ed25519 approval public keys. The server's duplicate-key protection compares stored strings. If two textual encodings represent the same public-key bytes, a string comparison alone is not a reliable cryptographic-key uniqueness check.

The same canonical representation requirement also applies to the address and public-key/signature fields used in the device-link challenge transcript. Otherwise different textual representations of the same bytes can create avoidable identity and lookup ambiguity.

## Fix

- The browser client now decodes each Base64URL value, re-encodes the resulting bytes using canonical unpadded Base64URL, and requires exact string equality.
- The Edge Function uses a dedicated strict Base64URL decoder for device-link protocol fields: address, X25519 public key, KEM public key, approval public keys and signatures.
- The existing SDK identity-public-key decoder remains separate. It reads a value persisted by the Signal SDK, whose encoding contract is distinct from the RIM device-link Base64URL contract.
- The staged primary-device proof migration adds canonical round-trip CHECK constraints to both `rim_e2e_relay_devices.device_link_approval_public_key` and `rim_e2e_device_link_requests.device_link_approval_public_key`.
- Client and PostgreSQL regression tests prove that byte-equivalent aliases are rejected.

## Verification

- GitHub build/verification workflow passed: 1,166/1,166 unit and regression tests.
- Signal relay integration passed: 2/2.
- Browser smoke tests, architecture checks, syntax checks and package build passed.
- PostgreSQL security integration passed, including the primary-device proof fixture and canonical-alias rejection.
- A read-only PostgreSQL 17 query confirmed that alternate Base64URL aliases normalize to the same canonical value.
- The updated primary-device proof migration was replayed against the connected production schema inside an explicit transaction and rolled back successfully.

## Deployment boundary

This fix is merged in application source and the staged migration. It has **not** been deployed to production. The migration remains in `supabase/archive/unapplied/`, no production rows or schema were modified, and the primary-device proof feature flag remains disabled. Production deployment requires a separate schema/grant review, migration rollout, Edge Function deployment and controlled two-device acceptance.
