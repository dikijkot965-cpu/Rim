# RIM 4.1.8 — Iteration 235

**Release date:** 2026-12-09  
**Source line:** `main`  
**Build:** `4.1.8-iteration.235`

## Exchange v1

- Server-side limit-order market engine for closed-loop RIM virtual currencies.
- Price/time priority, resting-order price execution, partial fills, idempotent submissions, expiry, cancellation and self-trade prevention.
- Bid/ask funds reservations use the existing financial holds ledger.
- Each fill settles both currencies through one atomic double-entry financial transaction; immutable trade tape and aggregated order book.
- Authenticated market workspace with market selector, order form, order book, recent trades and active-order cancellation.
- Market creation is administrator-authorized in PostgreSQL; browser-side role checks are not trusted.

## Verification and production boundary

- Isolated PostgreSQL 17 integration and full CI are required before applying the exchange migration. Until then, the exchange schema is committed to `main` but not installed in production.
- Financial ledger v1 remains deployed and unchanged.
- Only internal virtual currency is supported. No real-money deposits, withdrawals, payment rails, custody or external securities.
