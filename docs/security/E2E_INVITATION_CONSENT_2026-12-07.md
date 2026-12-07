# Secret direct-chat invitation consent — 2026-12-07

## Status

Implementation was merged into `main` by PR #59. The generated browser bundle was published, and CI passed 1,144/1,144 unit/regression tests, 2/2 Signal relay tests, browser smoke, build checks, and the PostgreSQL 17 invitation integration suite. The SQL migration is now included in `supabase/migrations/` and has **not** been applied to production. The recipient acceptance RPC already exists in production; cancel/decline controls remain hidden until the migration is reviewed and deployed. Do not run `supabase db push` as part of this implementation branch.

## Production finding

A read-only inspection of the linked production project found three secret direct
conversations with:

- `type = 'direct'`
- `is_secret = true`
- `e2e_mode = 'required'`
- exactly two members
- no row in `rim_e2e_direct_invitation_acceptances`
- zero rows in `chat_messages`

The client previously moved from the conversation metadata lookup directly to device
readiness. It did not call `rim_e2e_get_direct_invitation_status`, even though the durable
acceptance table and the status/accept RPCs already existed.

## Decision

Treat recipient consent, cryptographic transport readiness, and identity verification as
separate states.

A production read-only check also found one pending secret direct conversation with 11
pair-scoped relay envelopes, five of them undelivered, despite zero chat-message rows. At the
audit snapshot, their expiry window ranged from 2026-12-28 19:11:58 UTC to
2027-01-03 14:45:44 UTC. Because relay envelopes do not contain a conversation identifier,
deleting them by user pair could erase ciphertext belonging to another conversation. The
implementation therefore blocks cancellation and decline while any unexpired envelope
remains for that pair; the recipient can still accept the invitation.

- Consent is authoritative only when the recipient's row exists in
  `rim_e2e_direct_invitation_acceptances`.
- An unaccepted invitation is not a ready E2E conversation.
- No message may be inserted into a pending secret direct conversation.
- A secret direct conversation in any mode other than `required` is a corrupt state and
  fails closed; it never falls back to plaintext.
- No E2E relay envelope or prekey-fetch authorization may be created for an unaccepted
  or misconfigured secret direct conversation.
- Cancellation is available only to the creator; decline is available only to the recipient.
- Cancellation and decline delete only an empty, still-pending conversation. They never
  downgrade it to plaintext and refuse to delete it if messages exist.
- Relay envelopes are pair-scoped rather than conversation-scoped. While any unexpired
  pair-scoped envelope exists for the two participants, cancellation and decline are blocked; the UI
  keeps recipient acceptance available and explains the restriction. This avoids deleting
  a conversation while leaving queued ciphertext with no safe conversation mapping.
- Acceptance, cancellation, decline, and message insertion serialize on the parent
  conversation row to prevent transition races.

## Implementation

### Client

`E2EScopeRepository.getScope()` reads invitation status before querying device readiness.
It returns `pendingSecretRequest` with `readiness.ready = false` when consent is absent.
Message sending already rejects this marker; plaintext outbox remains blocked because the
scope is still E2E-required.

The repository exposes status, accept, cancel, and decline methods. Chat info presents
recipient acceptance immediately because the accept RPC is already deployed. Decline and
creator cancellation are shown only when the status RPC advertises the corresponding server
capability; these controls remain hidden until the migration is deployed. All
state-changing actions are hidden if invitation status cannot be verified. Signal identity
verification and inbound envelope processing are also blocked while the invitation is pending.

### Database migration

`20261207010000_rim_e2e_direct_invitation_consent_guard.sql`:

- adds a `chat_messages` insert/conversation-move guard;
- makes acceptance serialize with cancellation and decline;
- adds authenticated cancel and decline RPCs;
- protects device-readiness queries;
- updates relay shared-scope guards and `rim_e2e_users_share_scope`.

The trigger and RPCs use the existing acceptance table. No private key or message content is
introduced into the database.

## Validation

The PR adds regression coverage in:

- `tests/e2e-scope-repository.test.js`
- `tests/chat-info-controller.test.js`
- `tests/e2e-direct-invitation-consent-migration.test.js`

Required CI commands are the repository's existing `npm run check`,
`npm run check:syntax`, `npm run check:inline-scripts`, `npm test`, browser smoke tests,
and the configured Signal relay integration suite.

No production migration has been applied by this work session. The linked production
conversation records were inspected read-only; no rows were modified.
