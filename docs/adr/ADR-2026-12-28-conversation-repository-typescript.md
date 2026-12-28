# ADR-2026-12-28 — TypeScript ownership of the conversation repository

## Status
Accepted.

## Context
The conversation repository is a boundary between the application and Supabase/PostgREST. It owns membership-scoped conversation lookup, bounded membership pagination, batched peer/profile reads, presence projection, read-state access, unread counts, and latest-message retrieval. The repository already used Supabase query builders, which are PromiseLike thenables rather than native Promise instances. Modeling them as Promise caused strict TypeScript compilation failures and obscured the actual adapter contract.

## Decision
- Make the TypeScript implementation the source of truth while preserving the existing JavaScript ESM import path.
- Model query builders as generic PromiseLike values and preserve their result type through fluent filters, bounded batch mapping, and paginated reads.
- Keep database RLS authoritative; application-level membership checks remain an additional fail-closed guard.
- Return an explicit conversation-to-peer map contract and normalize peer IDs to strings at the repository boundary.
- Keep channel, conversation, profile, presence, and read-state queries separate; do not move authorization or persistence into the domain layer.

## Consequences
- The repository can be checked under strict TypeScript without falsely requiring native Promise methods such as catch/finally on Supabase builders.
- Existing JavaScript callers and query adapters retain the same ESM module path and runtime behavior.
- Peer IDs are consistently strings in the projected result.
- SQL schema, RLS policies, RPC behavior, and E2E cryptographic behavior are unchanged.

## Verification
- `npm run typecheck`
- `node scripts/sync-typescript-runtime.mjs --check`
- Focused conversation repository tests and the TypeScript runtime compatibility workflow.
