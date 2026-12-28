# ADR — Zladen owner settings TypeScript boundary

- Date: 2026-12-28
- Status: Proposed in PR #211

## Context

The owner-only Zladen settings page binds a profile form, loads the current system-bot profile, previews a selected avatar and delegates profile updates to the existing Zladen application service. The JavaScript controller had no explicit service or DOM contracts and read server-returned profile properties directly into inputs.

## Decision

Make `src/application/zladen-settings-controller.ts` authoritative and generate its existing JavaScript ESM module from the TypeScript runtime manifest. Depend on the typed `ZladenBotService` API; model the custom browser bridge separately from the standard DOM; narrow profile fields before populating form inputs; preserve the existing selectors, UI behavior and avatar file constraints.

## Consequences

- Owner-settings service calls and browser integration are checked by TypeScript.
- Existing imports and UI hooks remain compatible through generated JavaScript.
- No Edge Function, SQL, RLS, authorization or bot-command contract is changed.
- Avatar preview URLs continue to be revoked when replaced or disposed.

## Verification

Run `npm run typecheck`, `npm run sync:typescript -- --check`, `node --test tests/zladen-settings-controller.test.js`, and the repository verification workflow.
