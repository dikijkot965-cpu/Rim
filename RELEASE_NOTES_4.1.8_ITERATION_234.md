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
- Deployed production migration `20261209024610_rim_financial_core_v1`: five RLS-protected private finance tables and eight authenticated-only RPCs. All tables are empty until the superadmin creates the first internal currency.
