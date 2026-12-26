# ADR — TypeScript read-receipt controller contracts

- Date: 2026-12-26
- Status: Accepted — merged in PR #118; main CI verification passed.

## Context
The read-receipt controller remained JavaScript while adjacent message and delivery domains had strict TypeScript contracts. It also accepted arbitrary truthy values as a row collection, which could throw when malformed runtime data reached timestamp aggregation.

## Decision
Move the controller to strict TypeScript, preserve the generated JavaScript ESM entrypoint, and define narrow Supabase query, Realtime channel, user, conversation, message, preference and logger contracts. Keep runtime guards at the database boundary because static types do not validate network data. Make document and window references injectable.

## Compatibility and security
- Preserve the existing table, query filters, channel name, DOM classes and delivery labels.
- Keep group/channel read receipts disabled because one peer cursor cannot represent all members.
- Continue excluding device-local E2E messages from legacy plaintext read receipts.
- No SQL, RLS, Signal protocol, ciphertext or wire-format changes.

## Validation
Run the repository TypeScript check, the focused read-receipt Node tests, and generated-runtime parity verification.
