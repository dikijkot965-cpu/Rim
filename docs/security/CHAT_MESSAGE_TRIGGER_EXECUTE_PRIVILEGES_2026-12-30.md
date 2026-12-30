# Chat message trigger function EXECUTE boundary — 2026-12-30

## Finding

Supabase Security Advisor reported two public SECURITY DEFINER trigger functions as executable by anon and authenticated: rim_guard_chat_message_insert() and rim_cleanup_deleted_chat_message_attachments(). Both functions are intended to run only as database triggers. Direct Data API execution is not part of the application contract.

## Correction

Migration 20261230123407 revokes EXECUTE from PUBLIC, anon and authenticated for both exact zero-argument signatures. It does not change trigger definitions, table privileges, message mutation grants, or the function bodies. PostgreSQL checks trigger-function permission when the trigger is created; revoking direct EXECUTE does not prevent an already-installed trigger from firing.

## Verification

- PostgreSQL 17 integration asserts anon and authenticated cannot execute either function.
- The same integration asserts both triggers remain installed.
- Existing authenticated message insert, server timestamp, forwarding, rate-limit and tombstone scenarios continue through the trigger path after the revokes.
- Applied to production on 2026-12-30 as migration version 20261230123407 after PR #288 passed PostgreSQL 17 integration and full CI. Live catalog verification confirms anon_execute=false and authenticated_execute=false for both functions, with both triggers still attached. Supabase Security Advisor no longer reports anonymous-executable SECURITY DEFINER functions.

## Scope boundary

This correction addresses the two anonymous-executable SECURITY DEFINER findings introduced by the message-integrity migration. It is not a blanket remediation of the separate authenticated SECURITY DEFINER inventory; those functions must be reviewed against their intended RPC contracts and negative authorization tests. Supabase Auth leaked-password protection remains a dashboard-level setting.
