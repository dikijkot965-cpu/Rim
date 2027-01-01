# ADR — Typed RIM E2E protocol provider boundary

- Date: 2027-01-01
- Status: Accepted

## Context

The E2E protocol provider isolates the pinned OpenE2EE SDK from the RIM runtime. It loads the SDK and browser stores lazily, creates the Signal client, provides primary/fallback encrypted storage, exposes the group-state store and binds relay lifecycle events. The adapter was JavaScript-only, leaving the RIM protocol profile, client contract, relay surface and module-loading boundary outside strict TypeScript verification.

The adapter also needed to preserve the SDK factory's receiver semantics: some SDK factories may use their module namespace as `this`.

## Decision

Make `src/security/e2e/protocol-provider.ts` the authoritative source and retain `src/security/e2e/protocol-provider.js` as the generated ESM compatibility entrypoint.

- Type provider modules, client methods, provider options, protocol configuration and relay inspection results.
- Treat dynamic import namespaces and relay adapters as untrusted values; validate their object/method/state shape before use.
- Keep module imports memoized and reset failed import promises so transient loading failures can be retried.
- Invoke the SDK client factory with its module namespace as the receiver.
- Keep the existing RIM protocol profile and required post-quantum/BRAID policy unchanged.

## Compatibility

No vendor SDK version, Signal envelope, message payload, relay API, storage backend, database schema, RLS policy or production deployment configuration is changed. Existing JavaScript import paths remain stable.

## Consequences

- Provider and client contracts are checked by TypeScript.
- Invalid module namespaces and malformed relay connection-state values fail at the adapter boundary.
- Lazy import memoization and retry behavior remain explicit.
- The SDK factory receiver is preserved.
- Runtime and compile-time tests cover the provider/client contract and receiver behavior.

## Verification

- Strict TypeScript compiler and generated JavaScript parity.
- Existing provider tests for module memoization, primary/fallback stores, client construction and group-state storage.
- New receiver-preservation and relay-state validation regressions.
- Full project, security, browser smoke and Signal relay integration checks.
