# ADR-2026-12-30: TypeScript ownership for music feature adapters

- **Status:** Proposed
- **Date:** 2026-12-30

## Context

Three music integration adapters were JavaScript runtime modules without TypeScript source ownership. They cross browser/native, provider and media-conversion boundaries and should expose explicit contracts.

## Decision

Promote the Android bridge, provider registry and media converter to TypeScript sources while preserving generated JavaScript runtime paths.

## Preserved behavior and constraints

- Android requests retain correlation IDs, bounded timeouts and one client per native bridge instance.
- Provider search retains offset behavior, result deduplication and aggregate failure reporting.
- Metadata lookup remains separate from playback URLs; Audius URLs are returned only for Audius tracks.
- Media conversion remains opt-in, uses HTTPS outside localhost, omits credentials, caps uploads at 25 MiB and rejects outputs over 64 MiB.
- No native Android method names, provider URLs, server routes or permissions are changed.

## Verification

Run the pinned TypeScript compiler, runtime parity check, Android bridge/provider tests, media converter tests and the full project verification suite.
