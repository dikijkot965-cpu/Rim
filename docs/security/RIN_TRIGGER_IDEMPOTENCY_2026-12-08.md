# RIN trigger idempotency — 2026-12-08

## Finding

RIM clients subscribe independently to eligible shared conversations. The client-local in-flight set coordinates only one browser runtime; it cannot coordinate tabs, browsers, or devices. Before this change, multiple clients could invoke `trigger_chat` for the same source message and each invocation could generate and insert a RIN reply.

## Change

- Add a server-side trigger-job ledger with the source message ID as its primary key.
- Atomically claim a message with a five-minute lease and a fresh UUID fencing token; concurrent clients receive a no-op result, and stale workers cannot complete after a later claimant takes over.
- Replace the full Supabase access token forwarded from the Edge Function to the RIN Worker with a database-backed opaque token: 240-second maximum lifetime, user binding, two exact scopes (prepare/complete), two total uses, SHA-256 hash at rest, and service-role-only issue/consume RPCs. The deployed Worker passes this bearer through unchanged.
- The separate browser-session flow in the live Worker still keeps a full Supabase access token in the AUTH_SESSIONS KV record; this is explicitly outside the server-trigger token exchange and remains a rollout risk.
- Revalidate source-message ownership by conversation, actor and bot membership, secret status, and explicit E2E-off mode at claim time. The install exception is limited to the exact actor↔registered-bot direct conversation, never an arbitrary group or unrelated direct chat.
- Bound retries to five attempts and allow failed or expired leases to be reclaimed.
- Fetch conversation context through a service-role-only RPC that revalidates the exact live claim, lease, actor membership, privacy/E2E state, the exact bot-DM installation or unanimous consent immediately before reading history.
- Insert the RIN reply and mark the job completed inside one PostgreSQL function transaction while locking the job row. Revalidate the actor's membership, conversation privacy/E2E state, the exact bot-DM installation or unanimous participant consent and current bot membership at the commit boundary, so consent revoked during generation prevents a late reply. Completion also rejects expired leases even if no replacement worker has claimed the job; rejected completions release their still-owned lease.
- Restrict the ledger and all RPCs to `service_role`; authenticated and anonymous clients receive no direct access.
- Release claims on generation failure, authorization revocation, lease expiry, and lost ownership; release failures are logged without masking the original generation error.

## Files

- `supabase/functions/rim-rin/index.ts`: claims before context loading and delegates atomic completion to PostgreSQL.
- `supabase/archive/unapplied/20261208135000_rim_rin_trigger_idempotency.sql`: additive ledger, index, RLS, and narrowly granted RPCs.
- `tests/rim-rin-trigger-idempotency.test.js`: regression checks for ordering, protected-scope validation, consent revalidation before context access and completion, lease expiry, atomic completion, and grants.
- `tests/sql/security-rin-trigger-idempotency.integration.sql`: PostgreSQL 17 integration fixture covering consent revocation before context access and completion, malformed group-install and unrelated-direct-chat bypass attempts, bot-removal rejection, inactive-bot rejection, and direct-install membership restoration, expired leases, stale fencing tokens, own-install isolation, E2E rejection, least-privilege grants, and simultaneous claims from two independent database sessions.

## Deployment and verification

This additive migration is not applied to production by this commit. Do not enable a database push or claim that cross-device deduplication is live until the migration is reviewed against the live schema and applied through the controlled migration process.

Repository CI must pass after the commit. The source-contract tests are complemented by a PostgreSQL 17 fixture that exercises real claim/complete/fail transitions; it does not replace a simultaneous two-session concurrency test or a live multi-device acceptance test.

## Remaining checks

- Confirm `chat_messages.id` and `sender_id` types and all insert-time triggers against the live production schema.
- Run a PostgreSQL 17 concurrency fixture with two simultaneous claims for the same message; exactly one must succeed.
- Deploy the migration before relying on cross-device deduplication.
- Exercise RIN triggers from two independent authenticated clients and verify one response and one quota charge.
