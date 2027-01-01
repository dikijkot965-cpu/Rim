# ADR — Typed group composition and ownership-safe browser routes

- Date: 2027-01-01
- Status: Accepted

## Context

The group feature is composed from separate application controllers and services, but its composition root was JavaScript-only. It installs browser-global compatibility routes consumed by legacy modal markup and delegated event handlers. Its former lifecycle cleanup reset only selected flags and left most route functions installed after disposal. A later composition owner could therefore inherit stale handlers, and an older disposer could not reliably restore the previous route set.

The existing group command service and controllers already expose TypeScript contracts. Keeping the composition root untyped left an important integration boundary outside compiler verification.

## Decision

Make `src/composition/groups-surface.ts` the authoritative source for the group composition boundary and keep `src/composition/groups-surface.js` as its generated browser ESM compatibility artifact.

Install each compatibility route through an ownership-aware binding:
- capture the previous handler;
- install the current handler;
- restore/delete the previous handler only if the route still points to the handler installed by this composition instance;
- track nested owners so out-of-order disposal skips inactive parent leases instead of resurrecting a disposed handler;
- apply the same nested-owner rule to the boolean composition ownership flags.

Consolidate route and controller cleanup behind one idempotent disposer registered with the supplied lifecycle. Expose that disposer for deterministic tests. Preserve the existing browser-global names, controller responsibilities, Supabase RPCs, and modal behavior.

Model optional DOM form values accurately in the existing group command service types. Missing usernames and avatar files remain runtime-validated inputs rather than being incorrectly excluded by TypeScript signatures.

## Consequences

- Notification adapters are treated as non-critical UI effects: thrown notification or diagnostic errors cannot replace the original group command result. The guarded adapter is shared by the group settings, Zladen console, group command and directory composition dependencies.

- Group composition dependencies, route names, logger, lifecycle, user and client ports are checked by TypeScript.
- Re-disposal is safe.
- Previous route owners are restored on disposal.
- A newer route owner is not overwritten by an older disposer.
- If an older owner is disposed first, a newer owner's later teardown skips that inactive owner and restores the last live predecessor.
- Generated JavaScript parity is enforced by the existing synchronization manifest and CI.
- The Cloudflare static build omits generated JavaScript shims when their TypeScript source is bundled; deployment tests therefore compare the exact JavaScript-only source set instead of a fixed total file count.

## Compatibility and security

No database schema, RLS policy, RPC definition, message format, E2E cryptographic behavior, storage path or production deployment configuration is changed. Existing runtime entrypoint paths and browser-global route names are retained.

## Verification

- `tests/groups-surface-lifecycle.test.js` verifies successful and failed public-group joins remain authoritative when the notification adapter throws.

- TypeScript strict compiler.
- Generated TypeScript-to-JavaScript parity check.
- Runtime tests for route restoration, newer-owner preservation, out-of-order route/flag teardown, idempotent disposal and container registration.
- Full project verification and Cloudflare static-asset build.
