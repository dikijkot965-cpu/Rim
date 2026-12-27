# ADR: TypeScript ownership of the application container

- Date: 2026-12-27
- Status: Accepted

## Context

The application container lazily resolves factories and disposes created instances. Its JavaScript API had no typed relationship between tokens and their service values. In addition, `value()` silently replaced a previously registered value, unlike `factory()`, which rejects duplicate registration.

## Decision

- Make `src/core/container.ts` authoritative and preserve the JavaScript ESM entrypoint.
- Add a generic binding-map API for typed tokens, plus an untyped overload for object/symbol extension tokens.
- Reject duplicate value registrations while preserving the existing factory-collision error.
- Keep lazy singleton resolution, circular dependency detection, reverse-order disposal and AggregateError behavior.

## Consequences

- Typed application composition can validate service registrations and resolutions at compile time.
- Duplicate value registrations now fail fast rather than silently replacing a dependency.
- Existing runtime token support for strings, symbols and objects is retained.
