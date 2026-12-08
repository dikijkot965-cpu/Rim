# ADR-0002: server-authoritative RIN trigger processing

- **Status:** Accepted for staged implementation; production rollout pending
- **Date:** 2026-12-08
- **Scope:** RIN triggers in RIM direct and explicitly consented shared conversations

## Context

RIM clients can observe the same Realtime message from multiple tabs, browsers, and devices. Client-local in-flight sets cannot coordinate those independent runtimes. Without a server-authoritative claim, multiple clients may generate and publish duplicate RIN replies.

Consent, membership, conversation privacy, E2E state, and worker leases can also change while a generation is in progress. Checking them only at the beginning of a request is insufficient: a reply may otherwise be committed after consent is revoked or after the claim lease has expired.

## Decision

1. Use a PostgreSQL trigger-job ledger keyed by the source message ID as the cross-client idempotency authority.
2. Claim work atomically with a five-minute lease, a bounded five-attempt retry policy, and a fresh UUID fencing token for every claim.
3. Make the context-read RPC verify the exact active claim, actor membership, active bot identity, non-secret/E2E-off scope, and either the actor's own active RIN installation or unanimous read/write/trigger consent before returning conversation history.
4. Make completion lock the job row, verify the current fencing token and wall-clock lease expiry, revalidate membership and consent, then insert the bot response and mark the job completed in one transaction.
5. Make failed, expired, revoked, and superseded claims harmless to release: only the current fencing token can change its job state.
6. Replace the full Supabase access token forwarded to the RIN Worker with a database-backed opaque token bound to one user, limited to prepare/complete generation scopes, two uses, and a maximum 240-second lifetime. Store only its SHA-256 hash and expose issue/consume RPCs to service_role.
7. Expose the ledger and RPCs only to service_role; browser clients must call the authenticated Edge Function, not the database RPCs directly.
8. Keep the migration under supabase/archive/unapplied/ until live-schema replay, function/policy equivalence checks, controlled deployment, and post-deployment verification are complete.

## Alternatives considered

- **Client-only deduplication:** rejected because it cannot coordinate tabs, browsers, or devices.
- **A unique reply insert without a claim lease:** rejected because it does not coordinate generation work and makes transient failures difficult to retry safely.
- **A lease without a fencing token:** rejected because an expired worker could overwrite or complete work after another worker has reclaimed it.
- **Consent checks only at request start:** rejected because revocation during generation could still result in a late response or a post-revocation context read.

## Consequences

- Concurrent clients converge on one database claim; the PostgreSQL 17 integration fixture exercises two independent sessions and asserts exactly one winner.
- Consent and privacy are checked before context is returned and again at response commit.
- Expired and stale workers cannot publish a response under an old claim token.
- The migration is additive and staged. No production schema or user data was changed by this implementation.
- Cross-device idempotency is not live in production until the staged migration and matching Edge Function are deployed together.

## Remaining risks and rollout gates

- The scoped worker-token exchange is implemented in the staged Edge Function and SQL migration, but it is not active in production until the migration and matching Edge Function are deployed together.
- The live Worker's browser-session flow still stores a full Supabase access token in AUTH_SESSIONS KV for user-initiated profile/chat requests; a separate session-token redesign remains required.
- A real multi-device acceptance test is still required against deployed Supabase and Worker environments.
- Run a production-schema replay/diff and verify grants, RLS, triggers, and all RPC signatures before applying the migration.
- Do not enable supabase db push globally or infer deployment from a successful GitHub build.