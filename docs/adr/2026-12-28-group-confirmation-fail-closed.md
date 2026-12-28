# ADR — Fail-closed group confirmation

- Date: 2026-12-28
- Status: Proposed in PR #211

## Context

Group membership removal, leaving a group, and administrator session revocation are destructive mutations. The TypeScript group command service accepts an injectable confirmation adapter and uses the browser confirmation API by default. In non-browser environments, embedded WebViews, or restricted contexts where that API is unavailable, the prior fallback treated the action as confirmed.

## Decision

When no confirmation adapter is available, the service returns the existing cancelled result and does not issue a Supabase mutation. Explicitly injected confirmation adapters retain their current behavior. Callers that intentionally bypass the prompt may continue to use the existing `skipConfirm` option.

## Consequences

- Missing browser confirmation cannot silently authorize group leave, member removal, or administrator session revocation.
- Existing RPC names, payloads, RLS authorization and UI contracts are unchanged.
- Environments without a confirmation UI require an explicit, deliberate adapter or an intentional `skipConfirm` call.

## Verification

The group and admin command service regression suites check that leave, member removal, and administrator session revocation return a cancelled result and make zero RPC calls when confirmation is unavailable. CI must run the repository typecheck, generated-runtime parity check and group command tests before merge.
