# RIM 4.1.8 — Iteration 234

**Release date:** 2026-12-09  
**Source line:** `main`  
**Build:** `4.1.8-iteration.234`

## Finance workspace

- Added an administrator-only form for issuing closed-loop virtual currency to a RIM account.
- Issuance uses the existing RPC-backed service, idempotency key generation, exact minor-unit conversion and server-side administrator authorization.
- Fixed refresh status handling so successful operations retain their result message while account and history data reload.
- No client-side role check is treated as an authorization boundary.

## Production boundary

- This release still does not implement deposits, withdrawals, payment rails, custody or real-world securities.
- The financial SQL schema is being prepared for a separately verified production migration; this release does not claim that the backend has been deployed.
