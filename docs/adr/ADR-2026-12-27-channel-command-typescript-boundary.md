# ADR: TypeScript boundary for ChannelCommandService

- Date: 2026-12-27
- Status: Accepted

## Context

ChannelCommandService owns channel creation, membership, moderation, settings, avatar updates, invites and member-role changes. It sits between UI controllers and Supabase RPC/storage operations. Its behavior includes idempotent in-flight guards, cleanup of uploaded avatars after failed channel creation or avatar updates, and best-effort UI refreshes after committed server mutations.

## Decision

Make `src/application/channel-command-service.ts` authoritative and generate its JavaScript compatibility entrypoint with `scripts/sync-typescript-runtime.mjs`.

The service now defines explicit types for its Supabase adapter, query builder, storage bucket, callbacks, channel/user records and command inputs. Moderation actions, unrestriction actions and channel member roles are closed unions derived from the domain role constants.

## Compatibility and security

- Existing RPC names and payload field names are unchanged.
- PostgreSQL remains authoritative for channel ownership, membership, moderation permissions and role transitions.
- Confirmation/prompt behavior, avatar cleanup, idempotency guards and best-effort UI effects are preserved.
- No E2E mode, encryption, SQL migration or authorization policy is weakened or changed.

## Verification

Compile-time contract tests reject unknown moderation actions and unsupported role values. Existing channel command, create, settings, integration and PostgreSQL contract tests remain the runtime acceptance gate.
