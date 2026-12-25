# ADR-2026-12-26: Type channel-feed policy helpers

## Status

Accepted

## Context

The channel feed delegates important input decisions to small JavaScript helpers: date presentation, swipe-to-reply recognition, media URL validation, tab selection and the private-channel plaintext gate. These helpers are easier to audit and test independently than the 110 KB feed controller, but their public contracts were implicit.

## Decision

Move the policy helpers to strict TypeScript while retaining their existing JavaScript ESM paths through the repository runtime-sync manifest.

- Pointer input remains runtime-validated; TypeScript types do not replace finite-number checks.
- Media URL validation remains an explicit allowlist and rejects credentials, unsafe schemes, protocol-relative URLs, control characters and backslashes.
- Tab policy is presentation-only and cannot authorize channel data access.
- The private-channel plaintext gate retains its fail-closed behavior when the E2E scope cannot be verified.
- Existing Supabase RLS/RPC authorization and E2E storage/protocol boundaries are unchanged.

## Consequences

- Four small policy modules are covered by strict TypeScript and compile-time contracts.
- Runtime regressions cover URL schemes, malformed pointer data, formatting and tab navigation.
- No schema, RLS, Edge Function, cryptographic or message-wire changes are required.
