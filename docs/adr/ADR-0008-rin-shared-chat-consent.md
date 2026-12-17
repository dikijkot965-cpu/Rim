# ADR-0008: Unanimous consent for RIN shared-conversation analysis

- Status: Accepted in source; production deployment pending
- Date: 2026-12-17
- Scope: RIN shared-chat analysis and background context capture

## Context

The production `rim-rin` Edge Function was inspected at ACTIVE version 16. Its shared-analysis path treated the requesting participant's `read_enabled` flag as sufficient authorization to load a shared conversation transcript, including messages written by other participants. Background context capture had the same consent gap.

A participant's permission to let an assistant process their own account must not silently grant access to other people's messages in a shared conversation.

## Decision

1. On-demand shared-chat analysis is allowed only when every human participant in the conversation has explicitly set `read_enabled=true`.
2. Background context capture and reuse are allowed only when every human participant has both `read_enabled=true` and `background_read_enabled=true`.
3. Membership and consent counts must be complete. Truncated, missing or failed membership/consent queries fail closed.
4. The server rechecks consent after loading messages and after saving background context.
5. If any participant revokes read or background consent, purge every cached context copy for that conversation, not just the revoking participant's copy.
6. Secret conversations and E2E-encrypted messages remain excluded from shared analysis and background capture.
7. RIN's private one-to-one conversation is distinct from shared-chat analysis and does not grant RIN access to unrelated conversations.

## Alternatives rejected

- A single participant's consent authorizing the assistant to process every participant's messages.
- Treating service-role access as a substitute for per-participant consent.
- Keeping other participants' cached message copies after one participant revokes consent.

## Consequences

- Shared analysis remains unavailable until all human participants opt in.
- Background context remains inactive until all participants separately enable background processing.
- The UI receives both the requesting user's preference and the effective all-participant state.
- The existing production schema already contains the per-user read/background consent columns; no SQL migration is required for this source change.
- A revoke purges the conversation-wide cache, which may also clear previously captured context for participants who still consent. This is an intentional privacy-first trade-off.

## Validation and deployment boundary

Source implementation is in `supabase/functions/rim-rin/index.ts`; regression coverage is in `tests/rin-shared-consent.test.js` and `tests/rin-shared-chat-on-demand.test.js`.

The source change is committed to `main`, but no production Edge Function was deployed during this session. Production `rim-rin` remains ACTIVE v16 until a separately verified deployment occurs. Do not mark this ADR operationally complete until the current-main CI passes, the updated function is deployed, and a two-account shared-chat test proves that one participant cannot authorize access for another.
