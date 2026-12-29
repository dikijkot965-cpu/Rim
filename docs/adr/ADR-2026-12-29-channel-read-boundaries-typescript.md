# ADR — TypeScript channel read boundaries and compatibility ports

- Date: 2026-12-29
- Status: Accepted

## Context

The channel directory and channel settings read adapters, the remaining classic-bootstrap bridge, and the E2E lab marker parser were JavaScript-only boundaries. Their contracts were implicit despite their connection to authenticated identity, RLS-protected membership, moderation RPCs, and E2E test-scope identification.

## Decision

Move these four modules to strict TypeScript-owned source while retaining the existing JavaScript ESM import paths as generated compatibility artifacts. Model Supabase query builders as narrow PromiseLike ports; keep authorization on existing RLS/RPC boundaries; preserve opt-in invite retrieval and best-effort avatar signing; validate the legacy bootstrap context from unknown input; and keep the existing E2E marker grammar with a closed scope union.

## Consequences

Runtime callers retain their existing JavaScript import paths. TypeScript callers receive explicit input, query, result and scope contracts. No SQL migration, RLS policy, privileged operation, E2E cryptographic behavior or message format is changed.

## Verification

Run npm run sync:typescript, npm run typecheck, npm test and npm run verify. Confirm generated JavaScript parity and the channel repository / legacy bridge regression suites.
