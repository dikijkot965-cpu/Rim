# RIM 4.1.8 — Iteration 208

Date: 2026-12-05

## Lifecycle registry memory hygiene

- Fixed DisposableScope retaining manually released disposer wrappers in its internal registry until the whole scope was destroyed.
- Completed DisposableScope.timeout() registrations now release themselves after callback execution.
- The returned release callback remains idempotent; disposal order and immediate cleanup for additions to an already disposed scope are preserved.
- Added regression tests for manual release idempotency, active registration count, and automatic timeout cleanup.

## Verification

- GitHub Actions verification is pending for this commit. No passing test count is claimed before the workflow completes.
- No SQL migration, production Supabase mutation, authentication change, or Signal protocol behavior change.
