# ADR: TypeScript ownership of the structured logger

- Date: 2026-12-27
- Status: Accepted

## Context

The shared logger is used across application boundaries but exposed an untyped sink, context and error contract.

## Decision

- Make `src/core/logger.ts` authoritative and preserve the JavaScript ESM runtime entrypoint.
- Define explicit logger sink/options/context interfaces.
- Accept unknown error values and preserve the existing optional-property serialization behavior.
- Keep caller-supplied context spread order and correlation ID behavior unchanged.

## Consequences

- TypeScript callers receive checked logger configuration and context contracts.
- Runtime log shape and sink invocation order remain unchanged.

## Verification

Run the logger runtime tests, TypeScript typecheck and generated-runtime parity check.
