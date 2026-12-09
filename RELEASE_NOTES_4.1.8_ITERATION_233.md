# RIM 4.1.8 — Iteration 233

**Release date:** 2026-12-09  
**Source line:** `main`  
**Build:** `4.1.8-iteration.233`

## Finance workspace

- Reworked the authenticated finance workspace with a responsive, bank-inspired visual hierarchy, red accent system, improved account cards, transaction rows, form controls and mobile layout.
- Added a one-tap refresh action for wallet snapshots and transaction history, with explicit loading and completion feedback.
- Preserved exact BigInt/minor-unit formatting and the RPC-only financial data boundary.
- No fake transaction success states were added.

## Deployment and database boundary

- This increment changes the client workspace only.
- The financial ledger SQL remains staged pending production schema parity review and an explicitly gated migration.
- No production financial tables, RPCs, balances or real-money payment rails were created or changed.
