# ADR-2026-12-26: TypeScript migration of OwnPresenceController

## Status
Proposed in `engineering/own-presence-message-hardening-20261226-v2`.

## Context
The authenticated user's last-seen heartbeat is independent of peer typing/presence. It uses a server-authoritative RPC and retains a narrowly scoped legacy profile-update fallback only when that RPC is absent.

## Decision
Define typed contracts for the Supabase RPC/profile fallback adapter, authenticated user, browser visibility/network events, interval lifecycle and logger. Keep the JavaScript ESM entrypoint generated from TypeScript.

## Correctness and safety
- Environment/session access failures are contained and logged rather than escaping timer or browser event callbacks.
- A missing-RPC fallback revalidates the captured account identity, client and lifecycle generation before writing the old user's profile row; sign-out/stop and disposal invalidate in-flight fallbacks.
- Non-missing RPC errors never activate the legacy direct-update path.
- Heartbeat overlap remains coalesced; stop/dispose cancel pending retries and timers.
- No SQL, RLS, auth, E2E cryptography, or message wire-format changes.

## Verification
Run `npm run typecheck`, `npm run sync:typescript`, and `node --test tests/own-presence-controller.test.js`.

## Limitations
The fallback remains for deployments where the server RPC migration has not been installed; it is not the preferred production path.
